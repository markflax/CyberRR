# Cyber Risk Intelligence and Governance Platform

A persistent, evidence-oriented cyber risk register and governance application.
Phase 1 delivers one complete workflow:

Create risk → assign owner → assess inherent risk → identify controls → assess residual risk →
compare against appetite → select treatment → submit for approval → show on the executive
dashboard → preserve audit history.

Current status and what is not built yet: [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md)
and [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md).

## Stack

Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind 4, Prisma 7 on PostgreSQL 16,
next-auth 4 (Microsoft Entra ID, plus a development-only sign-in), Zod 4, Vitest 5, Playwright.

## Prerequisites

- Node.js 22 or later
- PostgreSQL 16 running locally, with `psql` on the path and a superuser connection for the
  one-time setup script
- Google Chrome or Microsoft Edge, for the browser tests

## First-time setup

```bash
npm install
npm run db:setup       # creates roles crip_migrator and crip_app, databases cyber_risk and
                       # cyber_risk_test, and a .env with random local credentials
npm run db:generate    # generates the Prisma client into src/generated/prisma
npm run db:deploy      # applies migrations to cyber_risk
npm run db:seed        # optional: loads the fictional demo organization
npm run dev            # http://localhost:3000
```

`db:setup` only touches the two databases named above. It is idempotent and reuses an existing
`.env`. To configure by hand instead, copy `.env.example` to `.env`.

On networks that intercept TLS, prefix npm and npx commands with `NODE_USE_SYSTEM_CA=1`.

## Signing in

- **Development:** with `AUTH_DEV_LOGIN=true` and `NODE_ENV` not `production`, the sign-in page
  lists the personas of any demo organization. No password is involved. The application refuses
  this mode in production.
- **Microsoft Entra ID:** set `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID` and `ENTRA_CLIENT_SECRET`.
  Users must already exist in the platform; there is no just-in-time provisioning. This path is
  implemented but has not been exercised against a real tenant.

Useful demo personas (organization "Meridian Event Technologies (DEMO)"):

| Persona | Role | Use it to |
|---|---|---|
| Marcus Oyelaran | Cyber Risk Manager | create, edit, assign owners, assess, export |
| Priya Raman | Security Analyst | create risks, assess risks she is party to |
| Tomasz Kowalczyk | Risk Assessor | run assessments |
| Helen Ashby | Risk Approver | approve High and below, within tolerance |
| Ben Hartley | Treatment Owner | start treatments and report them complete |
| Dana Whitfield | CISO | approve Critical or outside-tolerance positions |
| Alex Novak | System Administrator | manage users and roles |

The full list is in `prisma/demo-data.ts`.

## Demo data

The seed creates one organization flagged `isDemo = true`: 25 people, 4 regions, 4 legal
entities, 6 business units, 18 controls and 54 risks in a mix of states. Everything is created
through the same domain services the application uses, so the demo data has real audit history.
All of it is fictional.

Remove it with:

```bash
npm run db:remove-demo              # dry run: reports what would be deleted
npm run db:remove-demo -- --confirm # deletes demo organizations only
```

The removal script deletes only organizations where `isDemo = true`, in one transaction, and
needs the migration role because it must delete audit events.

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | run, build, serve |
| `npm run lint` / `typecheck` | ESLint, `tsc --noEmit` |
| `npm test` | unit tests (no database) |
| `npm run test:integration` | integration tests against `cyber_risk_test` |
| `npm run test:all` | both |
| `npm run test:e2e` | Playwright against `cyber_risk_test` on port 3100 |
| `npm run verify` | lint, typecheck, all Vitest tests |
| `npm run db:migrate` | create and apply a migration in development |
| `npm run org:bootstrap -- …` | create a real organization and its first administrator (dry run unless `--confirm`) |

Playwright's bundled Chromium could not be downloaded in the environment this was built in. Run
the browser tests with an installed browser:

```bash
PLAYWRIGHT_CHANNEL=chrome npm run test:e2e   # or msedge
```

GitHub Actions (`.github/workflows/ci.yml`) runs `verify`, the production build, `npm audit`
and the browser tests on every pull request and push to `main`. See
[docs/TESTING.md](docs/TESTING.md).

## Documentation

| Document | Contents |
|---|---|
| [PRODUCT_REQUIREMENTS](docs/PRODUCT_REQUIREMENTS.md) | scope, users, requirements by phase |
| [ARCHITECTURE](docs/ARCHITECTURE.md) | structure, request flow, module boundaries |
| [DATABASE_SCHEMA](docs/DATABASE_SCHEMA.md) | entities, constraints, roles |
| [RISK_METHODOLOGY](docs/RISK_METHODOLOGY.md) | scoring, appetite, submission and approval rules |
| [SECURITY](docs/SECURITY.md), [THREAT_MODEL](docs/THREAT_MODEL.md) | controls in place and gaps |
| [API_DOCUMENTATION](docs/API_DOCUMENTATION.md) | `/api/v1` |
| [TESTING](docs/TESTING.md) | what is tested and how to run it |
| [USER_GUIDE](docs/USER_GUIDE.md), [ADMIN_GUIDE](docs/ADMIN_GUIDE.md) | using and operating it |
| [DEPLOYMENT](docs/DEPLOYMENT.md), [INTEGRATIONS](docs/INTEGRATIONS.md) | not yet deployed; none built |
| [DECISION_LOG](docs/DECISION_LOG.md) | architecture decision records |
| [IMPLEMENTATION_STATUS](docs/IMPLEMENTATION_STATUS.md), [KNOWN_LIMITATIONS](docs/KNOWN_LIMITATIONS.md), [PRODUCT_BACKLOG](docs/PRODUCT_BACKLOG.md) | where things stand |
| [GRC_PLATFORM_SPEC](docs/GRC_PLATFORM_SPEC.md), [GRC_PLATFORM_PLAN](docs/GRC_PLATFORM_PLAN.md), [EXCEPTION_MANAGEMENT](docs/EXCEPTION_MANAGEMENT.md) | platform expansion requirement and phased plan; exception module |
| [RESEARCH_AND_BENCHMARKS](docs/RESEARCH_AND_BENCHMARKS.md), [FRAMEWORK_TRACEABILITY](docs/FRAMEWORK_TRACEABILITY.md) | sources and framework mapping |
