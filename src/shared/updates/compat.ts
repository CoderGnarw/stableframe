// Compatibility and provenance gating for update findings.
// Core rule: never recommend an update only because its version number is
// higher. Provenance must be verified and compatibility must be plausible.

import type { PrivilegeLevel, UpdateCategory, UpdateItem } from "../types";

/** Compare dotted versions numerically where possible, text where needed. */
export function compareVersions(a: string, b: string): number {
  const split = (value: string) => {
    const core = value.replace(/^v/i, "");
    const index = core.search(/[-+]/);
    if (index === -1) return { base: core, suffix: "" };
    return { base: core.slice(0, index), suffix: core.slice(index + 1) };
  };
  const leftSide = split(a);
  const rightSide = split(b);
  const partsA = leftSide.base.split(".");
  const partsB = rightSide.base.split(".");
  const length = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < length; i += 1) {
    const left = partsA[i] ?? "0";
    const right = partsB[i] ?? "0";
    const numLeft = /^\d+$/.test(left) ? Number(left) : null;
    const numRight = /^\d+$/.test(right) ? Number(right) : null;
    if (numLeft !== null && numRight !== null) {
      if (numLeft !== numRight) return numLeft < numRight ? -1 : 1;
    } else if (left !== right) {
      return left < right ? -1 : 1;
    }
  }
  // Base versions are equal: a release outranks any prerelease suffix.
  if (leftSide.suffix === rightSide.suffix) return 0;
  if (leftSide.suffix === "") return 1;
  if (rightSide.suffix === "") return -1;
  return leftSide.suffix < rightSide.suffix ? -1 : 1;
}

export function isNewerVersion(installed: string, available: string): boolean {
  return compareVersions(available, installed) > 0;
}

export interface DriverDecision {
  /** Whether StableFrame should surface this as a recommended update. */
  recommend: boolean;
  /** Short explanation shown in the UI. */
  explanation: string;
  /** True when install must stay disabled until provenance is verified. */
  blocked: boolean;
}

/**
 * Decide whether a driver update should be recommended.
 * - Unverifiable or unsigned packages are never recommended.
 * - A higher version alone is not a reason to update.
 * - Uncertain compatibility means download may be offered but install is not.
 */
export function evaluateDriverUpdate(input: {
  verified: boolean;
  signed: boolean;
  currentVersion: string | null;
  proposedVersion: string;
  compatibilityNote?: string;
  vendorKnownIssue?: string;
}): DriverDecision {
  if (!input.verified || !input.signed) {
    return {
      recommend: false,
      blocked: true,
      explanation: "Package provenance could not be verified, so this update stays blocked.",
    };
  }
  if (input.vendorKnownIssue) {
    return {
      recommend: false,
      blocked: false,
      explanation: `The provider reports a known issue: ${input.vendorKnownIssue}`,
    };
  }
  if (input.compatibilityNote && /uncertain|untested|not tested/i.test(input.compatibilityNote)) {
    return {
      recommend: false,
      blocked: false,
      explanation:
        "Compatibility is unconfirmed for this system, so the update is listed but not recommended.",
    };
  }
  if (input.currentVersion && !isNewerVersion(input.currentVersion, input.proposedVersion)) {
    return {
      recommend: false,
      blocked: false,
      explanation: "The proposed version is not newer than the installed version.",
    };
  }
  return {
    recommend: true,
    blocked: false,
    explanation: "Signed by the provider and verified against the trusted source.",
  };
}

/**
 * Privilege required to install a category of update on a platform.
 * Elevated rights are requested only at the moment of installation.
 */
export function requiredPrivilege(
  category: UpdateCategory,
  platform: "windows" | "macos" | "linux" | "unknown",
): PrivilegeLevel {
  switch (category) {
    case "os":
      return platform === "linux" ? "admin" : "admin";
    case "driver":
      return "admin";
    case "app":
      if (platform === "linux") return "admin";
      return "user";
    case "game":
      return "user";
    default:
      return "none";
  }
}

/** Items that are safe to include in a bulk "update all" action. */
export function isBulkActionSafe(item: UpdateItem): boolean {
  if (item.status !== "available" && item.status !== "failed") return false;
  if (!item.verified) return false;
  if (item.blockedReason) return false;
  // OS updates are deferred by default and never part of silent bulk actions.
  if (item.category === "os") return false;
  return item.installSupport === "one-click" || item.installSupport === "download-only";
}
