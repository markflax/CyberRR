#!/usr/bin/env bash
# PostgreSQL bootstrap for Cursor cloud agents and local agent-style runs.
#
# Uses apt-installed PostgreSQL (no Docker). Superuser password is a fixed throwaway
# value for LOCAL DEVELOPMENT ONLY on ephemeral agent VMs — same pattern as CI's
# postgres service container (see .github/workflows/ci.yml).
#
# Subcommands:
#   install  — install packages, start server, create roles/databases, migrate, seed
#   start    — ensure the server is running (call on every agent boot)
set -euo pipefail

cd "$(dirname "$0")/.."

readonly AGENT_PG_SUPERUSER_PASSWORD="postgres"
export PGHOST="${PGHOST:-localhost}"
export PGPORT="${PGPORT:-5432}"
export PGUSER="${PGUSER:-postgres}"
export PGPASSWORD="${PGPASSWORD:-$AGENT_PG_SUPERUSER_PASSWORD}"

wait_for_postgres() {
  local i
  for i in $(seq 1 60); do
    if pg_isready -h "$PGHOST" -p "$PGPORT" -q 2>/dev/null; then
      return 0
    fi
    sleep 1
  done
  echo "PostgreSQL did not become ready on ${PGHOST}:${PGPORT}." >&2
  return 1
}

ensure_postgres_packages() {
  if command -v psql >/dev/null 2>&1 && command -v pg_isready >/dev/null 2>&1; then
    return 0
  fi
  echo "Installing PostgreSQL from apt (local agent VM only)…"
  sudo apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    postgresql postgresql-contrib openssl
}

start_postgresql_service() {
  if pg_isready -h "$PGHOST" -p "$PGPORT" -q 2>/dev/null; then
    return 0
  fi
  if command -v pg_ctlcluster >/dev/null 2>&1; then
    local ver="16"
    if [ -d "/etc/postgresql/${ver}/main" ]; then
      sudo pg_ctlcluster "$ver" main start || true
    else
      ver="$(basename "$(ls -1d /etc/postgresql/* 2>/dev/null | head -1)" 2>/dev/null || true)"
      if [ -n "$ver" ]; then
        sudo pg_ctlcluster "$ver" main start || true
      fi
    fi
  fi
  if ! pg_isready -h "$PGHOST" -p "$PGPORT" -q 2>/dev/null; then
    if command -v systemctl >/dev/null 2>&1 && systemctl is-system-running >/dev/null 2>&1; then
      sudo systemctl start postgresql
    elif command -v service >/dev/null 2>&1; then
      sudo service postgresql start || true
    fi
  fi
  wait_for_postgres
}

configure_superuser_password() {
  # Peer auth via the postgres OS user for local socket bootstrap; then enable password auth
  # for TCP connections the same way CI's throwaway postgres container does.
  sudo -u postgres psql -v ON_ERROR_STOP=1 -q -d postgres \
    -c "ALTER USER postgres WITH PASSWORD '${AGENT_PG_SUPERUSER_PASSWORD}';"
}

run_migrate_test_database() {
  node --env-file=.env -e "
    const { execFileSync } = require('node:child_process');
    execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
      stdio: 'inherit',
      env: {
        ...process.env,
        MIGRATION_DATABASE_URL: process.env.TEST_MIGRATION_DATABASE_URL,
        DATABASE_URL: process.env.TEST_MIGRATION_DATABASE_URL,
      },
    });
  "
}

seed_if_empty() {
  node --env-file=.env <<'NODE'
const { Client } = require("pg");
const { execFileSync } = require("node:child_process");

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const client = new Client({ connectionString: url });
  await client.connect();
  const demo = await client.query(`SELECT 1 FROM "Organization" WHERE "slug" = 'demo-meridian'`);
  await client.end();
  if (demo.rowCount === 0) {
    execFileSync("npx", ["tsx", "prisma/seed.ts"], { stdio: "inherit", env: process.env });
  } else {
    console.log("Demonstration organization already seeded; skipping seed.");
  }
}
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
NODE
}

cmd_install() {
  ensure_postgres_packages
  start_postgresql_service
  configure_superuser_password

  echo "Creating application roles and databases (scripts/dev-db-setup.sh)…"
  bash scripts/dev-db-setup.sh

  npm run db:generate

  echo "Applying migrations to cyber_risk…"
  npm run db:deploy

  echo "Applying migrations to cyber_risk_test…"
  run_migrate_test_database

  echo "Seeding development database if needed…"
  seed_if_empty

  echo "Installing Playwright Chrome for end-to-end tests…"
  npx playwright install chrome

  echo "Agent PostgreSQL install complete."
}

cmd_start() {
  ensure_postgres_packages
  start_postgresql_service
}

case "${1:-}" in
  install) cmd_install ;;
  start) cmd_start ;;
  *)
    echo "Usage: $0 install|start" >&2
    exit 1
    ;;
esac