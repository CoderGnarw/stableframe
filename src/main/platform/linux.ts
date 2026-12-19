// Linux adapter: real, read-only detection plus package manager updates.
// Uses documented sources only: /etc/os-release, /proc, df, Steam app
// manifests, and the distribution package manager CLIs. Cleanup scans are
// dry runs over known temp and cache locations; deletions go through the
// guarded cleanup runner. Driver updates are intentionally not offered:
// firmware comes from distribution packages, which appear as OS updates.

import { promises as fs } from "node:fs";
import * as path from "node:path";
import type {
  AdapterCapabilities,
  CleanupApplyRequest,
  CleanupApplyResult,
  CleanupCategory,
  CleanupFinding,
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
import { buildCleanupPlan, resetFindingIds } from "../../shared/cleanup/plan";
import { validateInstallConsent } from "../../shared/updates/consent";
import { requiredPrivilege } from "../../shared/updates/compat";
import {
  parseAptUpgradable,
  parseDnfUpdates,
  parseFlatpakUpdates,
  parsePacmanUpdates,
} from "../../shared/updates/parse";
import { CommandError, runCommand, which } from "../engine/process";
import { executeCleanup, restoreQuarantineBatch } from "../engine/cleanupRunner";
import { shell } from "electron";
import { walkFiles } from "./fsScan";
import {
  parseAppManifest,
  parseLibraryFolders,
  steamUpdateAvailable,
} from "./steam";
import { AdapterError, type AdapterDeps, type SystemAdapter } from "./types";

interface PackageRef {
  updateId: string;
  manager: "apt" | "dnf" | "pacman" | "flatpak";
  packageName: string;
  category: UpdateCategory;
}

export class LinuxAdapter implements SystemAdapter {
  readonly id = "linux" as const;
  readonly demo = false;
  private readonly deps: AdapterDeps;
  private readonly packageRefs = new Map<string, PackageRef>();
  private lastScanAt: string | null = null;
  private lastLibraryScan: GameLibraryScan | null = null;
  private lastScan: CleanupScanResult | null = null;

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
        "App and OS updates: shown from apt, dnf, pacman, or flatpak when present. Kernel and firmware packages are grouped as OS updates; other system libraries may appear under Apps.",
        "Driver updates are not offered on Linux. Firmware ships through distribution packages and appears as OS updates.",
        "Cleanup scans known temp, cache, and download locations only.",
      ],
    };
  }

  // --- System overview -------------------------------------------------------

  async getOverview(): Promise<SystemOverview> {
    const [osName, osVersion, hardware, volumes] = await Promise.all([
      this.readOsName(),
      this.readOsVersion(),
      this.readHardware(),
      this.readVolumes(),
    ]);

    return {
      platform: "linux",
      osName,
      osVersion,
      kernel: await this.readKernel(),
      hardware,
      volumes,
      lastScanAt: this.lastScanAt,
      pendingMaintenance: [],
      uptimeSeconds: await this.readUptime(),
      demo: false,
    };
  }

  private async readOsName(): Promise<string> {
    const release = await this.readOsRelease();
    return release.NAME ?? "Linux";
  }

  private async readOsVersion(): Promise<string> {
    const release = await this.readOsRelease();
    const version = release.VERSION_ID ?? release.VERSION ?? "";
    const pretty = release.PRETTY_NAME;
    if (pretty && !version) return pretty;
    return version ? `${version}` : "Unknown";
  }

  private async readOsRelease(): Promise<Record<string, string>> {
    try {
      const raw = await fs.readFile("/etc/os-release", "utf8");
      const result: Record<string, string> = {};
      for (const line of raw.split("\n")) {
        const match = /^([A-Z_]+)=(.*)$/.exec(line.trim());
        if (match?.[1] && match[2]) {
          result[match[1]] = match[2].replace(/^"|"$/g, "");
        }
      }
      return result;
    } catch {
      return {};
    }
  }

  private async readKernel(): Promise<string | undefined> {
    try {
      const raw = await fs.readFile("/proc/version", "utf8");
      return raw.split(" ")[2] ?? undefined;
    } catch {
      return undefined;
    }
  }

  private async readUptime(): Promise<number | undefined> {
    try {
      const raw = await fs.readFile("/proc/uptime", "utf8");
      const seconds = Number.parseFloat(raw.split(" ")[0] ?? "");
      return Number.isFinite(seconds) ? Math.round(seconds) : undefined;
    } catch {
      return undefined;
    }
  }

  private async readHardware(): Promise<HardwareSummary> {
    let cpu = "Unknown processor";
    let memoryTotalBytes = 0;
    try {
      const cpuinfo = await fs.readFile("/proc/cpuinfo", "utf8");
      const model = /^model name\s*:\s*(.+)$/m.exec(cpuinfo);
      if (model?.[1]) cpu = model[1].trim();
    } catch {
      /* keep default */
    }
    try {
      const meminfo = await fs.readFile("/proc/meminfo", "utf8");
      const total = /^MemTotal:\s*(\d+)\s*kB/m.exec(meminfo);
      if (total?.[1]) memoryTotalBytes = Number(total[1]) * 1024;
    } catch {
      /* keep default */
    }

    const gpu: string[] = [];
    try {
      const result = await runCommand("lspci", ["-mm"], { timeoutMs: 4_000, maxBuffer: 64 * 1024 });
      if (result.code === 0) {
        for (const line of result.stdout.split("\n")) {
          if (/"(VGA compatible controller|3D controller|Display controller)"/.test(line)) {
            const name = line.match(/"([^"]+)"\s+"([^"]+)"/g);
            const description = name?.[name.length - 1]?.replace(/"/g, "");
            if (description) gpu.push(description.trim());
          }
        }
      }
    } catch {
      /* lspci is optional */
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
        const [source, blocks, _used, available, , mount] = columns;
        if (!source || !mount || mount.startsWith("/snap/")) continue;
        const totalBytes = Number(blocks) * 1024;
        const freeBytes = Number(available) * 1024;
        if (!Number.isFinite(totalBytes) || totalBytes <= 0) continue;
        if (mount === "/") {
          volumes.push({ id: "root", label: "System (/)", totalBytes, freeBytes, kind: "system" });
        } else if (mount.startsWith("/mnt") || mount.startsWith("/media")) {
          volumes.push({ id: mount, label: mount, totalBytes, freeBytes, kind: "games" });
        } else if (volumes.length < 4) {
          volumes.push({ id: mount, label: mount, totalBytes, freeBytes, kind: "data" });
        }
      }
    } catch {
      /* df is optional; empty list is honest */
    }
    return volumes;
  }

  // --- Game libraries --------------------------------------------------------

  private steamRoots(): string[] {
    const home = this.deps.homeDir;
    return [
      path.join(home, ".local/share/Steam"),
      path.join(home, ".steam/steam"),
      path.join(home, ".var/app/com.valvesoftware.Steam/data/Steam"),
    ];
  }

  private async detectSteamRoots(): Promise<string[]> {
    const roots: string[] = [];
    for (const candidate of this.steamRoots()) {
      try {
        const stats = await fs.stat(candidate);
        if (stats.isDirectory()) roots.push(candidate);
      } catch {
        /* not installed here */
      }
    }
    return roots;
  }

  async scanGames(handle?: ProgressHandle): Promise<GameLibraryScan> {
    const launchers: LauncherInfo[] = [];
    const games: GameEntry[] = [];
    const notDetected: string[] = [];
    const limitations: string[] = [];

    // Steam: read library folders and app manifests.
    const steamRoots = await this.detectSteamRoots();
    const steamDetected = steamRoots.length > 0;
    let steamGames = 0;
    handle?.onProgress?.(20, "reading-launchers", "Reading Steam library");

    const libraryRoots: string[] = [...steamRoots];
    for (const root of steamRoots) {
      try {
        const raw = await fs.readFile(path.join(root, "steamapps/libraryfolders.vdf"), "utf8");
        for (const library of parseLibraryFolders(raw)) {
          if (!libraryRoots.includes(library)) libraryRoots.push(library);
        }
      } catch {
        /* single library installs may not have this file */
      }
    }

    for (const library of libraryRoots) {
      const steamapps = path.join(library, "steamapps");
      let manifestNames: string[] = [];
      try {
        manifestNames = (await fs.readdir(steamapps)).filter((name) =>
          name.startsWith("appmanifest_") && name.endsWith(".acf"),
        );
      } catch {
        continue;
      }
      for (const name of manifestNames) {
        try {
          const raw = await fs.readFile(path.join(steamapps, name), "utf8");
          const manifest = parseAppManifest(raw);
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
    handle?.onProgress?.(55, "reading-launchers", "Checking other launchers");

    // Heroic and Lutris: detected honestly, not parsed yet.
    const heroicConfig = path.join(this.deps.homeDir, ".config/heroic");
    let heroicDetected = false;
    try {
      heroicDetected = (await fs.stat(heroicConfig)).isDirectory();
    } catch {
      heroicDetected = false;
    }
    const lutrisConfig = path.join(this.deps.homeDir, ".local/share/lutris/games");
    let lutrisDetected = false;
    try {
      lutrisDetected = (await fs.stat(lutrisConfig)).isDirectory();
    } catch {
      lutrisDetected = false;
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
    if (heroicDetected) {
      launchers.push({
        id: "heroic",
        name: "Heroic Games Launcher",
        support: "external",
        detected: true,
        coverageNote:
          "Detected, but Heroic library files are not read yet. Updates stay inside Heroic.",
        gameCount: 0,
      });
      limitations.push("Heroic games are not listed yet; only Steam libraries are read.");
    } else {
      notDetected.push("Heroic");
    }
    if (lutrisDetected) {
      launchers.push({
        id: "lutris",
        name: "Lutris",
        support: "external",
        detected: true,
        coverageNote: "Detected, but Lutris entries are not read yet. Updates stay inside Lutris.",
        gameCount: 0,
      });
      limitations.push("Lutris games are not listed yet; only Steam libraries are read.");
    } else {
      notDetected.push("Lutris");
    }

    launchers.push({
      id: "epic",
      name: "Epic Games Store",
      support: "external",
      detected: false,
      coverageNote: "The Epic Games Store has no native Linux client. Use Heroic or Legendary.",
      gameCount: 0,
    });

    limitations.push("Only launchers with a documented local format are read.");

    this.lastScanAt = new Date().toISOString();
    handle?.onProgress?.(100, "done", "Library scan complete");

    const scan: GameLibraryScan = {
      scanId: `linux-games-${Date.now().toString(36)}`,
      finishedAt: this.lastScanAt,
      launchers,
      games,
      notDetected,
      demo: false,
      limitations,
    };
    this.lastLibraryScan = scan;
    return scan;
  }

  // --- Updates ----------------------------------------------------------------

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
    this.packageRefs.clear();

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
            id: `linux-game-${game.id}`,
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
            rollback: "Steam verifies local files to repair an update.",
            sourceRef: game.id.replace("steam-", ""),
            verified: true,
          });
        }
        continue;
      }

      if (category === "driver") {
        advance("Checking driver sources");
        // Honest empty: Linux firmware arrives through OS packages.
        continue;
      }

      advance(`Checking ${category === "os" ? "system packages" : "applications"}`);
      try {
        const found = await this.checkPackageUpdates(category === "os");
        for (const item of found.items) items.push(item);
        for (const ref of found.refs) this.packageRefs.set(ref.updateId, ref);
      } catch (error) {
        failures.push({
          source: foundSourceLabel(error),
          reason: error instanceof Error ? error.message : "Package source check failed.",
        });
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

  private async checkPackageUpdates(
    osOnly: boolean,
  ): Promise<{ items: UpdateItem[]; refs: PackageRef[] }> {
    const items: UpdateItem[] = [];
    const refs: PackageRef[] = [];
    const managerErrors: string[] = [];

    const push = (
      manager: PackageRef["manager"],
      sourceLabel: string,
      sourceKind: UpdateItem["source"]["kind"],
      parsed: {
        items: { name: string; installedVersion?: string; availableVersion: string; sourceId?: string }[];
      },
    ) => {
      for (const entry of parsed.items) {
        // Kernel, firmware, and driver packages group as OS updates.
        const looksLikeSystem = /^(linux-|kernel|firmware|nvidia-driver|mesa|libgl)/i.test(entry.name);
        const category: UpdateCategory = looksLikeSystem ? "os" : "app";
        if (osOnly && category !== "os") continue;
        if (!osOnly && category === "os") continue;
        const updateId = `linux-${manager}-${entry.sourceId ?? entry.name}`;
        items.push({
          id: updateId,
          category,
          name: entry.name,
          publisher: entry.name,
          installedVersion: entry.installedVersion ?? null,
          availableVersion: entry.availableVersion,
          source: { kind: sourceKind, label: sourceLabel, trusted: true },
          limitation:
            manager === "apt" || manager === "dnf" || manager === "pacman"
              ? "Installation requires administrator approval."
              : undefined,
          status: "available",
          installSupport: "one-click",
          privilege: requiredPrivilege(category, "linux"),
          rollback: "The previous package version stays in the package cache after an upgrade.",
          sourceRef: entry.sourceId ?? entry.name,
          verified: true,
        });
        refs.push({ updateId, manager, packageName: entry.sourceId ?? entry.name, category });
      }
    };

    const run = async (
      manager: PackageRef["manager"],
      program: string,
      args: string[],
      label: string,
      kind: UpdateItem["source"]["kind"],
      parse: (text: string) => { items: Parameters<typeof push>[3]["items"]; errors: string[] },
      acceptCodes: number[] = [0],
      timeoutMs = 20_000,
    ) => {
      try {
        const result = await runCommand(program, args, {
          timeoutMs,
          env: { ...process.env, LC_ALL: "C" },
        });
        if (!acceptCodes.includes(result.code ?? -1)) {
          managerErrors.push(`${label} exited with code ${result.code}.`);
          return;
        }
        push(manager, label, kind, parse(result.stdout));
      } catch (error) {
        if (error instanceof CommandError && error.code === "aborted") throw error;
        managerErrors.push(`${label}: ${error instanceof Error ? error.message : "check failed"}`);
      }
    };

    const apt = await which("apt");
    if (apt) await run("apt", "apt", ["list", "--upgradable"], "APT (system packages)", "apt", parseAptUpgradable);

    const dnf = await which("dnf");
    if (dnf) {
      // dnf exits 100 when updates exist; that is still a valid result.
      await run("dnf", "dnf", ["check-update", "--quiet"], "DNF (system packages)", "dnf", parseDnfUpdates, [0, 100], 25_000);
    }

    const pacman = await which("pacman");
    if (pacman) {
      await run(
        "pacman",
        "pacman",
        ["-Qu"],
        "Pacman (system packages)",
        "pacman",
        (text) => parsePacmanUpdates(text),
        [0],
        15_000,
      );
    }

    const flatpak = await which("flatpak");
    if (flatpak) {
      await run(
        "flatpak",
        "flatpak",
        ["remote-ls", "--updates", "--columns=application,branch,version"],
        "Flathub",
        "flatpak",
        parseFlatpakUpdates,
      );
    }

    if (!apt && !dnf && !pacman && !flatpak) {
      throw new Error("No supported package manager was found on this system.");
    }
    if (items.length === 0 && refs.length === 0 && managerErrors.length > 0) {
      throw new Error(managerErrors.join(" "));
    }

    return { items, refs };
  }

  async downloadUpdate(updateId: string): Promise<UpdateItem> {
    const ref = this.packageRefs.get(updateId);
    throw new AdapterError(
      "unsupported",
      `Downloads for this source happen at install time through ${ref?.manager ?? "the package manager"}.`,
    );
  }

  async installUpdate(updateId: string, consent: InstallConsent): Promise<UpdateItem> {
    if (!this.deps.isOnline()) {
      throw new AdapterError("offline", "Installation needs a connection to reach the package source.");
    }
    const ref = this.packageRefs.get(updateId);
    if (!ref) {
      throw new AdapterError(
        "not-found",
        "This update is no longer in the current check results. Run the check again.",
      );
    }

    // Consent is re-validated here, in the main process.
    const pseudoItem = {
      id: updateId,
      category: ref.category,
      name: ref.packageName,
      publisher: "",
      installedVersion: null,
      availableVersion: consent.shownVersion,
      source: { kind: ref.manager, label: consent.sourceLabel, trusted: true },
      status: "available" as const,
      installSupport: "one-click" as const,
      privilege: requiredPrivilege(ref.category, "linux"),
      verified: true,
    };
    const check = validateInstallConsent(consent, pseudoItem, "linux");
    if (!check.ok) {
      throw new AdapterError("consent", check.reason ?? "Confirmation is required.");
    }

    const plan = planLinuxInstall(ref);
    try {
      const result = await runCommand(plan.file, plan.args, {
        timeoutMs: 10 * 60_000,
      });
      if (result.code !== 0) {
        throw new AdapterError(
          "failed",
          `The package manager exited with code ${result.code}. ${result.stderr.slice(0, 200)}`,
        );
      }
    } catch (error) {
      if (error instanceof AdapterError) throw error;
      if (error instanceof CommandError) {
        if (error.code === "aborted") throw error;
        throw new AdapterError("failed", error.message);
      }
      throw error;
    }

    return {
      ...pseudoItem,
      status: "installed",
      installedVersion: consent.shownVersion,
    };
  }

  // --- Cleanup -----------------------------------------------------------------

  getCleanupCategories(): CleanupCategory[] {
    return categoriesForPlatform("linux");
  }

  private cleanupRoots(): string[] {
    const home = this.deps.homeDir;
    return [
      "/tmp",
      path.join(home, ".cache"),
      path.join(home, "Downloads"),
      path.join(home, ".local/share/Trash/files"),
      path.join(home, ".local/share/Trash/info"),
      path.join(home, ".steam/steam/steamapps/downloading"),
      path.join(home, ".local/share/Steam/steamapps/downloading"),
      path.join(home, ".local/share/Steam/steamapps/shadercache"),
      path.join(home, ".cache/apport"),
      path.join(home, ".local/share/apport"),
    ];
  }

  async scanCleanup(
    categoryIds: string[],
    excludedPaths: string[],
    handle?: ProgressHandle,
  ): Promise<CleanupScanResult> {
    const startedAt = new Date().toISOString();
    handle?.onProgress?.(15, "walking", "Checking known temporary locations");

    const roots = this.cleanupRoots();
    const walk = await walkFiles(roots, {
      maxEntries: 5000,
      maxDepth: 5,
      signal: handle?.signal,
    });

    handle?.onProgress?.(70, "classifying", "Classifying candidates");
    resetFindingIds();
    const plan = buildCleanupPlan({
      platform: "linux",
      categoryIds,
      excludedPaths,
      candidates: walk.files,
    });

    const limitations = [...plan.limitations];
    if (walk.truncated) {
      limitations.push("The scan reached its entry limit and stopped early. Exclude paths to focus it.");
    }
    if (walk.inaccessible > 0) {
      limitations.push(`${walk.inaccessible} location(s) could not be read with your current rights.`);
    }
    limitations.push("Only known temp, cache, download, and trash locations are scanned.");

    handle?.onProgress?.(100, "done", "Scan complete");
    this.lastScanAt = startedAt;

    const result: CleanupScanResult = {
      scanId: `linux-cleanup-${Date.now().toString(36)}`,
      startedAt,
      finishedAt: new Date().toISOString(),
      categoryIds: [...categoryIds],
      findings: plan.findings,
      totalBytes: plan.totalBytes,
      selectedBytes: plan.selectedBytes,
      excludedPaths: [...excludedPaths],
      limitations,
      demo: false,
    };
    this.lastScan = result;
    return result;
  }

  async applyCleanup(
    request: CleanupApplyRequest,
    handle?: ProgressHandle,
  ): Promise<CleanupApplyResult> {
    const scan = this.lastScan;
    if (!scan || scan.scanId !== request.scanId) {
      throw new AdapterError("conflict", "This scan is no longer current. Run the scan again.");
    }
    const byId = new Map(scan.findings.map((finding) => [finding.id, finding]));
    const chosen: CleanupFinding[] = [];
    for (const id of request.findingIds) {
      const finding = byId.get(id);
      if (!finding) {
        throw new AdapterError("not-found", "A selected item is no longer part of this scan.");
      }
      chosen.push(finding);
    }
    if (chosen.length === 0) {
      throw new AdapterError("conflict", "Select at least one item to clean up.");
    }
    if (chosen.some((finding) => finding.permanent) && !request.acknowledgedPermanent) {
      throw new AdapterError("consent", "Permanent deletion requires explicit confirmation.");
    }
    for (const finding of chosen) {
      if (!request.confirmedCategoryIds.includes(finding.categoryId)) {
        throw new AdapterError("conflict", "An item from an unconfirmed category was included.");
      }
    }

    const result = await executeCleanup(
      chosen.map((finding) => ({
        id: finding.id,
        path: finding.path,
        categoryId: finding.categoryId,
        sizeBytes: finding.sizeBytes,
        mode: finding.permanent ? ("permanent" as const) : ("trash" as const),
      })),
      {
        platform: "linux",
        allowedRoots: this.cleanupRoots(),
        quarantineDir: path.join(this.deps.userDataDir, "quarantine"),
        trash: async (target) => {
          await shell.trashItem(target);
        },
        onProgress: (done, total) => {
          handle?.onProgress?.(
            Math.round((done / total) * 100),
            "cleaning",
            "Removing selected items",
          );
        },
        signal: handle?.signal,
      },
    );

    const removedCount =
      result.trashed.length + result.permanentlyRemoved.length + result.quarantined.length;
    const removedBytes =
      [...result.trashed, ...result.permanentlyRemoved].reduce(
        (sum, entry) => sum + entry.sizeBytes,
        0,
      ) + result.quarantined.reduce((sum, entry) => sum + entry.sizeBytes, 0);

    return {
      batchId: result.batchId,
      removedCount,
      removedBytes,
      quarantinedCount: result.quarantined.length,
      restoreSupported: result.quarantined.length > 0,
      restoreHint:
        removedCount === 0
          ? "Nothing was removed."
          : "Removed items were moved to the system trash unless labeled permanent.",
      failures: result.failures,
      finishedAt: new Date().toISOString(),
      demo: false,
      cancelled: result.cancelled,
    };
  }

  async restoreCleanup(batchId: string): Promise<CleanupRestoreResult> {
    const result = await restoreQuarantineBatch(
      path.join(this.deps.userDataDir, "quarantine"),
      batchId,
    );
    return { restoredCount: result.restoredCount, failedCount: result.failedCount };
  }
}

function planLinuxInstall(ref: PackageRef): { file: string; args: string[] } {
  switch (ref.manager) {
    case "apt":
      return { file: "pkexec", args: ["apt-get", "install", "-y", "--only-upgrade", ref.packageName] };
    case "dnf":
      return { file: "pkexec", args: ["dnf", "upgrade", "-y", ref.packageName] };
    case "pacman":
      return { file: "pkexec", args: ["pacman", "-S", "--noconfirm", ref.packageName] };
    case "flatpak":
      return { file: "flatpak", args: ["update", "-y", ref.packageName] };
    default:
      throw new AdapterError("unsupported", "This package manager is not supported yet.");
  }
}

function foundSourceLabel(error: unknown): string {
  if (error instanceof Error && /apt/i.test(error.message)) return "APT";
  if (error instanceof Error && /dnf/i.test(error.message)) return "DNF";
  if (error instanceof Error && /pacman/i.test(error.message)) return "Pacman";
  if (error instanceof Error && /flatpak/i.test(error.message)) return "Flatpak";
  return "Package source";
}
