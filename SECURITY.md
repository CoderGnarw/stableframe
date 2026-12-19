# Security policy

## Reporting a vulnerability

Please report security issues privately. Open a security advisory on the GitHub repository (Security tab, "Report a vulnerability"), or if that is not possible, contact the maintainers through the repository's issue tracker asking for a private channel and do not include details in the public issue.

Please include:

- what StableFrame does that it should not (or fails to do that it should),
- affected platform and version,
- steps to reproduce, ideally as a test case.

You should receive an acknowledgement within a few working days and an assessment with a fix timeline within two weeks. Reports that are fixed before disclosure are credited in the release notes unless you prefer otherwise.

## Threat model in short

StableFrame runs as a normal user process with optional, explicit elevation. The assets we protect are your files (especially documents, saves, and configuration), your credentials (never read, never logged), and your network privacy (no telemetry).

The highest-risk surfaces are:

1. **Cleanup deletion** - defended by root allowlists, symlink and path traversal checks, protected-path classification, consent dialogs, trash/quarantine defaults, and a restore list.
2. **Downloaded installers** - defended by HTTPS-only transfers, SHA-256 verification against the same trusted source, argument-vector execution only, and explicit consent with source and version shown.
3. **IPC surface** - defended by an allowlisted channel set, sender frame checks, context isolation, and a sandboxed renderer with a strict CSP.
4. **Elevation** - never automatic; plans are described to the user before anything runs with privileges.

## Supported versions

Until the first tagged release, please report issues against the `main` branch. After tagging, the two most recent releases receive security fixes.
