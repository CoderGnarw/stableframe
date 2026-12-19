import { describe, expect, it } from "vitest";
import { CONSENT_MAX_AGE_MS, validateInstallConsent } from "../src/shared/updates/consent";
import type { InstallConsent, UpdateItem } from "../src/shared/types";

const now = new Date("2026-12-19T12:00:00Z");

function item(overrides: Partial<UpdateItem> = {}): UpdateItem {
  return {
    id: "upd-1",
    category: "app",
    name: "VLC media player",
    publisher: "VideoLAN",
    installedVersion: "3.0.20",
    availableVersion: "3.0.21",
    source: { kind: "winget", label: "Windows Package Manager", trusted: true },
    status: "available",
    installSupport: "one-click",
    privilege: "user",
    verified: true,
    ...overrides,
  };
}

function consent(overrides: Partial<InstallConsent> = {}): InstallConsent {
  return {
    updateId: "upd-1",
    confirmedAt: now.toISOString(),
    shownVersion: "3.0.21",
    sourceLabel: "Windows Package Manager",
    acceptedPrivilege: "user",
    ...overrides,
  };
}

describe("validateInstallConsent", () => {
  it("accepts a fresh, matching confirmation", () => {
    expect(validateInstallConsent(consent(), item(), "windows", now)).toEqual({ ok: true });
  });

  it("rejects a missing confirmation", () => {
    const check = validateInstallConsent(null, item(), "windows", now);
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/required/i);
  });

  it("rejects a confirmation for a different update", () => {
    const check = validateInstallConsent(consent({ updateId: "other" }), item(), "windows", now);
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/does not match/i);
  });

  it("rejects a swapped version", () => {
    const check = validateInstallConsent(consent({ shownVersion: "9.9.9" }), item(), "windows", now);
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/version changed/i);
  });

  it("rejects a swapped source", () => {
    const check = validateInstallConsent(
      consent({ sourceLabel: "Random catalog" }),
      item(),
      "windows",
      now,
    );
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/source changed/i);
  });

  it("rejects an expired confirmation", () => {
    const stale = new Date(now.getTime() - CONSENT_MAX_AGE_MS - 1000);
    const check = validateInstallConsent(consent({ confirmedAt: stale.toISOString() }), item(), "windows", now);
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/expired/i);
  });

  it("rejects an unparseable timestamp", () => {
    const check = validateInstallConsent(consent({ confirmedAt: "not-a-date" }), item(), "windows", now);
    expect(check.ok).toBe(false);
  });

  it("rejects a privilege mismatch (admin required but user accepted)", () => {
    const check = validateInstallConsent(
      consent(),
      item({ category: "os", privilege: "admin" }),
      "windows",
      now,
    );
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/privilege/i);
  });

  it("rejects unverified packages even with valid consent", () => {
    const check = validateInstallConsent(consent(), item({ verified: false }), "windows", now);
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/cannot be verified/i);
  });

  it("matches the privilege the platform requires for the category", () => {
    const adminConsent = consent({ acceptedPrivilege: "admin" });
    const driver = item({ category: "driver", privilege: "admin" });
    expect(validateInstallConsent(adminConsent, driver, "windows", now).ok).toBe(true);
    expect(validateInstallConsent(consent({ acceptedPrivilege: "user" }), driver, "windows", now).ok).toBe(
      false,
    );
  });
});
