import "dotenv/config";

// Point the application's runtime connection at the test database before any module opens it.
if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is not set.");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
// Most integration tests assume the full platform is visible unless they override ENABLED_MODULES.
process.env.ENABLED_MODULES = process.env.ENABLED_MODULES ?? "all";
