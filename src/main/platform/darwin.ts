// macOS adapter: real, read-only detection through documented commands.
// Software updates come from softwareupdate, app updates from Homebrew when
// installed, game libraries from local Steam manifests. Driver updates are
// not offered: Apple ships them through macOS updates.

import { promises as fs } from "node:fs";
import * as path from "node:path";
import type {
  AdapterCapabilities,
  CleanupApplyRequest,
  CleanupApplyResult,
  CleanupCategory,
  CleanupRestoreResult,
  CleanupScanResult,
  GameEntry,
  GameLibraryScan,
  HardwareSummary,
  InstallConsent,
  LauncherInfo,
  ProgressHandle,
  StorageVolume,
  SystemOverview,
  UpdateCategory,
  UpdateCheckResult,
  UpdateItem,
} from "../../shared/types";
import { categoriesForPlatform } from "../../shared/cleanup/categories";
import { validateInstallConsent } from "../../shared/updates/consent";
import { requiredPrivilege } from "../../shared/updates/compat";
import { parseSoftwareUpdateList } from "../../shared/updates/parse";
import { restoreQuarantineBatch } from "../engine/cleanupRunner";
import { CommandError, runCommand, which } from "../engine/process";
import {
  performCleanupApply,
  performCleanupScan,
  quarantineDirFor,
  resolveReviewedFindings,
} from "./cleanupSupport";
import { parseAppManifest, parseLibraryFolders, steamUpdateAvailable } from "./steam";
import { AdapterError, type AdapterDeps, type SystemAdapter } from "./types";

export class DarwinAdapter implements SystemAdapter {
  readonly id = "darwin" as const;
  readonly demo = false;
  private readonly deps: AdapterDeps;
  private lastScan: CleanupScanResult | null = null;
  private lastScanAt: string | null = null;

  constructor(deps: AdapterDeps) {
    this.deps = deps;
  }

  get capabilities(): AdapterCapabilities {
    return {
      gameLibraries: "partial",
      appUpdates: "partial",
      osUpdates: "partial",
      driverUpdates: "none",
      cleanup: "partial",
      notes: [
        "Game libraries: Steam manifests are read locally; other launchers are detected but not read yet.",
        "App updates: shown from Homebrew casks when brew is installed, otherwise listed as open-external.",
        "OS updates: read from the documented softwareupdate command. Install runs in Software Update.",
        "Driver updates are not offered. Apple delivers drivers inside macOS updates.",
        "Cleanup scans known cache, temp, download, and trash locations only.",
      ],
    };
  }

  async getOverview(): Promise<SystemOverview> {
    const [productName, productVersion, hardware, volumes] = await Promise.all([
      this.runText("sw_vers", ["-productName"], "macOS"),
      this.runText("sw_vers", ["-productVersion"], "Unknown"),
      this.readHardware(),
      this.readVolumes(),
    ]);

    return {
      platform: "macos",
      osName: productName.trim(),
      osVersion: productVersion.trim(),
      kernel: await this.runText("uname", ["-r"], undefined).catch(() => undefined),
      hardware,
      volumes,
      lastScanAt: this.lastScanAt,
      pendingMaintenance: [],
      uptimeSeconds: undefined,
      demo: false,
    };
  }

  private async runText(
    file: string,
    args: string[],
    fallback: string | undefined,
    timeoutMs = 6_000,
  ): Promise<string> {
    try {
      const result = await runCommand(file, args, { timeoutMs, maxBuffer: 256 * 1024 });
      return result.code === 0 ? result.stdout : (fallback ?? "");
    } catch {
      return fallback ?? "";
    }
  }

  private async readHardware(): Promise<HardwareSummary> {
    const cpu = (await this.runText("sysctl", ["-n", "machdep.cpu.brand_string"], "Unknown processor")).trim();
    const memoryRaw = await this.runText("sysctl", ["-n", "hw.memsize"], "0");
    const memoryTotalBytes = Number.parseInt(memoryRaw.trim(), 10) || 0;

    const gpu: string[] = [];
    try {
      const result = await runCommand("system_profiler", ["SPDisplaysDataType", "-json"], {
        timeoutMs: 10_000,
        maxBuffer: 512 * 1024,
      });
      if (result.code === 0) {
        const parsed = JSON.parse(result.stdout) as {
          SPDisplaysDataType?: { spdisplays_ndrvs?: { spprv_model?: string; spdisplays_vendor?: string }[] }[];
        };
        for (const entry of parsed.SPDisplaysDataType ?? []) {
          for (const device of entry.spdisplays_ndrvs ?? []) {
            const model = device.spprv_model ?? device.spdisplays_vendor;
            if (model) gpu.push(model);
          }
        }
      }
    } catch {
      /* profiler output varies; empty list is honest */
    }

    return {
      cpu,
      gpu: gpu.length > 0 ? gpu : ["Unknown graphics adapter"],
      memoryTotalBytes,
      note: "Serial numbers and identifiers are not collected.",
    };
  }

  private async readVolumes(): Promise<StorageVolume[]> {
    const volumes: StorageVolume[] = [];
    try {
      const result = await runCommand("df", ["-kP"], { timeoutMs: 5_000, maxBuffer: 128 * 1024 });
      if (result.code !== 0) return volumes;
      for (const line of result.stdout.split("\n").slice(1)) {
        const columns = line.trim().split(/\s+/);
        if (columns.length < 6) continue;
        const [source, blocks, , available, , mount] = columns;
        if (!source || !mount || mount.startsWith("/System/Volumes/Data")) continue;
        const totalBytes = Number(blocks) * 1024;
        const freeBytes = Number(available) * 1024;
        if (!Number.isFinite(totalBytes) || totalBytes <= 0) continue;
        if (mount === "/") {
          volumes.push({ id: "macintosh-hd", label: "Macintosh HD", totalBytes, freeBytes, kind: "system" });
        } else if (volumes.length < 4) {
          volumes.push({ id: mount, label: mount, totalBytes, freeBytes, kind: "data" });
        }
      }
    } catch {
      /* df is optional */
    }
    return volumes;
  }

  async scanGames(handle?: ProgressHandle): Promise<GameLibraryScan> {
    const launchers: LauncherInfo[] = [];
    const games: GameEntry[] = [];
    const notDetected: string[] = [];
    const limitations: string[] = ["Only launchers with a documented local format are read."];
    handle?.onProgress?.(30, "reading-launchers", "Reading Steam library");

    const steamRoot = path.join(this.deps.homeDir, "Library/Application Support/Steam");
    let steamDetected = false;
    try {
      steamDetected = (await fs.stat(steamRoot)).isDirectory();
    } catch {
      steamDetected = false;
    }

    let steamGames = 0;
    if (steamDetected) {
      const libraryRoots = [steamRoot];
      try {
        const raw = await fs.readFile(path.join(steamRoot, "steamapps/libraryfolders.vdf"), "utf8");
        for (const library of parseLibraryFolders(raw)) {
          if (!libraryRoots.includes(library)) libraryRoots.push(library);
        }
      } catch {
        /* single library installs may not have this file */
      }
      for (const library of libraryRoots) {
        let names: string[] = [];
        try {
          names = (await fs.readdir(path.join(library, "steamapps"))).filter(
            (name) => name.startsWith("appmanifest_") && name.endsWith(".acf"),
          );
        } catch {
          continue;
        }
        for (const name of names) {
          try {
            const manifest = parseAppManifest(
              await fs.readFile(path.join(library, "steamapps", name), "utf8"),
            );
            if (!manifest) continue;
            steamGames += 1;
            games.push({
              id: `steam-${manifest.appid}`,
              title: manifest.name,
              launcherId: "steam",
              installed: true,
              updateAvailable: steamUpdateAvailable(manifest),
              installedVersion: null,
              sizeBytes: manifest.sizeOnDisk,
              savesManagedByLauncher: true,
              status: steamUpdateAvailable(manifest) ? "available" : "installed",
            });
          } catch {
            /* skip unreadable manifest */
          }
        }
      }
      launchers.push({
        id: "steam",
        name: "Steam",
        support: "native",
        detected: true,
        coverageNote: "Library and update status read from local Steam app manifests.",
        gameCount: steamGames,
      });
    } else {
      notDetected.push("Steam");
    }

    handle?.onProgress?.(100, "done", "Library scan complete");
    this.lastScanAt = new Date().toISOString();
    return {
      scanId: `mac-games-${Date.now().toString(36)}`,
      finishedAt: this.lastScanAt,
      launchers,
      games,
      notDetected,
      demo: false,
      limitations,
    };
  }

  async checkUpdates(
    categories: UpdateCategory[],
    handle?: ProgressHandle,
  ): Promise<UpdateCheckResult> {
    if (!this.deps.isOnline()) {
      throw new AdapterError(
        "offline",
        "Update checks need a connection. StableFrame is offline, so results would be incomplete.",
      );
    }

    const items: UpdateItem[] = [];
    const failures: { source: string; reason: string }[] = [];
    const steps = categories.length > 0 ? categories : (["game", "app", "os", "driver"] as const);
    let stepIndex = 0;
    const advance = (label: string) => {
      stepIndex += 1;
      handle?.onProgress?.(
        Math.round((stepIndex / Math.max(1, steps.length)) * 100),
        "checking",
        label,
      );
    };

    for (const category of steps) {
      if (handle?.signal?.aborted) {
        const error = new Error("Operation cancelled.");
        error.name = "AbortError";
        throw error;
      }

      if (category === "game") {
        advance("Checking local game libraries");
        const scan = await this.scanGames(handle);
        for (const game of scan.games.filter((entry) => entry.updateAvailable)) {
          items.push({
            id: `mac-game-${game.id}`,
            category: "game",
            name: game.title,
            publisher: "Steam",
            installedVersion: game.installedVersion,
            availableVersion: "Update pending",
            source: { kind: "steam", label: "Steam", trusted: true, detail: "Local appmanifest StateFlags" },
            limitation: "StableFrame opens Steam to apply this update.",
            status: "available",
            installSupport: "open-external",
            privilege: "none",
            sourceRef: game.id.replace("steam-", ""),
            verified: true,
          });
        }
        continue;
      }

      if (category === "driver") {
        advance("Checking driver sources");
        continue;
      }

      if (category === "os") {
        advance("Checking Software Update");
        try {
          const result = await runCommand("softwareupdate", ["--list"], {
            timeoutMs: 45_000,
            maxBuffer: 512 * 1024,
          });
          if (result.code === 0) {
            for (const update of parseSoftwareUpdateList(result.stdout).items) {
              items.push({
                id: `mac-os-${update.sourceId ?? update.name}`,
                category: "os",
                name: update.name,
                publisher: "Apple",
                installedVersion: null,
                availableVersion: update.availableVersion,
                source: { kind: "app-store", label: "Software Update", trusted: true, detail: "softwareupdate --list" },
                sizeBytes: update.sizeBytes,
                limitation: "Installation runs in Software Update and may require a restart.",
                status: "available",
                installSupport: "open-external",
                privilege: "admin",
                rollback: "macOS keeps a volume snapshot for 30 days.",
                sourceRef: update.sourceId,
                verified: true,
              });
            }
          } else {
            failures.push({ source: "Software Update", reason: `softwareupdate exited with code ${result.code}.` });
          }
        } catch (error) {
          failures.push({
            source: "Software Update",
            reason: error instanceof Error ? error.message : "Software Update check failed.",
          });
        }
        continue;
      }

      // Apps: Homebrew casks when available.
      advance("Checking Homebrew");
      const brew = await which("brew");
      if (!brew) {
        failures.push({
          source: "Homebrew",
          reason: "Homebrew is not installed, so app updates were not checked.",
        });
        continue;
      }
      try {
        const result = await runCommand("brew", ["outdated", "--verbose", "--cask"], {
          timeoutMs: 30_000,
          maxBuffer: 256 * 1024,
        });
        if (result.code === 0) {
          for (const line of result.stdout.split("\n")) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            const parts = trimmed.split(/\s+/);
            const name = parts[0];
            const versions = parts.slice(1).filter((part) => /^\d|^\S*\d/.test(part));
            if (!name) continue;
            const installed = versions[0];
            const available = versions[1] ?? versions[0];
            if (!available || available === installed) continue;
            items.push({
              id: `mac-brew-${name}`,
              category: "app",
              name,
              publisher: "Homebrew",
              installedVersion: installed ?? null,
              availableVersion: available,
              source: { kind: "homebrew", label: "Homebrew Cask", trusted: true, detail: "brew outdated --cask" },
              status: "available",
              installSupport: "one-click",
              privilege: requiredPrivilege("app", "macos"),
              rollback: "Homebrew keeps the previous cask version for one revision.",
              sourceRef: name,
              verified: true,
            });
          }
        }
      } catch (error) {
        if (!(error instanceof CommandError && error.code === "aborted")) {
          failures.push({ source: "Homebrew", reason: error instanceof Error ? error.message : "Check failed." });
        }
      }
    }

    return {
      checkedAt: new Date().toISOString(),
      categories: [...steps],
      items,
      failures,
      fromCache: false,
      demo: false,
    };
  }

  async downloadUpdate(): Promise<UpdateItem> {
    throw new AdapterError(
      "unsupported",
      "Downloads for macOS updates happen inside Software Update, Homebrew, or the source app.",
    );
  }

  async installUpdate(updateId: string, consent: InstallConsent): Promise<UpdateItem> {
    if (!this.deps.isOnline()) {
      throw new AdapterError("offline", "Installation needs a connection to reach the source.");
    }
    if (!updateId.startsWith("mac-brew-")) {
      throw new AdapterError(
        "unsupported",
        "This update installs through its source application. StableFrame will open it for you.",
      );
    }
    const caskName = updateId.slice("mac-brew-".length);
    const pseudoItem = {
      id: updateId,
      category: "app" as const,
      name: caskName,
      publisher: "Homebrew",
      installedVersion: null,
      availableVersion: consent.shownVersion,
      source: { kind: "homebrew" as const, label: consent.sourceLabel, trusted: true },
      status: "available" as const,
      installSupport: "one-click" as const,
      privilege: requiredPrivilege("app", "macos"),
      verified: true,
    };
    const check = validateInstallConsent(consent, pseudoItem, "macos");
    if (!check.ok) throw new AdapterError("consent", check.reason ?? "Confirmation is required.");

    const brew = await which("brew");
    if (!brew) throw new AdapterError("failed", "Homebrew is no longer available.");
    try {
      const result = await runCommand("brew", ["upgrade", "--cask", caskName], {
        timeoutMs: 15 * 60_000,
      });
      if (result.code !== 0) {
        throw new AdapterError("failed", `brew exited with code ${result.code}.`);
      }
    } catch (error) {
      if (error instanceof AdapterError) throw error;
      if (error instanceof CommandError && error.code === "aborted") throw error;
      throw new AdapterError("failed", error instanceof Error ? error.message : "Install failed.");
    }
    return { ...pseudoItem, status: "installed", installedVersion: consent.shownVersion };
  }

  getCleanupCategories(): CleanupCategory[] {
    return categoriesForPlatform("macos");
  }

  private cleanupRoots(): string[] {
    const home = this.deps.homeDir;
    const tempDir = process.env.TMPDIR ?? "/tmp";
    return [
      tempDir.replace(/\/$/, ""),
      path.join(home, "Library/Caches"),
      path.join(home, "Library/Logs/DiagnosticReports"),
      path.join(home, "Downloads"),
      path.join(home, ".Trash"),
      path.join(home, "Library/Application Support/Steam/steamapps/downloading"),
      path.join(home, "Library/Application Support/Steam/steamapps/shadercache"),
    ];
  }

  async scanCleanup(
    categoryIds: string[],
    excludedPaths: string[],
    handle?: ProgressHandle,
  ): Promise<CleanupScanResult> {
    const result = await performCleanupScan({
      platform: "macos",
      roots: this.cleanupRoots(),
      categoryIds,
      excludedPaths,
      handle,
      scanIdPrefix: "mac-cleanup",
      extraLimitations: ["Browser and app caches need their apps closed for a reliable cleanup."],
    });
    this.lastScan = result;
    this.lastScanAt = result.startedAt;
    return result;
  }

  async applyCleanup(
    request: CleanupApplyRequest,
    handle?: ProgressHandle,
  ): Promise<CleanupApplyResult> {
    const findings = resolveReviewedFindings(this.lastScan, request);
    return performCleanupApply({
      platform: "macos",
      roots: this.cleanupRoots(),
      quarantineDir: quarantineDirFor(this.deps.userDataDir),
      findings,
      handle,
    });
  }

  async restoreCleanup(batchId: string): Promise<CleanupRestoreResult> {
    const result = await restoreQuarantineBatch(quarantineDirFor(this.deps.userDataDir), batchId);
    return { restoredCount: result.restoredCount, failedCount: result.failedCount };
  }
}
