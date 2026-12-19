// Central renderer store.
// Holds application state for every view and exposes actions that call the
// API bridge. Progress flows through per-operation callbacks, and network
// failures update the offline indicator automatically.

import { create } from "zustand";
import type {
  ActivityEntry,
  AppInfo,
  ApiEvent,
  CleanupApplyResult,
  CleanupApplyRequest,
  CleanupCategory,
  CleanupFinding,
  CleanupScanResult,
  GameLibraryScan,
  InstallConsent,
  NetStatus,
  Settings,
  UpdateCategory,
  UpdateItem,
} from "../../shared/types";
import { getApi } from "../api/bridge";
import { cleanErrorMessage } from "../../shared/format";
import { OFFLINE_ERROR_MESSAGE } from "../../shared/net/connectivity";

export type ViewId = "hub" | "system" | "updates" | "cleanup" | "activity" | "settings";

export interface OpState {
  running: boolean;
  percent: number;
  phase: string;
  message?: string;
  error?: string;
}

export interface Toast {
  id: number;
  kind: "success" | "error" | "info" | "warning";
  title: string;
  detail?: string;
}

const idle: OpState = { running: false, percent: 0, phase: "idle" };

interface StoreState {
  ready: boolean;
  view: ViewId;
  info: AppInfo | null;
  settings: Settings | null;
  onboardingComplete: boolean;
  net: NetStatus;
  toasts: Toast[];

  games: GameLibraryScan | null;
  gamesScan: OpState;

  updates: UpdateItem[];
  updateCheckedAt: string | null;
  updateFailures: { source: string; reason: string }[];
  updateCheck: OpState;
  itemOps: Record<string, OpState>;

  cleanupCategories: CleanupCategory[];
  cleanupSelection: string[];
  cleanupScan: CleanupScanResult | null;
  cleanupScanOp: OpState;
  cleanupApplyOp: OpState;
  lastBatch: CleanupApplyResult | null;
  restorableBatches: string[];

  activity: ActivityEntry[];

  init: () => Promise<void>;
  setView: (view: ViewId) => void;
  pushToast: (toast: Omit<Toast, "id">) => void;
  dismissToast: (id: number) => void;
  completeOnboarding: () => Promise<void>;
  saveSettings: (patch: Partial<Settings>) => Promise<void>;
  retryNetwork: () => Promise<void>;

  scanGames: () => Promise<void>;
  checkUpdates: (categories?: UpdateCategory[]) => Promise<void>;
  downloadUpdate: (id: string) => Promise<void>;
  installUpdate: (id: string, consent: InstallConsent) => Promise<void>;

  loadCleanupCategories: () => Promise<void>;
  setCleanupSelection: (ids: string[]) => void;
  runCleanupScan: () => Promise<void>;
  toggleFinding: (id: string) => void;
  setFindingsSelected: (ids: string[], selected: boolean) => void;
  applyCleanup: (acknowledgedPermanent: boolean) => Promise<void>;
  restoreLastBatch: () => Promise<void>;

  loadActivity: () => Promise<void>;
  clearActivity: () => Promise<void>;
}

function errorInfo(error: unknown): { code?: string; message: string } {
  const raw =
    error && typeof error === "object" && "message" in error
      ? String((error as { message?: unknown }).message ?? "Unknown error.")
      : String(error);
  const message = cleanErrorMessage(raw);
  // Electron drops custom properties like `code` when an error crosses IPC,
  // so recover the offline marker from the message itself.
  const code =
    error && typeof error === "object" && "code" in error
      ? (error as { code?: unknown }).code
      : undefined;
  return {
    code: typeof code === "string" ? code : message.includes(OFFLINE_ERROR_MESSAGE) ? "offline" : undefined,
    message,
  };
}

export const useStore = create<StoreState>((set, get) => ({
  ready: false,
  view: "hub",
  info: null,
  settings: null,
  onboardingComplete: true,
  net: { state: "online", lastCheckedAt: null, paused: [] },
  toasts: [],

  games: null,
  gamesScan: idle,

  updates: [],
  updateCheckedAt: null,
  updateFailures: [],
  updateCheck: idle,
  itemOps: {},

  cleanupCategories: [],
  cleanupSelection: [],
  cleanupScan: null,
  cleanupScanOp: idle,
  cleanupApplyOp: idle,
  lastBatch: null,
  restorableBatches: [],

  activity: [],

  async init() {
    const api = getApi();
    api.subscribe((event: ApiEvent) => {
      if (event.type === "net:changed") set({ net: event.status });
      if (event.type === "activity:added") {
        set((state) => ({ activity: [event.entry, ...state.activity].slice(0, 500) }));
      }
    });

    try {
      const [info, settings, onboarding, net, activity, categories] = await Promise.all([
        api.getInfo(),
        api.getSettings(),
        api.getOnboarding(),
        api.getNetStatus(),
        api.listActivity(),
        api.getCleanupCategories(),
      ]);
      set({
        ready: true,
        info,
        settings,
        onboardingComplete: onboarding.complete,
        net,
        activity,
        cleanupCategories: categories,
        cleanupSelection: settings.cleanup.selectedCategoryIds,
      });
    } catch (error) {
      set({ ready: true });
      const { message } = errorInfo(error);
      get().pushToast({ kind: "error", title: "StableFrame could not start", detail: message });
    }
  },

  setView(view) {
    set({ view });
    if (view === "activity") void get().loadActivity();
    if (view === "cleanup" && get().cleanupCategories.length === 0) {
      void get().loadCleanupCategories();
    }
  },

  pushToast(toast) {
    const id = Date.now() + Math.random();
    set((state) => ({ toasts: [...state.toasts, { ...toast, id }] }));
    const timeout = toast.kind === "error" ? 8000 : 5000;
    setTimeout(() => get().dismissToast(id), timeout);
  },

  dismissToast(id) {
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
  },

  async completeOnboarding() {
    await getApi().completeOnboarding();
    set({ onboardingComplete: true });
  },

  async saveSettings(patch) {
    try {
      const settings = await getApi().updateSettings(patch);
      set({ settings });
      if (typeof patch.demoMode === "boolean") {
        get().pushToast({
          kind: "info",
          title: patch.demoMode ? "Demo mode enabled" : "Live mode enabled",
          detail: patch.demoMode
            ? "StableFrame shows sample data and makes no system changes."
            : "StableFrame will read real system information on this device.",
        });
        // Capabilities and the demo flag live in app info; refresh them so
        // badges and notes switch immediately instead of after a restart.
        try {
          const info = await getApi().getInfo();
          set({ info });
        } catch {
          // Non fatal: the previous info stays visible.
        }
      }
    } catch (error) {
      const { message } = errorInfo(error);
      get().pushToast({ kind: "error", title: "Settings were not saved", detail: message });
      throw error;
    }
  },

  async retryNetwork() {
    try {
      const net = await getApi().retryNetwork();
      set({ net });
    } catch (error) {
      const { message } = errorInfo(error);
      get().pushToast({ kind: "warning", title: "Connection check failed", detail: message });
    }
  },

  async scanGames() {
    set({ gamesScan: { running: true, percent: 0, phase: "starting" } });
    try {
      const games = await getApi().scanGames({
        onProgress: (percent, phase, message) =>
          set({ gamesScan: { running: true, percent, phase, message } }),
      });
      set({ games, gamesScan: { running: false, percent: 100, phase: "done" } });
      get().pushToast({
        kind: "success",
        title: games.demo ? "Demo library scan finished" : "Library scan finished",
        detail: `${games.games.length} game(s) found.`,
      });
    } catch (error) {
      const { message } = errorInfo(error);
      set({ gamesScan: { running: false, percent: 0, phase: "error", error: message } });
      get().pushToast({ kind: "error", title: "Library scan failed", detail: message });
    }
  },

  async checkUpdates(categories) {
    set({ updateCheck: { running: true, percent: 0, phase: "starting" } });
    try {
      const wanted: UpdateCategory[] = categories ?? ["game", "app", "os", "driver"];
      const result = await getApi().checkUpdates(wanted, {
        onProgress: (percent, phase, message) =>
          set({ updateCheck: { running: true, percent, phase, message } }),
      });
      set((state) => {
        // Keep local statuses (downloading, installed) for items already acted on.
        const merged = result.items.map((item) => {
          const existing = state.updates.find((old) => old.id === item.id);
          if (
            existing &&
            (existing.status === "downloading" ||
              existing.status === "installing" ||
              existing.status === "installed" ||
              existing.status === "downloaded")
          ) {
            return { ...item, status: existing.status, installedVersion: existing.installedVersion };
          }
          return item;
        });
        const kept = state.updates.filter(
          (old) => !result.items.some((item) => item.id === old.id),
        );
        return {
          updates: [...merged, ...kept],
          updateCheckedAt: result.checkedAt,
          updateFailures: result.failures,
          updateCheck: { running: false, percent: 100, phase: "done" },
        };
      });
      const count = result.items.filter((item) => item.status === "available").length;
      get().pushToast({
        kind: "success",
        title: result.demo ? "Demo update check finished" : "Update check finished",
        detail: `${count} update(s) available${result.failures.length > 0 ? `, ${result.failures.length} source(s) failed` : ""}.`,
      });
      if (result.failures.length > 0) {
        get().pushToast({
          kind: "warning",
          title: "Some sources did not respond",
          detail: result.failures[0]?.reason ?? "",
        });
      }
    } catch (error) {
      const { code, message } = errorInfo(error);
      set({ updateCheck: { running: false, percent: 0, phase: "error", error: message } });
      if (code === "offline") {
        set({ net: { ...get().net, state: "offline", reason: message } });
        get().pushToast({ kind: "warning", title: "Offline: update check paused", detail: message });
      } else {
        get().pushToast({ kind: "error", title: "Update check failed", detail: message });
      }
    }
  },

  async downloadUpdate(id) {
    set((state) => ({
      itemOps: { ...state.itemOps, [id]: { running: true, percent: 0, phase: "starting" } },
    }));
    try {
      const item = await getApi().downloadUpdate(id, {
        onProgress: (percent, phase, message) =>
          set((state) => ({
            itemOps: { ...state.itemOps, [id]: { running: true, percent, phase, message } },
          })),
      });
      set((state) => ({
        updates: state.updates.map((old) => (old.id === id ? item : old)),
        itemOps: { ...state.itemOps, [id]: { running: false, percent: 100, phase: "done" } },
      }));
      get().pushToast({ kind: "success", title: `Downloaded ${item.name}` });
    } catch (error) {
      const { code, message } = errorInfo(error);
      set((state) => ({
        itemOps: { ...state.itemOps, [id]: { running: false, percent: 0, phase: "error", error: message } },
        updates: state.updates.map((old) =>
          old.id === id && old.status === "downloading" ? { ...old, status: "available" } : old,
        ),
      }));
      if (code === "offline") {
        set({ net: { ...get().net, state: "offline", reason: message } });
        get().pushToast({ kind: "warning", title: "Offline: download paused", detail: message });
      } else {
        get().pushToast({ kind: "error", title: "Download failed", detail: message });
      }
    }
  },

  async installUpdate(id, consent) {
    set((state) => ({
      itemOps: { ...state.itemOps, [id]: { running: true, percent: 0, phase: "starting" } },
    }));
    try {
      const item = await getApi().installUpdate(id, consent, {
        onProgress: (percent, phase, message) =>
          set((state) => ({
            itemOps: { ...state.itemOps, [id]: { running: true, percent, phase, message } },
          })),
      });
      set((state) => ({
        updates: state.updates.map((old) => (old.id === id ? item : old)),
        itemOps: { ...state.itemOps, [id]: { running: false, percent: 100, phase: "done" } },
      }));
      get().pushToast({
        kind: "success",
        title: `Installed ${item.name}`,
        detail: `Version ${item.installedVersion ?? item.availableVersion} confirmed by ${item.source.label}.`,
      });
    } catch (error) {
      const { code, message } = errorInfo(error);
      set((state) => ({
        itemOps: { ...state.itemOps, [id]: { running: false, percent: 0, phase: "error", error: message } },
        updates: state.updates.map((old) =>
          old.id === id && old.status === "installing"
            ? { ...old, status: "failed" as const, error: message }
            : old,
        ),
      }));
      if (code === "offline") {
        set({ net: { ...get().net, state: "offline", reason: message } });
        get().pushToast({ kind: "warning", title: "Offline: install paused", detail: message });
      } else {
        get().pushToast({ kind: "error", title: "Install failed", detail: message });
      }
    }
  },

  async loadCleanupCategories() {
    const categories = await getApi().getCleanupCategories();
    const selection =
      get().settings?.cleanup.selectedCategoryIds.length
        ? get().settings?.cleanup.selectedCategoryIds ?? []
        : categories.filter((category) => category.defaultSelected).map((category) => category.id);
    set({ cleanupCategories: categories, cleanupSelection: selection });
  },

  setCleanupSelection(ids) {
    set({ cleanupSelection: ids });
  },

  async runCleanupScan() {
    const { cleanupSelection, settings } = get();
    if (cleanupSelection.length === 0) {
      get().pushToast({
        kind: "warning",
        title: "No cleanup categories selected",
        detail: "Choose at least one category to scan.",
      });
      return;
    }
    set({ cleanupScanOp: { running: true, percent: 0, phase: "starting" }, lastBatch: null });
    try {
      const scan = await getApi().scanCleanup(cleanupSelection, settings?.cleanup.excludedPaths ?? [], {
        onProgress: (percent, phase, message) =>
          set({ cleanupScanOp: { running: true, percent, phase, message } }),
      });
      set({ cleanupScan: scan, cleanupScanOp: { running: false, percent: 100, phase: "done" } });
    } catch (error) {
      const { message } = errorInfo(error);
      set({ cleanupScanOp: { running: false, percent: 0, phase: "error", error: message } });
      get().pushToast({ kind: "error", title: "Cleanup scan failed", detail: message });
    }
  },

  toggleFinding(id) {
    set((state) => {
      if (!state.cleanupScan) return state;
      const findings = state.cleanupScan.findings.map((finding) =>
        finding.id === id ? { ...finding, selected: !finding.selected } : finding,
      );
      return { cleanupScan: { ...state.cleanupScan, findings } };
    });
  },

  setFindingsSelected(ids, selected) {
    const idSet = new Set(ids);
    set((state) => {
      if (!state.cleanupScan) return state;
      const findings = state.cleanupScan.findings.map((finding) =>
        idSet.has(finding.id) ? { ...finding, selected } : finding,
      );
      return { cleanupScan: { ...state.cleanupScan, findings } };
    });
  },

  async applyCleanup(acknowledgedPermanent) {
    const scan = get().cleanupScan;
    if (!scan) return;
    const chosen: CleanupFinding[] = scan.findings.filter((finding) => finding.selected);
    if (chosen.length === 0) {
      get().pushToast({
        kind: "warning",
        title: "Nothing selected",
        detail: "Select at least one item to clean up.",
      });
      return;
    }
    const request: CleanupApplyRequest = {
      scanId: scan.scanId,
      findingIds: chosen.map((finding) => finding.id),
      confirmedCategoryIds: [...new Set(chosen.map((finding) => finding.categoryId))],
      acknowledgedPermanent,
    };
    set({ cleanupApplyOp: { running: true, percent: 0, phase: "starting" } });
    try {
      const result = await getApi().applyCleanup(request, {
        onProgress: (percent, phase, message) =>
          set({ cleanupApplyOp: { running: true, percent, phase, message } }),
      });
      set((state) => ({
        cleanupApplyOp: { running: false, percent: 100, phase: "done" },
        lastBatch: result,
        restorableBatches: result.restoreSupported
          ? [...state.restorableBatches, result.batchId]
          : state.restorableBatches,
        cleanupScan: state.cleanupScan
          ? {
              ...state.cleanupScan,
              findings: state.cleanupScan.findings.filter(
                (finding) => !chosen.some((picked) => picked.id === finding.id),
              ),
            }
          : null,
      }));
      get().pushToast({
        kind: result.failures.length > 0 ? "warning" : "success",
        title: "Cleanup finished",
        detail: `${result.removedCount} item(s) removed, ${result.failures.length} failed.${result.cancelled ? " Stopped early." : ""}`,
      });
    } catch (error) {
      const { code, message } = errorInfo(error);
      set({ cleanupApplyOp: { running: false, percent: 0, phase: "error", error: message } });
      if (code === "consent") {
        get().pushToast({ kind: "warning", title: "Confirmation required", detail: message });
      } else {
        get().pushToast({ kind: "error", title: "Cleanup failed", detail: message });
      }
    }
  },

  async restoreLastBatch() {
    const batchId = get().lastBatch?.batchId;
    if (!batchId) return;
    try {
      const result = await getApi().restoreCleanup(batchId);
      set((state) => ({
        restorableBatches: state.restorableBatches.filter((id) => id !== batchId),
        lastBatch: state.lastBatch ? { ...state.lastBatch, restoreSupported: false } : null,
      }));
      get().pushToast({
        kind: result.failedCount > 0 ? "warning" : "success",
        title: "Restore finished",
        detail: `${result.restoredCount} item(s) restored, ${result.failedCount} failed.`,
      });
    } catch (error) {
      const { message } = errorInfo(error);
      get().pushToast({ kind: "error", title: "Restore failed", detail: message });
    }
  },

  async loadActivity() {
    try {
      const activity = await getApi().listActivity();
      set({ activity });
    } catch {
      /* keep existing entries */
    }
  },

  async clearActivity() {
    await getApi().clearActivity();
    set({ activity: [] });
    get().pushToast({ kind: "info", title: "Activity log cleared" });
  },
}));
