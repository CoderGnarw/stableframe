// Demo engine: a fully in-memory implementation of StableFrame's operations.
// It is used by the Electron demo adapter and by the browser preview bridge.
// All results come from the labeled demo dataset, never from the real system,
// and every public result carries demo: true so the UI can label it.

import type {
  AdapterCapabilities,
  CleanupApplyRequest,
  CleanupApplyResult,
  CleanupCategory,
  CleanupRestoreResult,
  CleanupScanResult,
  GameLibraryScan,
  InstallConsent,
  PlatformKind,
  ProgressHandle,
  SystemOverview,
  UpdateCategory,
  UpdateCheckResult,
  UpdateItem,
} from "../types";
import { buildDemoData, type DemoDataset } from "./data";
import { CLEANUP_CATEGORIES, categoriesForPlatform } from "../cleanup/categories";
import { buildCleanupPlan, resetFindingIds, type RawCandidate } from "../cleanup/plan";
import { validateInstallConsent } from "../updates/consent";
import { requiredPrivilege } from "../updates/compat";

export class DemoError extends Error {
  readonly code: "offline" | "blocked" | "consent" | "not-found" | "conflict";

  constructor(
    code: DemoError["code"],
    message: string,
  ) {
    super(message);
    this.name = "DemoError";
    this.code = code;
  }
}

function abortError(): Error {
  const error = new Error("Operation cancelled.");
  error.name = "AbortError";
  return error;
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function progress(
  handle: ProgressHandle | undefined,
  percent: number,
  phase: string,
  message?: string,
): void {
  handle?.onProgress?.(percent, phase, message);
}

const CATEGORY_ORDER: UpdateCategory[] = ["game", "app", "os", "driver"];

export interface DemoEngineOptions {
  platform: PlatformKind;
  /** Injected so the bridge can simulate connectivity loss. */
  isOnline?: () => boolean;
  now?: () => Date;
}

export class DemoEngine {
  readonly platform: PlatformKind;
  private readonly isOnline: () => boolean;
  private readonly now: () => Date;
  private readonly dataset: DemoDataset;
  private readonly updates = new Map<string, UpdateItem>();
  private removedCandidatePaths = new Set<string>();
  private activeBatches = new Map<
    string,
    { paths: { path: string; sizeBytes: number; categoryId: string }[]; restorable: boolean }
  >();
  private lastOverview: SystemOverview;
  private lastScanAt: string | null = null;
  private scanCounter = 0;
  private batchCounter = 0;
  private currentScan: CleanupScanResult | null = null;

  constructor(options: DemoEngineOptions) {
    this.platform = options.platform;
    this.isOnline = options.isOnline ?? (() => true);
    this.now = options.now ?? (() => new Date());
    this.dataset = buildDemoData(options.platform);
    for (const item of this.dataset.updates) {
      this.updates.set(item.id, { ...item });
    }
    this.lastOverview = structuredClone(this.dataset.overview);
  }

  capabilities(): AdapterCapabilities {
    return {
      gameLibraries: "native",
      appUpdates: "native",
      osUpdates: "native",
      driverUpdates: "partial",
      cleanup: "native",
      notes: [
        "Demo mode uses a fixed sample dataset instead of your real system.",
        "Driver installs in demo mode simulate confirmation and progress only.",
        "No files are read, written, or deleted while demo mode is active.",
      ],
    };
  }

  getOverview(): SystemOverview {
    const available = [...this.updates.values()].filter(
      (item) => item.status === "available" || item.status === "downloaded",
    ).length;
    const pending = [...this.activeBatches.values()].filter((batch) => batch.restorable).length;
    return {
      ...structuredClone(this.lastOverview),
      lastScanAt: this.lastScanAt,
      pendingMaintenance: [
        { label: "Updates available in demo data", count: available, severity: "info" },
        { label: "Cleanup batches restorable", count: pending, severity: "info" },
        { label: "Demo mode active", count: 1, severity: "info" },
      ],
      demo: true,
    };
  }

  private requireOnline(): void {
    if (!this.isOnline()) {
      throw new DemoError(
        "offline",
        "This check needs a connection. StableFrame is offline, so results would be incomplete.",
      );
    }
  }

  // --- Games ---------------------------------------------------------------

  async scanGames(handle?: ProgressHandle): Promise<GameLibraryScan> {
    const launchers = this.dataset.launchers.filter((launcher) => launcher.detected);
    for (const [index, launcher] of launchers.entries()) {
      const percent = Math.round(((index + 0.5) / launchers.length) * 100);
      progress(handle, percent, "reading-launchers", `Reading ${launcher.name} library`);
      await wait(260, handle?.signal);
      if (handle?.signal?.aborted) throw abortError();
    }
    progress(handle, 100, "done", "Library scan complete");
    this.lastScanAt = this.now().toISOString();
    return {
      scanId: `demo-scan-${(this.scanCounter += 1)}`,
      finishedAt: this.now().toISOString(),
      launchers: structuredClone(this.dataset.launchers),
      games: structuredClone(this.dataset.games),
      notDetected: this.dataset.launchers.filter((l) => !l.detected).map((l) => l.name),
      demo: true,
      limitations: [
        "Demo mode reports a sample library, not your installed games.",
        "Launchers marked external are never modified by StableFrame.",
      ],
    };
  }

  // --- Updates --------------------------------------------------------------

  async checkUpdates(
    categories: UpdateCategory[],
    handle?: ProgressHandle,
  ): Promise<UpdateCheckResult> {
    this.requireOnline();
    const wanted = CATEGORY_ORDER.filter((category) => categories.includes(category));
    for (const [index, category] of wanted.entries()) {
      progress(
        handle,
        Math.round((index / Math.max(1, wanted.length)) * 100),
        `checking-${category}`,
        `Checking ${labelForCategory(category)}`,
      );
      await wait(320, handle?.signal);
      if (handle?.signal?.aborted) throw abortError();
    }

    const items = wanted.flatMap((category) =>
      [...this.updates.values()].filter((item) => item.category === category),
    );

    progress(handle, 100, "done", "Update check complete");

    return {
      checkedAt: this.now().toISOString(),
      categories: wanted,
      items: structuredClone(items),
      failures: [
        {
          source: "EA app metadata",
          reason: "Source did not respond within the timeout (10 s). Other sources completed.",
        },
      ],
      fromCache: false,
      demo: true,
    };
  }

  private requireUpdate(id: string): UpdateItem {
    const item = this.updates.get(id);
    if (!item) throw new DemoError("not-found", "That update no longer exists.");
    return item;
  }

  async downloadUpdate(updateId: string, handle?: ProgressHandle): Promise<UpdateItem> {
    this.requireOnline();
    const item = this.requireUpdate(updateId);
    if (item.status === "blocked") {
      throw new DemoError("blocked", item.blockedReason ?? "This update cannot be downloaded.");
    }
    if (item.status === "installed") return structuredClone(item);
    if (item.status === "downloaded") return structuredClone(item);

    item.status = "downloading";
    const phases: [number, string, string][] = [
      [5, "connecting", `Contacting ${item.source.label}`],
      [30, "downloading", `Downloading ${item.name}`],
      [70, "downloading", `Downloading ${item.name}`],
      [95, "verifying", "Verifying package signature"],
      [100, "done", "Download verified"],
    ];
    for (const [percent, phase, message] of phases) {
      progress(handle, percent, phase, message);
      await wait(280, handle?.signal);
      if (handle?.signal?.aborted) {
        item.status = "available";
        item.progress = undefined;
        throw abortError();
      }
    }
    item.status = "downloaded";
    item.progress = 100;
    return structuredClone(item);
  }

  async installUpdate(
    updateId: string,
    consent: InstallConsent,
    handle?: ProgressHandle,
  ): Promise<UpdateItem> {
    this.requireOnline();
    const item = this.requireUpdate(updateId);
    if (item.status === "blocked" || !item.verified) {
      throw new DemoError(
        "blocked",
        item.blockedReason ?? "This package cannot be verified, so it will not be installed.",
      );
    }
    const check = validateInstallConsent(consent, item, this.platform, this.now());
    if (!check.ok) {
      throw new DemoError("consent", check.reason ?? "Confirmation is required.");
    }

    const needsElevation = requiredPrivilege(item.category, this.platform) === "admin";
    const signal = handle?.signal;

    if (item.status === "installed") return structuredClone(item);
    if (item.status !== "downloaded") {
      await this.downloadUpdate(updateId, handle);
    }

    item.status = "installing";
    if (needsElevation) {
      progress(handle, 60, "elevation", "Waiting for administrator approval");
      await wait(420, signal);
    }
    progress(handle, 80, "installing", `Installing ${item.name}`);
    await wait(420, signal);

    // The source confirms success before the item is marked installed.
    progress(handle, 95, "verifying", `Confirming with ${item.source.label}`);
    await wait(300, signal);

    item.status = "installed";
    item.installedVersion = item.availableVersion;
    item.progress = undefined;
    return structuredClone(item);
  }

  // --- Cleanup ---------------------------------------------------------------

  getCleanupCategories(): CleanupCategory[] {
    return categoriesForPlatform(this.platform);
  }

  private activeCandidates(): RawCandidate[] {
    return this.dataset.cleanupCandidates.filter(
      (candidate) => !this.removedCandidatePaths.has(candidate.path),
    );
  }

  async scanCleanup(
    categoryIds: string[],
    excludedPaths: string[],
    handle?: ProgressHandle,
  ): Promise<CleanupScanResult> {
    // Cleanup is fully local: it works while offline.
    progress(handle, 10, "walking", "Checking known temporary locations");
    await wait(300, handle?.signal);
    if (handle?.signal?.aborted) throw abortError();

    progress(handle, 55, "classifying", "Classifying candidates");
    await wait(280, handle?.signal);
    if (handle?.signal?.aborted) throw abortError();

    resetFindingIds();
    const plan = buildCleanupPlan({
      platform: this.platform,
      categoryIds,
      excludedPaths,
      candidates: this.activeCandidates(),
    });

    progress(handle, 85, "measuring", "Measuring sizes");
    await wait(200, handle?.signal);
    if (handle?.signal?.aborted) throw abortError();

    const startedAt = this.now().toISOString();
    const result: CleanupScanResult = {
      scanId: `demo-cleanup-${(this.scanCounter += 1)}`,
      startedAt,
      finishedAt: this.now().toISOString(),
      categoryIds: [...categoryIds],
      findings: plan.findings,
      totalBytes: plan.totalBytes,
      selectedBytes: plan.selectedBytes,
      excludedPaths: [...excludedPaths],
      limitations: [
        ...plan.limitations,
        "Demo scan reads a sample dataset, not your real disk.",
      ],
      demo: true,
    };
    this.currentScan = result;
    this.lastScanAt = startedAt;
    progress(handle, 100, "done", "Scan complete");
    return structuredClone(result);
  }

  async applyCleanup(
    request: CleanupApplyRequest,
    handle?: ProgressHandle,
  ): Promise<CleanupApplyResult> {
    const scan = this.currentScan;
    if (!scan || scan.scanId !== request.scanId) {
      throw new DemoError("conflict", "This scan is no longer current. Run the scan again.");
    }
    const byId = new Map(scan.findings.map((finding) => [finding.id, finding]));
    const chosen = request.findingIds.map((id) => {
      const finding = byId.get(id);
      if (!finding) throw new DemoError("not-found", "A selected item is no longer part of this scan.");
      return finding;
    });
    if (chosen.length === 0) {
      throw new DemoError("conflict", "Select at least one item to clean up.");
    }
    const hasPermanent = chosen.some((finding) => finding.permanent);
    if (hasPermanent && !request.acknowledgedPermanent) {
      throw new DemoError("consent", "Permanent deletion requires explicit confirmation.");
    }
    for (const finding of chosen) {
      if (!request.confirmedCategoryIds.includes(finding.categoryId)) {
        throw new DemoError("conflict", "An item from an unconfirmed category was included.");
      }
    }

    const categories = new Set(request.confirmedCategoryIds);
    const steps = [...categories];
    for (const [index, categoryId] of steps.entries()) {
      progress(
        handle,
        Math.round((index / steps.length) * 100),
        "cleaning",
        `Cleaning ${CLEANUP_CATEGORIES.find((c) => c.id === categoryId)?.label ?? categoryId}`,
      );
      await wait(260, handle?.signal);
      if (handle?.signal?.aborted) throw abortError();
    }

    // Simulate one honest partial failure: a browser cache file that is in use.
    const failures: { path: string; reason: string }[] = [];
    const inUse = chosen.find(
      (finding) => finding.categoryId === "browser-cache" && chosen.length > 1,
    );
    const removed = chosen.filter((finding) => finding !== inUse);
    if (inUse) {
      failures.push({
        path: inUse.path,
        reason: "File is in use by a running program. Close the program and rescan.",
      });
    }

    const restorable = removed.filter((finding) => !finding.permanent);
    const permanent = removed.filter((finding) => finding.permanent);
    const batchId = `demo-batch-${(this.batchCounter += 1)}`;

    if (restorable.length > 0) {
      this.activeBatches.set(batchId, {
        paths: restorable.map((finding) => ({
          path: finding.path,
          sizeBytes: finding.sizeBytes,
          categoryId: finding.categoryId,
        })),
        restorable: true,
      });
    }
    for (const finding of removed) {
      this.removedCandidatePaths.add(finding.path);
    }

    const removedBytes = removed.reduce((sum, finding) => sum + finding.sizeBytes, 0);
    progress(handle, 100, "done", "Cleanup complete");

    return {
      batchId,
      removedCount: removed.length,
      removedBytes,
      quarantinedCount: restorable.length,
      restoreSupported: restorable.length > 0,
      restoreHint:
        permanent.length > 0 && restorable.length === 0
          ? "These items were removed permanently and cannot be restored."
          : "Restorable items are held in quarantine for this session.",
      failures,
      finishedAt: this.now().toISOString(),
      demo: true,
    };
  }

  async restoreCleanup(batchId: string): Promise<CleanupRestoreResult> {
    const batch = this.activeBatches.get(batchId);
    if (!batch || !batch.restorable) {
      return { restoredCount: 0, failedCount: 0 };
    }
    for (const entry of batch.paths) {
      this.removedCandidatePaths.delete(entry.path);
    }
    this.activeBatches.delete(batchId);
    return { restoredCount: batch.paths.length, failedCount: 0 };
  }
}

function labelForCategory(category: UpdateCategory): string {
  switch (category) {
    case "game":
      return "games";
    case "app":
      return "apps";
    case "os":
      return "operating system";
    case "driver":
      return "drivers";
    default:
      return category;
  }
}
