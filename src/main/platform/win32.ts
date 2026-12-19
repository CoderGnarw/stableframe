// Windows adapter: real, read-only detection through documented commands.
// App updates come from the Windows Package Manager (winget), OS and driver
// updates are intentionally not fabricated: Windows Update integration is
// not implemented, and undocumented APIs are never called. Game libraries
// are read from local Steam manifests.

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
import { parseWingetUpgradeTable } from "../../shared/updates/parse";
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

interface PowerShellSnapshot {
  osCaption?: string;
  osVersion?: string;
  cpu?: string;
  memoryBytes?: number;
  gpus?: string[];
  lastBoot?: string;
}

export class Win32Adapter implements SystemAdapter {
  readonly id = "win32" as const;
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
      osUpdates: "none",
      driverUpdates: "none",
      cleanup: "partial",
      notes: [
        "Game libraries: Steam manifests are read locally; other launchers are detected but not read yet.",
        "App updates: shown from the Windows Package Manager (winget) when installed.",
        "OS updates are not offered yet. StableFrame does not call undocumented Windows Update APIs.",
        "Driver updates are not offered yet. Only documented vendor feeds will be used when implemented.",
        "Cleanup scans known temp, crash, download, and trash locations only.",
      ],
    };
  }

  private async powerShell(script: string, timeoutMs = 20_000): Promise<string> {
    const result = await runCommand(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
      { timeoutMs, maxBuffer: 1024 * 1024 },
    );
    if (result.code !== 0) {
      throw new Error(result.stderr.trim() || `PowerShell exited with code ${result.code}.`);
    }
    return result.stdout;
  }

  private async readSnapshot(): Promise<PowerShellSnapshot> {
    const snapshot: PowerShellSnapshot = {};
    try {
      const osRaw = await this.powerShell(
        "Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version | ConvertTo-Json -Compress",
      );
      const os = JSON.parse(osRaw) as { Caption?: string; Version?: string };
      snapshot.osCaption = os.Caption;
      snapshot.osVersion = os.Version;
    } catch {
      /* reported below as Unknown */
    }
    try {
      const cpuRaw = await this.powerShell(
        "Get-CimInstance Win32_Processor | Select-Object -First 1 Name | ConvertTo-Json -Compress",
      );
      const cpu = JSON.parse(cpuRaw) as { Name?: string };
      snapshot.cpu = cpu.Name;
    } catch {
      /* optional */
    }
    try {
      const memRaw = await this.powerShell(
        "Get-CimInstance Win32_ComputerSystem | Select-Object TotalPhysicalMemory | ConvertTo-Json -Compress",
      );
      const mem = JSON.parse(memRaw) as { TotalPhysicalMemory?: number };
      snapshot.memoryBytes = mem.TotalPhysicalMemory;
    } catch {
      /* optional */
    }
    try {
      const gpuRaw = await this.powerShell(
        "Get-CimInstance Win32_VideoController | Select-Object Name | ConvertTo-Json -Compress",
      );
      const parsed = JSON.parse(gpuRaw) as { Name?: string } | { Name?: string }[];
      const list = Array.isArray(parsed) ? parsed : [parsed];
      snapshot.gpus = list.map((entry) => entry.Name).filter((name): name is string => Boolean(name));
    } catch {
      /* optional */
    }
    return snapshot;
  }

  async getOverview(): Promise<SystemOverview> {
    const snapshot = await this.readSnapshot();
    const hardware: HardwareSummary = {
      cpu: snapshot.cpu ?? "Unknown processor",
      gpu: snapshot.gpus && snapshot.gpus.length > 0 ? snapshot.gpus : ["Unknown graphics adapter"],
      memoryTotalBytes: snapshot.memoryBytes ?? 0,
      note: "Serial numbers and identifiers are not collected.",
    };

    const volumes = await this.readVolumes();

    return {
      platform: "windows",
      osName: snapshot.osCaption ?? "Windows",
      osVersion: snapshot.osVersion ?? "Unknown",
      hardware,
      volumes,
      lastScanAt: this.lastScanAt,
      pendingMaintenance: [],
      uptimeSeconds: undefined,
      demo: false,
    };
  }

  private async readVolumes(): Promise<StorageVolume[]> {
    const volumes: StorageVolume[] = [];
    try {
      const raw = await this.powerShell(
        "Get-PSDrive -PSProvider FileSystem | Select-Object Name,Used,Free | ConvertTo-Json -Compress",
        10_000,
      );
      const parsed = JSON.parse(raw) as
        | { Name?: string; Used?: number; Free?: number }
        | { Name?: string; Used?: number; Free?: number }[];
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const drive of list) {
        if (!drive.Name) continue;
        const used = Number(drive.Used) || 0;
        const free = Number(drive.Free) || 0;
        const totalBytes = used + free;
        if (totalBytes <= 0) continue;
        const isSystem = drive.Name.replace(/\\/g, "").toLowerCase() === "c";
        volumes.push({
          id: drive.Name,
          label: isSystem ? `Windows (${drive.Name})` : drive.Name,
          totalBytes,
          freeBytes: free,
          kind: isSystem ? "system" : "data",
        });
      }
    } catch {
      /* empty list is honest */
    }
    return volumes;
  }

  async scanGames(handle?: ProgressHandle): Promise<GameLibraryScan> {
    const launchers: LauncherInfo[] = [];
    const games: GameEntry[] = [];
    const notDetected: string[] = [];
    const limitations: string[] = ["Only launchers with a documented local format are read."];
    handle?.onProgress?.(30, "reading-launchers", "Reading Steam library");

    const steamRoots = [
      "C:/Program Files (x86)/Steam",
      "C:/Program Files/Steam",
      path.join(this.deps.homeDir, "Steam"),
    ];
    let steamDetected = false;
    let steamGames = 0;

    for (const steamRoot of steamRoots) {
      try {
        if (!(await fs.stat(steamRoot)).isDirectory()) continue;
      } catch {
        continue;
      }
      steamDetected = true;
      const libraryRoots = [steamRoot];
      try {
        const raw = await fs.readFile(path.join(steamRoot, "steamapps/libraryfolders.vdf"), "utf8");
        for (const library of parseLibraryFolders(raw)) {
          const normalized = library.replace(/\\\\/g, "/");
          if (!libraryRoots.includes(normalized)) libraryRoots.push(normalized);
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
      break;
    }

    if (steamDetected) {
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

    const epicPath = "C:/ProgramData/Epic/EpicGamesLauncher/LauncherInstalled.dat";
    let epicDetected = false;
    try {
      epicDetected = (await fs.stat(epicPath)).isFile();
    } catch {
      epicDetected = false;
    }
    launchers.push({
      id: "epic",
      name: "Epic Games Store",
      support: "external",
      detected: epicDetected,
      coverageNote: "Games are detected, but updates must run inside the Epic Games Launcher.",
      gameCount: 0,
    });

    handle?.onProgress?.(100, "done", "Library scan complete");
    this.lastScanAt = new Date().toISOString();
    return {
      scanId: `win-games-${Date.now().toString(36)}`,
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
            id: `win-game-${game.id}`,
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

      if (category === "os" || category === "driver") {
        advance(`Checking ${category === "os" ? "system updates" : "driver sources"}`);
        // Honest empty: see capability notes for the reason.
        continue;
      }

      advance("Checking Windows Package Manager");
      const winget = await which("winget");
      if (!winget) {
        failures.push({
          source: "Windows Package Manager",
          reason: "winget was not found. Install App Installer from the Microsoft Store.",
        });
        continue;
      }
      try {
        const result = await runCommand(
          "winget",
          ["upgrade", "--disable-interactivity", "--accept-source-agreements"],
          { timeoutMs: 60_000, maxBuffer: 1024 * 1024 },
        );
        // winget exits non-zero when nothing is available; parse what we got.
        const parsed = parseWingetUpgradeTable(result.stdout);
        for (const entry of parsed.items) {
          if (!entry.installedVersion || entry.installedVersion === entry.availableVersion) continue;
          items.push({
            id: `win-winget-${entry.sourceId ?? entry.name}`,
            category: "app",
            name: entry.name,
            publisher: entry.publisher ?? "winget",
            installedVersion: entry.installedVersion,
            availableVersion: entry.availableVersion,
            source: { kind: "winget", label: "Windows Package Manager", trusted: true, detail: "winget upgrade" },
            status: "available",
            installSupport: "one-click",
            privilege: requiredPrivilege("app", "windows"),
            rollback: "winget keeps the previous version available through its manifest history.",
            sourceRef: entry.sourceId ?? entry.name,
            verified: true,
          });
        }
        if (result.code !== 0 && parsed.items.length === 0 && result.stdout.trim()) {
          failures.push({
            source: "Windows Package Manager",
            reason: `winget exited with code ${result.code}. No upgrade rows were recognized.`,
          });
        }
      } catch (error) {
        if (!(error instanceof CommandError && error.code === "aborted")) {
          failures.push({
            source: "Windows Package Manager",
            reason: error instanceof Error ? error.message : "winget check failed.",
          });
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
      "winget downloads packages at install time, so a separate download step is not used.",
    );
  }

  async installUpdate(updateId: string, consent: InstallConsent): Promise<UpdateItem> {
    if (!this.deps.isOnline()) {
      throw new AdapterError("offline", "Installation needs a connection to reach the package source.");
    }
    if (!updateId.startsWith("win-winget-")) {
      throw new AdapterError(
        "unsupported",
        "This update installs through its source application. StableFrame will open it for you.",
      );
    }
    const packageId = updateId.slice("win-winget-".length);
    const pseudoItem = {
      id: updateId,
      category: "app" as const,
      name: packageId,
      publisher: "winget",
      installedVersion: null,
      availableVersion: consent.shownVersion,
      source: { kind: "winget" as const, label: consent.sourceLabel, trusted: true },
      status: "available" as const,
      installSupport: "one-click" as const,
      privilege: requiredPrivilege("app", "windows"),
      verified: true,
    };
    const check = validateInstallConsent(consent, pseudoItem, "windows");
    if (!check.ok) throw new AdapterError("consent", check.reason ?? "Confirmation is required.");

    try {
      const result = await runCommand(
        "winget",
        [
          "upgrade",
          "--id",
          packageId,
          "--silent",
          "--disable-interactivity",
          "--accept-package-agreements",
          "--accept-source-agreements",
        ],
        { timeoutMs: 20 * 60_000, maxBuffer: 1024 * 1024 },
      );
      if (result.code !== 0) {
        throw new AdapterError("failed", `winget exited with code ${result.code}.`);
      }
    } catch (error) {
      if (error instanceof AdapterError) throw error;
      if (error instanceof CommandError && error.code === "aborted") throw error;
      throw new AdapterError("failed", error instanceof Error ? error.message : "Install failed.");
    }
    return { ...pseudoItem, status: "installed", installedVersion: consent.shownVersion };
  }

  getCleanupCategories(): CleanupCategory[] {
    return categoriesForPlatform("windows");
  }

  private cleanupRoots(): string[] {
    const home = this.deps.homeDir;
    const temp = process.env.TEMP ?? path.join(home, "AppData/Local/Temp");
    return [
      temp.replace(/\\/g, "/"),
      "C:/Windows/Temp",
      `${home}/AppData/Local/CrashDumps`,
      "C:/ProgramData/Microsoft/Windows/WER",
      `${home}/Downloads`,
      `${home}/AppData/Local/NVIDIA/DXCache`,
      `${home}/AppData/Local/NVIDIA/GLCache`,
      `${home}/AppData/Local/Google/Chrome/User Data/Default/Cache`,
      "C:/$Recycle.Bin",
      `${home}/AppData/Local/Steam/steamapps/downloading`,
      `${home}/Steam/steamapps/downloading`,
      "C:/Program Files (x86)/Steam/steamapps/downloading",
      "C:/Program Files (x86)/Steam/steamapps/shadercache",
    ];
  }

  async scanCleanup(
    categoryIds: string[],
    excludedPaths: string[],
    handle?: ProgressHandle,
  ): Promise<CleanupScanResult> {
    const result = await performCleanupScan({
      platform: "windows",
      roots: this.cleanupRoots(),
      categoryIds,
      excludedPaths,
      handle,
      scanIdPrefix: "win-cleanup",
      extraLimitations: [
        "Recycle bin items require permission to read the per-user bin folder.",
        "Browser and app caches need their apps closed for a reliable cleanup.",
      ],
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
      platform: "windows",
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
