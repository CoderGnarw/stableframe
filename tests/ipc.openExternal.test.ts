// Regression tests for the app:openExternal IPC path.
//
// The handler used to be registered twice (once in registerIpc's channel loop,
// once directly in main.ts), which made Electron throw during startup before
// any window was created: the process stayed alive with nothing on screen.
// The payload shape also disagreed between renderer ({ url }) and main (raw
// string). The channel now has exactly one handler, in dispatch.

import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// ipc.ts imports ipcMain from electron; the electron binary cannot be
// installed in this sandbox, so the module is replaced with a stub.
vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

import { StableFrameService, type ServiceDeps } from "../src/main/ipc";
import type { ConnectivityService } from "../src/main/connectivity";
import type { ActivityStore } from "../src/main/store/activityStore";
import type { SettingsStore } from "../src/main/store/settingsStore";

function makeService(openExternal: (url: string) => Promise<void>): StableFrameService {
  const deps: ServiceDeps = {
    settingsStore: {} as unknown as SettingsStore,
    activityStore: {} as unknown as ActivityStore,
    connectivity: {} as unknown as ConnectivityService,
    homeDir: "/home/test",
    userDataDir: "/tmp/test",
    appVersion: "0.1.0",
    platformLabel: "Test",
    sendEvent: () => undefined,
    openExternal,
  };
  return new StableFrameService(deps);
}

describe("app:openExternal dispatch", () => {
  it("opens https and steam urls and reports success", async () => {
    const opened: string[] = [];
    const service = makeService(async (url) => {
      opened.push(url);
    });

    const httpsResult = await service.dispatch("app:openExternal", {
      url: "https://example.com/docs",
    });
    const steamResult = await service.dispatch("app:openExternal", {
      url: "steam://run/1145360",
    });

    expect(httpsResult).toEqual({ opened: true });
    expect(steamResult).toEqual({ opened: true });
    expect(opened).toEqual(["https://example.com/docs", "steam://run/1145360"]);
  });

  it("rejects every other scheme or payload without opening anything", async () => {
    const opened: string[] = [];
    const service = makeService(async (url) => {
      opened.push(url);
    });

    const badPayloads: unknown[] = [
      { url: "file:///etc/passwd" },
      { url: "http://example.com" },
      { url: "javascript:alert(1)" },
      { url: "smb://server/share" },
      { url: 42 },
      { url: null },
      {},
      "https://example.com",
    ];

    for (const payload of badPayloads) {
      await expect(service.dispatch("app:openExternal", payload)).rejects.toThrow();
    }
    expect(opened).toEqual([]);
  });

  it("keeps the handler registered in exactly one place", () => {
    const read = (relative: string) =>
      readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");

    // main.ts must not register handlers itself; registerIpc owns that surface.
    const mainSource = read("../src/main/main.ts");
    expect(mainSource).not.toContain("ipcMain.handle");

    // registerIpc registers one handler per allowlisted channel, once.
    const ipcSource = read("../src/main/ipc.ts");
    expect(ipcSource.match(/ipcMain\.handle\(/g) ?? []).toHaveLength(1);
  });
});
