import "dotenv/config";

// Point the application's runtime connection at the test database before any module opens it.
if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is not set.");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
