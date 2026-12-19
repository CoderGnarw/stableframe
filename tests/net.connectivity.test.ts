import { describe, expect, it } from "vitest";
import {
  defaultNetOptions,
  initialNetState,
  isNetworkAllowed,
  OFFLINE_CAPABILITIES,
  reduceNet,
  requiresNetwork,
  type NetReducerState,
} from "../src/shared/net/connectivity";
import { ConnectivityService } from "../src/main/connectivity";

const at = "2026-12-19T12:00:00.000Z";
const later = "2026-12-19T12:00:05.000Z";

function reduceAll(events: Parameters<typeof reduceNet>[1][], start = initialNetState): NetReducerState {
  return events.reduce((state, event) => reduceNet(state, event), start);
}

describe("reduceNet offline behavior", () => {
  it("starts online", () => {
    expect(initialNetState.state).toBe("online");
    expect(isNetworkAllowed(initialNetState)).toBe(true);
  });

  it("stays online after a single failed probe", () => {
    const state = reduceNet(initialNetState, { type: "probe-failed", at, reason: "timeout" });
    expect(state.state).toBe("checking");
    expect(state.consecutiveFailures).toBe(1);
  });

  it("goes offline after reaching the failure threshold", () => {
    const state = reduceAll([
      { type: "probe-failed", at, reason: "timeout" },
      { type: "probe-failed", at, reason: "timeout" },
    ]);
    expect(state.state).toBe("offline");
    expect(state.reason).toBe("timeout");
    expect(isNetworkAllowed(state)).toBe(false);
  });

  it("recovers to online when a probe succeeds", () => {
    const state = reduceAll([
      { type: "probe-failed", at, reason: "timeout" },
      { type: "probe-failed", at, reason: "timeout" },
      { type: "probe-succeeded", at: later },
    ]);
    expect(state.state).toBe("online");
    expect(state.consecutiveFailures).toBe(0);
    expect(state.reason).toBeUndefined();
  });

  it("honors a custom failure threshold", () => {
    const state = reduceNet(
      initialNetState,
      { type: "probe-failed", at, reason: "x" },
      { failureThreshold: 1 },
    );
    expect(state.state).toBe("offline");
  });

  it("enters offline immediately when the OS reports no connection", () => {
    const state = reduceNet(initialNetState, {
      type: "os-offline",
      at,
      reason: "The operating system reports no connection.",
    });
    expect(state.state).toBe("offline");
    expect(state.osOffline).toBe(true);
  });

  it("stays offline while the OS still reports offline, even if a probe passes", () => {
    const offline = reduceNet(initialNetState, { type: "os-offline", at, reason: "cable out" });
    const afterProbe = reduceNet(offline, { type: "probe-succeeded", at: later });
    expect(afterProbe.state).toBe("offline");
    expect(afterProbe.osOffline).toBe(true);
  });

  it("returns to checking when the OS reports the connection is back", () => {
    const offline = reduceNet(initialNetState, { type: "os-offline", at, reason: "cable out" });
    const restored = reduceNet(offline, { type: "os-online", at: later });
    expect(restored.state).toBe("checking");
    expect(restored.osOffline).toBe(false);
    const online = reduceNet(restored, { type: "probe-succeeded", at: later });
    expect(online.state).toBe("online");
  });

  it("moves to checking when a manual probe starts from online", () => {
    const state = reduceNet(initialNetState, { type: "probe-started", at });
    expect(state.state).toBe("checking");
  });
});

describe("reduceNet paused operations", () => {
  it("records paused operations without duplicates", () => {
    const state = reduceAll([
      { type: "pause", operation: "updates:check" },
      { type: "pause", operation: "updates:check" },
      { type: "pause", operation: "updates:download" },
    ]);
    expect(state.paused).toEqual(["updates:check", "updates:download"]);
  });

  it("resumes only the named operation", () => {
    const state = reduceAll([
      { type: "pause", operation: "updates:check" },
      { type: "pause", operation: "updates:download" },
      { type: "resume", operation: "updates:check" },
    ]);
    expect(state.paused).toEqual(["updates:download"]);
  });

  it("clears the pause list when connectivity recovers", () => {
    const state = reduceAll([
      { type: "pause", operation: "updates:check" },
      { type: "probe-failed", at, reason: "x" },
      { type: "probe-failed", at, reason: "x" },
      { type: "probe-succeeded", at: later },
    ]);
    expect(state.paused).toEqual([]);
    expect(state.state).toBe("online");
  });

  it("keeps paused operations while offline", () => {
    const state = reduceAll([
      { type: "pause", operation: "updates:check" },
      { type: "os-offline", at, reason: "x" },
    ]);
    expect(state.paused).toEqual(["updates:check"]);
    expect(isNetworkAllowed(state)).toBe(false);
  });
});

describe("offline documentation helpers", () => {
  it("marks update checks and downloads as network operations", () => {
    expect(requiresNetwork("updates:check")).toBe(true);
    expect(requiresNetwork("updates:download")).toBe(true);
    expect(requiresNetwork("cleanup:scan")).toBe(false);
    expect(requiresNetwork("games:scan")).toBe(false);
  });

  it("documents which features work offline", () => {
    const local = OFFLINE_CAPABILITIES.filter((entry) => entry.worksOffline);
    const online = OFFLINE_CAPABILITIES.filter((entry) => !entry.worksOffline);
    expect(local.length).toBeGreaterThanOrEqual(3);
    expect(online.some((entry) => entry.label.includes("Driver"))).toBe(true);
  });

  it("uses a sane default threshold", () => {
    expect(defaultNetOptions.failureThreshold).toBeGreaterThanOrEqual(2);
  });
});

describe("ConnectivityService gating", () => {
  it("allows network work right after the OS reports it is back online", () => {
    // Regression: startup dispatches os-online, which lands in "checking".
    // The old strict isOnline() gate then blocked every update check forever
    // because nothing could confirm "online" behind the gate.
    const service = new ConnectivityService({ probe: null });
    service.setOsOnline(true);
    expect(service.status().state).toBe("checking");
    expect(service.networkAllowed()).toBe(true);
  });

  it("blocks network work only in a confirmed offline state", () => {
    const service = new ConnectivityService({ probe: null });
    service.setOsOnline(false);
    expect(service.networkAllowed()).toBe(false);

    service.setOsOnline(true);
    expect(service.networkAllowed()).toBe(true);

    service.reportFailure("timeout");
    service.reportFailure("timeout");
    expect(service.status().state).toBe("offline");
    expect(service.networkAllowed()).toBe(false);

    service.reportSuccess();
    expect(service.networkAllowed()).toBe(true);
  });

  it("settles a checking state to online on retry when no probe exists", async () => {
    const service = new ConnectivityService({ probe: null });
    service.setOsOnline(true);
    expect(service.status().state).toBe("checking");

    const status = await service.check();
    expect(status.state).toBe("online");
    expect(service.networkAllowed()).toBe(true);
  });

  it("keeps a checking state blocked while the OS reports offline", async () => {
    const service = new ConnectivityService({ probe: null });
    service.setOsOnline(false);
    const status = await service.check();
    expect(status.state).toBe("offline");
    expect(service.networkAllowed()).toBe(false);
  });
});
