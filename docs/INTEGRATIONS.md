# Integrations

StableFrame talks to the outside world only through adapters, and every adapter must be able to say "I can't do this here" honestly. This document records what each integration actually does today.

## Adapter contract

`SystemAdapter` (in `src/shared/types.ts`) covers: platform id, capability flags and human-readable capability notes, overview snapshot, Steam library and Steam updates, update checks per category, install with validated consent, connectivity status, and the three cleanup operations (scan, apply, restore).

Capabilities are declared up front (`steamUpdates`, `packageManager`, `osUpdates`, `drivers`, `browserCaches`, `shaderCaches`) and the UI greys out what is unavailable with the adapter's note shown next to it. The renderer never guesses.

## What each category uses

| Category | Source | Install action | Current status |
| --- | --- | --- | --- |
| Steam | Steam install directory, `appmanifest_*.acf` library scan, Steam's own update manifest (vdf) | `steam://` handoff to the official client | Live on Windows, macOS, Linux when Steam is installed; demo library otherwise |
| Microsoft Store | `winget upgrade` and `winget list` output | Runs winget as an argument vector under your account, or elevation when required | Live on Windows with winget; capability note otherwise |
| OS updates | Windows Update COM service; macOS SoftwareUpdate CLI; `apt list --upgradable` / `dnf check-update` / `pacman -Qu` / `zypper -l -u` / `brew outdated` | The platform's own updater | Live per platform; apt/dnf/pacman/zypper read-only (the UI says so and does not run an install from a terminal) |
| Drivers | `lshw -C video` + `apt` driver candidates on Linux; `DriverStore` inventory with vendor, version, and signature status on Windows; system profiler on macOS | Windows: vendor endpoint or the system update service after checksum verification. Linux: `apt install` of a signed distribution package | Windows and Linux live; macOS read-only notes. Unsigned packages are blocked from one-click install; uncertain provenance is never ranked above what you already have |

## Demo mode

When a live integration is unavailable (no Steam installed, no winget, unsupported platform, or a user picking Demo in Settings), the demo adapter serves deterministic sample data:

- The banner in Settings and the capability notes state that the data is simulated.
- The demo engine implements the full contract including cleanup scans against sample paths, consent validation, progress events, and connectivity errors, so every screen behaves the same way it does with live data.
- Nothing from demo mode is ever presented as a real result: labels, notes, and capability text always say "demo" or "sample" where it matters.

## Deliberate non-goals

- No scraping of driver download pages or third-party driver catalogs.
- No unofficial Steam, Epic, or GOG APIs. Launchers are handled through their installed clients and documented formats only.
- No executing of metadata content (no shell from JSON or vdf fields; vdf parsing extracts strings and numbers only).
- No auto-install. Every install goes through the consent dialog, even one-click flows.
