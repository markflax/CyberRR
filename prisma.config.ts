import "dotenv/config";
import { defineConfig } from "prisma/config";

// The Prisma CLI (migrations) connects with the schema-owning migration role.
// The running application uses DATABASE_URL (runtime role) via src/server/db.ts.
const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: { url: url ?? "" },
});
