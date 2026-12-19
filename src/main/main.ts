// StableFrame main process.
// Sets up a hardened window, wires settings, activity, connectivity, and
// the IPC service, and keeps all external navigation out of the app.

import { app, BrowserWindow, ipcMain, Menu, net, shell } from "electron";
import * as path from "node:path";
import * as os from "node:os";
import { ActivityStore } from "./store/activityStore";
import { SettingsStore } from "./store/settingsStore";
import { ConnectivityService, httpProbe } from "./connectivity";
import { StableFrameService, registerIpc } from "./ipc";

const isDev = Boolean(process.env.ELECTRON_RENDERER_URL);

let mainWindow: BrowserWindow | null = null;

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
    await mainWindow.loadFile(path.join(__dirname, "../../dist/index.html"));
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
  });
  await service.initialize();

  registerIpc(service);

  // External links only over https, opened in the system browser.
  ipcMain.handle("app:openExternal", async (_event, url: unknown) => {
    // https for docs, steam for launcher handoff. Nothing else is allowed.
    if (typeof url !== "string" || !/^(https:\/\/|steam:\/\/)/i.test(url)) {
      throw new Error("Only https and steam links can be opened.");
    }
    await shell.openExternal(url);
    return { opened: true };
  });

  buildMenu();
  await createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
