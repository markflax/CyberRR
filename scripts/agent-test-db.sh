#!/usr/bin/env bash
# Verify the agent test database is reachable, run integration tests, and ensure
# Playwright's Chrome channel is installed for e2e (mirrors CI PLAYWRIGHT_CHANNEL=chrome).
set -euo pipefail

cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "Missing .env. Run the agent environment install or: PGUSER=postgres PGPASSWORD=postgres npm run db:setup" >&2
  exit 1
fi
# shellcheck disable=SC1091
set -a; . ./.env; set +a

export PGHOST="${PGHOST:-localhost}"
export PGPORT="${PGPORT:-5432}"

if ! command -v pg_isready >/dev/null 2>&1; then
  echo "pg_isready not found. Is PostgreSQL installed?" >&2
  exit 1
fi
if ! pg_isready -h "$PGHOST" -p "$PGPORT" -q; then
  echo "PostgreSQL is not accepting connections on ${PGHOST}:${PGPORT}. Run: bash scripts/agent-postgres.sh start" >&2
  exit 1
fi

if [ -z "${TEST_DATABASE_URL:-}" ] || ! grep -q cyber_risk_test <<<"$TEST_DATABASE_URL"; then
  echo "TEST_DATABASE_URL must point at cyber_risk_test. Run npm run db:setup." >&2
  exit 1
fi

node --env-file=.env <<'NODE'
const { Client } = require("pg");
const url = process.env.TEST_DATABASE_URL;
const client = new Client({ connectionString: url });
client
  .connect()
  .then(() => client.query("SELECT 1 AS ok"))
  .then((res) => {
    if (res.rows[0]?.ok !== 1) throw new Error("Unexpected probe result");
    console.log("cyber_risk_test is reachable.");
  })
  .finally(() => client.end())
  .catch((err) => {
    console.error("Database probe failed:", err.message);
    process.exit(1);
  });
NODE

npm run db:generate
npm run test:integration

echo "Ensuring Playwright Chrome is installed for e2e…"
npx playwright install chrome

echo "Integration suite finished. Run: PLAYWRIGHT_CHANNEL=chrome npm run test:e2e"