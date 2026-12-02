import type { Prisma } from "@/generated/prisma/client";
import type { RequestContext } from "@/server/authz/authorize";
import type { Tx } from "@/server/db";

export interface AuditInput {
  action: string;
  recordType: string;
  recordId: string;
  recordLabel?: string | null;
  previousValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  rationale?: string | null;
  approvalReference?: string | null;
  sourceSystem?: string;
}

function toJson(value: Record<string, unknown> | null | undefined): Prisma.InputJsonValue | undefined {
  if (!value || Object.keys(value).length === 0) return undefined;
  // Dates and other non-JSON values are normalised through a JSON round trip.
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

/**
 * Appends an audit event. Always call inside the same transaction as the change it
 * describes, so the record and its history commit or roll back together.
 */
export async function recordAudit(tx: Tx, ctx: RequestContext, input: AuditInput): Promise<void> {
  await tx.auditEvent.create({
    data: {
      organizationId: ctx.organizationId,
      actorId: ctx.userId,
      actorLabel: `${ctx.name} <${ctx.email}>`,
      action: input.action,
      recordType: input.recordType,
      recordId: input.recordId,
      recordLabel: input.recordLabel ?? null,
      previousValues: toJson(input.previousValues),
      newValues: toJson(input.newValues),
      rationale: input.rationale ?? null,
      approvalReference: input.approvalReference ?? null,
      sourceSystem: input.sourceSystem ?? "platform",
      correlationId: ctx.correlationId,
    },
  });
}

function comparable(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString();
  return v ?? null;
}

/** Returns only the fields whose values differ, as previous and new value maps. */
export function diff<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
): { previous: Record<string, unknown>; next: Record<string, unknown>; changed: boolean } {
  const previous: Record<string, unknown> = {};
  const next: Record<string, unknown> = {};
  for (const key of Object.keys(after)) {
    const a = comparable(before[key]);
    const b = comparable(after[key]);
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      previous[key] = a;
      next[key] = b;
    }
  }
  return { previous, next, changed: Object.keys(next).length > 0 };
}
