import { describe, expect, it } from "vitest";
import {
  parseAptUpgradable,
  parseDnfUpdates,
  parseFlatpakUpdates,
  parseJsonManifest,
  parsePacmanUpdates,
  parseSoftwareUpdateList,
  parseWingetUpgradeTable,
} from "../src/shared/updates/parse";

describe("parseJsonManifest", () => {
  it("parses a valid manifest", () => {
    const text = JSON.stringify({
      updates: [
        {
          name: "VLC media player",
          version: "3.0.21",
          installed: "3.0.20",
          publisher: "VideoLAN",
          sizeBytes: 42 * 1024 * 1024,
          releaseDate: "2026-11-20",
          id: "vlc",
        },
      ],
    });
    const result = parseJsonManifest(text);
    expect(result.errors).toHaveLength(0);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      name: "VLC media player",
      availableVersion: "3.0.21",
      installedVersion: "3.0.20",
      sourceId: "vlc",
    });
  });

  it("rejects invalid JSON", () => {
    const result = parseJsonManifest("{not json");
    expect(result.items).toHaveLength(0);
    expect(result.errors[0]).toMatch(/valid JSON/i);
  });

  it("rejects a missing updates array", () => {
    const result = parseJsonManifest(JSON.stringify({ foo: 1 }));
    expect(result.errors[0]).toMatch(/updates/i);
  });

  it("reports entries without a name or version instead of guessing", () => {
    const result = parseJsonManifest(
      JSON.stringify({ updates: [{ name: "NoVersion" }, { version: "1.0" }, null] }),
    );
    expect(result.items).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThanOrEqual(3);
  });

  it("ignores unknown fields and clamps long values", () => {
    const result = parseJsonManifest(
      JSON.stringify({
        updates: [
          { name: "A".repeat(500), version: "1.0", evil: "<script>alert(1)</script>" },
        ],
      }),
    );
    expect(result.items[0]?.name.length).toBe(300);
    expect(result.items[0]).not.toHaveProperty("evil");
  });
});

describe("parseAptUpgradable", () => {
  it("parses apt list output", () => {
    const text = [
      "Listing... Done",
      "firefox/stable 134.0.1 amd64 [upgradable from: 133.0.3]",
      "vlc/stable 3.0.21-0+deb12u1 amd64 [upgradable from: 3.0.20-0+deb12u1]",
    ].join("\n");
    const result = parseAptUpgradable(text);
    expect(result.errors).toHaveLength(0);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      name: "firefox",
      availableVersion: "134.0.1",
      installedVersion: "133.0.3",
    });
  });

  it("skips warnings and unknown lines", () => {
    const result = parseAptUpgradable("WARNING: apt does not have a stable CLI interface\n");
    expect(result.items).toHaveLength(0);
    expect(result.errors).toHaveLength(0);
  });
});

describe("parsePacmanUpdates", () => {
  it("parses pacman -Qu output", () => {
    const result = parsePacmanUpdates("linux 6.7.1.arch1-1 -> 6.7.2.arch1-1\nmesa 24.0-1 -> 24.1-1\n");
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      name: "linux",
      installedVersion: "6.7.1.arch1-1",
      availableVersion: "6.7.2.arch1-1",
    });
  });

  it("reports malformed lines as errors", () => {
    const result = parsePacmanUpdates("totally broken line");
    expect(result.items).toHaveLength(0);
    expect(result.errors).toHaveLength(1);
  });
});

describe("parseDnfUpdates", () => {
  it("parses dnf check-update output and skips headers", () => {
    const text = [
      "Last metadata expiration check: 1:00:00 ago.",
      "",
      "firefox.x86_64  134.0.1-1.fc41  updates",
      "kernel.x86_64   6.12.5-200.fc41 updates",
    ].join("\n");
    const result = parseDnfUpdates(text);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]?.availableVersion).toBe("134.0.1-1.fc41");
    expect(result.items[0]?.name).toBe("firefox");
  });
});

describe("parseFlatpakUpdates", () => {
  it("parses flatpak remote-ls columns", () => {
    const text = [
      "Ref                             Branch  Version  Age",
      "org.mozilla.firefox             stable  134.0.1  2 days",
      "org.obsproject.Studio           stable  31.0.3   5 days",
    ].join("\n");
    const result = parseFlatpakUpdates(text);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      name: "firefox",
      availableVersion: "134.0.1",
    });
    expect(result.items[1]?.name).toBe("Studio");
  });
});

describe("parseWingetUpgradeTable", () => {
  it("parses winget upgrade rows", () => {
    const text = [
      "Name                    Id                         Version    Available  Source",
      "-------------------------------------------------------------------------------",
      "VLC media player        VideoLAN.VLC               3.0.20     3.0.21     winget",
      "7-Zip                   7zip.7zip                  23.01      24.09      winget",
    ].join("\n");
    const result = parseWingetUpgradeTable(text);
    expect(result.errors).toHaveLength(0);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      name: "VLC media player",
      sourceId: "VideoLAN.VLC",
      installedVersion: "3.0.20",
      availableVersion: "3.0.21",
    });
  });

  it("skips the separator and header rows", () => {
    const result = parseWingetUpgradeTable("---\nName Id Version Available Source\n");
    expect(result.items).toHaveLength(0);
  });
});

describe("parseSoftwareUpdateList", () => {
  it("parses softwareupdate --list output", () => {
    const text = [
      "Software Update found the following new or updated software:",
      "* Label: macOS-15.3-24D60",
      "\tTitle: macOS 15.3, Version: 15.3, Size: 3400.0M, Recommended: YES,",
      "* Label: Safari-18.3",
      "\tTitle: Safari, Version: 18.3, Size: 210.0M, Recommended: YES,",
    ].join("\n");
    const result = parseSoftwareUpdateList(text);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      name: "macOS 15.3",
      availableVersion: "15.3",
      sourceId: "macOS-15.3-24D60",
    });
    expect(result.items[0]?.sizeBytes).toBe(Math.round(3400 * 1024 ** 2));
  });

  it("treats 'no new software' as a valid empty result", () => {
    const result = parseSoftwareUpdateList("No new software available.\n");
    expect(result.items).toHaveLength(0);
    expect(result.errors).toHaveLength(0);
  });

  it("reports unparseable non-empty output", () => {
    const result = parseSoftwareUpdateList("mystery output with words");
    expect(result.errors.length).toBeGreaterThan(0);
  });
});
