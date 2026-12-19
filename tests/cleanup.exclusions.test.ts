import { describe, expect, it } from "vitest";
import {
  applyExclusions,
  isExcluded,
  patternToRegExp,
  validateExclusionPattern,
} from "../src/shared/cleanup/exclusions";

describe("validateExclusionPattern", () => {
  it("accepts absolute posix paths", () => {
    const result = validateExclusionPattern("/home/alex/Projects");
    expect(result.ok).toBe(true);
    expect(result.pattern).toBe("/home/alex/Projects");
  });

  it("accepts windows drive paths", () => {
    const result = validateExclusionPattern("C:\\Users\\alex\\Videos");
    expect(result.ok).toBe(true);
    expect(result.pattern).toBe("C:/Users/alex/Videos");
  });

  it("rejects relative paths", () => {
    const result = validateExclusionPattern("relative/path");
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/absolute/i);
  });

  it("rejects parent traversal segments", () => {
    expect(validateExclusionPattern("/home/alex/../secrets").ok).toBe(false);
    expect(validateExclusionPattern("/home/alex/..").ok).toBe(false);
  });

  it("rejects null bytes and empty input", () => {
    expect(validateExclusionPattern("").ok).toBe(false);
    expect(validateExclusionPattern("/tmp/\0evil").ok).toBe(false);
  });

  it("rejects overly long paths", () => {
    expect(validateExclusionPattern(`/${"a".repeat(1200)}`).ok).toBe(false);
  });
});

describe("patternToRegExp", () => {
  it("matches the directory itself and everything below", () => {
    const re = patternToRegExp("/home/alex/.cache");
    expect(re.test("/home/alex/.cache")).toBe(true);
    expect(re.test("/home/alex/.cache/google-chrome/Default/Cache/data")).toBe(true);
    expect(re.test("/home/alex/.cacheother/file")).toBe(false);
    expect(re.test("/home/alex/projects/.cache/file")).toBe(false);
  });

  it("supports single star inside a segment", () => {
    const re = patternToRegExp("/data/logs-*.tmp");
    expect(re.test("/data/logs-2026.tmp")).toBe(true);
    expect(re.test("/data/logs-2026.tmp/child")).toBe(true);
    expect(re.test("/data/logs-x-y.tmp")).toBe(true);
    expect(re.test("/data/logs2026.tmp")).toBe(false);
    expect(re.test("/data/other/file.tmp")).toBe(false);
  });

  it("supports double star across directories", () => {
    const re = patternToRegExp("/home/*/download");
    expect(re.test("/home/alex/download")).toBe(true);
  });

  it("escapes regex metacharacters", () => {
    const re = patternToRegExp("/data/file(1).txt");
    expect(re.test("/data/file(1).txt")).toBe(true);
    expect(re.test("/data/fileX1.txt")).toBe(false);
  });

  it("treats regex metacharacters as literals instead of throwing", () => {
    const re = patternToRegExp("/data/[unclosed");
    expect(re.test("/data/[unclosed")).toBe(true);
    expect(re.test("/data/anything")).toBe(false);
  });
});

describe("isExcluded and applyExclusions", () => {
  const patterns = ["/home/alex/keep-me", "/tmp/special-*"];

  it("matches against any pattern", () => {
    expect(isExcluded("/home/alex/keep-me/nested/file", patterns)).toBe(true);
    expect(isExcluded("/tmp/special-1/file", patterns)).toBe(true);
    expect(isExcluded("/tmp/other/file", patterns)).toBe(false);
  });

  it("returns false for an empty pattern list", () => {
    expect(isExcluded("/tmp/anything", [])).toBe(false);
  });

  it("never throws on a stored invalid pattern", () => {
    expect(isExcluded("/tmp/x", ["[unclosed"])).toBe(false);
  });

  it("splits items into kept and excluded", () => {
    const items = [
      { path: "/home/alex/keep-me/a" },
      { path: "/tmp/other/b" },
      { path: "/tmp/special-2/c" },
    ];
    const { kept, excluded } = applyExclusions(items, patterns);
    expect(kept.map((item) => item.path)).toEqual(["/tmp/other/b"]);
    expect(excluded).toHaveLength(2);
  });
});
