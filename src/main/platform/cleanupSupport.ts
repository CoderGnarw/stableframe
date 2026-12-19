// Shared cleanup scan and apply support for the real platform adapters.
// One implementation of the guarded flow: walk known roots, classify with
// the shared engine, resolve reviewed findings, execute with path guards.

import * as path from "node:path";
import { shell } from "electron";
import type {
  CleanupApplyRequest,
  CleanupApplyResult,
  CleanupFinding,
  CleanupScanResult,
  PlatformKind,
  ProgressHandle,
} from "../../shared/types";
import { buildCleanupPlan, resetFindingIds } from "../../shared/cleanup/plan";
import { executeCleanup } from "../engine/cleanupRunner";
import { walkFiles } from "./fsScan";
import { AdapterError } from "./types";

export interface CleanupScanOpts {
  platform: PlatformKind;
  roots: string[];
  categoryIds: string[];
  excludedPaths: string[];
  handle?: ProgressHandle;
  extraLimitations?: string[];
  maxEntries?: number;
  maxDepth?: number;
  scanIdPrefix: string;
}

export async function performCleanupScan(opts: CleanupScanOpts): Promise<CleanupScanResult> {
  const startedAt = new Date().toISOString();
  opts.handle?.onProgress?.(15, "walking", "Checking known temporary locations");

  const walk = await walkFiles(opts.roots, {
    maxEntries: opts.maxEntries ?? 5000,
    maxDepth: opts.maxDepth ?? 5,
    signal: opts.handle?.signal,
  });

  opts.handle?.onProgress?.(70, "classifying", "Classifying candidates");
  resetFindingIds();
  const plan = buildCleanupPlan({
    platform: opts.platform,
    categoryIds: opts.categoryIds,
    excludedPaths: opts.excludedPaths,
    candidates: walk.files,
  });

  const limitations = [...plan.limitations, ...(opts.extraLimitations ?? [])];
  if (walk.truncated) {
    limitations.push("The scan reached its entry limit and stopped early. Exclude paths to focus it.");
  }
  if (walk.inaccessible > 0) {
    limitations.push(`${walk.inaccessible} location(s) could not be read with your current rights.`);
  }
  limitations.push("Only known temp, cache, download, and trash locations are scanned.");

  opts.handle?.onProgress?.(100, "done", "Scan complete");

  return {
    scanId: `${opts.scanIdPrefix}-${Date.now().toString(36)}`,
    startedAt,
    finishedAt: new Date().toISOString(),
    categoryIds: [...opts.categoryIds],
    findings: plan.findings,
    totalBytes: plan.totalBytes,
    selectedBytes: plan.selectedBytes,
    excludedPaths: [...opts.excludedPaths],
    limitations,
    demo: false,
  };
}

/** Resolve and validate the reviewed findings for a cleanup request. */
export function resolveReviewedFindings(
  scan: CleanupScanResult | null,
  request: CleanupApplyRequest,
): CleanupFinding[] {
  if (!scan || scan.scanId !== request.scanId) {
    throw new AdapterError("conflict", "This scan is no longer current. Run the scan again.");
  }
  const byId = new Map(scan.findings.map((finding) => [finding.id, finding]));
  const chosen: CleanupFinding[] = [];
  for (const id of request.findingIds) {
    const finding = byId.get(id);
    if (!finding) {
      throw new AdapterError("not-found", "A selected item is no longer part of this scan.");
    }
    chosen.push(finding);
  }
  if (chosen.length === 0) {
    throw new AdapterError("conflict", "Select at least one item to clean up.");
  }
  if (chosen.some((finding) => finding.permanent) && !request.acknowledgedPermanent) {
    throw new AdapterError("consent", "Permanent deletion requires explicit confirmation.");
  }
  for (const finding of chosen) {
    if (!request.confirmedCategoryIds.includes(finding.categoryId)) {
      throw new AdapterError("conflict", "An item from an unconfirmed category was included.");
    }
  }
  return chosen;
}

export interface CleanupApplyOpts {
  platform: PlatformKind;
  roots: string[];
  quarantineDir: string;
  findings: CleanupFinding[];
  handle?: ProgressHandle;
}

export async function performCleanupApply(opts: CleanupApplyOpts): Promise<CleanupApplyResult> {
  const result = await executeCleanup(
    opts.findings.map((finding) => ({
      id: finding.id,
      path: finding.path,
      categoryId: finding.categoryId,
      sizeBytes: finding.sizeBytes,
      mode: finding.permanent ? ("permanent" as const) : ("trash" as const),
    })),
    {
      platform: opts.platform,
      allowedRoots: opts.roots,
      quarantineDir: opts.quarantineDir,
      trash: async (target) => {
        await shell.trashItem(target);
      },
      onProgress: (done, total) => {
        opts.handle?.onProgress?.(
          Math.round((done / total) * 100),
          "cleaning",
          "Removing selected items",
        );
      },
      signal: opts.handle?.signal,
    },
  );

  const removedCount =
    result.trashed.length + result.permanentlyRemoved.length + result.quarantined.length;
  const removedBytes =
    [...result.trashed, ...result.permanentlyRemoved].reduce(
      (sum, entry) => sum + entry.sizeBytes,
      0,
    ) + result.quarantined.reduce((sum, entry) => sum + entry.sizeBytes, 0);

  return {
    batchId: result.batchId,
    removedCount,
    removedBytes,
    quarantinedCount: result.quarantined.length,
    restoreSupported: result.quarantined.length > 0,
    restoreHint:
      removedCount === 0
        ? "Nothing was removed."
        : "Removed items were moved to the system trash unless labeled permanent.",
    failures: result.failures,
    finishedAt: new Date().toISOString(),
    demo: false,
    cancelled: result.cancelled,
  };
}

export function quarantineDirFor(userDataDir: string): string {
  return path.join(userDataDir, "quarantine");
}
