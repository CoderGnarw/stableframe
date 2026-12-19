// Path classification for cleanup candidates.
// Classification must be high confidence and explainable. A path whose
// purpose cannot be explained with high confidence is never a candidate.
// Rules are platform aware: a rule only applies where its directory layout
// actually exists.

import type { PlatformKind } from "../types";

export interface Classification {
  categoryId: string;
  confidence: "high" | "medium";
  reason: string;
}

/** Normalize a path for matching: forward slashes, collapsed, no trailing slash. */
export function normalizePath(input: string): string {
  let path = input.replace(/\\/g, "/");
  path = path.replace(/\/+/g, "/");
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return path;
}

export function baseName(input: string): string {
  const normalized = normalizePath(input);
  const idx = normalized.lastIndexOf("/");
  return idx === -1 ? normalized : normalized.slice(idx + 1);
}

function segments(path: string): string[] {
  return normalizePath(path).split("/");
}

function hasSegment(path: string, segment: string): boolean {
  return segments(path).includes(segment);
}

interface Rule {
  categoryId: string;
  platforms: PlatformKind[];
  confidence: "high" | "medium";
  reason: string;
  test: (path: string) => boolean;
}

const INSTALLER_EXT = /\.(exe|msi|dmg|pkg|appimage|deb|rpm|run)$/i;
const LOG_EXT = /\.log(\.\d+)*(\.(gz|zip))?$/i;
const DUMP_EXT = /\.(dmp|hdmp|mdmp|dump)$/i;

const TEMP_BASENAMES = new Set(["thumbs.db", "desktop.ini", ".ds_store"]);

const all: PlatformKind[] = ["windows", "macos", "linux"];

/**
 * Ordered rules: first match wins. Only well known directory layouts appear.
 * Anything not matched here is not a cleanup candidate.
 */
const RULES: Rule[] = [
  // --- Browser caches ------------------------------------------------------
  {
    categoryId: "browser-cache",
    platforms: all,
    confidence: "high",
    reason: "Chromium based browser cache directory.",
    test: (p) =>
      /\/(google[/-]chrome|chromium|microsoft[/-]edge|bravesoftware[/-]brave-browser|vivaldi)\/[^/]*\/cache(\/|$)/i.test(
        p,
      ),
  },
  {
    categoryId: "browser-cache",
    platforms: all,
    confidence: "high",
    reason: "Firefox cache directory.",
    test: (p) => /\/mozilla[/-]firefox\/[^/]+\/(cache2|startupCache)(\/|$)/i.test(p),
  },

  // --- Shader caches -------------------------------------------------------
  {
    categoryId: "shader-cache",
    platforms: all,
    confidence: "high",
    reason: "Graphics driver shader cache directory.",
    test: (p) =>
      /\/NVIDIA\/(DXCache|GLCache|NV_Cache)(\/|$)/i.test(p) ||
      /\/AMD\/(DxCache|GLCache)(\/|$)/i.test(p) ||
      /\/intel\/(DXCache|GLCache)(\/|$)/i.test(p),
  },
  {
    categoryId: "shader-cache",
    platforms: all,
    confidence: "high",
    reason: "Game engine or launcher shader cache directory.",
    test: (p) =>
      p.includes("/GPUCache/") ||
      /\/shadercache\//i.test(p) ||
      /\/steamapps\/shadercache(\/|$)/i.test(p),
  },

  // --- Game launcher caches ------------------------------------------------
  {
    categoryId: "game-launcher-cache",
    platforms: all,
    confidence: "high",
    reason: "Launcher partial download directory.",
    test: (p) => /\/steamapps\/downloading(\/|$)/i.test(p),
  },
  {
    categoryId: "game-launcher-cache",
    platforms: all,
    confidence: "high",
    reason: "Launcher patch or download cache directory.",
    test: (p) =>
      p.includes("/EpicGamesLauncher/Saved/") ||
      p.includes("/Origin/LocalCache/") ||
      p.includes("/Battle.net/Cache/") ||
      p.includes("/launcher_cache/") ||
      /\/Heroic\/(cache|tmp)(\/|$)/i.test(p),
  },

  // --- Recycle bin and trash ----------------------------------------------
  {
    categoryId: "recycle-bin",
    platforms: ["windows"],
    confidence: "high",
    reason: "Item already inside the Windows recycle bin.",
    test: (p) => /\$Recycle\.Bin\//i.test(p),
  },
  {
    categoryId: "recycle-bin",
    platforms: ["macos"],
    confidence: "high",
    reason: "Item already inside the macOS trash.",
    test: (p) => /\/\.Trash(\/|$)/.test(p) || /\/\.Trash-\d+(\/|$)/.test(p),
  },
  {
    categoryId: "recycle-bin",
    platforms: ["linux"],
    confidence: "high",
    reason: "Item already inside the freedesktop trash.",
    test: (p) => p.includes("/.local/share/Trash/") || /\/\.Trash-\d+(\/|$)/.test(p),
  },

  // --- Crash dumps ---------------------------------------------------------
  {
    categoryId: "crash-dumps",
    platforms: all,
    confidence: "high",
    reason: "Crash dump file by extension.",
    test: (p) => DUMP_EXT.test(baseName(p)),
  },
  {
    categoryId: "crash-dumps",
    platforms: ["windows"],
    confidence: "high",
    reason: "Located in a Windows crash reporting directory.",
    test: (p) => p.includes("/CrashDumps/") || p.includes("/WER/") || p.endsWith("/CrashDumps"),
  },
  {
    categoryId: "crash-dumps",
    platforms: ["macos"],
    confidence: "high",
    reason: "Located in a macOS diagnostic reports directory.",
    test: (p) => p.includes("/Library/Logs/DiagnosticReports/") || p.includes("/Library/Logs/CrashReporter/"),
  },
  {
    categoryId: "crash-dumps",
    platforms: ["linux"],
    confidence: "high",
    reason: "Located in a core dump or crash collection directory.",
    test: (p) => p.includes("/.cache/apport/") || p.includes("/var/crash/") || p.includes("/.local/share/apport/"),
  },

  // --- Temporary files -----------------------------------------------------
  {
    categoryId: "temp-files",
    platforms: ["windows"],
    confidence: "high",
    reason: "Located in the per-user Windows temporary directory.",
    test: (p) => p.includes("/AppData/Local/Temp/") || p.endsWith("/AppData/Local/Temp"),
  },
  {
    categoryId: "temp-files",
    platforms: ["windows"],
    confidence: "high",
    reason: "Located in the Windows system temporary directory.",
    test: (p) => p.includes("/Windows/Temp/") || p.endsWith("/Windows/Temp"),
  },
  {
    categoryId: "temp-files",
    platforms: ["macos"],
    confidence: "high",
    reason: "Located in the macOS per-user temporary directory.",
    test: (p) => /\/private\/var\/folders\/.*\/T(\/|$)/.test(p) || /\/var\/folders\/.*\/T(\/|$)/.test(p),
  },
  {
    categoryId: "temp-files",
    platforms: ["macos"],
    confidence: "high",
    reason: "Located in a user Library caches directory.",
    test: (p) => /\/Library\/Caches\//.test(p),
  },
  {
    categoryId: "temp-files",
    platforms: ["linux"],
    confidence: "high",
    reason: "Located in the system temporary directory.",
    test: (p) => p === "/tmp" || p.startsWith("/tmp/"),
  },
  {
    categoryId: "temp-files",
    platforms: ["linux", "macos"],
    confidence: "high",
    reason: "Located in the user cache directory (XDG cache or dot cache).",
    test: (p) => p.includes("/.cache/") || p.endsWith("/.cache"),
  },
  {
    categoryId: "temp-files",
    platforms: all,
    confidence: "high",
    reason: "System generated temporary marker file inside a temp location.",
    test: (p) =>
      TEMP_BASENAMES.has(baseName(p).toLowerCase()) &&
      (p.includes("/Temp/") || p.startsWith("/tmp/") || p.includes("/.cache/") || p.includes("/Library/Caches/")),
  },

  // --- Logs ----------------------------------------------------------------
  {
    categoryId: "logs",
    platforms: all,
    confidence: "high",
    reason: "Log file inside a known application logs directory.",
    test: (p) =>
      LOG_EXT.test(baseName(p)) &&
      (hasSegment(p, "logs") || hasSegment(p, "log") || p.includes("/Logging/")),
  },
  {
    categoryId: "logs",
    platforms: ["linux"],
    confidence: "medium",
    reason: "Rotated system log archive.",
    test: (p) => p.startsWith("/var/log/") && /\.(gz|xz|log\.\d+)$/.test(baseName(p)),
  },
  {
    categoryId: "logs",
    platforms: all,
    confidence: "medium",
    reason: "Log file by extension outside protected locations.",
    test: (p) => LOG_EXT.test(baseName(p)),
  },

  // --- Old installers (known download locations only) -----------------------
  {
    categoryId: "old-installers",
    platforms: all,
    confidence: "high",
    reason: "Installer package in a downloads folder.",
    test: (p) => {
      const inDownloads =
        hasSegment(p, "Downloads") || hasSegment(p, "Download") || p.includes("/Downloads/");
      return inDownloads && INSTALLER_EXT.test(baseName(p));
    },
  },

];

/** Classify a path into a cleanup category, or return null when unsure. */
export function classifyPath(rawPath: string, platform: PlatformKind): Classification | null {
  const path = normalizePath(rawPath);
  if (!path) return null;
  // Without a known platform we refuse to guess.
  if (platform === "unknown") return null;
  if (isProtectedPath(path, platform)) return null;

  for (const rule of RULES) {
    if (!rule.platforms.includes(platform)) continue;
    if (rule.test(path)) {
      return { categoryId: rule.categoryId, confidence: rule.confidence, reason: rule.reason };
    }
  }
  return null;
}

/**
 * Protected paths are never cleanup candidates regardless of file name:
 * user documents, save games, operating system files, and application
 * binaries. Unknown locations stay unclassified on purpose.
 */
export function isProtectedPath(rawPath: string, platform: PlatformKind): boolean {
  const path = normalizePath(rawPath);
  const lower = path.toLowerCase();

  // The freedesktop trash lives under .local but is intentionally allowed.
  if (lower.includes("/.local/share/trash/")) return false;

  const protectedSegments = [
    "documents",
    "desktop",
    "pictures",
    "videos",
    "music",
    "onedrive",
    "saves",
    "savegames",
    "saved games",
    "my documents",
  ];
  const parts = lower.split("/");
  if (protectedSegments.some((segment) => parts.includes(segment))) return true;

  if (platform === "windows" || platform === "unknown") {
    if (lower.includes("/windows/system32/") || lower.includes("/windows/syswow64/")) return true;
    if (lower.includes("/program files/") || lower.includes("/program files (x86)/")) return true;
    if (lower.includes("/appdata/roaming/") && parts.includes("saves")) return true;
  }
  if (platform === "macos" || platform === "unknown") {
    if (lower.startsWith("/system/")) return true;
    if (lower.startsWith("/library/") && !lower.includes("/library/caches/")) return true;
  }
  if (platform === "linux" || platform === "unknown") {
    if (lower.startsWith("/etc/") || lower.startsWith("/usr/") || lower.startsWith("/boot/")) {
      return true;
    }
  }
  if (platform !== "unknown") {
    // User configuration and credential directories are never junk. Other
    // dot-directories stay classifiable: rules only match well known cache,
    // download, and trash locations inside them.
    if (parts.some((segment) => segment === ".ssh" || segment === ".gnupg")) return true;
    if (parts.includes(".config")) return true;
  }
  return false;
}
