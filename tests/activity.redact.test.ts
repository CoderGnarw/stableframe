import { describe, expect, it } from "vitest";
import {
  clipText,
  looksLikeFileContent,
  redactPath,
  redactText,
  safeDetail,
  safeTitle,
} from "../src/shared/activity/redact";

describe("redactPath", () => {
  it("replaces the home directory with a tilde", () => {
    expect(redactPath("/home/alex/.cache/file", "/home/alex")).toBe("~/.cache/file");
    expect(redactPath("/Users/alex/Library/Caches/x", "/Users/alex")).toBe("~/Library/Caches/x");
  });

  it("leaves other users' paths visible but not expanded", () => {
    expect(redactPath("/home/other/file", "/home/alex")).toBe("/home/other/file");
  });

  it("returns the path unchanged when no home is provided", () => {
    expect(redactPath("/tmp/x", undefined)).toBe("/tmp/x");
  });
});

describe("redactText", () => {
  it("removes email addresses", () => {
    expect(redactText("contact user@example.com for help")).toBe("contact [email] for help");
  });

  it("removes token-like assignments", () => {
    const output = redactText('api_key: "super-secret-value" and done');
    expect(output).not.toContain("super-secret-value");
    expect(output).toContain("[redacted]");
  });

  it("removes long hex strings such as hashes or identifiers", () => {
    const hex = "a".repeat(64);
    expect(redactText(`hash ${hex} end`)).toBe("hash [hash] end");
  });

  it("keeps ordinary text intact", () => {
    expect(redactText("Downloaded 12 updates from APT")).toBe(
      "Downloaded 12 updates from APT",
    );
  });
});

describe("log entry helpers", () => {
  it("clips long titles", () => {
    const title = safeTitle("x".repeat(500));
    expect(title.length).toBeLessThanOrEqual(120);
  });

  it("normalizes whitespace and redacts details", () => {
    const detail = safeDetail("  line1\n\nline2 by someone@mail.com  ", "/home/alex");
    expect(detail).not.toContain("\n");
    expect(detail).toContain("[email]");
  });

  it("flags content that looks like raw file bodies", () => {
    expect(looksLikeFileContent("single line summary")).toBe(false);
    expect(looksLikeFileContent("line1\nline2\nline3\nline4")).toBe(true);
  });

  it("clips at the limit with an ellipsis", () => {
    expect(clipText("abcdefghij", 5)).toBe("abcd…");
    expect(clipText("short", 50)).toBe("short");
  });
});
