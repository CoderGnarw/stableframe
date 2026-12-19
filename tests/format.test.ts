import { describe, expect, it } from "vitest";
import { cleanErrorMessage } from "../src/shared/format";

describe("cleanErrorMessage", () => {
  it("strips Electron's invoke error prefix", () => {
    expect(
      cleanErrorMessage("Error invoking remote method 'updates:check': Error: Something failed."),
    ).toBe("Something failed.");
  });

  it("keeps plain messages untouched", () => {
    expect(cleanErrorMessage("Only https and steam links can be opened.")).toBe(
      "Only https and steam links can be opened.",
    );
  });

  it("strips a leading Error: from non invoke wrappers", () => {
    expect(cleanErrorMessage("Error: plain failure")).toBe("plain failure");
  });
});
