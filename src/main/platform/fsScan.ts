// Bounded filesystem walker used by real cleanup scans.
// Depth limited, entry limited, symlink aware (links are never followed),
// and unreadable directories are skipped rather than failing the scan.

import { promises as fs } from "node:fs";
import * as path from "node:path";

export interface WalkedFile {
  path: string;
  sizeBytes: number;
  modifiedAt?: string;
}

export interface WalkOptions {
  maxEntries?: number;
  maxDepth?: number;
  signal?: AbortSignal;
  /** Return after this many bytes have been measured. */
  maxTotalBytes?: number;
}

export interface WalkResult {
  files: WalkedFile[];
  truncated: boolean;
  inaccessible: number;
}

export async function walkFiles(roots: string[], options: WalkOptions = {}): Promise<WalkResult> {
  const maxEntries = options.maxEntries ?? 4000;
  const maxDepth = options.maxDepth ?? 4;
  const maxTotalBytes = options.maxTotalBytes ?? 64 * 1024 ** 3;

  const files: WalkedFile[] = [];
  let truncated = false;
  let inaccessible = 0;
  let totalBytes = 0;

  const visit = async (dir: string, depth: number): Promise<void> => {
    if (options.signal?.aborted) {
      const error = new Error("Operation cancelled.");
      error.name = "AbortError";
      throw error;
    }
    if (depth > maxDepth || files.length >= maxEntries || totalBytes >= maxTotalBytes) {
      truncated = true;
      return;
    }
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      inaccessible += 1;
      return;
    }
    for (const entry of entries) {
      if (options.signal?.aborted) {
        const error = new Error("Operation cancelled.");
        error.name = "AbortError";
        throw error;
      }
      if (files.length >= maxEntries || totalBytes >= maxTotalBytes) {
        truncated = true;
        return;
      }
      const fullPath = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        await visit(fullPath, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      try {
        const stats = await fs.lstat(fullPath);
        if (stats.isSymbolicLink()) continue;
        files.push({
          path: fullPath,
          sizeBytes: stats.size,
          modifiedAt: stats.mtime.toISOString(),
        });
        totalBytes += stats.size;
      } catch {
        inaccessible += 1;
      }
    }
  };

  for (const root of roots) {
    try {
      const stats = await fs.lstat(root);
      if (stats.isSymbolicLink()) continue;
      if (stats.isFile()) {
        files.push({ path: root, sizeBytes: stats.size, modifiedAt: stats.mtime.toISOString() });
        continue;
      }
      if (stats.isDirectory()) await visit(root, 0);
    } catch {
      inaccessible += 1;
    }
    if (files.length >= maxEntries || totalBytes >= maxTotalBytes) {
      truncated = true;
      break;
    }
  }

  return { files, truncated, inaccessible };
}
