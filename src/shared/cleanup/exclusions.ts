// Exclusion handling for cleanup scans.
// Exclusions are user supplied path patterns. They are validated on input
// (absolute, normalized, no traversal) and matched defensively during scans.

import { normalizePath } from "./classify";

export interface ExclusionValidation {
  ok: boolean;
  error?: string;
  /** Normalized pattern to store when ok. */
  pattern?: string;
}

/**
 * Validate a user supplied exclusion pattern.
 * Only absolute paths (POSIX or Windows drive) are accepted, and traversal
 * segments after normalization are rejected so ".." cannot escape a root.
 */
export function validateExclusionPattern(raw: string): ExclusionValidation {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "Enter a path or pattern." };
  if (trimmed.length > 1024) return { ok: false, error: "Path is too long." };
  if (trimmed.includes("\0")) return { ok: false, error: "Path contains an invalid character." };

  const normalized = normalizePath(trimmed);

  const isWindowsDrive = /^[a-z]:\//i.test(normalized);
  const isPosixAbsolute = normalized.startsWith("/");
  if (!isWindowsDrive && !isPosixAbsolute) {
    return { ok: false, error: "Use an absolute path, for example /home/you/cache." };
  }
  if (/(^|\/)\.\.(\/|$)/.test(normalized)) {
    return { ok: false, error: "Parent directory segments (..) are not allowed." };
  }

  return { ok: true, pattern: normalized };
}

/** Convert an exclusion pattern to a regular expression. Supports * and **. */
export function patternToRegExp(pattern: string): RegExp {
  const normalized = normalizePath(pattern);
  let source = "";
  for (let i = 0; i < normalized.length; i += 1) {
    const char = normalized[i] as string;
    if (char === "*") {
      if (normalized[i + 1] === "*") {
        // "**" matches across directory separators.
        source += ".*";
        i += 1;
        if (normalized[i + 1] === "/") i += 1;
      } else {
        source += "[^/]*";
      }
    } else if (char === "?") {
      source += "[^/]";
    } else if ("\\^$.|+()[]{}".includes(char)) {
      source += `\\${char}`;
    } else {
      source += char;
    }
  }
  // An exclusion matches the path itself or anything beneath it.
  return new RegExp(`^${source}(/.*)?$`);
}

/** True when a path matches any exclusion pattern. */
export function isExcluded(path: string, patterns: string[]): boolean {
  if (patterns.length === 0) return false;
  const normalized = normalizePath(path);
  return patterns.some((pattern) => {
    try {
      return patternToRegExp(pattern).test(normalized);
    } catch {
      // An invalid stored pattern must never block a scan silently: treat it
      // as non-matching and let validation surface the problem in Settings.
      return false;
    }
  });
}

/** Filter a list of findings through the exclusion patterns. */
export function applyExclusions<T extends { path: string }>(
  items: T[],
  patterns: string[],
): { kept: T[]; excluded: T[] } {
  if (patterns.length === 0) return { kept: items, excluded: [] };
  const kept: T[] = [];
  const excluded: T[] = [];
  for (const item of items) {
    if (isExcluded(item.path, patterns)) excluded.push(item);
    else kept.push(item);
  }
  return { kept, excluded };
}
