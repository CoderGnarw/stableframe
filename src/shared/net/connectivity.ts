// Connectivity state machine.
// StableFrame enters offline mode automatically, pauses network dependent
// work, and never claims results that need a connection while offline.
// The reducer is pure so offline behavior can be tested without timers.

export type NetStateName = "online" | "offline" | "checking";

export interface NetReducerState {
  state: NetStateName;
  consecutiveFailures: number;
  /** True when the operating system reports no connectivity. */
  osOffline: boolean;
  lastCheckedAt: string | null;
  paused: string[];
  reason?: string;
}

export type NetEvent =
  | { type: "probe-started"; at: string }
  | { type: "probe-succeeded"; at: string }
  | { type: "probe-failed"; at: string; reason: string }
  | { type: "os-offline"; at: string; reason: string }
  | { type: "os-online"; at: string }
  | { type: "pause"; operation: string }
  | { type: "resume"; operation: string };

export interface NetOptions {
  /** Failures before offline mode engages. */
  failureThreshold: number;
}

export const defaultNetOptions: NetOptions = { failureThreshold: 2 };

/** The one offline error message, shared by the gate, the demo engine, and the UI. */
export const OFFLINE_ERROR_MESSAGE =
  "This check needs a connection. StableFrame is offline, so results would be incomplete.";

export const initialNetState: NetReducerState = {
  state: "online",
  consecutiveFailures: 0,
  osOffline: false,
  lastCheckedAt: null,
  paused: [],
};

/** Pure transition. Callers own probing and timers. */
export function reduceNet(
  state: NetReducerState,
  event: NetEvent,
  options: NetOptions = defaultNetOptions,
): NetReducerState {
  switch (event.type) {
    case "probe-started": {
      if (state.state === "offline" && !state.osOffline) {
        return { ...state, state: "checking" };
      }
      return state.state === "online" ? { ...state, state: "checking" } : state;
    }
    case "probe-succeeded": {
      const paused = state.osOffline ? state.paused : [];
      if (state.osOffline) {
        // OS still reports offline: stay offline even if a probe sneaks through.
        return { ...state, state: "offline", lastCheckedAt: event.at, consecutiveFailures: 0 };
      }
      return {
        ...state,
        state: "online",
        consecutiveFailures: 0,
        lastCheckedAt: event.at,
        paused,
        reason: undefined,
      };
    }
    case "probe-failed": {
      const consecutiveFailures = state.consecutiveFailures + 1;
      if (consecutiveFailures >= options.failureThreshold) {
        return {
          ...state,
          state: "offline",
          consecutiveFailures,
          lastCheckedAt: event.at,
          reason: event.reason,
        };
      }
      return {
        ...state,
        state: "checking",
        consecutiveFailures,
        lastCheckedAt: event.at,
        reason: event.reason,
      };
    }
    case "os-offline": {
      return {
        ...state,
        state: "offline",
        osOffline: true,
        lastCheckedAt: event.at,
        reason: event.reason,
      };
    }
    case "os-online": {
      return {
        ...state,
        osOffline: false,
        state: "checking",
        lastCheckedAt: event.at,
        reason: undefined,
      };
    }
    case "pause": {
      if (state.paused.includes(event.operation)) return state;
      return { ...state, paused: [...state.paused, event.operation] };
    }
    case "resume": {
      if (!state.paused.includes(event.operation)) return state;
      return { ...state, paused: state.paused.filter((name) => name !== event.operation) };
    }
    default:
      return state;
  }
}

export function isNetworkAllowed(state: NetReducerState): boolean {
  // "checking" means the OS reports a link and reachability is unconfirmed:
  // allow the attempt and let its outcome settle the state. Only a confirmed
  // offline state blocks network work.
  return state.state !== "offline";
}

/** Human explanation of what works while offline. */
export const OFFLINE_CAPABILITIES: { label: string; worksOffline: boolean }[] = [
  { label: "Local scans and cleanup review", worksOffline: true },
  { label: "Activity log and settings", worksOffline: true },
  { label: "Game library scan (local files)", worksOffline: true },
  { label: "Update checks and downloads", worksOffline: false },
  { label: "Driver availability lookup", worksOffline: false },
];

/** True when an operation needs the network to produce real results. */
export function requiresNetwork(operation: string): boolean {
  return (
    operation === "updates:check" ||
    operation === "updates:download" ||
    operation === "games:scan:remote" ||
    operation === "net:probe"
  );
}
