// Runtime demo mode toggle: settings:set with demoMode must rebuild the
// adapter (so capabilities switch immediately) and update the connectivity
// probe (demo never probes; live mode gets the probe back without restart).

import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

import { StableFrameService, type ServiceDeps } from "../src/main/ipc";
import type { ConnectivityService } from "../src/main/connectivity";
import type { ActivityStore } from "../src/main/store/activityStore";
import type { SettingsStore } from "../src/main/store/settingsStore";
import { mergeSettings } from "../src/shared/settings";
import type { Settings } from "../src/shared/types";

function makeService() {
  let current: Settings = mergeSettings({ demoMode: true, onboardingComplete: true });
  const setProbe = vi.fn();

  const settingsStore = {
    load: async () => current,
    get: async () => current,
    update: async (patch: Partial<Settings>) => {
      current = { ...current, ...patch };
      return current;
    },
    save: async (next: Settings) => {
      current = next;
      return current;
    },
  } as unknown as SettingsStore;

  const deps: ServiceDeps = {
    settingsStore,
    activityStore: { record: async () => undefined, list: async () => [] } as unknown as ActivityStore,
    connectivity: { setProbe } as unknown as ConnectivityService,
    homeDir: "/home/test",
    userDataDir: "/tmp/test",
    appVersion: "0.1.0",
    platformLabel: "Test",
    sendEvent: () => undefined,
    openExternal: async () => undefined,
  };

  return { service: new StableFrameService(deps), setProbe };
}

describe("demo mode toggle", () => {
  it("rebuilds the adapter when demo mode is switched off", async () => {
    const { service } = makeService();
    await service.initialize();

    const demoInfo = (await service.dispatch("app:getInfo", {})) as {
      demo: boolean;
      capabilities: unknown;
    };
    expect(demoInfo.demo).toBe(true);

    await service.dispatch("settings:set", { patch: { demoMode: false } });

    const liveInfo = (await service.dispatch("app:getInfo", {})) as {
      demo: boolean;
      capabilities: unknown;
    };
    expect(liveInfo.demo).toBe(false);
    // The rebuilt live adapter has different capability notes than demo data.
    expect(liveInfo.capabilities).not.toEqual(demoInfo.capabilities);
  });

  it("swaps the connectivity probe with the mode", async () => {
    const { service, setProbe } = makeService();
    await service.initialize();

    await service.dispatch("settings:set", { patch: { demoMode: false } });
    expect(setProbe).toHaveBeenLastCalledWith(expect.any(Function));

    await service.dispatch("settings:set", { patch: { demoMode: true } });
    expect(setProbe).toHaveBeenLastCalledWith(null);
  });
});
