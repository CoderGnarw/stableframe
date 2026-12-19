// Path safety for destructive operations.
// Every path headed for deletion or quarantine must be absolute, free of
// traversal segments, free of symlinks that escape the allowed roots, and
// inside a root the operation is permitted to touch.

import { promises as fs } from "node:fs";
import * as path from "node:path";

export class PathSafetyError extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(reason);
    this.name = "PathSafetyError";
    this.reason = reason;
  }
}

const WINDOWS_DRIVE = /^[a-z]:[\\/]/i;

/** True when a path is absolute on the current platform or a known style. */
export function isAbsoluteLike(input: string): boolean {
  if (path.isAbsolute(input)) return true;
  return WINDOWS_DRIVE.test(input);
}

/** Reject traversal segments before any filesystem access. */
export function assertNoTraversal(input: string): void {
  if (input.includes("\0")) {
    throw new PathSafetyError("Path contains an invalid character.");
  }
  const normalized = input.replace(/\\/g, "/");
  if (/(^|\/)\.\.(\/|$)/.test(normalized)) {
    throw new PathSafetyError("Path contains parent directory segments (..).");
  }
}

/** True when `child` is inside `parent` (or equal to it). */
export function isPathInside(child: string, parent: string): boolean {
  const normalizedChild = path.resolve(child);
  const normalizedParent = path.resolve(parent);
  if (normalizedChild === normalizedParent) return true;
  const relative = path.relative(normalizedParent, normalizedChild);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

export interface GuardOptions {
  /** Roots the path is allowed to live under. At least one is required. */
  allowedRoots: string[];
  /** Follow symlinks and require the final target to stay inside the roots. */
  resolveSymlinks?: boolean;
}

/**
 * Validate a candidate path for a destructive operation.
 * Returns the resolved path to operate on. Throws PathSafetyError with a
 * user facing reason when the path is not safe to touch.
 */
export async function guardPath(rawPath: string, options: GuardOptions): Promise<string> {
  if (!rawPath || typeof rawPath !== "string") {
    throw new PathSafetyError("Path is empty.");
  }
  if (options.allowedRoots.length === 0) {
    throw new PathSafetyError("No allowed roots are configured for this operation.");
  }
  assertNoTraversal(rawPath);
  if (!isAbsoluteLike(rawPath)) {
    throw new PathSafetyError("Path must be absolute.");
  }

  const resolved = path.resolve(rawPath);

  // The literal path must already sit inside an allowed root.
  const directlyAllowed = options.allowedRoots.some((root) => isPathInside(resolved, root));
  if (!directlyAllowed) {
    throw new PathSafetyError("Path is outside the locations this operation may touch.");
  }

  if (options.resolveSymlinks === false) return resolved;

  // Resolve symlinks on the deepest existing ancestor so a symlink cannot
  // smuggle the operation out of the allowed roots.
  let realpath = resolved;
  let probe = resolved;
  const missing: string[] = [];
  for (;;) {
    try {
      realpath = await fs.realpath(probe);
      break;
    } catch {
      const parent = path.dirname(probe);
      if (parent === probe) {
        throw new PathSafetyError("Path could not be resolved.");
      }
      missing.unshift(probe);
      probe = parent;
    }
  }

  const escapes = !options.allowedRoots.some(
    (root) => isPathInside(realpath, root) || isPathInside(root, realpath),
  );
  if (escapes) {
    throw new PathSafetyError("Path resolves outside the locations this operation may touch.");
  }
  for (const segment of missing) {
    if (!options.allowedRoots.some((root) => isPathInside(segment, root))) {
      throw new PathSafetyError("Path resolves outside the locations this operation may touch.");
    }
  }
  return resolved;
}

/** True when the entry at `target` is a symlink (lstat based). */
export async function isSymlink(target: string): Promise<boolean> {
  try {
    const stats = await fs.lstat(target);
    return stats.isSymbolicLink();
  } catch {
    return false;
  }
}
