// StableFrame main process.
// Sets up a hardened window, wires settings, activity, connectivity, and
// the IPC service, and keeps all external navigation out of the app.

import { app, BrowserWindow, dialog, Menu, net, shell } from "electron";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { ActivityStore } from "./store/activityStore";
import { SettingsStore } from "./store/settingsStore";
import { ConnectivityService, httpProbe } from "./connectivity";
import { StableFrameService, registerIpc } from "./ipc";

const isDev = Boolean(process.env.ELECTRON_RENDERER_URL);

let mainWindow: BrowserWindow | null = null;

/** Best effort startup log so failures are diagnosable from the user data dir. */
function logStartup(line: string): void {
  try {
    const dir = app.getPath("userData");
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, "main.log"), `[${new Date().toISOString()}] ${line}\n`);
  } catch {
    // Logging must never break startup.
  }
}

function platformLabel(): string {
  switch (process.platform) {
    case "win32":
      return "Windows";
    case "darwin":
      return "macOS";
    case "linux":
      return "Linux";
    default:
      return process.platform;
  }
}

function buildMenu(): void {
  // Menu conventions follow the host platform while keeping the same actions.
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: "File",
      submenu: [
        {
          label: "Check for updates",
          accelerator: "CmdOrCtrl+U",
          click: () =>
            mainWindow?.webContents.send("sf:event", { type: "menu:action", action: "check-updates" }),
        },
        { type: "separator" },
        process.platform === "darwin" ? { role: "close" } : { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Help",
      submenu: [
        {
          label: "StableFrame on GitHub",
          click: () => void shell.openExternal("https://github.com/CoderGnarw/stableframe"),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow(): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 980,
    minHeight: 640,
    show: false,
    backgroundColor: "#0b0b10",
    title: "StableFrame",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: isDev,
    },
  });

  mainWindow.once("ready-to-show", () => mainWindow?.show());
  // Fallback: some GPU or compositing setups never emit ready-to-show, and a
  // hidden window with no fallback looks like a process that does nothing.
  mainWindow.webContents.once("did-finish-load", () => {
    setTimeout(() => {
      if (mainWindow && !mainWindow.isVisible()) {
        mainWindow.show();
        logStartup("window shown via did-finish-load fallback");
      }
    }, 800);
  });
  mainWindow.webContents.on("did-fail-load", (_event, code, description, url) => {
    if (code === -3) return; // ERR_ABORTED is normal during navigation.
    const message = `Loading the interface failed (${code} ${description}) at ${url}.`;
    logStartup(message);
    dialog.showErrorBox("StableFrame failed to start", message);
  });

  // No navigation away from the app; allowed schemes open in the system browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https|steam):/i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    const devServerUrl = process.env.ELECTRON_RENDERER_URL ?? "";
    const isDevServer = isDev && devServerUrl !== "" && url.startsWith(devServerUrl);
    const isFile = url.startsWith("file://");
    if (!isDevServer && !isFile) event.preventDefault();
  });

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    await mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    try {
      await mainWindow.loadFile(path.join(__dirname, "../../dist/index.html"));
    } catch (error) {
      // did-fail-load reports the details; keep running so the user sees it.
      logStartup(`loadFile failed: ${String(error)}`);
    }
  }
}

app.whenReady().then(async () => {
  const userDataDir = app.getPath("userData");
  const settingsStore = new SettingsStore(path.join(userDataDir, "settings.json"));
  const activityStore = new ActivityStore(path.join(userDataDir, "activity.json"), os.homedir());

  const settings = await settingsStore.load();
  await activityStore.load();

  const connectivity = new ConnectivityService({
    // Demo mode never probes the network: OS events alone drive the state.
    probe: settings.demoMode ? null : httpProbe(),
    onStatus: (status) => {
      mainWindow?.webContents.send("sf:event", { type: "net:changed", status });
    },
  });
  connectivity.setOsOnline(net.isOnline());
  activityStore.onChange((entry) => {
    mainWindow?.webContents.send("sf:event", { type: "activity:added", entry });
  });

  const service = new StableFrameService({
    settingsStore,
    activityStore,
    connectivity,
    homeDir: os.homedir(),
    userDataDir,
    appVersion: app.getVersion(),
    platformLabel: platformLabel(),
    sendEvent: (event) => mainWindow?.webContents.send("sf:event", event),
    openExternal: (url) => shell.openExternal(url),
  });
  await service.initialize();

  registerIpc(service);

  buildMenu();
  await createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
}).catch((error: unknown) => {
  // A rejected startup chain used to leave a headless process with no window
  // and no message. Report it visibly and exit.
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
  logStartup(`startup failed: ${message}`);
  dialog.showErrorBox(
    "StableFrame failed to start",
    `${message}\n\nA log was written to ${path.join(app.getPath("userData"), "main.log")}`,
  );
  app.quit();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
