# Deployment

## Current state

**The platform has not been deployed anywhere.** It has only been run on a developer machine
(`next dev`, and `next build` to confirm that it builds). Nothing below has been exercised in a
production environment; it describes what a deployment requires, not a tested procedure.

## Local development

See the [README](../README.md).

`docker-compose.yml` offers PostgreSQL in a container as an alternative to a local install. It
could not be tested because Docker was not available where this was built.

## What a production deployment requires

### Environment variables

| Variable | Notes |
|---|---|
| `NODE_ENV` | must be `production`; this is what disables development sign-in |
| `DATABASE_URL` | runtime role (`crip_app`), DML only |
| `MIGRATION_DATABASE_URL` | schema owner (`crip_migrator`); provide only to the migration step, not to the running application |
| `NEXTAUTH_URL` | public base URL |
| `NEXTAUTH_SECRET` | long random value from a secret store |
| `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET` | required, since development sign-in is unavailable |
| `AUTH_DEV_LOGIN` | leave unset or `false` |
| `CLAMAV_HOST` | optional; address of a clamd server. When set, every evidence upload is scanned and refused if infected or unscannable. Unset means files are stored unscanned |
| `CLAMAV_PORT`, `CLAMAV_TIMEOUT_MS` | optional; default 3310 and 30000 |

Redirect URI to register in Entra ID: `<NEXTAUTH_URL>/api/auth/callback/azure-ad`.

### Database

1. Create the two roles and the database with the privileges shown in
   `scripts/dev-db-setup.sh`. That script is for local development: it generates passwords into a
   local `.env` and grants `CREATEDB` to the migrator for Prisma's shadow database. Do not run it
   against production; reproduce the grants with managed credentials instead.
2. Apply migrations with `npm run db:deploy` using the migration role.
3. Create the organization and its first administrator with `npm run org:bootstrap` (see the
   [Administrator Guide](ADMIN_GUIDE.md)). The administrator then adds users in the application.
   Have governance review the default appetite and tolerance thresholds; they cannot yet be
   changed in the UI.
4. Do not run `npm run db:seed` in production. The seed refuses to run when
   `NODE_ENV=production`.

### Application

`npm ci`, `npm run db:generate`, `npm run build`, `npm run start`, behind TLS termination.
`GET /api/v1/health` returns 200 only when the database is reachable and has its governance
protections; use it as the readiness check.

### Not yet in place

- Container image or infrastructure definitions
- Continuous deployment (continuous integration exists: `.github/workflows/ci.yml`)
- Backup, restore and retention procedures
- Log aggregation, monitoring and alerting
- Rate limiting or a web application firewall
- A tested Entra ID configuration
- Load or performance testing

Production deployment, use of production credentials and access to production systems each
need explicit approval before anyone, human or agent, proceeds.
