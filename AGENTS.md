<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Project guidance for agents

Cyber risk register and governance platform. **Default product scope is the Risk Register and
Exception Register only** (ADR-056). Other modules stay in the repo but are hidden unless
`ENABLED_MODULES` includes them. Do not re-expose hidden modules in navigation, APIs or jobs
unless the task explicitly asks for it. Read `docs/IMPLEMENTATION_STATUS.md` first to see what
exists, then the rule files in `.cursor/rules/` for the area you are changing.

## Non-negotiable rules

1. **Authorization lives in the server domain layer.** Every function in
   `src/server/domains/**/service.ts` takes a `RequestContext` and checks permission, scope,
   classification and organization before reading or writing. UI visibility is never a control.
2. **Every mutation writes an audit event in the same transaction** via `recordAudit`.
   `AuditEvent` is append-only; never add update or delete paths for it.
3. **Residual risk is assessed, never derived.** No percentage reduction of inherent risk, no
   automatic recalculation of approved assessments when the methodology changes.
4. **Unassessed is not low.** A missing score stays null and is shown and counted as unassessed.
5. **Accepting a risk never hides an appetite breach.** Accepted risks stay in every breach count.
6. **No self-approval.** The approver must differ from the assessor and the submitter. This is
   enforced in the service and by database check constraints; keep both.
7. **The CISO is not a default owner.** Owners are named business people.
8. **Do not enable a navigation item** in `src/lib/navigation.ts` until its module is built,
   authorized, audited and tested.
9. **Never fabricate** research, credentials, data sources or test results. Label demo data and
   unavailable metrics as such; never show a missing metric as zero.
10. **Do not weaken tests to make them pass**, and do not describe work as done until it has been
    run and checked.

## Ask before

Destructive database operations (including removing demo data from the development database),
deleting user data, replacing architecture, adding paid dependencies, touching production
systems or credentials, sending data or notifications outside the machine, deploying.

## Working here

- Commands: `npm run verify` (lint, typecheck, unit and integration tests);
  `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e` for browser tests.
- **Cursor cloud agents:** the environment in `.cursor/environment.json` installs PostgreSQL on
  the VM, runs `scripts/dev-db-setup.sh`, migrations and seed (same roles and databases as CI).
  Before pushing UI or server flows, run `npm run test:agent-db` (integration tests against
  `cyber_risk_test`) and then `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e`. If PostgreSQL is not
  running, `bash scripts/agent-postgres.sh start` (install is `bash scripts/agent-postgres.sh
  install`).
- Prefix npm and npx with `NODE_USE_SYSTEM_CA=1` if TLS to the registry fails.
- Two database roles: `crip_migrator` owns the schema; `crip_app` is the runtime role. Tests use
  the `cyber_risk_test` database only.
- Do not read or print `.env`. Use `.env.example` for variable names.
- When behaviour changes, update the matching file in `docs/` in the same change, and add an
  entry to `docs/DECISION_LOG.md` for any decision a later reader would question.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
