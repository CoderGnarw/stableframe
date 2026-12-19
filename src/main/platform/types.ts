// Platform adapter boundary.
// Everything system specific lives behind SystemAdapter. The renderer only
// sees the shared API types, so demo mode, Linux, macOS, and Windows
// adapters are interchangeable.

import type {
  AdapterCapabilities,
  CleanupApplyRequest,
  CleanupApplyResult,
  CleanupCategory,
  CleanupRestoreResult,
  CleanupScanResult,
  GameLibraryScan,
  InstallConsent,
  ProgressHandle,
  SystemOverview,
  UpdateCategory,
  UpdateCheckResult,
  UpdateItem,
} from "../../shared/types";

export type AdapterErrorCode =
  | "offline"
  | "unsupported"
  | "blocked"
  | "consent"
  | "not-found"
  | "conflict"
  | "failed";

export class AdapterError extends Error {
  readonly code: AdapterErrorCode;

  constructor(code: AdapterErrorCode, message: string) {
    super(message);
    this.name = "AdapterError";
    this.code = code;
  }
}

export interface SystemAdapter {
  readonly id: "demo" | "linux" | "darwin" | "win32";
  readonly capabilities: AdapterCapabilities;
  /** True when results come from demo data instead of the real system. */
  readonly demo: boolean;

  getOverview(): Promise<SystemOverview>;
  scanGames(handle?: ProgressHandle): Promise<GameLibraryScan>;
  checkUpdates(categories: UpdateCategory[], handle?: ProgressHandle): Promise<UpdateCheckResult>;
  downloadUpdate(updateId: string, handle?: ProgressHandle): Promise<UpdateItem>;
  installUpdate(
    updateId: string,
    consent: InstallConsent,
    handle?: ProgressHandle,
  ): Promise<UpdateItem>;
  getCleanupCategories(): CleanupCategory[];
  scanCleanup(
    categoryIds: string[],
    excludedPaths: string[],
    handle?: ProgressHandle,
  ): Promise<CleanupScanResult>;
  applyCleanup(request: CleanupApplyRequest, handle?: ProgressHandle): Promise<CleanupApplyResult>;
  restoreCleanup(batchId: string): Promise<CleanupRestoreResult>;
}

export interface AdapterDeps {
  homeDir: string;
  userDataDir: string;
  isOnline: () => boolean;
}
