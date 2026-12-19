// Safe subprocess invocation.
// Commands are always executed from an argument array with shell: false.
// There is no string concatenation into a shell, every call has a timeout,
// and callers can cancel through an AbortSignal.

import { spawn } from "node:child_process";

export interface RunOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Cap on captured output per stream. */
  maxBuffer?: number;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

export interface RunResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  aborted: boolean;
}

export class CommandError extends Error {
  readonly code: "not-found" | "timeout" | "aborted" | "failed";

  constructor(code: CommandError["code"], message: string) {
    super(message);
    this.name = "CommandError";
    this.code = code;
  }
}

const DEFAULT_TIMEOUT = 15_000;
const DEFAULT_MAX_BUFFER = 2 * 1024 * 1024;

/** Run a program with explicit arguments. Never uses a shell. */
export function runCommand(
  file: string,
  args: string[],
  options: RunOptions = {},
): Promise<RunResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT;
  const maxBuffer = options.maxBuffer ?? DEFAULT_MAX_BUFFER;

  return new Promise<RunResult>((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new CommandError("aborted", "Operation cancelled before start."));
      return;
    }

    const child = spawn(file, args, {
      shell: false,
      windowsHide: true,
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let aborted = false;
    let settled = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, timeoutMs);

    const onAbort = () => {
      aborted = true;
      child.kill("SIGTERM");
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      fn();
    };

    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length < maxBuffer) {
        stdout += chunk.toString("utf8").slice(0, maxBuffer - stdout.length);
      }
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < maxBuffer) {
        stderr += chunk.toString("utf8").slice(0, maxBuffer - stderr.length);
      }
    });

    child.on("error", (error: NodeJS.ErrnoException) => {
      finish(() => {
        if (error.code === "ENOENT") {
          reject(new CommandError("not-found", `Program not found: ${file}`));
        } else {
          reject(new CommandError("failed", error.message));
        }
      });
    });

    child.on("close", (code, signal) => {
      finish(() => {
        if (aborted) {
          reject(new CommandError("aborted", "Operation cancelled."));
          return;
        }
        if (timedOut) {
          reject(new CommandError("timeout", `${file} did not finish within ${timeoutMs} ms.`));
          return;
        }
        resolve({ code, signal, stdout, stderr, timedOut: false, aborted: false });
      });
    });
  });
}

/** True when a program exists on PATH (checked without a shell). */
export function which(program: string): Promise<string | null> {
  const checker = process.platform === "win32" ? "where" : "which";
  return runCommand(checker, [program], { timeoutMs: 3_000, maxBuffer: 8 * 1024 })
    .then((result) => {
      if (result.code !== 0) return null;
      const first = result.stdout.split(/\r?\n/).map((line) => line.trim()).find(Boolean);
      return first ?? null;
    })
    .catch(() => null);
}
