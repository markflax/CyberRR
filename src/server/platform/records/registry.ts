import { isPathAllowedForEnabledModules, isRecordTypeEnabled } from "@/lib/modules";
import { z } from "zod";
import type { EvidenceSubjectType } from "@/generated/prisma/enums";
import type { RequestContext } from "@/server/authz/authorize";
import type { Db, Tx } from "@/server/db";
import type { EvidenceSubjectAdapter } from "@/server/domains/evidence/subjects";
import { evidenceRecords } from "@/server/domains/evidence/record";
import { exceptionRecords } from "@/server/domains/exception/record";
import { assessmentControlRecords } from "@/server/domains/assessment/record";
import { controlRecords } from "@/server/domains/control/record";
import { assetRecords, processRecords } from "@/server/domains/inventory/record";
import { policyRecords, policyVersionRecords } from "@/server/domains/policy/record";
import { engagementRecords } from "@/server/domains/engagement/record";
import { riskRecords } from "@/server/domains/risk/record";
import { vendorRecords } from "@/server/domains/vendor/record";
import { auditRequestRecords } from "@/server/domains/audit-engagement/record";
import { notFound } from "@/server/errors";
import { parse } from "@/server/validation";
import { parseSearchQuery, SEARCH_MAX_LENGTH, SEARCH_MIN_LENGTH } from "@/server/platform/search/query";
import { RECORD_TYPES, type RecordAdapter, type RecordHandle, type RecordRef, type RecordType, type RelatedRecords } from "./types";

/**
 * The record registry and access dispatcher (GRC platform plan, section 5.1).
 *
 * This is the single place where shared services ask "can this person see this record". Each
 * record type maps to the adapter of the domain that owns it; a shared service calls the adapter
 * and never reads the owning table. A record type without an adapter, or an evidence subject type
 * whose record type has no evidence adapter, is a type error.
 */

/** Which record type each evidence subject type is. Every `EvidenceSubjectType` value must appear. */
const EVIDENCE_SUBJECT_RECORDS = {
  EXCEPTION: "EXCEPTION",
  CONTROL: "CONTROL",
  ASSESSMENT_CONTROL: "ASSESSMENT_CONTROL",
  POLICY_VERSION: "POLICY_VERSION",
  ENGAGEMENT_ASSESSMENT: "ENGAGEMENT_ASSESSMENT",
  VENDOR: "VENDOR",
  AUDIT_REQUEST: "AUDIT_REQUEST",
} as const satisfies Record<EvidenceSubjectType, RecordType>;

/** Every evidence subject type, for library queries that span them. */
export const EVIDENCE_SUBJECT_TYPES = Object.keys(EVIDENCE_SUBJECT_RECORDS) as EvidenceSubjectType[];
type EvidenceRecordType = (typeof EVIDENCE_SUBJECT_RECORDS)[EvidenceSubjectType];

type Registry = { [T in RecordType]: RecordAdapter<T> & (T extends EvidenceRecordType ? { evidence: EvidenceSubjectAdapter } : unknown) };

const REGISTRY: Registry = {
  RISK: riskRecords,
  EXCEPTION: exceptionRecords,
  ASSET: assetRecords,
  BUSINESS_PROCESS: processRecords,
  CONTROL: controlRecords,
  ASSESSMENT_CONTROL: assessmentControlRecords,
  POLICY_DOCUMENT: policyRecords,
  POLICY_VERSION: policyVersionRecords,
  EVIDENCE: evidenceRecords,
  ENGAGEMENT_ASSESSMENT: engagementRecords,
  VENDOR: vendorRecords,
  AUDIT_REQUEST: auditRequestRecords,
};

export const recordTypeSchema = z.enum(RECORD_TYPES);

/** A record reference from input. An unknown type or a malformed id is refused at the boundary. */
export const recordRefSchema = z.object({
  type: recordTypeSchema,
  id: z.string().trim().min(1).max(64),
});

export function isRecordType(value: unknown): value is RecordType {
  return recordTypeSchema.safeParse(value).success;
}

/** The adapter for a record type. Refuses a type that is not registered. */
export function adapterFor<T extends RecordType>(type: T): Registry[T] {
  if (!isRecordType(type)) throw notFound("Record");
  return REGISTRY[type];
}

/** The evidence part of the adapter for an evidence subject type. */
export function evidenceAdapter(type: EvidenceSubjectType): EvidenceSubjectAdapter {
  if (!Object.hasOwn(EVIDENCE_SUBJECT_RECORDS, type)) throw notFound("Record");
  const recordType = EVIDENCE_SUBJECT_RECORDS[type];
  return REGISTRY[recordType].evidence;
}

/** Parses an untrusted record reference. */
export function parseRecordRef(raw: unknown): RecordRef {
  return parse(recordRefSchema, raw);
}

/** The record, if the caller may see it. Otherwise, and for an unknown type, not found. */
export async function findRecord(db: Db | Tx, ctx: RequestContext, raw: unknown): Promise<RecordHandle> {
  const ref = parseRecordRef(raw);
  if (!isRecordTypeEnabled(ref.type)) throw notFound("Record");
  return adapterFor(ref.type).find(db, ctx, ref.id);
}

export async function canViewRecord(ctx: RequestContext, raw: unknown): Promise<boolean> {
  const parsed = recordRefSchema.safeParse(raw);
  if (!parsed.success) return false;
  if (!isRecordTypeEnabled(parsed.data.type)) return false;
  return adapterFor(parsed.data.type).canView(ctx, parsed.data.id);
}

export async function listRelatedRecords(ctx: RequestContext, raw: unknown): Promise<RelatedRecords> {
  const ref = parseRecordRef(raw);
  const related = await adapterFor(ref.type).listRelated(ctx, ref.id);
  const rows = related.rows.filter((r) => isRecordTypeEnabled(r.type) && isPathAllowedForEnabledModules(r.href));
  const moduleOmitted = related.rows.length - rows.length;
  return { rows, hidden: related.hidden + moduleOmitted };
}

export const SEARCH_LIMIT = 10;
const searchQuerySchema = z.string().trim().min(SEARCH_MIN_LENGTH).max(SEARCH_MAX_LENGTH);

/**
 * Records of the given types that match the query, each type through its own adapter and therefore
 * its own visibility. Records the caller cannot see are never returned or counted. A query with no
 * letters or digits matches nothing.
 */
export async function searchRecords(ctx: RequestContext, rawQuery: unknown, types: readonly RecordType[] = RECORD_TYPES, limit = SEARCH_LIMIT) {
  const query = parseSearchQuery(parse(searchQuerySchema, rawQuery));
  if (!query) return [];
  const results = await Promise.all(types.map((type) => adapterFor(type).search(ctx, query, limit)));
  return results.flat();
}
