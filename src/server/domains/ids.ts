import type { CounterKind } from "@/generated/prisma/enums";
import type { Tx } from "@/server/db";

const PREFIX: Record<CounterKind, string> = { RISK: "CYB", TREATMENT: "TRT", CONTROL: "CTL" };

/**
 * Allocates the next permanent identifier, for example CYB-2026-0001.
 *
 * The counter row is incremented atomically inside the caller's transaction, so concurrent
 * creators never receive the same number. Counters only move forward and records are never
 * deleted, so an identifier that has been assigned to a persisted record is never reused.
 */
export async function allocateIdentifier(
  tx: Tx,
  organizationId: string,
  kind: CounterKind,
  now: Date = new Date(),
): Promise<string> {
  const year = now.getUTCFullYear();
  const rows = await tx.$queryRaw<{ lastValue: number }[]>`
    INSERT INTO "IdCounter" ("organizationId", "kind", "year", "lastValue")
    VALUES (${organizationId}, ${kind}::"CounterKind", ${year}, 1)
    ON CONFLICT ("organizationId", "kind", "year")
    DO UPDATE SET "lastValue" = "IdCounter"."lastValue" + 1
    RETURNING "lastValue"`;
  const value = rows[0]?.lastValue;
  if (value == null) throw new Error("Identifier allocation failed.");
  return `${PREFIX[kind]}-${year}-${String(value).padStart(4, "0")}`;
}
