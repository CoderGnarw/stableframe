import { describe, expect, it } from "vitest";
import {
  compareVersions,
  evaluateDriverUpdate,
  isBulkActionSafe,
  isNewerVersion,
  requiredPrivilege,
} from "../src/shared/updates/compat";
import type { UpdateItem } from "../src/shared/types";

describe("compareVersions", () => {
  it("compares numeric segments", () => {
    expect(compareVersions("1.2.3", "1.2.4")).toBe(-1);
    expect(compareVersions("2.0", "1.9.9")).toBe(1);
    expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
  });

  it("handles v prefixes and missing segments", () => {
    expect(compareVersions("v1.2", "1.2.0")).toBe(0);
    expect(compareVersions("1.2", "1.2.1")).toBe(-1);
  });

  it("falls back to text comparison for non numeric segments", () => {
    expect(compareVersions("1.0-beta", "1.0-alpha")).toBe(1);
  });

  it("isNewerVersion only when available is actually higher", () => {
    expect(isNewerVersion("1.0", "1.1")).toBe(true);
    expect(isNewerVersion("1.1", "1.0")).toBe(false);
    expect(isNewerVersion("1.0", "1.0")).toBe(false);
  });
});

describe("evaluateDriverUpdate", () => {
  const base = {
    verified: true,
    signed: true,
    currentVersion: "566.36",
    proposedVersion: "572.83",
  };

  it("recommends a signed, verified, newer driver", () => {
    const decision = evaluateDriverUpdate(base);
    expect(decision.recommend).toBe(true);
    expect(decision.blocked).toBe(false);
    expect(decision.explanation).toMatch(/verified/i);
  });

  it("blocks unverified packages", () => {
    const decision = evaluateDriverUpdate({ ...base, verified: false });
    expect(decision.recommend).toBe(false);
    expect(decision.blocked).toBe(true);
    expect(decision.explanation).toMatch(/verified/i);
  });

  it("blocks unsigned packages", () => {
    const decision = evaluateDriverUpdate({ ...base, signed: false });
    expect(decision.blocked).toBe(true);
  });

  it("does not recommend when the provider reports a known issue", () => {
    const decision = evaluateDriverUpdate({ ...base, vendorKnownIssue: "black screen on sleep" });
    expect(decision.recommend).toBe(false);
    expect(decision.blocked).toBe(false);
    expect(decision.explanation).toContain("black screen on sleep");
  });

  it("does not recommend when compatibility is uncertain", () => {
    const decision = evaluateDriverUpdate({
      ...base,
      compatibilityNote: "Untested on this laptop configuration.",
    });
    expect(decision.recommend).toBe(false);
    expect(decision.blocked).toBe(false);
  });

  it("does not recommend a version that is not actually newer", () => {
    const decision = evaluateDriverUpdate({ ...base, proposedVersion: "566.36" });
    expect(decision.recommend).toBe(false);
    expect(decision.explanation).toMatch(/not newer/i);
  });

  it("allows install when no previous version is known", () => {
    const decision = evaluateDriverUpdate({ ...base, currentVersion: null });
    expect(decision.recommend).toBe(true);
  });
});

describe("requiredPrivilege", () => {
  it("always requires admin for drivers and OS updates", () => {
    expect(requiredPrivilege("driver", "windows")).toBe("admin");
    expect(requiredPrivilege("os", "linux")).toBe("admin");
    expect(requiredPrivilege("os", "macos")).toBe("admin");
  });

  it("keeps games at user level", () => {
    expect(requiredPrivilege("game", "windows")).toBe("user");
    expect(requiredPrivilege("game", "linux")).toBe("user");
  });

  it("varies by platform for apps", () => {
    expect(requiredPrivilege("app", "windows")).toBe("user");
    expect(requiredPrivilege("app", "linux")).toBe("admin");
    expect(requiredPrivilege("app", "macos")).toBe("user");
  });
});

describe("isBulkActionSafe", () => {
  const item: UpdateItem = {
    id: "x",
    category: "app",
    name: "VLC",
    publisher: "VideoLAN",
    installedVersion: "3.0.20",
    availableVersion: "3.0.21",
    source: { kind: "winget", label: "winget", trusted: true },
    status: "available",
    installSupport: "one-click",
    privilege: "user",
    verified: true,
  };

  it("accepts verified one-click items", () => {
    expect(isBulkActionSafe(item)).toBe(true);
  });

  it("rejects OS updates", () => {
    expect(isBulkActionSafe({ ...item, category: "os" })).toBe(false);
  });

  it("rejects unverified items", () => {
    expect(isBulkActionSafe({ ...item, verified: false })).toBe(false);
  });

  it("rejects blocked items", () => {
    expect(isBulkActionSafe({ ...item, status: "blocked", blockedReason: "bad sig" })).toBe(false);
  });

  it("rejects external or display-only installs", () => {
    expect(isBulkActionSafe({ ...item, installSupport: "open-external" })).toBe(false);
    expect(isBulkActionSafe({ ...item, installSupport: "none" })).toBe(false);
  });

  it("rejects in-flight or completed items", () => {
    expect(isBulkActionSafe({ ...item, status: "downloading" })).toBe(false);
    expect(isBulkActionSafe({ ...item, status: "installed" })).toBe(false);
  });

  it("allows retrying failed items", () => {
    expect(isBulkActionSafe({ ...item, status: "failed" })).toBe(true);
  });
});
