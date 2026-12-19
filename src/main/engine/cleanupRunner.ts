// Cleanup execution engine.
// Takes a reviewed set of findings and performs the chosen mode per item:
// - trash: move to the operating system trash (restore through the OS)
// - quarantine: move into a managed folder with restore support in the app
// - permanent: delete after explicit confirmation (never automatic)
// Every item is path guarded first; symlinks and out-of-root paths fail
// closed. Cancellation stops between items and reports partial results.

import { promises as fs } from "node:fs";
import * as path from "node:path";
import type { CleanupMode, PlatformKind } from "../../shared/types";
import { guardPath, isSymlink, PathSafetyError } from "./paths";

export interface RunnerFinding {
  id: string;
  path: string;
  categoryId: string;
  sizeBytes: number;
  mode: CleanupMode;
}

export interface QuarantineEntry {
  originalPath: string;
  storedName: string;
  categoryId: string;
  sizeBytes: number;
  movedAt: string;
}

export interface ExecuteOptions {
  platform: PlatformKind;
  allowedRoots: string[];
  quarantineDir: string;
  /** Injected OS trash implementation (shell.trashItem in production). */
  trash: (target: string) => Promise<void>;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
  now?: () => Date;
}

export interface ExecuteResult {
  batchId: string;
  trashed: { path: string; categoryId: string; sizeBytes: number }[];
  quarantined: QuarantineEntry[];
  permanentlyRemoved: { path: string; categoryId: string; sizeBytes: number }[];
  failures: { path: string; reason: string }[];
  cancelled: boolean;
}

export class CleanupError extends Error {
  readonly code: "conflict" | "consent" | "failed";

  constructor(code: CleanupError["code"], message: string) {
    super(message);
    this.name = "CleanupError";
    this.code = code;
  }
}

export async function executeCleanup(
  findings: RunnerFinding[],
  options: ExecuteOptions,
): Promise<ExecuteResult> {
  const now = options.now ?? (() => new Date());
  const batchId = `batch-${now().getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const result: ExecuteResult = {
    batchId,
    trashed: [],
    quarantined: [],
    permanentlyRemoved: [],
    failures: [],
    cancelled: false,
  };

  if (findings.length === 0) {
    throw new CleanupError("conflict", "Select at least one item to clean up.");
  }

  const quarantineBatchDir = path.join(options.quarantineDir, batchId);
  let quarantineCreated = false;

  try {
    for (const [index, finding] of findings.entries()) {
      if (options.signal?.aborted) {
        result.cancelled = true;
        break;
      }
      try {
        const target = await guardPath(finding.path, {
          allowedRoots: options.allowedRoots,
          resolveSymlinks: true,
        });

        if (await isSymlink(target)) {
          // Never delete through a link: it may point outside the roots.
          result.failures.push({ path: finding.path, reason: "Skipped: path is a symbolic link." });
          continue;
        }

        const stats = await fs.lstat(target).catch(() => null);
        if (!stats) {
          result.failures.push({ path: finding.path, reason: "No longer exists." });
          continue;
        }

        if (finding.mode === "permanent") {
          await fs.rm(target, { recursive: stats.isDirectory(), force: false });
          result.permanentlyRemoved.push({
            path: finding.path,
            categoryId: finding.categoryId,
            sizeBytes: finding.sizeBytes,
          });
        } else if (finding.mode === "trash") {
          await options.trash(target);
          result.trashed.push({
            path: finding.path,
            categoryId: finding.categoryId,
            sizeBytes: finding.sizeBytes,
          });
        } else {
          if (!quarantineCreated) {
            await fs.mkdir(quarantineBatchDir, { recursive: true, mode: 0o700 });
            quarantineCreated = true;
          }
          const storedName = `${String(index).padStart(4, "0")}-${path.basename(target)}`;
          const storedPath = path.join(quarantineBatchDir, storedName);
          await fs.rename(target, storedPath);
          result.quarantined.push({
            originalPath: finding.path,
            storedName,
            categoryId: finding.categoryId,
            sizeBytes: finding.sizeBytes,
            movedAt: now().toISOString(),
          });
        }
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
          result.cancelled = true;
          break;
        }
        if (error instanceof PathSafetyError) {
          result.failures.push({ path: finding.path, reason: error.reason });
        } else {
          result.failures.push({
            path: finding.path,
            reason: error instanceof Error ? error.message : "Unknown error.",
          });
        }
      } finally {
        options.onProgress?.(index + 1, findings.length);
      }
    }

    if (result.quarantined.length > 0) {
      const metaPath = path.join(quarantineBatchDir, "quarantine.json");
      await fs.writeFile(
        metaPath,
        JSON.stringify(
          { batchId, allowedRoots: options.allowedRoots, entries: result.quarantined },
          null,
          2,
        ),
        { mode: 0o600 },
      );
    } else if (quarantineCreated) {
      await fs.rm(quarantineBatchDir, { recursive: true, force: true }).catch(() => undefined);
    }
  } catch (error) {
    if (quarantineCreated) {
      await fs.rm(quarantineBatchDir, { recursive: true, force: true }).catch(() => undefined);
    }
    throw error;
  }

  return result;
}

export interface RestoreResult {
  restoredCount: number;
  failedCount: number;
  failures: { path: string; reason: string }[];
}

/** Move a quarantine batch back to its original locations. */
export async function restoreQuarantineBatch(
  quarantineDir: string,
  batchId: string,
): Promise<RestoreResult> {
  if (!/^batch-[a-z0-9-]+$/i.test(batchId)) {
    throw new CleanupError("failed", "Invalid batch identifier.");
  }
  const batchDir = path.join(quarantineDir, batchId);
  const metaPath = path.join(batchDir, "quarantine.json");
  const raw = await fs.readFile(metaPath, "utf8").catch(() => null);
  if (!raw) {
    return { restoredCount: 0, failedCount: 0, failures: [] };
  }

  const parsed = JSON.parse(raw) as { entries?: QuarantineEntry[]; allowedRoots?: string[] };
  const entries = Array.isArray(parsed.entries) ? parsed.entries : [];
  const allowedRoots = Array.isArray(parsed.allowedRoots) ? parsed.allowedRoots : [];
  const result: RestoreResult = { restoredCount: 0, failedCount: 0, failures: [] };

  for (const entry of entries) {
    try {
      if (allowedRoots.length === 0) {
        throw new Error("Quarantine metadata is missing its allowed roots.");
      }
      // Restore targets must still sit inside the original allowed roots.
      const originalPath = await guardPath(entry.originalPath, {
        allowedRoots,
        resolveSymlinks: true,
      });
      const storedName = path.basename(entry.storedName);
      const storedPath = path.join(batchDir, storedName);
      const stats = await fs.lstat(storedPath);
      if (!stats.isFile() && !stats.isDirectory()) {
        throw new Error("Unexpected quarantine entry type.");
      }
      await fs.mkdir(path.dirname(originalPath), { recursive: true });
      await fs.rename(storedPath, originalPath);
      result.restoredCount += 1;
    } catch (error) {
      result.failedCount += 1;
      result.failures.push({
        path: entry.originalPath,
        reason: error instanceof Error ? error.message : "Restore failed.",
      });
    }
  }

  await fs.rm(batchDir, { recursive: true, force: true }).catch(() => undefined);
  return result;
}
