import type { AuditEvent, Prisma } from "@/generated/prisma/client";
import type { Classification } from "@/generated/prisma/enums";
import type { RequestContext } from "@/server/authz/authorize";
import type { Db, Tx } from "@/server/db";
import type { EvidenceSubjectAdapter } from "@/server/domains/evidence/subjects";
import type { SearchQuery } from "@/server/platform/search/query";

/**
 * The record registry's vocabulary. Every kind of record that a shared service (comments, evidence,
 * later approvals, notifications, search and My Work) can point at is a `RecordType`, and each type
 * has exactly one adapter supplied by the domain that owns the table.
 */
export const RECORD_TYPES = [
  "RISK",
  "EXCEPTION",
  "ASSET",
  "BUSINESS_PROCESS",
  "CONTROL",
  "ASSESSMENT_CONTROL",
  "POLICY_DOCUMENT",
  "POLICY_VERSION",
  "EVIDENCE",
  "ENGAGEMENT_ASSESSMENT",
  "VENDOR",
  "AUDIT_REQUEST",
] as const;
export type RecordType = (typeof RECORD_TYPES)[number];

export interface RecordRef {
  type: RecordType;
  id: string;
}

/** What a list of records shows about each one: never more than the owning register would show. */
export interface RecordSummary extends RecordRef {
  /** The permanent human identifier, for example `CYB-2026-0001`. */
  label: string;
  title: string;
  href: string;
  classification: Classification;
}

export interface RelatedRecord extends RecordSummary {
  /** How the record relates to the one being viewed, in plain words. */
  relationship: string;
}

/** Related records the caller may see, plus a count of those they may not. Hidden records are never described. */
export interface RelatedRecords {
  rows: RelatedRecord[];
  hidden: number;
}

/** Things a caller can do on a record through a shared service. */
export type RecordAction = "comment";

/** A record the caller may see, found through its adapter, with the caller's rights on it bound in. */
export interface RecordHandle extends RecordSummary {
  /** Audit trail identity: shared-service events on the record are filed under this prefix and record type. */
  audit: { prefix: string; recordType: string };
  can(action: RecordAction): boolean;
  /** Throws forbidden when the caller may see the record but not take the action. */
  require(action: RecordAction): void;
}

/** The comment arc column for a record type: exactly one is set on each comment. */
export type CommentArc = Pick<
  Prisma.CommentUncheckedCreateInput,
  "exceptionId" | "riskId" | "assetId" | "businessProcessId" | "engagementAssessmentId" | "vendorId"
>;

/** The Prisma filter type of each record type's own table. A record type without one is a type error. */
export interface RecordWhere {
  RISK: Prisma.RiskWhereInput;
  EXCEPTION: Prisma.ExceptionWhereInput;
  ASSET: Prisma.AssetWhereInput;
  BUSINESS_PROCESS: Prisma.BusinessProcessWhereInput;
  CONTROL: Prisma.ControlWhereInput;
  ASSESSMENT_CONTROL: Prisma.AssessmentControlWhereInput;
  POLICY_DOCUMENT: Prisma.PolicyDocumentWhereInput;
  POLICY_VERSION: Prisma.PolicyVersionWhereInput;
  EVIDENCE: Prisma.EvidenceWhereInput;
  ENGAGEMENT_ASSESSMENT: Prisma.EngagementAssessmentWhereInput;
  VENDOR: Prisma.VendorWhereInput;
  AUDIT_REQUEST: Prisma.AuditRequestWhereInput;
}

/**
 * One domain's answer to "can this person see this record", and the few facts shared services need.
 * The owning domain implements it from its own visibility rules (organization, permission, clearance,
 * named-party access and business unit, legal entity and region scope), so a shared service never
 * reads another domain's table.
 */
export interface RecordAdapter<T extends RecordType> {
  type: T;
  /** Singular noun for messages, for example "Risk". */
  noun: string;
  href(label: string): string;
  /** The record, or not found when it does not exist or the caller may not see it. */
  find(db: Db | Tx, ctx: RequestContext, id: string): Promise<RecordHandle>;
  canView(ctx: RequestContext, id: string): Promise<boolean>;
  /** Filter on the owning table equivalent to `canView`, for lists and counts. */
  visibilityWhere(ctx: RequestContext): RecordWhere[T];
  /**
   * Records matching a parsed global search query, best first, read through the same visibility
   * filter as the type's register. Hidden records are neither returned nor counted.
   */
  search(ctx: RequestContext, query: SearchQuery, limit: number): Promise<RecordSummary[]>;
  listRelated(ctx: RequestContext, id: string): Promise<RelatedRecords>;
  /** The record's audit history, newest first. */
  activity(ctx: RequestContext, id: string, take: number): Promise<AuditEvent[]>;
  /** The comment arc column; absent for record types that take no comments (the comments service refuses them). */
  commentArc?: (id: string) => CommentArc;
  /** Present when evidence can be attached to the record type. */
  evidence?: EvidenceSubjectAdapter;
}
