// Preload: the only bridge between the renderer and the main process.
// Exposes a minimal invoke and subscribe surface. Channel names are
// allowlisted here, and the main process validates again on every call.

import { contextBridge, ipcRenderer } from "electron";
import type { ApiEvent } from "../shared/types";

const CHANNELS = new Set([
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

const EVENT_CHANNEL = "sf:event";

export interface StableFrameBridge {
  invoke(channel: string, payload?: unknown): Promise<unknown>;
  subscribe(listener: (event: ApiEvent) => void): () => void;
}

const bridge: StableFrameBridge = {
  invoke(channel, payload) {
    if (!CHANNELS.has(channel)) {
      return Promise.reject(new Error(`Channel not allowed: ${channel}`));
    }
    return ipcRenderer.invoke(channel, payload ?? {});
  },
  subscribe(listener) {
    const handler = (_event: Electron.IpcRendererEvent, apiEvent: ApiEvent) => {
      listener(apiEvent);
    };
    ipcRenderer.on(EVENT_CHANNEL, handler);
    return () => {
      ipcRenderer.removeListener(EVENT_CHANNEL, handler);
    };
  },
};

contextBridge.exposeInMainWorld("stableframe", bridge);
