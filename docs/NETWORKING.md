# Networking

StableFrame has no telemetry, no analytics, no accounts, and no data uploads. Every network connection is initiated by a user action or by an explicit status check, and each one is listed here.

## Connection inventory

| Trigger | Destination | Purpose | Data sent |
| --- | --- | --- | --- |
| User clicks "Recheck" (or Retry in offline banner) on Windows | `https://api.github.com` (GitHub Releases) | Detect a newer StableFrame release | HTTPS GET, no identifiers beyond the request itself |
| User opens an update's details page | Whatever HTTPS URL the adapter reported (vendor release page, winget manifest repository) | Show provenance of the package | HTTPS GET of a metadata page |
| User clicks "Install" on a Steam game update | Local `steam://run/<appid>` protocol handoff | Launch the Steam client, which performs the update | Nothing sent by StableFrame |
| User clicks "Install" on a Steam client update | Local `steam://open/console` protocol handoff | Open Steam for the client update | Nothing sent by StableFrame |
| User clicks "Install" on a package manager update | None by StableFrame itself | The package manager's own configured repositories and mirrors are contacted by the system tool when it runs | Whatever the system tool normally sends |
| User clicks "Install" on an OS update | OS update service | Windows Update, macOS Software Update, or the distribution's tool | As configured by the OS |
| User clicks "Install" on a driver update | Vendor driver endpoint or the system update service | The adapter validates the download over HTTPS and verifies a checksum before running anything | As the vendor requires |
| User enables "Check for updates" in Settings, or app start on the desktop shell | Release endpoint above | Background availability check, only when enabled | HTTPS GET |

## What never happens

- No connection at app start other than the optional release check (which is off until enabled in Settings) and, in the packaged app, a local connectivity probe against the network stack (no external request).
- No crash reporting, no usage metrics, no advertising identifiers, no remote config.
- No request carries file paths, hostnames, usernames, hardware serials, or the contents of your library. Activity log messages are redacted before storage and before export.

## Offline behavior

- Connectivity is a state machine (`src/shared/net/connectivity.ts`): `online`, `offline`, `checking`, `retrying`.
- When connectivity is lost, a small indicator appears in the top bar, network checks and downloads are paused, and local work (overview, cleanup, activity, settings) continues unchanged.
- Retrying happens when you press Retry in the banner or when connectivity returns; operations fail fast with a typed `offline` error instead of hanging.
- The packaged Electron app probes connectivity at startup and on manual retry. The browser preview additionally listens to the browser's own online/offline events and includes a manual override for testing.

## Download hygiene

- Only `https://` downloads are accepted; redirects are capped at 3; a hard byte cap and an overall timeout apply.
- Files stream to a `.part` temp file in the OS temp directory, are verified against a SHA-256 checksum from the same trusted metadata source, and are renamed only after verification. Aborted, timed out, or failed downloads are removed.
- Downloaded installers are never executed automatically. Running one requires a consent dialog with source, version, and impact, and the command is executed as an argument vector (never through a shell string).
