// Regression: the updates:check offline gate must not block a healthy
// machine. Startup lands the state machine in "checking" (os-online), and
// the old strict "online only" check threw the offline error for every
// update check, permanently, because nothing behind the gate could confirm
// "online". Checks now run unless connectivity is confirmed down.

import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

import { StableFrameService, type ServiceDeps } from "../src/main/ipc";
import { ConnectivityService } from "../src/main/connectivity";
import type { ActivityStore } from "../src/main/store/activityStore";
import type { SettingsStore } from "../src/main/store/settingsStore";
import { mergeSettings } from "../src/shared/settings";
import { OFFLINE_ERROR_MESSAGE } from "../src/shared/net/connectivity";
import type { Settings } from "../src/shared/types";

function makeService() {
  let current: Settings = mergeSettings({ demoMode: true, onboardingComplete: true });
  const connectivity = new ConnectivityService({ probe: null });

  const deps: ServiceDeps = {
    settingsStore: {
      load: async () => current,
      get: async () => current,
      update: async (patch: Partial<Settings>) => {
        current = { ...current, ...patch };
        return current;
      },
    } as unknown as SettingsStore,
    activityStore: {
      record: async () => undefined,
      list: async () => [],
    } as unknown as ActivityStore,
    connectivity,
    homeDir: "/home/test",
    userDataDir: "/tmp/test",
    appVersion: "0.1.0",
    platformLabel: "Test",
    sendEvent: () => undefined,
    openExternal: async () => undefined,
  };

  return { service: new StableFrameService(deps), connectivity };
}

describe("updates:check offline gate", () => {
  it("runs the check on a freshly started app instead of throwing offline", async () => {
    const { service, connectivity } = makeService();
    await service.initialize();
    // Exactly the packaged startup sequence.
    connectivity.setOsOnline(true);

    const result = (await service.dispatch("updates:check", {})) as {
      demo: boolean;
      items: unknown[];
    };
    expect(result.demo).toBe(true);
    expect(Array.isArray(result.items)).toBe(true);
  });

  it("still refuses checks when connectivity is confirmed down", async () => {
    const { service, connectivity } = makeService();
    await service.initialize();
    connectivity.setOsOnline(false);

    await expect(service.dispatch("updates:check", {})).rejects.toThrow(OFFLINE_ERROR_MESSAGE);
  });

  it("recovers after the connection comes back", async () => {
    const { service, connectivity } = makeService();
    await service.initialize();
    connectivity.setOsOnline(false);
    await expect(service.dispatch("updates:check", {})).rejects.toThrow();

    connectivity.setOsOnline(true);
    const result = (await service.dispatch("updates:check", {})) as { demo: boolean };
    expect(result.demo).toBe(true);
  });
});
