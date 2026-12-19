// Adapter registry: picks demo or real adapters from settings and platform.
// When a platform has no real adapter, demo mode is used and the reason is
// surfaced in capabilities so the UI can explain the fallback instead of
// pretending the data is live.

import type { PlatformKind, Settings } from "../../shared/types";
import { DemoAdapter } from "./demo";
import { DarwinAdapter } from "./darwin";
import { LinuxAdapter } from "./linux";
import { Win32Adapter } from "./win32";
import type { AdapterDeps, SystemAdapter } from "./types";

export function platformKind(nodePlatform: NodeJS.Platform): PlatformKind {
  switch (nodePlatform) {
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

export interface CreateAdapterOptions {
  settings: Settings;
  deps: AdapterDeps;
  /** Injected for tests. */
  nodePlatform?: NodeJS.Platform;
  /** Set when demo mode is forced for a reason outside settings. */
  forcedDemoReason?: string;
}

export function createAdapter(options: CreateAdapterOptions): SystemAdapter {
  const kind = platformKind(options.nodePlatform ?? process.platform);

  const forcedReason =
    options.forcedDemoReason ?? (kind === "unknown" ? "Real system integration is not available on this platform, so demo data is shown." : undefined);

  if (options.settings.demoMode || forcedReason) {
    const extraNotes = !options.settings.demoMode && forcedReason ? [forcedReason] : [];
    return new DemoAdapter(kind, options.deps.isOnline, extraNotes);
  }

  switch (kind) {
    case "linux":
      return new LinuxAdapter(options.deps);
    case "macos":
      return new DarwinAdapter(options.deps);
    case "windows":
      return new Win32Adapter(options.deps);
    default:
      return new DemoAdapter(kind, options.deps.isOnline, [
        "Real system integration is not available on this platform, so demo data is shown.",
      ]);
  }
}
