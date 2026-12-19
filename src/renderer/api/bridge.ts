// API bridge selection.
// In Electron the renderer talks to the main process through the preload
// bridge. In a plain browser (preview) it uses the demo bridge, which is
// labeled demo mode everywhere. Both implement the same StableFrameApi.

import type { StableFrameApi } from "../../shared/types";
import { createIpcBridge } from "./ipcBridge";
import { createDemoBridge } from "./demoBridge";

export interface StableFrameWindow extends Window {
  stableframe?: {
    invoke(channel: string, payload?: unknown): Promise<unknown>;
    subscribe(listener: (event: import("../../shared/types").ApiEvent) => void): () => void;
  };
}

let cached: StableFrameApi | null = null;

export function getApi(): StableFrameApi {
  if (cached) return cached;
  const bridge = (window as StableFrameWindow).stableframe;
  cached = bridge ? createIpcBridge(bridge) : createDemoBridge();
  return cached;
}

export function isElectron(): boolean {
  return Boolean((window as StableFrameWindow).stableframe);
}
