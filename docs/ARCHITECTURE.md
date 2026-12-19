# Architecture

StableFrame is an Electron desktop application with three strict layers. Dependencies only ever point downward.

```
src/shared   pure domain logic, no Node or DOM APIs
src/main     Electron main process: system adapters, stores, IPC endpoints
src/renderer React UI: views, a single store, typed bridge over IPC or demo
```

## src/shared

Pure TypeScript shared by the main process, the renderer, and the tests.

- `types.ts`: every domain type and the `StableFrameApi` contract the renderer depends on. Events are delivered as `ApiEvent` over a single subscription (`onEvent`).
- `cleanup/`: category catalog, path classifier, exclusion matching, and the cleanup plan builder. The plan splits findings into selected and skipped, and computes aggregate size and risk.
- `updates/`: parser for `winget`, `apt`, `dnf`, `pacman`, `zypper`, `Homebrew`, flatpak, Steam manifest, and JSON list formats; version and compatibility comparison; install consent validation.
- `net/connectivity.ts`: a small connectivity state machine used by the main process and by the demo bridge.
- `activity/redact.ts`: strips home paths and query strings from activity messages before they are stored.
- `demo/data.ts` and `demo/engine.ts`: deterministic, clearly labeled sample datasets and a full `SystemAdapter` implementation used for the demo mode and the tests.

Nothing in `src/shared` reads the filesystem, spawns processes, or opens sockets. That is what makes the tests fast and the rules auditable.

## src/main

- `main.ts`: hardened `BrowserWindow` (context isolation, sandbox, strict `did-attach-webview` blocking), startup connectivity probe, single-instance lock, and the `window-all-closed` policy per platform.
- `ipc.ts`: the only IPC surface. An `ALLOWED_CHANNELS` allowlist plus a sender-frame check gate every channel. Offline mode rejects network endpoints (`updates:check`, `downloads:start`) with an `offline` error.
- `preload.ts`: the only file exposed to the renderer as a preload script. It exposes `invoke` and `onEvent` for allowlisted channels and nothing else.
- `engine/`: file access with root allowlists and symlink checks (`paths.ts`), argument-vector-only process execution with timeouts and abort (`process.ts`), HTTPS-only checksum-verified downloads to secure temp files (`download.ts`), privilege plan descriptions (`elevate.ts`), and the quarantine/restore cleanup runner (`cleanupRunner.ts`).
- `platform/`: the `SystemAdapter` implementations. The registry picks one adapter per platform. `demo.ts` (platform neutral) is used when live integrations are unavailable; the registry reports that decision through a capability note (for example "StableFrame has no Steam client on this machine").
- `store/`: settings and activity stores backed by JSON files in the user config directory, written atomically.

### The adapter boundary

All platform behavior sits behind `SystemAdapter` (`platform/types.ts`): overview snapshot, Steam library, update checks, install, connectivity, cleanup scan/apply/restore. Adapters declare capability flags and `notes` the UI shows verbatim, so the renderer never special-cases a platform. Adding a platform or a launcher means adding an adapter, not touching the UI.

## src/renderer

- `App.tsx` initializes the bridge, applies theme and motion settings, subscribes to events (menu actions, connectivity changes), renders the splash, onboarding, nav rail, top bar, toasts, and the active view.
- `api/bridge.ts` exposes a single `init()` that uses `window.stableframe` when Electron is present and falls back to `demoBridge` in a plain browser. This is what makes the browser preview real instead of a mock.
- `api/demoBridge.ts` implements the entire `StableFrameApi` against the shared demo engine, persists settings and activity in `localStorage`, and exposes a connectivity override so offline behavior can be exercised in development.
- `store/store.ts` is the single Zustand store: data slices, settings, toasts, progress callbacks per operation id, and optimistic status transitions that re-read authoritative state from the bridge.
- `views/` holds the six screens. Every view has empty, loading, and error states; every action produces a toast or a dialog.

## Data and privacy

- Settings live in `settings.json`, activity in `activity.log.json`, both under the platform config directory (`~/.config/stableframe`, `%APPDATA%`, or `~/Library/Application Support`).
- Cleanup quarantine metadata lives under the config directory in a `quarantine` folder; nothing is written next to the files being cleaned except their move to the OS trash.
- Activity messages are redacted at record time (home path replaced with `~`, URL query stripped).

## Testing

`tests/` mirrors the shared engines and the main-process engines. All system operations (process spawn, trash, filesystem mutations, HTTP) are mocked. `npm test` runs 211 assertions across classification, exclusions, plan building, source parsing, compatibility and consent, offline state, path guards, process execution, downloads, the cleanup runner, elevation, redaction, demo engine behavior, and settings merging.
