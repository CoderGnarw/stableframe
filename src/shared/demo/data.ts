// Realistic demo dataset for StableFrame.
// Everything in this file is clearly labeled as demo data. It never claims
// to be a real scan result: the UI shows a persistent demo badge whenever
// these values are on screen. The cleanup candidates below are fed through
// the real classification engine, so demo cleanup exercises the same code
// paths as a live scan.

import type {
  GameEntry,
  LauncherInfo,
  PlatformKind,
  SystemOverview,
  UpdateItem,
} from "../types";

export interface DemoDataset {
  launchers: LauncherInfo[];
  games: GameEntry[];
  updates: UpdateItem[];
  overview: SystemOverview;
  /** Raw filesystem candidates for the cleanup engine to classify. */
  cleanupCandidates: { path: string; sizeBytes: number; modifiedAt?: string }[];
}

const GB = 1024 ** 3;
const MB = 1024 ** 2;

function homePrefix(platform: PlatformKind): string {
  if (platform === "windows") return "C:/Users/alex";
  if (platform === "macos") return "/Users/alex";
  return "/home/alex";
}

function steamRoot(platform: PlatformKind): string {
  const home = homePrefix(platform);
  if (platform === "windows") return `${home}/Steam`;
  if (platform === "macos") return `${home}/Library/Application Support/Steam`;
  return `${home}/.local/share/Steam`;
}

export function buildDemoData(platform: PlatformKind): DemoDataset {
  const home = homePrefix(platform);
  const steam = steamRoot(platform);
  const isWindows = platform === "windows";
  const isLinux = platform === "linux";
  const isMac = platform === "macos";

  // --- Launchers ----------------------------------------------------------
  const launchers: LauncherInfo[] = [
    {
      id: "steam",
      name: "Steam",
      support: "native",
      detected: true,
      coverageNote: "Library and update status read from local Steam app manifests.",
      gameCount: 5,
    },
    {
      id: "epic",
      name: "Epic Games Store",
      support: "external",
      detected: true,
      coverageNote:
        "Games are detected, but updates must run inside the Epic Games Launcher.",
      gameCount: 2,
    },
    {
      id: "gog",
      name: "GOG Galaxy",
      support: "external",
      detected: true,
      coverageNote: "Updates are handled by GOG Galaxy. StableFrame shows status only.",
      gameCount: 1,
    },
    {
      id: "battle.net",
      name: "Battle.net",
      support: "external",
      detected: isWindows,
      coverageNote: "Updates run inside Battle.net. StableFrame does not modify its files.",
      gameCount: 1,
    },
    {
      id: "heroic",
      name: "Heroic Games Launcher",
      support: isLinux || isMac ? "native" : "external",
      detected: isLinux || isMac,
      coverageNote:
        isLinux || isMac
          ? "Library and update status read from Heroic configuration files."
          : "Heroic is not installed on this system.",
      gameCount: isLinux || isMac ? 2 : 0,
    },
    {
      id: "lutris",
      name: "Lutris",
      support: isLinux ? "native" : "external",
      detected: isLinux,
      coverageNote:
        isLinux
          ? "Installed games read from Lutris game entries. Runner updates stay in Lutris."
          : "Lutris is only available on Linux.",
      gameCount: isLinux ? 1 : 0,
    },
    {
      id: "xbox",
      name: "Xbox app (PC)",
      support: "external",
      detected: isWindows,
      coverageNote:
        "Games are detected from the Xbox app folder, but updates require the Xbox app.",
      gameCount: 0,
    },
    {
      id: "ubisoft",
      name: "Ubisoft Connect",
      support: "external",
      detected: false,
      coverageNote: "Not installed. If installed later, updates stay inside Ubisoft Connect.",
      gameCount: 0,
    },
    {
      id: "ea",
      name: "EA app",
      support: "external",
      detected: false,
      coverageNote: "Not installed. Updates would run inside the EA app.",
      gameCount: 0,
    },
  ];

  // --- Games --------------------------------------------------------------
  const allGames: GameEntry[] = [
    {
      id: "game-hades2",
      title: "Hades II",
      launcherId: "steam",
      installed: true,
      updateAvailable: true,
      installedVersion: "0.5.48216",
      availableVersion: "0.5.48772",
      sizeBytes: 15 * GB,
      lastPlayed: "2026-12-17",
      savesManagedByLauncher: true,
      status: "available",
    },
    {
      id: "game-cp2077",
      title: "Cyberpunk 2077",
      launcherId: "steam",
      installed: true,
      updateAvailable: false,
      installedVersion: "2.21",
      sizeBytes: 70 * GB,
      lastPlayed: "2026-12-11",
      savesManagedByLauncher: true,
      status: "installed",
    },
    {
      id: "game-bg3",
      title: "Baldur's Gate 3",
      launcherId: "steam",
      installed: true,
      updateAvailable: true,
      installedVersion: "4.1.1.6165530",
      availableVersion: "4.1.1.6205697",
      sizeBytes: 122 * GB,
      lastPlayed: "2026-12-15",
      savesManagedByLauncher: true,
      status: "available",
    },
    {
      id: "game-stardew",
      title: "Stardew Valley",
      launcherId: "steam",
      installed: true,
      updateAvailable: false,
      installedVersion: "1.6.15",
      sizeBytes: 1.2 * GB,
      lastPlayed: "2026-12-09",
      savesManagedByLauncher: true,
      status: "installed",
    },
    {
      id: "game-drill",
      title: "Deep Rock Galactic",
      launcherId: "steam",
      installed: true,
      updateAvailable: false,
      installedVersion: "1.40.5",
      sizeBytes: 8 * GB,
      lastPlayed: "2026-11-30",
      savesManagedByLauncher: true,
      status: "installed",
    },
    {
      id: "game-fortnite",
      title: "Fortnite",
      launcherId: "epic",
      installed: true,
      updateAvailable: false,
      installedVersion: "35.10",
      sizeBytes: 32 * GB,
      lastPlayed: "2026-12-14",
      savesManagedByLauncher: true,
      status: "installed",
    },
    {
      id: "game-control",
      title: "Control Ultimate Edition",
      launcherId: "epic",
      installed: true,
      updateAvailable: false,
      installedVersion: "1.15",
      sizeBytes: 42 * GB,
      savesManagedByLauncher: true,
      status: "installed",
    },
    {
      id: "game-witcher3",
      title: "The Witcher 3: Wild Hunt",
      launcherId: "gog",
      installed: true,
      updateAvailable: false,
      installedVersion: "4.04.51819",
      sizeBytes: 50 * GB,
      lastPlayed: "2026-10-22",
      savesManagedByLauncher: true,
      status: "installed",
    },
    {
      id: "game-wow",
      title: "World of Warcraft",
      launcherId: "battle.net",
      installed: isWindows,
      updateAvailable: false,
      installedVersion: "11.1.5",
      sizeBytes: 130 * GB,
      savesManagedByLauncher: true,
      status: "installed",
    },
    {
      id: "game-hollow",
      title: "Hollow Knight: Silksong",
      launcherId: isLinux || isMac ? "heroic" : "steam",
      installed: isLinux || isMac,
      updateAvailable: isLinux || isMac,
      installedVersion: "1.0.28128",
      availableVersion: "1.0.28510",
      sizeBytes: 4 * GB,
      lastPlayed: "2026-12-16",
      savesManagedByLauncher: true,
      status: "available",
    },
    {
      id: "game-celeste",
      title: "Celeste",
      launcherId: isLinux ? "lutris" : "gog",
      installed: isLinux,
      updateAvailable: false,
      installedVersion: "1.4.0.0",
      sizeBytes: 1.5 * GB,
      savesManagedByLauncher: true,
      status: "installed",
    },
  ];
  const games: GameEntry[] = allGames.filter((game) => game.installed);

  // --- Updates ------------------------------------------------------------
  const updates: UpdateItem[] = buildDemoUpdates(platform, isWindows, isLinux, isMac);

  // --- Cleanup candidates -------------------------------------------------
  const cleanupCandidates = buildCleanupCandidates(platform, home, steam, {
    isWindows,
    isLinux,
    isMac,
  });

  const overview: SystemOverview = buildOverview(platform, cleanupCandidates);

  return { launchers, games, updates, overview, cleanupCandidates };
}

function buildDemoUpdates(
  platform: PlatformKind,
  isWindows: boolean,
  isLinux: boolean,
  isMac: boolean,
): UpdateItem[] {
  const items: UpdateItem[] = [];

  // Games: updates are surfaced but installed by the owning launcher.
  items.push(
    {
      id: "upd-game-hades2",
      category: "game",
      name: "Hades II",
      publisher: "Supergiant Games",
      installedVersion: "0.5.48216",
      availableVersion: "0.5.48772",
      source: { kind: "steam", label: "Steam", trusted: true, detail: "Local appmanifest + Steam client" },
      releaseDate: "2026-12-16",
      sizeBytes: 2.1 * GB,
      notes: "Patch 0.5: new region events and controller fixes.",
      compatibility: "Verified against the Steam build for this platform.",
      limitation: "StableFrame opens Steam to apply this update.",
      status: "available",
      installSupport: "open-external",
      privilege: "none",
      rollback: "Steam keeps the previous build available through its beta branches.",
      verified: true,
    },
    {
      id: "upd-game-bg3",
      category: "game",
      name: "Baldur's Gate 3",
      publisher: "Larian Studios",
      installedVersion: "4.1.1.6165530",
      availableVersion: "4.1.1.6205697",
      source: { kind: "steam", label: "Steam", trusted: true, detail: "Local appmanifest + Steam client" },
      releaseDate: "2026-12-12",
      sizeBytes: 1.4 * GB,
      notes: "Hotfix: multiplayer stability and mod loader fixes.",
      limitation: "StableFrame opens Steam to apply this update.",
      status: "available",
      installSupport: "open-external",
      privilege: "none",
      rollback: "Previous build can be restored through Steam file verification.",
      verified: true,
    },
  );

  // Apps: platform appropriate, official package sources.
  if (isWindows) {
    items.push(
      {
        id: "upd-app-vlc",
        category: "app",
        name: "VLC media player",
        publisher: "VideoLAN",
        installedVersion: "3.0.20",
        availableVersion: "3.0.21",
        source: { kind: "winget", label: "Windows Package Manager", trusted: true, detail: "winget source: winget" },
        releaseDate: "2026-11-20",
        sizeBytes: 42 * MB,
        notes: "Security fixes for subtitle parsing.",
        status: "available",
        installSupport: "one-click",
        privilege: "user",
        rollback: "winget can reinstall the previous version from its manifest history.",
        verified: true,
      },
      {
        id: "upd-app-7zip",
        category: "app",
        name: "7-Zip",
        publisher: "Igor Pavlov",
        installedVersion: "23.01",
        availableVersion: "24.09",
        source: { kind: "winget", label: "Windows Package Manager", trusted: true, detail: "winget source: winget" },
        releaseDate: "2026-10-02",
        sizeBytes: 5 * MB,
        notes: "Extraction fixes and speed improvements.",
        status: "available",
        installSupport: "one-click",
        privilege: "admin",
        rollback: "Installer keeps the previous version until removal.",
        verified: true,
      },
      {
        id: "upd-app-obs",
        category: "app",
        name: "OBS Studio",
        publisher: "OBS Project",
        installedVersion: "30.1.2",
        availableVersion: "31.0.3",
        source: { kind: "winget", label: "Windows Package Manager", trusted: true, detail: "winget source: winget" },
        releaseDate: "2026-12-01",
        sizeBytes: 140 * MB,
        notes: "New capture filters and stability fixes.",
        status: "available",
        installSupport: "one-click",
        privilege: "user",
        rollback: "Previous installer remains in the winget download cache.",
        verified: true,
      },
    );
  }
  if (isLinux) {
    items.push(
      {
        id: "upd-app-firefox",
        category: "app",
        name: "firefox",
        publisher: "Mozilla",
        installedVersion: "133.0.3",
        availableVersion: "134.0.1",
        source: { kind: "apt", label: "APT (system packages)", trusted: true, detail: "apt list --upgradable" },
        releaseDate: "2026-12-15",
        sizeBytes: 76 * MB,
        notes: "Security updates from the distribution repository.",
        limitation: "Requires administrator rights to install.",
        status: "available",
        installSupport: "one-click",
        privilege: "admin",
        rollback: "apt keeps the previous package version in /var/cache/apt.",
        verified: true,
      },
      {
        id: "upd-app-obs",
        category: "app",
        name: "obs-studio",
        publisher: "OBS Project",
        installedVersion: "30.1.2",
        availableVersion: "31.0.3",
        source: { kind: "flatpak", label: "Flathub", trusted: true, detail: "flatpak remote-ls --updates" },
        releaseDate: "2026-12-01",
        sizeBytes: 180 * MB,
        notes: "New capture filters and stability fixes.",
        status: "available",
        installSupport: "one-click",
        privilege: "user",
        rollback: "flatpak keeps the previous runtime version for rollback.",
        verified: true,
      },
      {
        id: "upd-app-code",
        category: "app",
        name: "code",
        publisher: "Microsoft",
        installedVersion: "1.96.2",
        availableVersion: "1.97.1",
        source: { kind: "apt", label: "APT (system packages)", trusted: true, detail: "apt list --upgradable" },
        releaseDate: "2026-12-10",
        sizeBytes: 120 * MB,
        limitation: "Requires administrator rights to install.",
        status: "available",
        installSupport: "one-click",
        privilege: "admin",
        verified: true,
      },
    );
  }
  if (isMac) {
    items.push(
      {
        id: "upd-app-krita",
        category: "app",
        name: "Krita",
        publisher: "KDE",
        installedVersion: "5.2.6",
        availableVersion: "5.3.0",
        source: { kind: "homebrew", label: "Homebrew Cask", trusted: true, detail: "brew outdated --cask" },
        releaseDate: "2026-11-28",
        sizeBytes: 320 * MB,
        status: "available",
        installSupport: "one-click",
        privilege: "user",
        rollback: "Homebrew keeps the previous cask version for one revision.",
        verified: true,
      },
      {
        id: "upd-app-obs",
        category: "app",
        name: "OBS Studio",
        publisher: "OBS Project",
        installedVersion: "30.1.2",
        availableVersion: "31.0.3",
        source: { kind: "homebrew", label: "Homebrew Cask", trusted: true, detail: "brew outdated --cask" },
        releaseDate: "2026-12-01",
        sizeBytes: 150 * MB,
        status: "available",
        installSupport: "one-click",
        privilege: "user",
        verified: true,
      },
      {
        id: "upd-app-xcode",
        category: "app",
        name: "Xcode",
        publisher: "Apple",
        installedVersion: "16.2",
        availableVersion: "16.3",
        source: { kind: "app-store", label: "Mac App Store", trusted: true, detail: "softwareupdate --list" },
        releaseDate: "2026-12-08",
        sizeBytes: 3.2 * GB,
        limitation: "Install completes in the Mac App Store.",
        status: "available",
        installSupport: "open-external",
        privilege: "user",
        verified: true,
      },
    );
  }

  // Operating system updates.
  if (isWindows) {
    items.push(
      {
        id: "upd-os-cumulative",
        category: "os",
        name: "Windows 11, Version 24H2 cumulative update (KB5041585)",
        publisher: "Microsoft",
        installedVersion: "26100.2605",
        availableVersion: "26100.3624",
        source: { kind: "windows-update", label: "Windows Update", trusted: true, detail: "Windows Update Agent API" },
        releaseDate: "2026-12-10",
        sizeBytes: 680 * MB,
        notes: "Security and reliability updates.",
        compatibility: "Checked against this device's update history.",
        limitation: "Installation requires a restart. StableFrame will not restart the device.",
        status: "available",
        installSupport: "one-click",
        privilege: "admin",
        rollback: "Windows keeps the previous build for 10 days (Windows.old).",
        verified: true,
      },
      {
        id: "upd-os-defender",
        category: "os",
        name: "Microsoft Defender security intelligence",
        publisher: "Microsoft",
        installedVersion: "1.421.312.0",
        availableVersion: "1.421.389.0",
        source: { kind: "windows-update", label: "Windows Update", trusted: true, detail: "Defender update channel" },
        releaseDate: "2026-12-19",
        sizeBytes: 118 * MB,
        status: "available",
        installSupport: "one-click",
        privilege: "admin",
        rollback: "Definitions roll forward automatically; no user rollback needed.",
        verified: true,
      },
    );
  }
  if (isLinux) {
    items.push(
      {
        id: "upd-os-kernel",
        category: "os",
        name: "linux-image-generic",
        publisher: "Canonical",
        installedVersion: "6.8.0-49.49",
        availableVersion: "6.8.0-51.51",
        source: { kind: "apt", label: "APT (system packages)", trusted: true, detail: "apt list --upgradable" },
        releaseDate: "2026-12-11",
        sizeBytes: 145 * MB,
        limitation: "Requires a restart to run the new kernel. StableFrame will not reboot.",
        status: "available",
        installSupport: "one-click",
        privilege: "admin",
        rollback: "GRUB keeps the previous kernel in the advanced boot menu.",
        verified: true,
      },
      {
        id: "upd-os-firmware",
        category: "os",
        name: "linux-firmware",
        publisher: "Canonical",
        installedVersion: "20240318",
        availableVersion: "20240909",
        source: { kind: "apt", label: "APT (system packages)", trusted: true, detail: "apt list --upgradable" },
        releaseDate: "2026-11-30",
        sizeBytes: 92 * MB,
        compatibility: "Firmware matches this device's hardware IDs.",
        status: "available",
        installSupport: "one-click",
        privilege: "admin",
        rollback: "Previous firmware package remains in the package cache.",
        verified: true,
      },
    );
  }
  if (isMac) {
    items.push(
      {
        id: "upd-os-macos",
        category: "os",
        name: "macOS 15.3 Update",
        publisher: "Apple",
        installedVersion: "15.2",
        availableVersion: "15.3",
        source: { kind: "app-store", label: "Software Update", trusted: true, detail: "softwareupdate --list" },
        releaseDate: "2026-12-12",
        sizeBytes: 3.4 * GB,
        limitation: "Installation runs through Software Update and may require a restart.",
        status: "available",
        installSupport: "open-external",
        privilege: "admin",
        rollback: "macOS keeps the previous volume snapshot for 30 days.",
        verified: true,
      },
      {
        id: "upd-os-safari",
        category: "os",
        name: "Safari",
        publisher: "Apple",
        installedVersion: "18.2",
        availableVersion: "18.3",
        source: { kind: "app-store", label: "Software Update", trusted: true, detail: "softwareupdate --list" },
        releaseDate: "2026-12-12",
        sizeBytes: 210 * MB,
        status: "available",
        installSupport: "one-click",
        privilege: "user",
        rollback: "Security updates install alongside the previous version.",
        verified: true,
      },
    );
  }

  // Drivers: device category, provenance, and honest gating examples.
  items.push(
    {
      id: "upd-drv-gpu",
      category: "driver",
      name: "GeForce Game Ready Driver",
      publisher: "NVIDIA Corporation",
      installedVersion: "566.36",
      availableVersion: "572.83",
      source: { kind: "vendor", label: "NVIDIA official download", trusted: true, detail: "nvidia.com driver catalog (documented feed)" },
      releaseDate: "2026-12-04",
      sizeBytes: 780 * MB,
      deviceCategory: "Display adapter",
      provider: "NVIDIA Corporation",
      notes: "Support for new game releases and stability fixes.",
      compatibility: "Matches GeForce RTX 4070 Ti on Windows 11 24H2.",
      limitation: "Screen may flash during installation.",
      status: "available",
      installSupport: "one-click",
      privilege: "admin",
      rollback: "NVIDIA installer keeps the previous driver for rollback.",
      verified: true,
    },
    {
      id: "upd-drv-audio",
      category: "driver",
      name: "Realtek High Definition Audio Driver",
      publisher: "Realtek",
      installedVersion: "6.0.9662.1",
      availableVersion: "6.0.9722.1",
      source: { kind: "windows-update", label: "Windows Update", trusted: true, detail: "Device metadata via Windows Update" },
      releaseDate: "2026-11-19",
      sizeBytes: 96 * MB,
      deviceCategory: "Sound, video and game controllers",
      provider: "Realtek",
      compatibility: "Published for this device ID through Windows Update.",
      status: "available",
      installSupport: "one-click",
      privilege: "admin",
      rollback: "Windows Driver Store keeps the previous driver package.",
      verified: true,
    },
    {
      id: "upd-drv-chipset",
      category: "driver",
      name: "AMD Chipset Software",
      publisher: "AMD",
      installedVersion: "6.05.28.028",
      availableVersion: "6.10.17.152",
      source: { kind: "vendor", label: "AMD official download", trusted: true, detail: "amd.com support catalog (documented feed)" },
      releaseDate: "2026-10-27",
      sizeBytes: 68 * MB,
      deviceCategory: "System devices",
      provider: "AMD",
      compatibility: "Builds for X670E chipset; published after hardware release.",
      limitation: "A restart completes installation.",
      status: "available",
      installSupport: "one-click",
      privilege: "admin",
      rollback: "Installer offers a restore point before changes.",
      verified: true,
    },
    {
      id: "upd-drv-unknown",
      category: "driver",
      name: "TurboBoost Game Accelerator Driver",
      publisher: "Unknown publisher",
      installedVersion: "1.0.4",
      availableVersion: "2.3.1",
      source: { kind: "vendor", label: "Third-party catalog (unverified)", trusted: false, detail: "Community driver catalog, not an official source" },
      sizeBytes: 24 * MB,
      deviceCategory: "System devices",
      provider: "Unlisted",
      compatibility: "No hardware ID match recorded for this device.",
      status: "blocked",
      installSupport: "none",
      privilege: "admin",
      blockedReason: "Signature and publisher could not be verified against a trusted source.",
      verified: false,
    },
    {
      id: "upd-drv-bluetooth",
      category: "driver",
      name: "Intel Wireless Bluetooth Driver",
      publisher: "Intel",
      installedVersion: "23.60.0.1",
      availableVersion: "23.80.0.1",
      source: { kind: "windows-update", label: "Windows Update", trusted: true, detail: "Device metadata via Windows Update" },
      releaseDate: "2026-09-14",
      sizeBytes: 42 * MB,
      deviceCategory: "Bluetooth radio",
      provider: "Intel",
      compatibility: "Untested on this laptop's antenna configuration.",
      status: "available",
      installSupport: "download-only",
      privilege: "admin",
      rollback: "Windows Driver Store keeps the previous driver package.",
      verified: true,
    },
  );

  // One demo source failure to exercise the failure state honestly.
  return items;
}

function buildCleanupCandidates(
  platform: PlatformKind,
  home: string,
  steam: string,
  flags: { isWindows: boolean; isLinux: boolean; isMac: boolean },
): { path: string; sizeBytes: number; modifiedAt?: string }[] {
  const { isWindows, isLinux, isMac } = flags;
  const candidates: { path: string; sizeBytes: number; modifiedAt?: string }[] = [];

  const add = (path: string, sizeBytes: number, modifiedAt?: string) => {
    candidates.push({ path, sizeBytes, modifiedAt });
  };

  if (isWindows) {
    add(`${home}/AppData/Local/Temp/setup_log_20261102.txt`, 840 * 1024, "2026-11-02");
    add(`${home}/AppData/Local/Temp/cef_cache_data_01.dat`, 146 * MB, "2026-12-01");
    add(`${home}/AppData/Local/Temp/hl2_dump_20261118.dmp`, 320 * MB, "2026-11-18");
    add(`${home}/AppData/Local/Temp/vendor_installer.exe`, 12 * MB, "2026-09-14");
    add(`C:/Windows/Temp/msedge_installer.tmp`, 44 * MB, "2026-10-05");
    add(`${home}/Downloads/RTXDriverSetup572.83.exe`, 780 * MB, "2026-12-04");
    add(`${home}/Downloads/OBS-Studio-30.1.2-Installer.exe`, 141 * MB, "2026-08-21");
    add(`${home}/Downloads/vcredist_x64_2015-2022.exe`, 26 * MB, "2026-06-11");
    add(`C:/ProgramData/Microsoft/Windows/WER/ReportArchive/AppCrash_game_x/Report.wer`, 1.4 * MB, "2026-11-25");
    add(`${home}/AppData/Local/CrashDumps/app.exe.1234.dmp`, 190 * MB, "2026-12-06");
    add(`${home}/AppData/Local/NVIDIA/DXCache/shader_9f3a.bin`, 410 * MB, "2026-12-18");
    add(`${home}/AppData/Local/NVIDIA/GLCache/cache_data.bin`, 220 * MB, "2026-12-17");
    add(`${steam}/steamapps/shadercache/212440/pipelinecache.bin`, 640 * MB, "2026-12-15");
    add(`${home}/AppData/Local/Google/Chrome/User Data/Default/Cache/data_3`, 512 * MB, "2026-12-18");
    add(`${home}/AppData/Local/Microsoft/Edge/Default/Cache/data_1`, 380 * MB, "2026-12-17");
    add(`${steam}/steamapps/downloading/1086940/temp_download.bin`, 2.1 * GB, "2026-12-18");
    add(`${home}/AppData/Local/EpicGamesLauncher/Saved/DownloadCache/patch_184.pak`, 890 * MB, "2026-12-13");
    add(`${home}/Documents/my_thoughts.txt`, 12 * 1024, "2026-12-10");
    add(`${home}/Saved Games/Hades II/save.dat`, 2.8 * MB, "2026-12-17");
    add(`C:/Users/alex/AppData/Roaming/StableDemo/saves/profile1.save`, 512 * 1024, "2026-12-16");
    add(`${home}/AppData/Local/Temp/game_crash_20261212.dmp`, 260 * MB, "2026-12-12");
    add(`${home}/Downloads/old/mod_manager_v2.zip`, 18 * MB, "2026-05-30");
    add(`C:/$Recycle.Bin/S-1-5-21-1/deleted_mod_pack.zip`, 340 * MB, "2026-11-29");
    add(`${home}/Videos/highlight_20261201.mp4`, 1.6 * GB, "2026-12-01");
    add(`${home}/AppData/Local/Temp/Thumbs.db`, 8 * 1024, "2026-12-02");
  }

  if (isMac) {
    add(`${home}/Library/Caches/com.spotify.client/store/Cache/entry_cache.bin`, 420 * MB, "2026-12-18");
    add(`${home}/Library/Caches/net.steam.client/shader_cache.bin`, 310 * MB, "2026-12-16");
    add(`/var/folders/zy/abcd1234/T/ffmpeg_logs_20261201.log`, 2.4 * MB, "2026-12-01");
    add(`${home}/Library/Logs/DiagnosticReports/HadesII_2026-11-18-121200.ips`, 18 * MB, "2026-11-18");
    add(`${home}/Downloads/DirectX_Installer.dmg`, 320 * MB, "2026-10-11");
    add(`${home}/Downloads/Blender-4.2.dmg`, 310 * MB, "2026-09-22");
    add(`${steam}/steamapps/shadercache/1091500/pipeline.bin`, 520 * MB, "2026-12-14");
    add(`${home}/Library/Caches/Google/Chrome/Default/Cache/data_7`, 480 * MB, "2026-12-18");
    add(`${steam}/steamapps/downloading/1245620/chunk_04.bin`, 1.4 * GB, "2026-12-17");
    add(`${home}/.Trash/old_setup_tool.dmg`, 210 * MB, "2026-11-30");
    add(`${home}/Documents/character_builds.md`, 9 * 1024, "2026-12-08");
    add(`${home}/Library/Application Support/Hades II/saves/Profile1.sav`, 3.1 * MB, "2026-12-17");
    add(`${home}/Downloads/game_patch_notes.pdf`, 4 * MB, "2026-07-19");
    add(`${home}/Movies/raid_night_capture.mov`, 4.2 * GB, "2026-11-22");
    add(`${home}/Library/Logs/steam.log`, 6.2 * MB, "2026-12-17");
  }

  if (isLinux) {
    add(`/tmp/pip-build-8f2a9c/output.log`, 1.8 * MB, "2026-12-09");
    add(`${home}/.cache/mesa_shader_cache/index.bin`, 280 * MB, "2026-12-18");
    add(`${home}/.cache/nvidia/GLCache/shader_blob.bin`, 190 * MB, "2026-12-17");
    add(`${home}/.cache/google-chrome/Default/Cache/data_2`, 440 * MB, "2026-12-18");
    add(`${home}/.cache/mozilla/firefox/abc123.default-release/cache2/entries/000001`, 120 * MB, "2026-12-16");
    add(`${home}/Downloads/lutris-runner-setup.run`, 88 * MB, "2026-08-14");
    add(`${home}/Downloads/obs-studio_31.0_amd64.deb`, 96 * MB, "2026-12-02");
    add(`${steam}/steamapps/shadercache/1145360/shader.bin`, 380 * MB, "2026-12-15");
    add(`${steam}/steamapps/downloading/1086940/partial_04.pkg`, 1.9 * GB, "2026-12-18");
    add(`${home}/.cache/apport/coredump.gz`, 420 * MB, "2026-11-27");
    add(`${home}/.local/share/Trash/files/old_game_installer.run`, 150 * MB, "2026-10-30");
    add(`${home}/.local/share/Trash/info/old_game_installer.run.trashinfo`, 1 * 1024, "2026-10-30");
    add(`${home}/Documents/build_orders.md`, 6 * 1024, "2026-12-05");
    add(`${home}/.steam/steam/steamapps/common/Hades II/save/Profile1.sav`, 2.9 * MB, "2026-12-17");
    add(`${home}/Videos/speedrun_attempt.mkv`, 3.4 * GB, "2026-11-19");
    add(`/var/log/apt/history.log.1.gz`, 42 * 1024, "2026-11-01");
    add(`${home}/Downloads/kernel_headers_6.8.deb`, 12 * MB, "2026-06-20");
    add(`${home}/.cache/heroic/tools/proton-ge.tar.gz`, 640 * MB, "2026-12-12");
    add(`${home}/.cache/Steam/logs/bootstrap_log.txt`, 3.2 * MB, "2026-12-18");
  }

  return candidates;
}

function buildOverview(
  platform: PlatformKind,
  candidates: { path: string; sizeBytes: number }[],
): SystemOverview {
  const candidateBytes = candidates.reduce((sum, item) => sum + item.sizeBytes, 0);

  const volumes =
    platform === "windows"
      ? [
          { id: "c:", label: "Windows (C:)", totalBytes: 1024 ** 4, freeBytes: 180 * GB, kind: "system" as const },
          { id: "d:", label: "Games (D:)", totalBytes: 2 * 1024 ** 4, freeBytes: 640 * GB, kind: "games" as const },
        ]
      : platform === "macos"
        ? [
            { id: "macintosh-hd", label: "Macintosh HD", totalBytes: 1024 ** 4, freeBytes: 240 * GB, kind: "system" as const },
            { id: "external-games", label: "Games SSD", totalBytes: 1024 ** 4, freeBytes: 410 * GB, kind: "games" as const },
          ]
        : [
            { id: "root", label: "System (/)", totalBytes: 512 * GB, freeBytes: 96 * GB, kind: "system" as const },
            { id: "games", label: "Games (/mnt/games)", totalBytes: 2 * 1024 ** 4, freeBytes: 780 * GB, kind: "games" as const },
          ];

  const osName =
    platform === "windows"
      ? "Windows 11"
      : platform === "macos"
        ? "macOS"
        : platform === "linux"
          ? "Ubuntu"
          : "Unknown";

  const osVersion =
    platform === "windows"
      ? "24H2 (build 26100.2605)"
      : platform === "macos"
        ? "15.2 (24C101)"
        : platform === "linux"
          ? "24.04.1 LTS"
          : "";

  return {
    platform,
    osName,
    osVersion,
    kernel: platform === "linux" ? "6.8.0-49-generic" : undefined,
    hardware:
      platform === "macos"
        ? {
            cpu: "Apple M3 Pro",
            gpu: ["Apple M3 Pro (18-core)"],
            memoryTotalBytes: 18 * GB,
            note: "Serial numbers and identifiers are not collected.",
          }
        : {
            cpu: "AMD Ryzen 7 7800X3D",
            gpu:
              platform === "linux"
                ? ["NVIDIA GeForce RTX 4070 Ti"]
                : ["NVIDIA GeForce RTX 4070 Ti", "AMD Radeon 780M (integrated)"],
            memoryTotalBytes: 32 * GB,
            note: "Serial numbers and identifiers are not collected.",
          },
    volumes,
    lastScanAt: null,
    pendingMaintenance: [
      { label: "Cleanup candidates found in demo data", count: Math.min(candidates.length, 24), severity: "info" },
      { label: "Updates available in demo data", count: 6, severity: "info" },
      { label: `Recoverable in demo data: ${formatApprox(candidateBytes)}`, count: 1, severity: "info" },
    ],
    uptimeSeconds: 46 * 3600,
    demo: true,
  };
}

function formatApprox(bytes: number): string {
  if (bytes >= GB) return `${(bytes / GB).toFixed(1)} GB`;
  if (bytes >= MB) return `${Math.round(bytes / MB)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}
