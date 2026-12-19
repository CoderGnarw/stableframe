// Shared domain types for StableFrame.
// These types cross the IPC boundary between the Electron main process and the
// renderer, and they are also used by the in-browser demo bridge.

export type PlatformKind = "windows" | "macos" | "linux" | "unknown";

export type ThemeChoice = "dark" | "light" | "system";
export type MotionChoice = "full" | "reduced" | "off";

export type UpdateCategory = "game" | "app" | "os" | "driver";

/** Where an update finding came from. Only trusted, documented sources. */
export type UpdateSourceKind =
  | "steam"
  | "epic"
  | "gog"
  | "heroic"
  | "lutris"
  | "xbox"
  | "ubisoft"
  | "ea"
  | "battle.net"
  | "winget"
  | "scoop"
  | "chocolatey"
  | "homebrew"
  | "apt"
  | "dnf"
  | "pacman"
  | "flatpak"
  | "snap"
  | "windows-update"
  | "app-store"
  | "vendor"
  | "demo";

export interface UpdateSource {
  kind: UpdateSourceKind;
  /** Human readable source label, for example "Windows Update" or "Steam". */
  label: string;
  /** True when the source is official or documented for this integration. */
  trusted: boolean;
  /** Documented endpoint or local service the check used, when applicable. */
  detail?: string;
}

/**
 * How far StableFrame can take an update on this platform.
 * - one-click: StableFrame can download and install after confirmation
 * - download-only: StableFrame downloads, the vendor tool installs
 * - open-external: the source tool must perform the update (for example Steam)
 * - none: display only, no install path is offered
 */
export type InstallSupport = "one-click" | "download-only" | "open-external" | "none";

export type PrivilegeLevel = "none" | "user" | "admin";

export type UpdateStatus =
  | "available"
  | "downloading"
  | "downloaded"
  | "installing"
  | "installed"
  | "failed"
  | "blocked"
  | "deferred";

export interface UpdateItem {
  id: string;
  category: UpdateCategory;
  name: string;
  publisher: string;
  installedVersion: string | null;
  availableVersion: string;
  source: UpdateSource;
  releaseDate?: string;
  sizeBytes?: number;
  /** One line summary of what changed, taken from the source metadata. */
  notes?: string;
  /** Compatibility or provenance explanation shown to the user. */
  compatibility?: string;
  /** Limits of what StableFrame can do with this item. */
  limitation?: string;
  status: UpdateStatus;
  installSupport: InstallSupport;
  privilege: PrivilegeLevel;
  /** Rollback or restore path described by the source, when one exists. */
  rollback?: string;
  /** For drivers: the hardware category this update targets. */
  deviceCategory?: string;
  provider?: string;
  /** Signature or provenance verification result from the adapter. */
  verified: boolean;
  /** Why an item is blocked, for example "signature could not be verified". */
  blockedReason?: string;
  /**
   * Source level reference used by adapters to act on the item, for example
   * a package name or app id. Never displayed as an identifier.
   */
  sourceRef?: string;
  progress?: number;
  error?: string;
}

export interface UpdateCheckResult {
  checkedAt: string;
  categories: UpdateCategory[];
  items: UpdateItem[];
  /** Sources that could not be reached, with a short reason. */
  failures: { source: string; reason: string }[];
  /** True when results came from cached or demo metadata rather than live checks. */
  fromCache: boolean;
  demo: boolean;
}

export type LauncherSupport = "native" | "external" | "unsupported";

export interface LauncherInfo {
  id: string;
  name: string;
  support: LauncherSupport;
  detected: boolean;
  /** Short explanation shown for external or unsupported launchers. */
  coverageNote: string;
  gameCount: number;
}

export interface GameEntry {
  id: string;
  title: string;
  launcherId: string;
  installed: boolean;
  updateAvailable: boolean;
  installedVersion: string | null;
  availableVersion?: string;
  sizeBytes: number;
  lastPlayed?: string;
  /** True when the launcher owns saves and StableFrame must not touch them. */
  savesManagedByLauncher: boolean;
  status: UpdateStatus;
}

export interface GameLibraryScan {
  scanId: string;
  finishedAt: string;
  launchers: LauncherInfo[];
  games: GameEntry[];
  /** Launchers the scan looked for but did not find installed. */
  notDetected: string[];
  demo: boolean;
  limitations: string[];
}

export interface StorageVolume {
  id: string;
  label: string;
  totalBytes: number;
  freeBytes: number;
  kind: "system" | "games" | "data" | "removable";
}

export interface HardwareSummary {
  cpu: string;
  gpu: string[];
  memoryTotalBytes: number;
  /** Free of unnecessary identifiers such as serial numbers. */
  note: string;
}

export interface SystemOverview {
  platform: PlatformKind;
  osName: string;
  osVersion: string;
  kernel?: string;
  hardware: HardwareSummary;
  volumes: StorageVolume[];
  lastScanAt: string | null;
  pendingMaintenance: { label: string; count: number; severity: "info" | "warning" }[];
  uptimeSeconds?: number;
  demo: boolean;
}

// ---------------------------------------------------------------------------
// Cleanup
// ---------------------------------------------------------------------------

export type RiskLevel = "low" | "medium" | "high";
export type CleanupMode = "trash" | "quarantine" | "permanent";

export interface CleanupCategory {
  id: string;
  label: string;
  description: string;
  risk: RiskLevel;
  defaultSelected: boolean;
  mode: CleanupMode;
  platforms: PlatformKind[];
  /** Extra caution note, for example slower relaunches after cache removal. */
  caution?: string;
}

export interface CleanupFinding {
  id: string;
  categoryId: string;
  /** Display path. Never a raw home directory leak: adapters normalize it. */
  path: string;
  sizeBytes: number;
  modifiedAt?: string;
  /** Why this item was classified as junk, in one short sentence. */
  reason: string;
  confidence: "high" | "medium";
  selected: boolean;
  /** Permanent deletion requires explicit extra confirmation. */
  permanent: boolean;
}

export interface CleanupScanResult {
  scanId: string;
  startedAt: string;
  finishedAt: string;
  categoryIds: string[];
  findings: CleanupFinding[];
  totalBytes: number;
  selectedBytes: number;
  excludedPaths: string[];
  /** Honest limits of this scan, shown in the review step. */
  limitations: string[];
  demo: boolean;
}

export interface CleanupApplyRequest {
  scanId: string;
  findingIds: string[];
  /** Categories the user confirmed in the review step. */
  confirmedCategoryIds: string[];
  acknowledgedPermanent: boolean;
}

export interface CleanupApplyResult {
  batchId: string;
  removedCount: number;
  removedBytes: number;
  quarantinedCount: number;
  restoreSupported: boolean;
  restoreHint: string;
  failures: { path: string; reason: string }[];
  finishedAt: string;
  demo: boolean;
  /** True when the user cancelled partway and only partial work completed. */
  cancelled?: boolean;
}

export interface CleanupRestoreResult {
  restoredCount: number;
  failedCount: number;
}

// ---------------------------------------------------------------------------
// Activity
// ---------------------------------------------------------------------------

export type ActivityKind =
  | "scan"
  | "download"
  | "install"
  | "cleanup"
  | "undo"
  | "error"
  | "offline"
  | "info";

export type ActivityLevel = "info" | "success" | "warning" | "error";

export interface ActivityEntry {
  id: string;
  at: string;
  kind: ActivityKind;
  level: ActivityLevel;
  title: string;
  /** Short detail line. File contents and identifiers are never recorded. */
  detail?: string;
}

// ---------------------------------------------------------------------------
// Network
// ---------------------------------------------------------------------------

export type NetState = "online" | "offline" | "checking";

export interface NetStatus {
  state: NetState;
  lastCheckedAt: string | null;
  /** Operations paused because the connection dropped. */
  paused: string[];
  reason?: string;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export interface Settings {
  version: number;
  onboardingComplete: boolean;
  demoMode: boolean;
  scan: {
    games: boolean;
    apps: boolean;
    os: boolean;
    drivers: boolean;
    autoCheckOnLaunch: boolean;
    schedule: "manual" | "daily" | "weekly";
  };
  cleanup: {
    selectedCategoryIds: string[];
    excludedPaths: string[];
    preferTrash: boolean;
    categoryDefaults: Record<string, boolean>;
  };
  updates: {
    autoDownload: boolean;
    notifyWhenFound: boolean;
    deferOsUpdates: boolean;
  };
  notifications: {
    enabled: boolean;
    onUpdates: boolean;
    onCleanup: boolean;
  };
  appearance: {
    theme: ThemeChoice;
    motion: MotionChoice;
  };
  privacy: {
    allowUpdateChecks: boolean;
    allowMetadataLookup: boolean;
  };
}

// ---------------------------------------------------------------------------
// App info and API contract
// ---------------------------------------------------------------------------

export interface AppInfo {
  appVersion: string;
  platform: PlatformKind;
  platformLabel: string;
  demo: boolean;
  /** Capability matrix for the current adapter, shown in Settings and docs. */
  capabilities: AdapterCapabilities;
}

export interface AdapterCapabilities {
  gameLibraries: "native" | "partial" | "none";
  appUpdates: "native" | "partial" | "none";
  osUpdates: "native" | "partial" | "none";
  driverUpdates: "native" | "partial" | "none";
  cleanup: "native" | "partial" | "none";
  /** One line per capability describing the current limitation. */
  notes: string[];
}

export interface OnboardingState {
  complete: boolean;
}

/** Long running operations report progress through these events. */
export type ApiEvent =
  | { type: "net:changed"; status: NetStatus }
  | { type: "operation:progress"; operationId: string; phase: string; percent: number; message?: string }
  | { type: "activity:added"; entry: ActivityEntry }
  | { type: "operation:cancelled"; operationId: string }
  | { type: "menu:action"; action: string };

export interface ProgressHandle {
  onProgress?: (percent: number, phase: string, message?: string) => void;
  signal?: AbortSignal;
}

/**
 * The full surface the renderer depends on. Implemented twice:
 * 1. by the Electron preload bridge (real IPC to the main process)
 * 2. by the in-browser demo bridge (labeled demo mode, no system changes)
 */
export interface StableFrameApi {
  getInfo(): Promise<AppInfo>;
  getOnboarding(): Promise<OnboardingState>;
  completeOnboarding(): Promise<void>;

  getSettings(): Promise<Settings>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;

  getNetStatus(): Promise<NetStatus>;
  retryNetwork(): Promise<NetStatus>;
  subscribe(listener: (event: ApiEvent) => void): () => void;

  getSystemOverview(): Promise<SystemOverview>;

  scanGames(handle?: ProgressHandle): Promise<GameLibraryScan>;
  rescanGames(handle?: ProgressHandle): Promise<GameLibraryScan>;

  checkUpdates(
    categories: UpdateCategory[],
    handle?: ProgressHandle,
  ): Promise<UpdateCheckResult>;
  downloadUpdate(updateId: string, handle?: ProgressHandle): Promise<UpdateItem>;
  /**
   * Installs a downloaded update. The renderer must have shown a confirmation
   * that records explicit consent; the main process re-validates it.
   */
  installUpdate(updateId: string, consent: InstallConsent, handle?: ProgressHandle): Promise<UpdateItem>;
  cancelOperation(operationId: string): Promise<void>;
  /** Open an external link or launcher scheme in the system handler. */
  openExternal(url: string): Promise<{ opened: boolean }>;

  getCleanupCategories(): Promise<CleanupCategory[]>;
  scanCleanup(
    categoryIds: string[],
    excludedPaths: string[],
    handle?: ProgressHandle,
  ): Promise<CleanupScanResult>;
  applyCleanup(request: CleanupApplyRequest, handle?: ProgressHandle): Promise<CleanupApplyResult>;
  restoreCleanup(batchId: string): Promise<CleanupRestoreResult>;

  listActivity(): Promise<ActivityEntry[]>;
  clearActivity(): Promise<void>;
}

export interface InstallConsent {
  updateId: string;
  /** Timestamp of when the user confirmed the install dialog. */
  confirmedAt: string;
  /** Versions the user was shown, so consent cannot be swapped silently. */
  shownVersion: string;
  sourceLabel: string;
  acceptedPrivilege: PrivilegeLevel;
}
