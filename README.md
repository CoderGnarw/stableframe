# StableFrame

Free and open source desktop app for gaming PC maintenance: update your games, apps, OS, drivers, and system packages, and clean up junk with a safe, explainable review flow.

StableFrame works on Windows, macOS, and Linux. It is designed to be boring in the best way: it explains every action, shows exactly what would be touched, and never deletes anything you did not approve.

- **Gaming Hub** (default view): your installed launchers and games, with a compact list of what needs attention.
- **System Overview**: OS build, memory, storage, CPU, graphics adapters, and process snapshot. Read only.
- **Updates**: Steam, Microsoft Store, OS, package manager (winget / Homebrew / apt / dnf / pacman / zypper), and driver checks. Drivers show device category, current and proposed version, provider, and source before you install anything.
- **Cleanup**: category selection before the first scan, a dry-run scan, an exact review screen, trash or quarantine by default, permanent deletion clearly labeled and confirmed, and a restore list for everything that was moved.
- **Activity**: a local, redacted log of every action and its outcome. Exportable as JSON.
- **Settings**: theme, motion, cleanup categories, exclusions, cache policy, and connectivity status.

## License and name

Source code is licensed under the GNU General Public License v3.0 or later (see [LICENSE](LICENSE)).

The name "StableFrame" is used consistently as the product name. **Trademark and domain name availability have not been checked yet; do not publish under this name until that check is done.**

## Install and run

Requires Node.js 20 or newer.

```bash
npm install            # installs dependencies (Electron downloads on normal networks)
npm start              # build renderer + electron main, then launch the app
```

Other scripts:

```bash
npm run dev            # Vite dev server for the renderer (no Electron)
npm run dev:app        # dev server + Electron shell (two processes, restart the shell on main changes)
npm run typecheck      # tsc --noEmit for renderer and electron projects
npm run lint           # eslint (flat config, em dash ban included)
npm test               # vitest unit tests (system operations are mocked)
npm run build          # production renderer bundle + electron main
```

### Browser preview

`npm run dev` serves the UI at http://localhost:5173. Without Electron's IPC bridge the renderer automatically uses an in-browser demo bridge with labeled sample data and a visible banner, so the whole UI can be exercised in a normal browser.

### Building installers

On a normal development machine (Windows for the `.exe`):

```bash
npm install
npm run dist          # NSIS installer -> release/StableFrame Setup 0.1.0.exe
```

Other platforms: `npm run dist:linux` (AppImage + deb) and `npm run dist:mac` (dmg).

CI does the same thing on every run: the
[`build-installers` workflow](https://github.com/CoderGnarw/stableframe/actions/workflows/build-installers.yml)
runs typecheck, lint, and tests, then builds installers on Windows, macOS, and
Linux runners. Start it from the Actions tab (Run workflow) or push a `v*` tag;
the installers appear as downloadable artifacts on the finished run. Tag builds
also publish the Windows installer to the `ci-artifacts` branch for plain `git`
fetch.

Signing and notarization are not configured yet, so the installers are
unsigned (see Limitations).

## Safety model

- Cleanup scans first, never deletes in the background. You select categories, run a dry-run scan, review the exact list, and confirm. Permanent deletion is opt-in and labeled separately from trash/quarantine.
- The classifier refuses unknown or protected paths (documents, saves, configuration, credentials, system locations). Only high-confidence findings are offered by default.
- Every cleanup item is validated again at delete time against the allowed scan roots; symlinks are detected and skipped.
- Installers downloaded by StableFrame are verified against a checksum from the same trusted metadata source. Packages without verifiable provenance are blocked from one-click install.
- Privileged or destructive actions require an explicit confirmation dialog that states the source, version, impact, privilege, and rollback options. There is no silent elevation.
- The app makes no telemetry, analytics, or account connections. See [docs/NETWORKING.md](docs/NETWORKING.md) for the complete list of connections.

## Known limitations

- Driver checks use vendor and package-manager metadata only. No driver scraping, no unofficial catalogs.
- Offline mode: online checks are paused with an indicator; cached metadata and all local features keep working. In the packaged Electron app, connectivity changes are re-detected when you retry or after a restart (the browser preview reacts live).
- Steam integration currently reports the Steam install, its games library, and Steam client updates. It does not install Steam updates itself; it hands off with the official `steam://` protocol.
- The packaged Windows elevation helper is only partially wired: the app runs without admin by default and will ask first when a privileged step is needed.
- The product name and domain have not been trademark-checked yet.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, test, and pull request guidelines, and [SECURITY.md](SECURITY.md) for private vulnerability reporting.
