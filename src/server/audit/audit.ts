import type { Prisma } from "@/generated/prisma/client";
import type { RequestContext } from "@/server/authz/authorize";
import { sanitizeAuditValues } from "@/server/domains/integration/sanitize";
import type { Tx } from "@/server/db";
import { forbidden } from "@/server/errors";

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
  assertPerson(ctx);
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

/**
 * Refuses a context a scheduled job built to read someone's work. Every mutation audits in its own
 * transaction, so calling this from `recordAudit` rolls back any change attempted under such a
 * context; decision paths also call it before writing anything.
 */
export function assertPerson(ctx: RequestContext): void {
  if (ctx.readOnly) throw forbidden("A scheduled job cannot change records or decide approvals.");
}

/** A named service acting on its own account, never on a person's behalf (ADR-027). */
export interface SystemContext {
  organizationId: string;
  /** Lower-case service name, for example "scheduler". */
  serviceIdentity: string;
  correlationId: string;
}

/** Integration connectors act under a fixed service identity (G20). */
export interface IntegrationAuditContext {
  organizationId: string;
  correlationId: string;
}

/** Appends an audit event for an inbound or scheduled integration (actor type INTEGRATION). */
export async function recordIntegrationAudit(tx: Tx, ctx: IntegrationAuditContext, input: AuditInput): Promise<void> {
  await tx.auditEvent.create({
    data: {
      organizationId: ctx.organizationId,
      actorId: null,
      actorType: "INTEGRATION",
      serviceIdentity: "integration",
      actorLabel: "Integration (integration)",
      action: input.action,
      recordType: input.recordType,
      recordId: input.recordId,
      recordLabel: input.recordLabel ?? null,
      previousValues: toJson(sanitizeAuditValues(input.previousValues)),
      newValues: toJson(sanitizeAuditValues(input.newValues)),
      rationale: input.rationale ?? null,
      approvalReference: input.approvalReference ?? null,
      sourceSystem: input.sourceSystem ?? "integration",
      correlationId: ctx.correlationId,
    },
  });
}

/** Appends an audit event for an action of a service. Same transaction rule as `recordAudit`. */
export async function recordSystemAudit(tx: Tx, sys: SystemContext, input: AuditInput): Promise<void> {
  await tx.auditEvent.create({
    data: {
      organizationId: sys.organizationId,
      actorId: null,
      actorType: "SYSTEM",
      serviceIdentity: sys.serviceIdentity,
      actorLabel: `System (${sys.serviceIdentity})`,
      action: input.action,
      recordType: input.recordType,
      recordId: input.recordId,
      recordLabel: input.recordLabel ?? null,
      previousValues: toJson(input.previousValues),
      newValues: toJson(input.newValues),
      rationale: input.rationale ?? null,
      approvalReference: input.approvalReference ?? null,
      sourceSystem: input.sourceSystem ?? "platform",
      correlationId: sys.correlationId,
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
