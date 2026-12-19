// Default settings for StableFrame.
// Defaults are conservative: scans are opt-in per category, cleanup starts
// with low risk categories only, and network use requires clear consent.

import type { Settings } from "./types";

export const SETTINGS_VERSION = 1;

/** Conservative first-run cleanup selection: low risk only. */
export const DEFAULT_CLEANUP_CATEGORIES = [
  "temp-files",
  "crash-dumps",
  "logs",
  "old-installers",
];

export const defaultSettings: Settings = {
  version: SETTINGS_VERSION,
  onboardingComplete: false,
  demoMode: true,
  scan: {
    games: true,
    apps: true,
    os: true,
    drivers: true,
    autoCheckOnLaunch: false,
    schedule: "manual",
  },
  cleanup: {
    selectedCategoryIds: [...DEFAULT_CLEANUP_CATEGORIES],
    excludedPaths: [],
    preferTrash: true,
    categoryDefaults: {},
  },
  updates: {
    autoDownload: false,
    notifyWhenFound: true,
    deferOsUpdates: true,
  },
  notifications: {
    enabled: true,
    onUpdates: true,
    onCleanup: true,
  },
  appearance: {
    theme: "dark",
    motion: "full",
  },
  privacy: {
    allowUpdateChecks: true,
    allowMetadataLookup: true,
  },
};

/** Merge stored settings with defaults so new fields never break the app. */
export function mergeSettings(stored: Partial<Settings> | null | undefined): Settings {
  if (!stored) return structuredClone(defaultSettings);
  return {
    ...structuredClone(defaultSettings),
    ...stored,
    scan: { ...defaultSettings.scan, ...(stored.scan ?? {}) },
    cleanup: { ...defaultSettings.cleanup, ...(stored.cleanup ?? {}) },
    updates: { ...defaultSettings.updates, ...(stored.updates ?? {}) },
    notifications: { ...defaultSettings.notifications, ...(stored.notifications ?? {}) },
    appearance: { ...defaultSettings.appearance, ...(stored.appearance ?? {}) },
    privacy: { ...defaultSettings.privacy, ...(stored.privacy ?? {}) },
  };
}
