import { describe, expect, it } from "vitest";
import { defaultSettings, mergeSettings, SETTINGS_VERSION } from "../src/shared/settings";

describe("mergeSettings", () => {
  it("returns full defaults for null input", () => {
    const settings = mergeSettings(null);
    expect(settings).toEqual(defaultSettings);
    expect(settings.version).toBe(SETTINGS_VERSION);
  });

  it("keeps nested defaults when fields are missing", () => {
    const settings = mergeSettings({ appearance: { theme: "light", motion: "full" } });
    expect(settings.appearance.theme).toBe("light");
    expect(settings.scan.autoCheckOnLaunch).toBe(false);
    expect(settings.cleanup.preferTrash).toBe(true);
  });

  it("preserves stored values over defaults", () => {
    const settings = mergeSettings({
      demoMode: false,
      scan: { ...defaultSettings.scan, schedule: "weekly", autoCheckOnLaunch: true },
      cleanup: {
        ...defaultSettings.cleanup,
        selectedCategoryIds: ["shader-cache"],
        excludedPaths: ["/tmp/keep"],
      },
    });
    expect(settings.demoMode).toBe(false);
    expect(settings.scan.schedule).toBe("weekly");
    expect(settings.scan.autoCheckOnLaunch).toBe(true);
    expect(settings.cleanup.selectedCategoryIds).toEqual(["shader-cache"]);
    expect(settings.cleanup.excludedPaths).toEqual(["/tmp/keep"]);
  });

  it("uses conservative cleanup defaults", () => {
    expect(defaultSettings.cleanup.selectedCategoryIds).toContain("temp-files");
    expect(defaultSettings.cleanup.selectedCategoryIds).not.toContain("recycle-bin");
    expect(defaultSettings.cleanup.selectedCategoryIds).not.toContain("browser-cache");
    expect(defaultSettings.scan.autoCheckOnLaunch).toBe(false);
    expect(defaultSettings.demoMode).toBe(true);
  });

  it("never drops privacy settings", () => {
    const settings = mergeSettings({} as never);
    expect(settings.privacy.allowUpdateChecks).toBe(true);
    expect(settings.privacy.allowMetadataLookup).toBe(true);
  });
});
