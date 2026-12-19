// IPC implementation of StableFrameApi.
// Maps the shared API onto the preload bridge: one invoke per call, and
// progress callbacks fed by operation events keyed by operation id.

import type {
  ApiEvent,
  CleanupApplyRequest,
  InstallConsent,
  ProgressHandle,
  StableFrameApi,
  UpdateCategory,
} from "../../shared/types";

interface PreloadBridge {
  invoke(channel: string, payload?: unknown): Promise<unknown>;
  subscribe(listener: (event: ApiEvent) => void): () => void;
}

export function createIpcBridge(bridge: PreloadBridge): StableFrameApi {
  let operationSeq = 0;

  const withOperation = async <T>(
    channel: string,
    payload: Record<string, unknown>,
    handle?: ProgressHandle,
  ): Promise<T> => {
    const operationId = `op-${Date.now().toString(36)}-${(operationSeq += 1)}`;
    const off = handle?.onProgress
      ? bridge.subscribe((event) => {
          if (event.type === "operation:progress" && event.operationId === operationId) {
            handle.onProgress?.(event.percent, event.phase, event.message);
          }
        })
      : null;

    const onAbort = () => {
      void bridge.invoke("ops:cancel", { operationId });
    };
    handle?.signal?.addEventListener("abort", onAbort, { once: true });

    try {
      return (await bridge.invoke(channel, { ...payload, operationId })) as T;
    } finally {
      off?.();
      handle?.signal?.removeEventListener("abort", onAbort);
    }
  };

  return {
    getInfo: () => bridge.invoke("app:getInfo") as ReturnType<StableFrameApi["getInfo"]>,
    getOnboarding: () =>
      bridge.invoke("app:getOnboarding") as ReturnType<StableFrameApi["getOnboarding"]>,
    completeOnboarding: () =>
      bridge.invoke("app:completeOnboarding") as ReturnType<StableFrameApi["completeOnboarding"]>,

    getSettings: () => bridge.invoke("settings:get") as ReturnType<StableFrameApi["getSettings"]>,
    updateSettings: (patch) =>
      bridge.invoke("settings:set", { patch }) as ReturnType<StableFrameApi["updateSettings"]>,

    getNetStatus: () => bridge.invoke("net:get") as ReturnType<StableFrameApi["getNetStatus"]>,
    retryNetwork: () => bridge.invoke("net:retry") as ReturnType<StableFrameApi["retryNetwork"]>,
    subscribe: (listener) => bridge.subscribe(listener),

    getSystemOverview: () =>
      bridge.invoke("system:overview") as ReturnType<StableFrameApi["getSystemOverview"]>,

    scanGames: (handle) => withOperation("games:scan", {}, handle),
    rescanGames: (handle) => withOperation("games:scan", {}, handle),

    checkUpdates: (categories: UpdateCategory[], handle) =>
      withOperation("updates:check", { categories }, handle),
    downloadUpdate: (updateId, handle) =>
      withOperation("updates:download", { updateId }, handle),
    installUpdate: (updateId: string, consent: InstallConsent, handle?: ProgressHandle) =>
      withOperation("updates:install", { updateId, consent }, handle),
    cancelOperation: async (operationId) => {
      await bridge.invoke("ops:cancel", { operationId });
    },
    openExternal: (url) =>
      bridge.invoke("app:openExternal", { url }) as ReturnType<StableFrameApi["openExternal"]>,

    getCleanupCategories: () =>
      bridge.invoke("cleanup:categories") as ReturnType<StableFrameApi["getCleanupCategories"]>,
    scanCleanup: (categoryIds, excludedPaths, handle) =>
      withOperation("cleanup:scan", { categoryIds, excludedPaths }, handle),
    applyCleanup: (request: CleanupApplyRequest, handle) =>
      withOperation("cleanup:apply", { request }, handle),
    restoreCleanup: (batchId) =>
      bridge.invoke("cleanup:restore", { batchId }) as ReturnType<
        StableFrameApi["restoreCleanup"]
      >,

    listActivity: () => bridge.invoke("activity:list") as ReturnType<StableFrameApi["listActivity"]>,
    clearActivity: () =>
      bridge.invoke("activity:clear") as ReturnType<StableFrameApi["clearActivity"]>,
  };
}
