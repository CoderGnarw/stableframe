import { describe, expect, it } from "vitest";
import { classifyPath, isProtectedPath, normalizePath } from "../src/shared/cleanup/classify";

describe("normalizePath", () => {
  it("converts backslashes and collapses separators", () => {
    expect(normalizePath("C:\\Users\\alex\\Temp//file.txt")).toBe("C:/Users/alex/Temp/file.txt");
    expect(normalizePath("/home/alex/.cache/")).toBe("/home/alex/.cache");
  });
});

describe("classifyPath on Windows paths", () => {
  it("classifies the per-user temp directory as temp-files", () => {
    const result = classifyPath("C:/Users/alex/AppData/Local/Temp/setup.exe", "windows");
    expect(result?.categoryId).toBe("temp-files");
    expect(result?.confidence).toBe("high");
  });

  it("classifies the system temp directory", () => {
    expect(classifyPath("C:/Windows/Temp/log.txt", "windows")?.categoryId).toBe("temp-files");
  });

  it("classifies installers in Downloads as old-installers", () => {
    const result = classifyPath("C:/Users/alex/Downloads/OBS-Setup.exe", "windows");
    expect(result?.categoryId).toBe("old-installers");
  });

  it("does not classify installers outside download locations", () => {
    expect(classifyPath("C:/Games/tools/OBS-Setup.exe", "windows")).toBeNull();
  });

  it("classifies crash dumps by extension", () => {
    expect(classifyPath("C:/Users/alex/AppData/Local/CrashDumps/game.dmp", "windows")?.categoryId).toBe(
      "crash-dumps",
    );
  });

  it("classifies WER reports as crash dumps", () => {
    expect(
      classifyPath("C:/ProgramData/Microsoft/Windows/WER/ReportArchive/x/Report.wer", "windows")
        ?.categoryId,
    ).toBe("crash-dumps");
  });

  it("classifies NVIDIA shader caches", () => {
    expect(classifyPath("C:/Users/alex/AppData/Local/NVIDIA/DXCache/bin", "windows")?.categoryId).toBe(
      "shader-cache",
    );
  });

  it("classifies the recycle bin", () => {
    expect(classifyPath("C:/$Recycle.Bin/S-1-5-21/file.zip", "windows")?.categoryId).toBe(
      "recycle-bin",
    );
  });

  it("never classifies documents or saves", () => {
    expect(classifyPath("C:/Users/alex/Documents/notes.txt", "windows")).toBeNull();
    expect(classifyPath("C:/Users/alex/Saved Games/Hades/save.dat", "windows")).toBeNull();
    expect(classifyPath("C:/Users/alex/AppData/Roaming/Game/saves/profile.sav", "windows")).toBeNull();
  });

  it("never classifies system directories", () => {
    expect(classifyPath("C:/Windows/System32/drivers.sys", "windows")).toBeNull();
    expect(classifyPath("C:/Program Files/Game/data.bin", "windows")).toBeNull();
  });
});

describe("classifyPath on Linux paths", () => {
  it("classifies /tmp", () => {
    expect(classifyPath("/tmp/build-output.log", "linux")?.categoryId).toBe("temp-files");
  });

  it("classifies the XDG cache directory", () => {
    expect(classifyPath("/home/alex/.cache/mesa_shader_cache/index", "linux")?.categoryId).toBe(
      "temp-files",
    );
  });

  it("classifies browser caches", () => {
    expect(classifyPath("/home/alex/.cache/google-chrome/Default/Cache/data_1", "linux")?.categoryId).toBe(
      "browser-cache",
    );
  });

  it("classifies steam partial downloads as launcher cache", () => {
    expect(
      classifyPath("/home/alex/.local/share/Steam/steamapps/downloading/109/partial.bin", "linux")
        ?.categoryId,
    ).toBe("game-launcher-cache");
  });

  it("classifies the freedesktop trash", () => {
    expect(classifyPath("/home/alex/.local/share/Trash/files/old.run", "linux")?.categoryId).toBe(
      "recycle-bin",
    );
  });

  it("keeps the trash allowed even though it lives under .local", () => {
    expect(isProtectedPath("/home/alex/.local/share/Trash/files/old.run", "linux")).toBe(false);
  });

  it("protects user configuration and system paths", () => {
    expect(isProtectedPath("/home/alex/.config/app/settings.json", "linux")).toBe(true);
    expect(isProtectedPath("/home/alex/.ssh/id_ed25519", "linux")).toBe(true);
    expect(isProtectedPath("/etc/passwd", "linux")).toBe(true);
    expect(isProtectedPath("/usr/bin/game", "linux")).toBe(true);
    expect(isProtectedPath("/home/alex/Documents/thesis.md", "linux")).toBe(true);
  });

  it("keeps well known cache and download locations classifiable", () => {
    expect(isProtectedPath("/home/alex/.local/share/Steam/steamapps/downloading/x", "linux")).toBe(
      false,
    );
    expect(classifyPath("/home/alex/.local/share/Steam/steamapps/downloading/x", "linux")?.categoryId).toBe(
      "game-launcher-cache",
    );
  });

  it("does not classify unrelated locations", () => {
    expect(classifyPath("/home/alex/projects/my-app/build/output", "linux")).toBeNull();
    expect(classifyPath("/opt/random/file.bin", "linux")).toBeNull();
  });
});

describe("classifyPath on macOS paths", () => {
  it("classifies Library caches", () => {
    expect(classifyPath("/Users/alex/Library/Caches/com.spotify.client/blob", "macos")?.categoryId).toBe(
      "temp-files",
    );
  });

  it("classifies the per-user temp folder", () => {
    expect(classifyPath("/var/folders/zy/abc123/T/ffmpeg.log", "macos")?.categoryId).toBe(
      "temp-files",
    );
  });

  it("classifies diagnostic reports as crash dumps", () => {
    expect(
      classifyPath("/Users/alex/Library/Logs/DiagnosticReports/Game.ips", "macos")?.categoryId,
    ).toBe("crash-dumps");
  });

  it("classifies the trash", () => {
    expect(classifyPath("/Users/alex/.Trash/old.dmg", "macos")?.categoryId).toBe("recycle-bin");
  });

  it("protects system and root library locations", () => {
    expect(isProtectedPath("/System/Library/CoreServices/Finder.app", "macos")).toBe(true);
    expect(isProtectedPath("/Library/Apple/System/thing", "macos")).toBe(true);
  });
});

describe("confidence rules", () => {
  it("returns medium confidence for bare .log files outside known log folders", () => {
    const result = classifyPath("/home/alex/random/notes.log", "linux");
    expect(result?.confidence).toBe("medium");
  });

  it("returns high confidence inside known log directories", () => {
    const result = classifyPath("/home/alex/.local/share/app/logs/app.log", "linux");
    expect(result?.confidence).toBe("high");
    expect(result?.categoryId).toBe("logs");
  });

  it("refuses to classify when the platform is unknown", () => {
    expect(classifyPath("/tmp/anything", "unknown")).toBeNull();
  });

  it("returns null for empty input", () => {
    expect(classifyPath("", "linux")).toBeNull();
  });
});
