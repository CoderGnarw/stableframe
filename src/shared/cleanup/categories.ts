// Cleanup category catalog.
// Every category must be explainable, individually selectable, and honest
// about risk. Shader and browser caches are optional because removing them
// can cause slower relaunches or drop useful state.

import type { CleanupCategory, PlatformKind } from "../types";

const allPlatforms: PlatformKind[] = ["windows", "macos", "linux"];

export const CLEANUP_CATEGORIES: CleanupCategory[] = [
  {
    id: "temp-files",
    label: "Temporary files",
    description:
      "Files programs write to temp folders while working. Apps recreate them as needed.",
    risk: "low",
    defaultSelected: true,
    mode: "trash",
    platforms: allPlatforms,
  },
  {
    id: "crash-dumps",
    label: "Crash dumps",
    description:
      "Diagnostics written after a crash. Safe to remove unless you plan to debug an old crash.",
    risk: "low",
    defaultSelected: true,
    mode: "trash",
    platforms: allPlatforms,
  },
  {
    id: "logs",
    label: "Old log files",
    description:
      "Rotated application and system logs older than 30 days. Recent logs are kept.",
    risk: "low",
    defaultSelected: true,
    mode: "trash",
    platforms: allPlatforms,
  },
  {
    id: "old-installers",
    label: "Old installers",
    description:
      "Downloaded setup files that are already installed. Only files in known download locations.",
    risk: "low",
    defaultSelected: true,
    mode: "trash",
    platforms: allPlatforms,
  },
  {
    id: "shader-cache",
    label: "Shader caches",
    description:
      "Compiled graphics shaders. Games rebuild them, so the next launch can be slower.",
    risk: "medium",
    defaultSelected: false,
    mode: "quarantine",
    platforms: allPlatforms,
    caution: "Expect a slower first launch after removal.",
  },
  {
    id: "browser-cache",
    label: "Browser caches",
    description:
      "Cached page assets from browsers. Sites may reload slowly once. Sign in state is kept.",
    risk: "medium",
    defaultSelected: false,
    mode: "quarantine",
    platforms: allPlatforms,
    caution: "Browsers must be closed for a reliable cleanup.",
  },
  {
    id: "recycle-bin",
    label: "Recycle bin contents",
    description:
      "Items already in the operating system recycle bin or trash. This is what the bin is for.",
    risk: "medium",
    defaultSelected: false,
    mode: "permanent",
    platforms: allPlatforms,
    caution: "Items here cannot be recovered after emptying.",
  },
  {
    id: "game-launcher-cache",
    label: "Launcher download cache",
    description:
      "Partial downloads and patch leftovers kept by game launchers for resuming updates.",
    risk: "medium",
    defaultSelected: false,
    mode: "quarantine",
    platforms: ["windows", "macos", "linux"],
    caution: "An in-progress download may restart from the beginning.",
  },
];

export function getCleanupCategory(id: string): CleanupCategory | undefined {
  return CLEANUP_CATEGORIES.find((category) => category.id === id);
}

export function categoriesForPlatform(platform: PlatformKind): CleanupCategory[] {
  return CLEANUP_CATEGORIES.filter(
    (category) => category.platforms.includes(platform) || platform === "unknown",
  );
}

/** Resolve stored per-category defaults over the catalog defaults. */
export function resolveSelectedCategories(
  platform: PlatformKind,
  overrides: Record<string, boolean> | undefined,
): string[] {
  return categoriesForPlatform(platform)
    .filter((category) => {
      const override = overrides?.[category.id];
      return override === undefined ? category.defaultSelected : override;
    })
    .map((category) => category.id);
}
