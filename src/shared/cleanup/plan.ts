// Cleanup planning: turns classified candidates into a reviewable plan.
// This is a dry run. Nothing here touches the filesystem.

import type { CleanupCategory, CleanupFinding, PlatformKind } from "../types";
import { classifyPath } from "./classify";
import { applyExclusions } from "./exclusions";
import { getCleanupCategory } from "./categories";

export interface RawCandidate {
  path: string;
  sizeBytes: number;
  modifiedAt?: string;
}

export interface PlanInput {
  platform: PlatformKind;
  categoryIds: string[];
  excludedPaths: string[];
  candidates: RawCandidate[];
  /**
   * Include medium confidence findings. Off by default: only high confidence
   * junk is recommended, per the safety model.
   */
  includeMediumConfidence?: boolean;
  /** Candidates older than this stay eligible for "old log" style rules. */
  now?: Date;
}

export interface PlanResult {
  findings: CleanupFinding[];
  totalBytes: number;
  selectedBytes: number;
  skippedCount: number;
  excludedCount: number;
  limitations: string[];
}

let findingSeq = 0;

function nextFindingId(): string {
  findingSeq += 1;
  return `finding-${findingSeq}`;
}

/** Reset id sequence, used by tests to keep ids deterministic. */
export function resetFindingIds(): void {
  findingSeq = 0;
}

/**
 * Build the reviewable cleanup plan. Only paths that classify into a
 * selected category, pass exclusion checks, and (by default) reach high
 * confidence become findings.
 */
export function buildCleanupPlan(input: PlanInput): PlanResult {
  const selected = new Set(input.categoryIds);
  const limitations: string[] = [];

  const classified: CleanupFinding[] = [];
  let skippedCount = 0;

  for (const candidate of input.candidates) {
    const match = classifyPath(candidate.path, input.platform);
    if (!match || !selected.has(match.categoryId)) {
      skippedCount += 1;
      continue;
    }
    if (match.confidence === "medium" && !input.includeMediumConfidence) {
      skippedCount += 1;
      continue;
    }
    const category = getCleanupCategory(match.categoryId);
    if (!category) {
      skippedCount += 1;
      continue;
    }
    classified.push(toFinding(candidate, category, match.confidence, match.reason));
  }

  const { kept, excluded } = applyExclusions(classified, input.excludedPaths);
  if (excluded.length > 0) {
    limitations.push(
      `${excluded.length} item(s) matched your excluded paths and were left out.`,
    );
  }

  const totalBytes = kept.reduce((sum, item) => sum + item.sizeBytes, 0);
  const selectedBytes = kept
    .filter((item) => item.selected)
    .reduce((sum, item) => sum + item.sizeBytes, 0);

  if (kept.length === 0) {
    limitations.push("No high confidence cleanup candidates were found in the scanned locations.");
  }
  if (input.categoryIds.includes("recycle-bin")) {
    limitations.push("Recycle bin items are emptied permanently and cannot be restored here.");
  }

  return {
    findings: kept,
    totalBytes,
    selectedBytes,
    skippedCount,
    excludedCount: excluded.length,
    limitations,
  };
}

function toFinding(
  candidate: RawCandidate,
  category: CleanupCategory,
  confidence: "high" | "medium",
  reason: string,
): CleanupFinding {
  const permanent = category.mode === "permanent";
  return {
    id: nextFindingId(),
    categoryId: category.id,
    path: candidate.path,
    sizeBytes: candidate.sizeBytes,
    modifiedAt: candidate.modifiedAt,
    reason,
    confidence,
    // Conservative default: permanent categories start unselected.
    selected: category.defaultSelected && !permanent,
    permanent,
  };
}

/** Recompute the selected byte total after the user changes checkboxes. */
export function sumSelected(findings: CleanupFinding[]): number {
  return findings
    .filter((finding) => finding.selected)
    .reduce((sum, finding) => sum + finding.sizeBytes, 0);
}
