// Connectivity service for the main process.
// Wraps the pure reducer from shared/net/connectivity. Probes run only when
// the user starts a network operation or presses retry, so StableFrame does
// not poll the network in the background. The operating system's online and
// offline events flip the state immediately.

import { reduceNet, defaultNetOptions, type NetEvent, type NetReducerState, initialNetState } from "../shared/net/connectivity";
import type { NetStatus } from "../shared/types";

export type ProbeFn = () => Promise<boolean>;

export interface ConnectivityOptions {
  probe?: ProbeFn | null;
  onStatus?: (status: NetStatus) => void;
  now?: () => Date;
  threshold?: number;
}

/**
 * Default probe: an HTTPS request to a well known connectivity check URL
 * documented in docs/NETWORKING.md. Timeouts are short and the body is
 * discarded.
 */
export function httpProbe(url = "https://www.msftconnecttest.com/connecttest.txt"): ProbeFn {
  return async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4_000);
    try {
      const response = await fetch(url, {
        method: "HEAD",
        signal: controller.signal,
      });
      return response.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  };
}

export class ConnectivityService {
  private state: NetReducerState = { ...initialNetState };
  private probe: ProbeFn | null;
  private readonly onStatus: ((status: NetStatus) => void) | undefined;
  private readonly now: () => Date;
  private readonly threshold: number;
  private probing: Promise<void> | null = null;

  constructor(options: ConnectivityOptions = {}) {
    this.probe = options.probe ?? null;
    this.onStatus = options.onStatus;
    this.now = options.now ?? (() => new Date());
    this.threshold = options.threshold ?? defaultNetOptions.failureThreshold;
  }

  /** Swap the reachability probe when the user toggles demo mode at runtime. */
  setProbe(probe: ProbeFn | null): void {
    this.probe = probe;
  }

  status(): NetStatus {
    return {
      state: this.state.state,
      lastCheckedAt: this.state.lastCheckedAt,
      paused: [...this.state.paused],
      reason: this.state.reason,
    };
  }

  private dispatch(event: NetEvent): void {
    this.state = reduceNet(this.state, event, { failureThreshold: this.threshold });
    this.onStatus?.(this.status());
  }

  /** Operating system reports connectivity was lost or restored. */
  setOsOnline(online: boolean): void {
    const at = this.now().toISOString();
    if (online) this.dispatch({ type: "os-online", at });
    else this.dispatch({ type: "os-offline", at, reason: "The operating system reports no connection." });
  }

  /** Called by adapters when a network operation succeeds or fails. */
  reportSuccess(): void {
    this.dispatch({ type: "probe-succeeded", at: this.now().toISOString() });
  }

  reportFailure(reason: string): void {
    this.dispatch({ type: "probe-failed", at: this.now().toISOString(), reason });
  }

  pause(operation: string): void {
    this.dispatch({ type: "pause", operation });
  }

  resume(operation: string): void {
    this.dispatch({ type: "resume", operation });
  }

  /**
   * True unless connectivity is confirmed down. "checking" counts as allowed:
   * the operating system reports a link, and the attempt itself will confirm
   * or deny reachability. Previously this required a confirmed "online" state
   * that nothing could reach on startup, which blocked every update check.
   */
  networkAllowed(): boolean {
    return this.state.state !== "offline";
  }

  /**
   * Run a probe if one is configured. Concurrent calls share one probe.
   * Without a configured probe the current OS derived state is returned.
   */
  async check(): Promise<NetStatus> {
    if (!this.probe) {
      // No probe (demo mode): trust the OS. Confirm a checking state so a
      // manual retry can settle back to online instead of staying stuck.
      if (!this.state.osOffline && this.state.state === "checking") {
        this.reportSuccess();
      }
      return this.status();
    }
    if (this.probing) {
      await this.probing;
      return this.status();
    }
    const probe = this.probe;
    this.dispatch({ type: "probe-started", at: this.now().toISOString() });
    this.probing = (async () => {
      const ok = await probe();
      if (ok) this.reportSuccess();
      else this.reportFailure("Connectivity check failed.");
    })().finally(() => {
      this.probing = null;
    });
    await this.probing;
    return this.status();
  }
}
