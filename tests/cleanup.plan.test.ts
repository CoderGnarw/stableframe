import { beforeEach, describe, expect, it } from "vitest";
import { buildCleanupPlan, resetFindingIds } from "../src/shared/cleanup/plan";

const now = new Date("2026-12-19T12:00:00Z");

function run(overrides: Partial<Parameters<typeof buildCleanupPlan>[0]>) {
  return buildCleanupPlan({
    platform: "linux",
    categoryIds: ["temp-files", "logs"],
    excludedPaths: [],
    candidates: [],
    now,
    ...overrides,
  });
}

beforeEach(() => {
  resetFindingIds();
});

describe("buildCleanupPlan", () => {
  const candidates = [
    { path: "/tmp/a.log", sizeBytes: 100 },
    { path: "/tmp/build/out.bin", sizeBytes: 500 },
    { path: "/home/alex/.cache/app/blob", sizeBytes: 200 },
    { path: "/home/alex/Documents/keep.txt", sizeBytes: 50 },
    { path: "/home/alex/random/notes.log", sizeBytes: 30 },
    { path: "/home/alex/Downloads/tool.exe", sizeBytes: 400 },
  ];

  it("only includes findings from selected categories", () => {
    const result = run({ candidates, categoryIds: ["temp-files"] });
    expect(result.findings.every((finding) => finding.categoryId === "temp-files")).toBe(true);
    expect(result.findings.some((finding) => finding.categoryId === "logs")).toBe(false);
  });

  it("excludes medium confidence findings by default", () => {
    const result = run({ candidates });
    expect(result.findings.some((finding) => finding.path === "/home/alex/random/notes.log")).toBe(
      false,
    );
    expect(result.skippedCount).toBeGreaterThan(0);
  });

  it("includes medium confidence findings when explicitly requested", () => {
    const result = run({ candidates, includeMediumConfidence: true });
    expect(result.findings.some((finding) => finding.path === "/home/alex/random/notes.log")).toBe(
      true,
    );
  });

  it("never produces findings for protected locations", () => {
    const result = run({ candidates, includeMediumConfidence: true });
    expect(result.findings.some((finding) => finding.path.includes("/Documents/"))).toBe(false);
  });

  it("applies exclusions and reports them as a limitation", () => {
    const result = run({
      candidates,
      excludedPaths: ["/home/alex/.cache"],
    });
    expect(result.findings.some((finding) => finding.path.includes(".cache"))).toBe(false);
    expect(result.excludedCount).toBeGreaterThan(0);
    expect(result.limitations.some((text) => text.includes("excluded paths"))).toBe(true);
  });

  it("marks permanent categories as unselected by default", () => {
    const result = run({
      platform: "linux",
      categoryIds: ["recycle-bin"],
      candidates: [{ path: "/home/alex/.local/share/Trash/files/x.zip", sizeBytes: 10 }],
      includeMediumConfidence: true,
    });
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.permanent).toBe(true);
    expect(result.findings[0]?.selected).toBe(false);
  });

  it("selects default low risk categories by default", () => {
    const result = run({
      candidates: [{ path: "/tmp/thing.txt", sizeBytes: 10 }],
    });
    expect(result.findings[0]?.selected).toBe(true);
  });

  it("computes total and selected byte sums", () => {
    const result = run({
      candidates,
      excludedPaths: ["/home/alex/.cache"],
      includeMediumConfidence: true,
    });
    const expectedTotal = result.findings.reduce((sum, finding) => sum + finding.sizeBytes, 0);
    expect(result.totalBytes).toBe(expectedTotal);
    const expectedSelected = result.findings
      .filter((finding) => finding.selected)
      .reduce((sum, finding) => sum + finding.sizeBytes, 0);
    expect(result.selectedBytes).toBe(expectedSelected);
  });

  it("adds a limitation when nothing is found", () => {
    const result = run({ candidates: [] });
    expect(result.findings).toHaveLength(0);
    expect(result.limitations.some((text) => text.includes("No high confidence"))).toBe(true);
  });

  it("warns that recycle bin items are permanent", () => {
    const result = run({
      categoryIds: ["recycle-bin"],
      candidates: [{ path: "/home/alex/.local/share/Trash/files/a", sizeBytes: 1 }],
    });
    expect(result.limitations.some((text) => text.includes("permanently"))).toBe(true);
  });

  it("gives deterministic ids after a reset", () => {
    const first = run({ candidates: [{ path: "/tmp/a", sizeBytes: 1 }] });
    resetFindingIds();
    const second = run({ candidates: [{ path: "/tmp/a", sizeBytes: 1 }] });
    expect(first.findings[0]?.id).toBe(second.findings[0]?.id);
  });

  it("produces explainable reasons for every finding", () => {
    const result = run({ candidates, includeMediumConfidence: true });
    for (const finding of result.findings) {
      expect(finding.reason.length).toBeGreaterThan(8);
      expect(finding.confidence === "high" || finding.confidence === "medium").toBe(true);
    }
  });
});
