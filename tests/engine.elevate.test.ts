import { describe, expect, it } from "vitest";
import { elevatedArgv, planPrivilege } from "../src/main/engine/elevate";

describe("planPrivilege", () => {
  it("never elevates for none or user level actions", () => {
    for (const platform of ["windows", "macos", "linux", "unknown"] as const) {
      for (const level of ["none", "user"] as const) {
        const plan = planPrivilege(level, platform, "because");
        expect(plan.required).toBe(false);
        expect(plan.method).toBe("none");
      }
    }
  });

  it("explains why elevation is needed on every platform", () => {
    const reason = "Installing a driver affects the whole system.";
    const plans = (["windows", "macos", "linux"] as const).map((platform) =>
      planPrivilege("admin", platform, reason),
    );
    for (const plan of plans) {
      expect(plan.required).toBe(true);
      expect(plan.explanation).toContain(reason);
      expect(plan.explanation.length).toBeGreaterThan(20);
    }
  });

  it("picks the platform appropriate elevation method", () => {
    expect(planPrivilege("admin", "linux", "r").method).toBe("pkexec");
    expect(planPrivilege("admin", "macos", "r").method).toBe("sudo");
    expect(planPrivilege("admin", "windows", "r").method).toBe("uac");
  });

  it("falls back to a generic explanation when no reason is given", () => {
    const plan = planPrivilege("admin", "linux", "   ");
    expect(plan.explanation).toMatch(/system-wide/);
  });
});

describe("elevatedArgv", () => {
  it("passes commands through unchanged without elevation", () => {
    const plan = planPrivilege("user", "linux", "");
    expect(elevatedArgv(plan, "apt", ["list"])).toEqual({ file: "apt", args: ["list"] });
  });

  it("wraps commands in pkexec on linux with separate arguments", () => {
    const plan = planPrivilege("admin", "linux", "install");
    const result = elevatedArgv(plan, "apt-get", ["install", "-y", "firefox"]);
    expect(result).toEqual({
      file: "pkexec",
      args: ["apt-get", "install", "-y", "firefox"],
    });
  });

  it("uses non interactive sudo on macos", () => {
    const plan = planPrivilege("admin", "macos", "install");
    const result = elevatedArgv(plan, "softwareupdate", ["--install", "x"]);
    expect(result?.file).toBe("sudo");
    expect(result?.args[0]).toBe("-n");
  });

  it("returns null for windows UAC, which needs a different flow", () => {
    const plan = planPrivilege("admin", "windows", "install");
    expect(elevatedArgv(plan, "winget", ["upgrade"])).toBeNull();
  });

  it("never concatenates arguments into a shell string", () => {
    const plan = planPrivilege("admin", "linux", "x");
    const result = elevatedArgv(plan, "apt-get", ["install", "evil; rm -rf /"]);
    expect(result?.file).toBe("pkexec");
    expect(result?.args).toEqual(["apt-get", "install", "evil; rm -rf /"]);
  });
});
