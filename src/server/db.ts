import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@/generated/prisma/client";

const globalForDb = globalThis as unknown as { __cripDb?: PrismaClient };

/**
 * Returns the shared database client, connected as the runtime role (DATABASE_URL).
 * The runtime role has no DDL rights and cannot modify audit history.
 */
export function getDb(): PrismaClient {
  if (!globalForDb.__cripDb) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is not set. Run `npm run db:setup` or copy .env.example to .env.");
    }
    globalForDb.__cripDb = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  }
  return globalForDb.__cripDb;
}

export type Db = PrismaClient;
export type Tx = Prisma.TransactionClient;
