// Privilege planning.
// StableFrame requests elevated rights only at the moment an installation or
// system cleanup genuinely needs them, always with a user visible explanation.
// This module plans the request; it never launches an elevated process on its
// own. Platform adapters call runElevated only after consent is validated.

import type { PlatformKind, PrivilegeLevel } from "../../shared/types";

export interface PrivilegePlan {
  required: boolean;
  /** How elevation would be requested on this platform. */
  method: "none" | "pkexec" | "sudo" | "uac" | "administrator";
  /** One sentence shown in the confirmation dialog. */
  explanation: string;
}

export function planPrivilege(
  level: PrivilegeLevel,
  platform: PlatformKind,
  reason: string,
): PrivilegePlan {
  if (level === "none" || level === "user") {
    return {
      required: false,
      method: "none",
      explanation: "This action runs with your current user rights.",
    };
  }

  const safeReason = reason.trim() || "This change affects system-wide settings.";

  switch (platform) {
    case "linux":
      return {
        required: true,
        method: "pkexec",
        explanation: `Administrator approval is required. ${safeReason}`,
      };
    case "macos":
      return {
        required: true,
        method: "sudo",
        explanation: `Administrator approval is required. ${safeReason}`,
      };
    case "windows":
      return {
        required: true,
        method: "uac",
        explanation: `User Account Control will ask for approval. ${safeReason}`,
      };
    default:
      return {
        required: true,
        method: "administrator",
        explanation: `Administrator approval is required. ${safeReason}`,
      };
  }
}

/**
 * Arguments for an elevated command. The privilege helper receives the
 * program and each argument separately so nothing is concatenated into a
 * shell string.
 */
export function elevatedArgv(
  plan: PrivilegePlan,
  program: string,
  args: string[],
): { file: string; args: string[] } | null {
  if (!plan.required) return { file: program, args };
  switch (plan.method) {
    case "pkexec":
      return { file: "pkexec", args: [program, ...args] };
    case "sudo":
      return { file: "sudo", args: ["-n", program, ...args] };
    default:
      // UAC elevation goes through the platform installer flow, not argv.
      return null;
  }
}
