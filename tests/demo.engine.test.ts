import { describe, expect, it } from "vitest";
import { DemoEngine, DemoError } from "../src/shared/demo/engine";
import { buildDemoData } from "../src/shared/demo/data";
import { classifyPath, isProtectedPath } from "../src/shared/cleanup/classify";
import type { InstallConsent } from "../src/shared/types";

function engine(online = true): DemoEngine {
  return new DemoEngine({ platform: "linux", isOnline: () => online });
}

function consentFor(
  id: string,
  version: string,
  sourceLabel: string,
  privilege: InstallConsent["acceptedPrivilege"] = "user",
): InstallConsent {
  return {
    updateId: id,
    confirmedAt: new Date().toISOString(),
    shownVersion: version,
    sourceLabel,
    acceptedPrivilege: privilege,
  };
}

describe("DemoEngine labeling", () => {
  it("marks every overview as demo data", () => {
    const overview = engine().getOverview();
    expect(overview.demo).toBe(true);
    expect(overview.volumes.length).toBeGreaterThan(0);
    expect(overview.hardware.note).toMatch(/not collected/i);
  });

  it("returns demo library scans with limitations", async () => {
    const scan = await engine().scanGames();
    expect(scan.demo).toBe(true);
    expect(scan.games.length).toBeGreaterThan(0);
    expect(scan.limitations.length).toBeGreaterThan(0);
    expect(scan.launchers.some((launcher) => launcher.support === "external")).toBe(true);
  });
});

describe("DemoEngine offline behavior", () => {
  it("refuses update checks while offline", async () => {
    await expect(engine(false).checkUpdates(["app"])).rejects.toMatchObject({ code: "offline" });
  });

  it("refuses downloads while offline", async () => {
    await expect(engine(false).downloadUpdate("upd-app-firefox")).rejects.toMatchObject({
      code: "offline",
    });
  });

  it("allows cleanup scans while offline", async () => {
    const result = await engine(false).scanCleanup(["temp-files"], []);
    expect(result.findings.length).toBeGreaterThan(0);
  });
});

describe("DemoEngine update flow", () => {
  it("checks updates per category with progress", async () => {
    const progress: number[] = [];
    const result = await engine().checkUpdates(["driver"], {
      onProgress: (percent) => progress.push(percent),
    });
    expect(result.demo).toBe(true);
    expect(result.items.every((item) => item.category === "driver")).toBe(true);
    expect(progress.at(-1)).toBe(100);
    expect(result.failures.length).toBeGreaterThan(0);
  });

  it("downloads with progress and flips status", async () => {
    const target = engine();
    const item = await target.downloadUpdate("upd-app-firefox", {
      onProgress: () => undefined,
    });
    expect(item.status).toBe("downloaded");
    expect(item.progress).toBe(100);
  });

  it("cancels a download through the abort signal", async () => {
    const controller = new AbortController();
    const promise = engine().downloadUpdate("upd-app-firefox", {
      signal: controller.signal,
      onProgress: (percent) => {
        if (percent >= 5) controller.abort();
      },
    });
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
  });

  it("installs only with valid consent", async () => {
    const target = engine();
    await expect(
      target.installUpdate(
        "upd-app-firefox",
        consentFor("upd-app-firefox", "9.9.9", "APT (system packages)", "admin"),
      ),
    ).rejects.toMatchObject({ code: "consent" });

    // Wrong privilege level is rejected even with the right version.
    await expect(
      target.installUpdate(
        "upd-app-firefox",
        consentFor("upd-app-firefox", "134.0.1", "APT (system packages)", "user"),
      ),
    ).rejects.toMatchObject({ code: "consent" });

    const item = await target.installUpdate(
      "upd-app-firefox",
      consentFor("upd-app-firefox", "134.0.1", "APT (system packages)", "admin"),
    );
    expect(item.status).toBe("installed");
    expect(item.installedVersion).toBe("134.0.1");
  });

  it("refuses to install blocked or unverified items", async () => {
    const bad = consentFor("upd-drv-unknown", "2.3.1", "Third-party catalog (unverified)");
    await expect(engine().installUpdate("upd-drv-unknown", bad)).rejects.toMatchObject({
      code: "blocked",
    });
  });

  it("reports unknown update ids", async () => {
    await expect(engine().downloadUpdate("nope")).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("DemoEngine cleanup flow", () => {
  it("produces only high confidence, explainable findings", async () => {
    const scan = await engine().scanCleanup(["temp-files", "logs", "crash-dumps"], []);
    expect(scan.demo).toBe(true);
    expect(scan.findings.length).toBeGreaterThan(0);
    for (const finding of scan.findings) {
      expect(finding.confidence).toBe("high");
      expect(finding.reason.length).toBeGreaterThan(8);
      expect(classifyPath(finding.path, "linux")?.categoryId).toBe(finding.categoryId);
      expect(isProtectedPath(finding.path, "linux")).toBe(false);
    }
  });

  it("applies exclusions passed from settings", async () => {
    const withExclusion = await engine().scanCleanup(["temp-files"], ["/home/alex/.cache"]);
    expect(withExclusion.findings.some((finding) => finding.path.includes("/.cache/"))).toBe(false);
    expect(withExclusion.excludedPaths).toEqual(["/home/alex/.cache"]);
  });

  it("requires a current scan and a real selection", async () => {
    const target = engine();
    await expect(
      target.applyCleanup({
        scanId: "stale",
        findingIds: ["x"],
        confirmedCategoryIds: ["temp-files"],
        acknowledgedPermanent: false,
      }),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("requires acknowledgment before permanent items", async () => {
    const target = engine();
    const scan = await target.scanCleanup(["recycle-bin"], []);
    const permanent = scan.findings.find((finding) => finding.permanent);
    expect(permanent).toBeTruthy();
    await expect(
      target.applyCleanup({
        scanId: scan.scanId,
        findingIds: [permanent!.id],
        confirmedCategoryIds: ["recycle-bin"],
        acknowledgedPermanent: false,
      }),
    ).rejects.toMatchObject({ code: "consent" });
  });

  it("runs the full scan, apply, and restore roundtrip", async () => {
    const target = engine();
    const scan = await target.scanCleanup(["temp-files"], []);
    const chosen = scan.findings.slice(0, 3);
    expect(chosen).toHaveLength(3);

    const result = await target.applyCleanup({
      scanId: scan.scanId,
      findingIds: chosen.map((finding) => finding.id),
      confirmedCategoryIds: ["temp-files"],
      acknowledgedPermanent: false,
    });
    expect(result.demo).toBe(true);
    expect(result.removedCount + result.failures.length).toBe(chosen.length);
    expect(result.restoreSupported).toBe(true);

    const rescan = await target.scanCleanup(["temp-files"], []);
    for (const finding of chosen) {
      expect(rescan.findings.some((entry) => entry.path === finding.path)).toBe(false);
    }

    const restored = await target.restoreCleanup(result.batchId);
    expect(restored.restoredCount).toBe(result.removedCount);

    const afterRestore = await target.scanCleanup(["temp-files"], []);
    for (const finding of chosen) {
      expect(afterRestore.findings.some((entry) => entry.path === finding.path)).toBe(true);
    }
  });

  it("rejects items outside the confirmed categories", async () => {
    const target = engine();
    const scan = await target.scanCleanup(["temp-files", "logs"], []);
    const logFinding = scan.findings.find((finding) => finding.categoryId === "logs");
    expect(logFinding).toBeTruthy();
    await expect(
      target.applyCleanup({
        scanId: scan.scanId,
        findingIds: [logFinding!.id],
        confirmedCategoryIds: ["temp-files"],
        acknowledgedPermanent: false,
      }),
    ).rejects.toMatchObject({ code: "conflict" });
  });
});

describe("buildDemoData", () => {
  it("never turns a protected location into a finding", () => {
    // The dataset deliberately includes protected examples (documents, saves,
    // videos) to prove the classifier refuses them.
    for (const platform of ["linux", "windows", "macos"] as const) {
      const data = buildDemoData(platform);
      for (const candidate of data.cleanupCandidates) {
        if (isProtectedPath(candidate.path, platform)) {
          expect(classifyPath(candidate.path, platform)).toBeNull();
        }
      }
    }
  });

  it("includes candidates that classify as high confidence junk", () => {
    const data = buildDemoData("linux");
    const classifiable = data.cleanupCandidates.filter(
      (candidate) => classifyPath(candidate.path, "linux")?.confidence === "high",
    );
    expect(classifiable.length).toBeGreaterThanOrEqual(10);
  });

  it("keeps external launchers labeled honestly", () => {
    const data = buildDemoData("windows");
    const epic = data.launchers.find((launcher) => launcher.id === "epic");
    expect(epic?.support).toBe("external");
    expect(epic?.coverageNote.length).toBeGreaterThan(10);
    expect(data.launchers.some((launcher) => launcher.support === "unsupported")).toBe(false);
  });

  it("includes at least one blocked driver example", () => {
    const data = buildDemoData("windows");
    const blocked = data.updates.filter((item) => item.status === "blocked");
    expect(blocked.length).toBeGreaterThanOrEqual(1);
    expect(blocked.every((item) => item.verified === false)).toBe(true);
    expect(blocked[0]?.blockedReason).toBeTruthy();
  });
});

describe("DemoError", () => {
  it("carries a machine readable code", () => {
    const error = new DemoError("blocked", "no");
    expect(error.code).toBe("blocked");
    expect(error.name).toBe("DemoError");
  });
});
