# Contributing

Thanks for helping improve StableFrame. The project is small and deliberately strict about safety, so please read this before opening a pull request.

## Getting started

```bash
git clone <your fork>
cd stableframe
npm install
npm start
```

Before you push anything:

```bash
npm run typecheck   # must pass (renderer + electron tsconfigs)
npm run lint        # must pass
npm test            # must pass
```

## Ground rules

1. **Safety first.** Any change to cleanup, downloads, elevation, or install flows needs tests that cover the failure and refusal paths, not just the happy path. If a change could delete or modify user data, it must go through the existing guard rails (root allowlists, symlinks checks, consent, trash/quarantine defaults).
2. **No silent network.** New connections belong in `docs/NETWORKING.md` in the same commit that adds them. No telemetry, ever.
3. **No em dashes.** The linter enforces this in TypeScript and Markdown-adjacent source; use commas, colons, parentheses, or hyphens in UI copy and docs.
4. **Demo data stays labeled.** Anything simulated must be visibly simulated.
5. **Adapter boundary.** Platform-specific code lives in `src/main/platform`. Do not reach for `process.platform` from the renderer or from `src/shared`.
6. **Keep the product name consistent.** Use "StableFrame" in copy, docs, and identifiers. Remember the trademark check is still pending.

## Tests

Tests live in `tests/` and run in Node via Vitest. Mock system operations (spawn, trash, filesystem writes, HTTP) rather than running them for real. Aim for:

- classification and exclusion coverage for every new cleanup rule,
- parser coverage for every new update source (with real-world shaped fixtures),
- at least one refusal test for any new privileged or destructive operation.

## Pull requests

- One concern per pull request.
- Describe the user-visible effect, the safety impact, and how you verified it (commands run, platforms covered).
- Screenshots or a short recording help for UI changes.

## Security

Please do not open public issues for vulnerabilities. Follow [SECURITY.md](SECURITY.md).
