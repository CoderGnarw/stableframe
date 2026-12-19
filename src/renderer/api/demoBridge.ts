// In-browser demo bridge.
// Used when StableFrame runs outside Electron (browser preview). Everything
// runs against the labeled demo dataset in memory: no system access, no
// network requests, and results are marked demo. Connectivity can be
// simulated from Settings to evaluate offline behavior.

import { OFFLINE_ERROR_MESSAGE } from "../../shared/net/connectivity";
import type {
  ActivityEntry,
  ApiEvent,
  CleanupApplyRequest,
  InstallConsent,
  NetStatus,
  ProgressHandle,
  Settings,
  StableFrameApi,
  UpdateCategory,
} from "../../shared/types";
import { DemoEngine, DemoError } from "../../shared/demo/engine";
import { mergeSettings, SETTINGS_VERSION } from "../../shared/settings";
import { validateExclusionPattern } from "../../shared/cleanup/exclusions";

const SETTINGS_KEY = "stableframe.settings.v1";
const ACTIVITY_KEY = "stableframe.activity.v1";
const OVERRIDE_KEY = "stableframe.netOverride";

type PlatformKind = "windows" | "macos" | "linux" | "unknown";

function detectPlatform(): PlatformKind {
  const source = navigator.userAgent.toLowerCase();
  if (source.includes("win")) return "windows";
  if (source.includes("mac")) return "macos";
  if (source.includes("linux")) return "linux";
  return "unknown";
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage may be unavailable; settings stay in memory */
  }
}

function apiError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

export function createDemoBridge(): StableFrameApi {
  const platform = detectPlatform();
  const listeners = new Set<(event: ApiEvent) => void>();
  const emit = (event: ApiEvent) => listeners.forEach((listener) => listener(event));

  let settings: Settings = mergeSettings(
    loadJson<Partial<Settings> | null>(SETTINGS_KEY, null),
  );
  if (settings.version !== SETTINGS_VERSION) {
    settings = mergeSettings({ ...settings, version: SETTINGS_VERSION });
  }

  let netOverride = localStorage.getItem(OVERRIDE_KEY);
  let navigatorOnline = navigator.onLine;
  window.addEventListener("online", () => {
    navigatorOnline = true;
    emit({ type: "net:changed", status: netStatus() });
  });
  window.addEventListener("offline", () => {
    navigatorOnline = false;
    emit({ type: "net:changed", status: netStatus() });
  });

  let netStatusState: NetStatus["state"] = "online";
  let lastCheckedAt: string | null = null;
  let paused: string[] = [];

  const isOnline = (): boolean => {
    if (netOverride === "offline") return false;
    return navigatorOnline;
  };

  function syncNet(): NetStatus {
    const next: NetStatus["state"] = isOnline() ? "online" : "offline";
    if (next !== netStatusState) {
      if (next === "offline") {
        paused = ["updates:check", "updates:download"];
        addActivity(
          "offline",
          "warning",
          "Offline mode engaged",
          "Update checks and downloads paused. Local scans still work.",
        );
      } else {
        paused = [];
        addActivity("offline", "success", "Connection restored", "Network operations can resume.");
      }
      netStatusState = next;
      lastCheckedAt = new Date().toISOString();
    }
    return { state: netStatusState, lastCheckedAt, paused: [...paused] };
  }

  function netStatus(): NetStatus {
    return { state: netStatusState, lastCheckedAt, paused: [...paused] };
  }

  // --- Activity -------------------------------------------------------------
  let activity: ActivityEntry[] = loadJson<ActivityEntry[]>(ACTIVITY_KEY, []);
  let activitySeq = activity.length;

  function addActivity(
    kind: ActivityEntry["kind"],
    level: ActivityEntry["level"],
    title: string,
    detail?: string,
  ): ActivityEntry {
    activitySeq += 1;
    const entry: ActivityEntry = {
      id: `act-${activitySeq}`,
      at: new Date().toISOString(),
      kind,
      level,
      title,
      detail,
    };
    activity = [...activity, entry].slice(-500);
    saveJson(ACTIVITY_KEY, activity);
    emit({ type: "activity:added", entry });
    return entry;
  }

  addActivityOnce();

  function addActivityOnce(): void {
    if (activity.length === 0) {
      addActivity(
        "info",
        "info",
        "Demo mode active",
        "StableFrame shows sample data and makes no system changes in this mode.",
      );
    }
  }

  // --- Engine ---------------------------------------------------------------
  const engine = new DemoEngine({ platform, isOnline });

  function requireOnline(): void {
    if (!isOnline()) {
      throw apiError(
        "offline",
        OFFLINE_ERROR_MESSAGE,
      );
    }
  }

  const handleFor = (handle?: ProgressHandle) => handle;

  const updateSettings = async (patch: Partial<Settings>): Promise<Settings> => {
    if (patch.cleanup?.excludedPaths) {
      for (const pattern of patch.cleanup.excludedPaths) {
        const check = validateExclusionPattern(String(pattern));
        if (!check.ok) throw new Error(check.error ?? "Invalid excluded path.");
      }
    }
    settings = mergeSettings({ ...settings, ...patch });
    saveJson(SETTINGS_KEY, settings);
    return settings;
  };

  const api: StableFrameApi & NetOverrideApi = {
    async getInfo() {
      return {
        appVersion: "0.1.0",
        platform,
        platformLabel:
          platform === "windows" ? "Windows" : platform === "macos" ? "macOS" : platform === "linux" ? "Linux" : "Unknown",
        demo: true,
        capabilities: engine.capabilities(),
      };
    },
    async getOnboarding() {
      return { complete: settings.onboardingComplete };
    },
    async completeOnboarding() {
      await updateSettings({ onboardingComplete: true });
      addActivity("info", "info", "Onboarding completed", "StableFrame is ready to scan.");
    },
    async getSettings() {
      return settings;
    },
    updateSettings,
    async getNetStatus() {
      return syncNet();
    },
    async retryNetwork() {
      if (netOverride === "offline") {
        lastCheckedAt = new Date().toISOString();
        addActivity("offline", "warning", "Still offline", "The simulated offline setting is on.");
        return netStatus();
      }
      lastCheckedAt = new Date().toISOString();
      netStatusState = navigatorOnline ? "online" : "offline";
      return netStatus();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async getSystemOverview() {
      return engine.getOverview();
    },

    async scanGames(handle) {
      return engine.scanGames(handleFor(handle));
    },
    async rescanGames(handle) {
      return engine.scanGames(handleFor(handle));
    },

    async checkUpdates(categories: UpdateCategory[], handle) {
      requireOnline();
      try {
        const result = await engine.checkUpdates(categories, handleFor(handle));
        addActivity(
          "scan",
          result.failures.length > 0 ? "warning" : "success",
          "Demo update check finished",
          `${result.items.length} update(s) found, ${result.failures.length} source(s) failed.`,
        );
        return result;
      } catch (error) {
        if (error instanceof DemoError && error.code === "offline") {
          throw apiError("offline", error.message);
        }
        throw error;
      }
    },
    async downloadUpdate(updateId, handle) {
      requireOnline();
      try {
        const item = await engine.downloadUpdate(updateId, handleFor(handle));
        addActivity("download", "success", `Downloaded ${item.name}`, `From ${item.source.label}.`);
        return item;
      } catch (error) {
        if (error instanceof DemoError) {
          if (error.code === "offline") {
            addActivity("error", "error", "Download paused", "The connection dropped mid download.");
          }
          throw apiError(error.code, error.message);
        }
        throw error;
      }
    },
    async installUpdate(updateId: string, consent: InstallConsent, handle) {
      requireOnline();
      try {
        const item = await engine.installUpdate(updateId, consent, handleFor(handle));
        addActivity(
          "install",
          "success",
          `Installed ${item.name}`,
          `Version ${item.installedVersion ?? item.availableVersion} confirmed by ${item.source.label}.`,
        );
        return item;
      } catch (error) {
        if (error instanceof DemoError) throw apiError(error.code, error.message);
        throw error;
      }
    },
    async cancelOperation() {
      /* demo operations cancel through AbortSignal on their handles */
    },
    async openExternal(url) {
      if (!/^(https|steam):/i.test(url)) return { opened: false };
      // The browser preview has no system handler; callers show a notice.
      return { opened: false };
    },

    async getCleanupCategories() {
      return engine.getCleanupCategories();
    },
    async scanCleanup(categoryIds, excludedPaths, handle) {
      // Cleanup scans run locally, so offline mode does not block them.
      try {
        const result = await engine.scanCleanup(categoryIds, excludedPaths, handleFor(handle));
        addActivity(
          "scan",
          "success",
          "Demo cleanup scan finished",
          `${result.findings.length} candidate(s), ${(result.totalBytes / (1024 * 1024)).toFixed(1)} MB estimated.`,
        );
        return result;
      } catch (error) {
        if (error instanceof DemoError) throw apiError(error.code, error.message);
        throw error;
      }
    },
    async applyCleanup(request: CleanupApplyRequest, handle) {
      try {
        const result = await engine.applyCleanup(request, handleFor(handle));
        addActivity(
          "cleanup",
          result.failures.length > 0 ? "warning" : "success",
          "Demo cleanup finished",
          `${result.removedCount} item(s) removed, ${result.failures.length} failed.`,
        );
        if (result.restoreSupported) {
          addActivity("undo", "info", "Restore available", `Batch ${result.batchId} can be restored.`);
        }
        return result;
      } catch (error) {
        if (error instanceof DemoError) throw apiError(error.code, error.message);
        throw error;
      }
    },
    async restoreCleanup(batchId) {
      const result = await engine.restoreCleanup(batchId);
      addActivity(
        "undo",
        result.failedCount > 0 ? "warning" : "success",
        "Restore finished",
        `${result.restoredCount} item(s) restored, ${result.failedCount} failed.`,
      );
      return result;
    },

    async listActivity() {
      return [...activity].reverse();
    },
    async clearActivity() {
      activity = [];
      saveJson(ACTIVITY_KEY, activity);
    },

    // Extra controls used by the Settings demo section (browser only).
    ...netOverrideControls(),
  };
  return api;

  function netOverrideControls(): NetOverrideApi {
    return {
      setNetOverride(value: "online" | "offline" | null) {
        if (value === null) localStorage.removeItem(OVERRIDE_KEY);
        else localStorage.setItem(OVERRIDE_KEY, value);
        netOverride = value;
        syncNet();
        emit({ type: "net:changed", status: netStatus() });
      },
      getNetOverride() {
        return (netOverride as "online" | "offline" | null) ?? null;
      },
    };
  }
}

export interface NetOverrideApi {
  setNetOverride(value: "online" | "offline" | null): void;
  getNetOverride(): "online" | "offline" | null;
}

export function hasNetOverride(api: unknown): api is NetOverrideApi {
  return typeof (api as NetOverrideApi)?.setNetOverride === "function";
}
