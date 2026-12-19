import { describe, expect, it } from "vitest";
import { CommandError, runCommand, which } from "../src/main/engine/process";

const node = process.execPath;

describe("runCommand", () => {
  it("runs a program with an argument array and captures stdout", async () => {
    const result = await runCommand(node, ["-e", "process.stdout.write('hello ' + process.argv[1])", "world"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe("hello world");
    expect(result.timedOut).toBe(false);
  });

  it("never invokes a shell, so shell metacharacters stay literal", async () => {
    const result = await runCommand(node, ["-e", "process.stdout.write(process.argv[1])", "$HOME; rm -rf /"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe("$HOME; rm -rf /");
  });

  it("captures stderr and non-zero exit codes", async () => {
    const result = await runCommand(node, ["-e", "process.stderr.write('bad'); process.exit(3)"]);
    expect(result.code).toBe(3);
    expect(result.stderr).toBe("bad");
  });

  it("fails with not-found for a missing program", async () => {
    await expect(runCommand("definitely-not-a-program-xyz", [])).rejects.toThrow(CommandError);
    await expect(runCommand("definitely-not-a-program-xyz", [])).rejects.toMatchObject({
      code: "not-found",
    });
  });

  it("times out and kills slow programs", async () => {
    await expect(
      runCommand(node, ["-e", "setTimeout(() => {}, 10000)"], { timeoutMs: 300 }),
    ).rejects.toMatchObject({ code: "timeout" });
  });

  it("cancels through an AbortSignal", async () => {
    const controller = new AbortController();
    const promise = runCommand(
      node,
      ["-e", "setTimeout(() => {}, 10000)"],
      { signal: controller.signal, timeoutMs: 30_000 },
    );
    setTimeout(() => controller.abort(), 150);
    await expect(promise).rejects.toMatchObject({ code: "aborted" });
  });

  it("rejects immediately when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      runCommand(node, ["-e", ""], { signal: controller.signal }),
    ).rejects.toMatchObject({ code: "aborted" });
  });

  it("caps captured output at maxBuffer", async () => {
    const result = await runCommand(
      node,
      ["-e", "process.stdout.write('x'.repeat(100000))"],
      { maxBuffer: 1000 },
    );
    expect(result.code).toBe(0);
    expect(result.stdout.length).toBeLessThanOrEqual(1000);
  });
});

describe("which", () => {
  it("finds a program that exists", async () => {
    const found = await which(process.platform === "win32" ? "node" : "sh");
    expect(found).toBeTruthy();
  });

  it("returns null for a missing program", async () => {
    expect(await which("definitely-not-a-program-xyz")).toBeNull();
  });
});
