# Development workflow

Start from the requested behavior, the affected module, and its acceptance criteria. Use a short plan for work with dependencies; proceed directly for a small edit. Consult current MVP scope before applying long-term specification details.

| Change | Verification |
| --- | --- |
| Instructions or documentation | Check referenced paths/commands and review the diff for contradictions. |
| TypeScript/React behavior | Run `pnpm lint`, `pnpm typecheck`, and relevant Vitest tests; add a regression test when behavior warrants one. |
| Core browser flow or UI | Exercise the affected flow with Playwright and inspect desktop/mobile renders, keyboard navigation, and applicable states. |
| Clinical data, exports, logs, or fixtures | Run `pnpm privacy:check` and targeted privacy/audit-event tests. |
| Build/dependency/configuration change or release preparation | Run `pnpm verify`; run relevant Playwright flows separately with `pnpm test:e2e`. |
| Database migration, once a database exists | Check upgrade/rollback behavior and data preservation in an isolated test database. |

The operations tests use the system trash via `gio`. If your Linux `/tmp` is on a mount that lacks a trash directory, set `TMPDIR` to a writable directory on your home filesystem before running `pnpm verify`.

For targeted web tests, use `pnpm --filter @ophth-workbench/web exec vitest run <test-file>`. Confirm paths against the checkout. Do not run planned Python-worker tests before the service exists.

Finish when the requested behavior works, relevant checks pass, and affected documentation is accurate. State any check that could not run and its practical impact. Re-run only checks affected by subsequent fixes. Prepare publication/deployment artifacts before any outstanding approval; an implementation request alone does not authorize a public deployment.
