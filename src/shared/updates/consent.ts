// Install consent validation.
// The renderer shows a confirmation dialog before any install. The main
// process (and the demo engine) re-validate that consent so a dialog cannot
// be bypassed or silently swapped to a different version or source.

import type { InstallConsent, PlatformKind, UpdateItem } from "../types";
import { requiredPrivilege } from "./compat";

export interface ConsentCheck {
  ok: boolean;
  reason?: string;
}

/** Consent older than this is rejected and the dialog must be shown again. */
export const CONSENT_MAX_AGE_MS = 15 * 60 * 1000;

export function validateInstallConsent(
  consent: InstallConsent | null | undefined,
  item: UpdateItem,
  platform: PlatformKind,
  now: Date = new Date(),
): ConsentCheck {
  if (!consent) return { ok: false, reason: "Confirmation is required before installing." };
  if (consent.updateId !== item.id) {
    return { ok: false, reason: "Confirmation does not match this update." };
  }
  if (consent.shownVersion !== item.availableVersion) {
    return { ok: false, reason: "The offered version changed. Review the update again." };
  }
  if (consent.sourceLabel !== item.source.label) {
    return { ok: false, reason: "The update source changed. Review the update again." };
  }
  const confirmedAt = Date.parse(consent.confirmedAt);
  if (Number.isNaN(confirmedAt)) {
    return { ok: false, reason: "Confirmation timestamp is invalid." };
  }
  if (now.getTime() - confirmedAt > CONSENT_MAX_AGE_MS || confirmedAt - now.getTime() > 60_000) {
    return { ok: false, reason: "Confirmation expired. Confirm the install again." };
  }
  const expectedPrivilege = requiredPrivilege(item.category, platform);
  if (consent.acceptedPrivilege !== expectedPrivilege) {
    return { ok: false, reason: "Privilege requirements changed. Review the install again." };
  }
  if (!item.verified) {
    return { ok: false, reason: "This package cannot be verified, so it cannot be installed." };
  }
  return { ok: true };
}
