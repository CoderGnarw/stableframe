// IPC service layer.
// Registers the typed channel handlers the preload bridge calls. This layer
// owns operation cancellation, connectivity gating, activity logging, and
// adapter selection; the adapters own system specifics.

import { ipcMain, type IpcMainInvokeEvent } from "electron";
import type {
  ApiEvent,
  CleanupApplyRequest,
  CleanupScanResult,
  InstallConsent,
  ProgressHandle,
  Settings,
  UpdateCategory,
} from "../shared/types";
import { validateExclusionPattern } from "../shared/cleanup/exclusions";
import { mergeSettings } from "../shared/settings";
import { AdapterError, type SystemAdapter } from "./platform/types";
import { createAdapter } from "./platform/registry";
import type { ActivityStore } from "./store/activityStore";
import type { SettingsStore } from "./store/settingsStore";
import { httpProbe, type ConnectivityService } from "./connectivity";

export interface ServiceDeps {
  settingsStore: SettingsStore;
  activityStore: ActivityStore;
  connectivity: ConnectivityService;
  homeDir: string;
  userDataDir: string;
  appVersion: string;
  platformLabel: string;
  sendEvent: (event: ApiEvent) => void;
  /** Opens a validated url in the system browser or launcher. */
  openExternal: (url: string) => Promise<void>;
}

const ALLOWED_CHANNELS = new Set([
  "app:getInfo",
  "app:getOnboarding",
  "app:completeOnboarding",
  "app:openExternal",
  "settings:get",
  "settings:set",
  "net:get",
  "net:retry",
  "system:overview",
  "games:scan",
  "updates:check",
  "updates:download",
  "updates:install",
  "ops:cancel",
  "cleanup:categories",
  "cleanup:scan",
  "cleanup:apply",
  "cleanup:restore",
  "activity:list",
  "activity:clear",
]);

export class StableFrameService {
  private adapter: SystemAdapter;
  private readonly operations = new Map<string, AbortController>();
  private lastCleanupScan: CleanupScanResult | null = null;

  constructor(private readonly deps: ServiceDeps) {
    // Placeholder until initialize() loads persisted settings.
    this.adapter = createAdapter({
      settings: mergeSettings({ demoMode: true, onboardingComplete: true }),
      deps: { homeDir: deps.homeDir, userDataDir: deps.userDataDir, isOnline: () => true },
    });
  }

  /** Build the adapter from persisted settings once they are loaded. */
  async initialize(): Promise<void> {
    const settings = await this.deps.settingsStore.get();
    this.rebuildAdapter(settings);
  }

  private rebuildAdapter(settings: Settings): void {
    this.adapter = createAdapter({
      settings,
      deps: {
        homeDir: this.deps.homeDir,
        userDataDir: this.deps.userDataDir,
        isOnline: () => this.deps.connectivity.isOnline(),
      },
    });
  }

  private handleWithProgress<T>(
    operationId: string | undefined,
    run: (handle: ProgressHandle) => Promise<T>,
  ): Promise<T> {
    const controller = operationId ? new AbortController() : null;
    if (operationId && controller) {
      this.operations.set(operationId, controller);
    }
    const handle: ProgressHandle = {
      signal: controller?.signal,
      onProgress: (percent, phase, message) => {
        if (!operationId) return;
        this.deps.sendEvent({ type: "operation:progress", operationId, phase, percent, message });
      },
    };
    return run(handle).finally(() => {
      if (operationId) this.operations.delete(operationId);
    });
  }

  private async wrapError<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof AdapterError) {
        const message = error.message;
        const wrapped = new Error(message) as Error & { code?: string };
        wrapped.code = error.code;
        throw wrapped;
      }
      if (error instanceof Error && error.name === "AbortError") {
        const wrapped = new Error("Operation cancelled.") as Error & { code?: string };
        wrapped.code = "cancelled";
        throw wrapped;
      }
      throw error;
    }
  }

  async dispatch(channel: string, payload: unknown): Promise<unknown> {
    if (!ALLOWED_CHANNELS.has(channel)) {
      throw new Error(`Channel not allowed: ${channel}`);
    }
    const body = (payload ?? {}) as Record<string, unknown>;

    switch (channel) {
      case "app:getInfo": {
        const settings = await this.deps.settingsStore.get();
        return {
          appVersion: this.deps.appVersion,
          platform: this.adapter.demo
            ? detectPlatform()
            : (this.adapter.id as "linux" | "darwin" | "win32"),
          platformLabel: this.deps.platformLabel,
          demo: settings.demoMode,
          capabilities: this.adapter.capabilities,
        };
      }
      case "app:getOnboarding": {
        const settings = await this.deps.settingsStore.get();
        return { complete: settings.onboardingComplete };
      }
      case "app:completeOnboarding": {
        const settings = await this.deps.settingsStore.update({ onboardingComplete: true });
        await this.deps.activityStore.record(
          "info",
          "info",
          "Onboarding completed",
          "StableFrame is ready. Demo mode is active until you turn it off in Settings.",
        );
        return { complete: settings.onboardingComplete };
      }
      case "settings:get":
        return this.deps.settingsStore.get();
      case "app:openExternal": {
        const url = body.url;
        // Only https for docs and steam for launcher handoffs. Nothing else.
        if (typeof url !== "string" || !/^(https:\/\/|steam:\/\/)/i.test(url)) {
          throw new Error("Only https and steam links can be opened.");
        }
        await this.deps.openExternal(url);
        return { opened: true };
      }
      case "settings:set": {
        const patch = (body.patch ?? {}) as Partial<Settings>;
        // Re-validate exclusions here even though the renderer already did.
        const excluded = patch.cleanup?.excludedPaths;
        if (Array.isArray(excluded)) {
          for (const pattern of excluded) {
            const check = validateExclusionPattern(String(pattern));
            if (!check.ok) throw new Error(check.error ?? "Invalid excluded path.");
          }
        }
        const next = await this.deps.settingsStore.update(patch);
        if (typeof patch.demoMode === "boolean") {
          this.rebuildAdapter(next);
          // Demo mode never probes the network; live mode gets the probe back
          // without requiring a restart.
          this.deps.connectivity.setProbe(next.demoMode ? null : httpProbe());
        }
        return next;
      }
      case "net:get":
        return this.deps.connectivity.status();
      case "net:retry": {
        const status = await this.deps.connectivity.check();
        await this.deps.activityStore.record(
          "info",
          status.state === "online" ? "success" : "warning",
          status.state === "online" ? "Connection restored" : "Still offline",
          status.state === "online"
            ? "Network operations can resume."
            : "Local scans and cleanup continue to work.",
        );
        return status;
      }
      case "system:overview":
        return this.wrapError(() => this.adapter.getOverview());
      case "games:scan":
        // Library scans read local files, so they run while offline too.
        return this.wrapError(() =>
          this.handleWithProgress(body.operationId as string | undefined, async (handle) => {
            const scan = await this.adapter.scanGames(handle);
            await this.deps.activityStore.record(
              "scan",
              "success",
              scan.demo ? "Demo library scan finished" : "Game library scan finished",
              `${scan.games.length} game(s) across ${scan.launchers.filter((l) => l.detected).length} launcher(s).`,
            );
            return scan;
          }),
        );
      case "updates:check": {
        const categories = Array.isArray(body.categories)
          ? (body.categories as UpdateCategory[])
          : [];
        return this.wrapError(() =>
          this.handleWithProgress(body.operationId as string | undefined, async (handle) => {
            const online = this.deps.connectivity.isOnline();
            if (!online) {
              this.deps.connectivity.pause("updates:check");
              throw Object.assign(
                new Error(
                  "This check needs a connection. StableFrame is offline, so results would be incomplete.",
                ),
                { code: "offline" },
              );
            }
            try {
              const result = await this.adapter.checkUpdates(categories, handle);
              this.deps.connectivity.reportSuccess();
              this.deps.connectivity.resume("updates:check");
              await this.deps.activityStore.record(
                "scan",
                result.failures.length > 0 ? "warning" : "success",
                result.demo ? "Demo update check finished" : "Update check finished",
                `${result.items.length} update(s) found${result.failures.length > 0 ? `, ${result.failures.length} source(s) failed` : ""}.`,
              );
              return result;
            } catch (error) {
              if (error instanceof Error && error.message) {
                this.deps.connectivity.reportFailure(error.message);
              }
              throw error;
            }
          }),
        );
      }
      case "updates:download":
        return this.wrapError(() =>
          this.handleWithProgress(body.operationId as string | undefined, async (handle) => {
            const updateId = String(body.updateId ?? "");
            const item = await this.adapter.downloadUpdate(updateId, handle);
            await this.deps.activityStore.record(
              "download",
              "success",
              `Downloaded ${item.name}`,
              `${item.availableVersion} from ${item.source.label}.`,
            );
            return item;
          }),
        );
      case "updates:install":
        return this.wrapError(() =>
          this.handleWithProgress(body.operationId as string | undefined, async (handle) => {
            const updateId = String(body.updateId ?? "");
            const consent = body.consent as InstallConsent;
            const item = await this.adapter.installUpdate(updateId, consent, handle);
            await this.deps.activityStore.record(
              "install",
              "success",
              `Installed ${item.name}`,
              `Version ${item.installedVersion ?? item.availableVersion} confirmed by ${item.source.label}.`,
            );
            return item;
          }),
        );
      case "ops:cancel": {
        const operationId = String(body.operationId ?? "");
        const controller = this.operations.get(operationId);
        controller?.abort();
        return { cancelled: Boolean(controller) };
      }
      case "cleanup:categories":
        return this.adapter.getCleanupCategories();
      case "cleanup:scan":
        return this.wrapError(() =>
          this.handleWithProgress(body.operationId as string | undefined, async (handle) => {
            const categoryIds = Array.isArray(body.categoryIds)
              ? (body.categoryIds as string[])
              : [];
            const excludedPaths = Array.isArray(body.excludedPaths)
              ? (body.excludedPaths as string[])
              : [];
            const result = await this.adapter.scanCleanup(categoryIds, excludedPaths, handle);
            this.lastCleanupScan = result;
            await this.deps.activityStore.record(
              "scan",
              "success",
              result.demo ? "Demo cleanup scan finished" : "Cleanup scan finished",
              `${result.findings.length} candidate(s), ${Math.round(result.totalBytes / (1024 * 1024))} MB estimated.`,
            );
            return result;
          }),
        );
      case "cleanup:apply":
        return this.wrapError(() =>
          this.handleWithProgress(body.operationId as string | undefined, async (handle) => {
            const request = body.request as CleanupApplyRequest;
            const result = await this.adapter.applyCleanup(request, handle);
            await this.deps.activityStore.record(
              "cleanup",
              result.failures.length > 0 ? "warning" : "success",
              result.demo ? "Demo cleanup finished" : "Cleanup finished",
              `${result.removedCount} item(s) removed, ${result.failures.length} failed${result.cancelled ? ", cancelled early" : ""}.`,
            );
            if (result.restoreSupported) {
              await this.deps.activityStore.record(
                "undo",
                "info",
                "Restore available",
                `Batch ${result.batchId} can be restored from the Activity screen.`,
              );
            }
            return result;
          }),
        );
      case "cleanup:restore":
        return this.wrapError(async () => {
          const batchId = String(body.batchId ?? "");
          const result = await this.adapter.restoreCleanup(batchId);
          await this.deps.activityStore.record(
            "undo",
            result.failedCount > 0 ? "warning" : "success",
            "Restore finished",
            `${result.restoredCount} item(s) restored, ${result.failedCount} failed.`,
          );
          return result;
        });
      case "activity:list":
        return this.deps.activityStore.list();
      case "activity:clear":
        await this.deps.activityStore.clear();
        return { cleared: true };
      default:
        throw new Error(`Channel not handled: ${channel}`);
    }
  }
}

function detectPlatform(): "windows" | "macos" | "linux" | "unknown" {
  switch (process.platform) {
    case "win32":
      return "windows";
    case "darwin":
      return "macos";
    case "linux":
      return "linux";
    default:
      return "unknown";
  }
}

/** Wire the service to ipcMain with a defensive channel check. */
export function registerIpc(service: StableFrameService): void {
  for (const channel of ALLOWED_CHANNELS) {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, payload: unknown) => {
      // Only the app's own frames may call these channels.
      if (event.senderFrame?.url.startsWith("file://") !== true &&
          !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(event.senderFrame?.url ?? "")) {
        throw new Error("Untrusted frame rejected.");
      }
      return service.dispatch(channel, payload);
    });
  }
}
