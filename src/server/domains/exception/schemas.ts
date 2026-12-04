import { z } from "zod";
import {
  AppetiteStatus,
  Classification,
  Confidence,
  EffectivenessState,
  ExceptionControlStatus,
  ExceptionDocumentKind,
  ExceptionRequestSource,
  ExceptionReviewOutcome,
  ExceptionRiskRelationship,
  ExceptionScopeKind,
  ExceptionStatus,
  FundingStatus,
  ImpactDimension,
  RiskRating,
} from "@/generated/prisma/enums";
import type { RegisterColumn } from "@/lib/register";
import { isoDate, optionalId, optionalText, patchDate, patchId, patchText, text } from "@/server/validation";

const enumValues = <T extends Record<string, string>>(e: T) => Object.values(e) as [T[keyof T], ...T[keyof T][]];
const blank = (v: unknown) => (v === "" || v == null ? undefined : v);
const blankToNull = (v: unknown) => (v === "" ? null : v);
const optionalEnum = <T extends Record<string, string>>(e: T) => z.preprocess(blank, z.enum(enumValues(e)).optional());
const patchEnum = <T extends Record<string, string>>(e: T) => z.preprocess(blankToNull, z.enum(enumValues(e)).nullable().optional());
const patchLevel = z.preprocess(blankToNull, z.coerce.number().int().min(1).max(10).nullable().optional());
const patchBool = z.preprocess((v) => (v === "true" || v === "on" ? true : v === "false" ? false : v), z.boolean().optional());

export const EXCEPTION_NUMBER_RE = /^EXC-\d{4}-\d{6}$/;
export const exceptionNumberSchema = z.string().regex(EXCEPTION_NUMBER_RE, "Not an exception number.");

/** Creating a draft: only what identifies it. Everything else is filled in by the wizard. */
export const exceptionCreateSchema = z.object({
  title: text(5, 200),
  categoryId: z.string({ error: "Select a category." }).min(1, "Select a category.").max(64),
  requestSource: z.preprocess(blank, z.enum(enumValues(ExceptionRequestSource)).default("BUSINESS_REQUEST")),
  /** Risk the request starts from, linked as CREATED_FROM. */
  riskNumber: z.preprocess(blank, z.string().max(32).optional()),
  /** Emergency path: emergency approval only, at most the policy's emergency hours, retrospective review. */
  emergency: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean()).default(false),
});

/**
 * Draft patch. Every field is optional: undefined leaves the stored value unchanged, null or blank
 * clears it. Lists (scope, impact ratings, controls, documents) replace the stored list whole.
 */
export const exceptionDraftSchema = z.object({
  rowVersion: z.coerce.number().int().positive(),
  wizardStep: z.coerce.number().int().min(1).max(7).optional(),

  // 1. Identification and justification
  title: z.preprocess(blank, z.string().trim().min(5, "Enter at least 5 characters.").max(200).optional()),
  description: patchText(8000),
  categoryId: z.preprocess(blank, z.string().min(1).max(64).optional()),
  subcategoryId: patchId,
  requestSource: z.preprocess(blank, z.enum(enumValues(ExceptionRequestSource)).optional()),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  classification: z.preprocess(blank, z.enum(enumValues(Classification)).optional()),
  businessPurpose: patchText(4000),
  constraints: patchText(4000),
  alternativesConsidered: patchText(4000),
  alternativesRejectedReason: patchText(4000),
  impactIfDenied: patchText(4000),
  estimatedRemediationCost: z.preprocess(blankToNull, z.coerce.number().min(0).max(1e11).nullable().optional()),
  dependencies: patchText(4000),
  fundingRequirements: patchText(4000),
  fundingStatus: patchEnum(FundingStatus),

  // 2. Policy deviation, scope and ownership
  policyReference: patchText(300),
  policyDocumentVersion: patchText(50),
  /** The published Policy Library version deviated from, next to the free-text reference. */
  deviatedPolicyVersionId: patchId,
  requirement: patchText(2000),
  clauseReference: patchText(300),
  expectedState: patchText(4000),
  actualState: patchText(4000),
  deviationReason: patchText(4000),
  proposedDeviation: patchText(4000),
  obligations: patchText(4000),
  exceptionOwnerId: patchId,
  businessOwnerId: patchId,
  riskOwnerId: patchId,
  technicalOwnerId: patchId,
  controlOwnerId: patchId,
  businessUnitId: patchId,
  department: patchText(200),
  legalEntityId: patchId,
  country: z.preprocess(blankToNull, z.string().regex(/^[A-Z]{2}$/, "Use a two-letter country code.").nullable().optional()),
  regionId: patchId,
  internetExposed: patchBool,
  crownJewel: patchBool,
  dataClassifications: z.array(z.enum(enumValues(Classification))).max(4).optional(),
  privacyImpact: patchBool,
  soxRelevant: patchBool,
  scopeItems: z
    .array(
      z.object({
        kind: z.enum(enumValues(ExceptionScopeKind)),
        identifier: text(1, 300),
        description: optionalText(1000),
        excluded: z.boolean().default(false),
        /** An inventory asset the item refers to; the identifier still describes it in words. */
        assetId: optionalId,
      }),
    )
    .max(200)
    .optional(),

  // 3. Risk assessment
  threatScenario: patchText(4000),
  vulnerabilities: patchText(4000),
  consequences: patchText(4000),
  inherentLikelihood: patchLevel,
  impactRatings: z
    .array(z.object({ dimension: z.enum(enumValues(ImpactDimension)), level: z.coerce.number().int().min(1).max(10) }))
    .max(Object.keys(ImpactDimension).length)
    .optional(),
  inherentRationale: patchText(4000),
  residualLikelihood: patchLevel,
  residualImpact: patchLevel,
  residualRationale: patchText(4000),
  overrideRationale: patchText(4000),
  projectedLikelihood: patchLevel,
  projectedImpact: patchLevel,
  projectedRationale: patchText(4000),
  targetLikelihood: patchLevel,
  targetImpact: patchLevel,
  targetRationale: patchText(4000),
  confidence: patchEnum(Confidence),

  // 4. Compensating controls
  controls: z
    .array(
      z.object({
        controlId: z.string().min(1).max(64),
        status: z.enum(enumValues(ExceptionControlStatus)),
        required: z.boolean().default(true),
        originalRequirement: optionalText(1000),
        mitigationRationale: optionalText(2000),
        designEffectiveness: z.enum(enumValues(EffectivenessState)).default("NOT_TESTED"),
        operatingEffectiveness: z.enum(enumValues(EffectivenessState)).default("NOT_TESTED"),
        evidenceReference: optionalText(1000),
      }),
    )
    .max(50)
    .optional(),
  monitoringApproach: patchText(4000),

  // 5. Remediation and exit strategy
  exitStrategy: patchText(4000),
  remediationTargetDate: patchDate,
  requestedEffectiveDate: patchDate,
  requestedExpirationDate: patchDate,

  // 6. Supporting references
  documents: z
    .array(
      z.object({
        kind: z.enum(enumValues(ExceptionDocumentKind)),
        title: text(3, 200),
        description: optionalText(2000),
        reference: text(3, 1000),
        classification: z.enum(enumValues(Classification)).default("CONFIDENTIAL"),
      }),
    )
    .max(50)
    .optional(),
});
export type ExceptionDraftInput = z.infer<typeof exceptionDraftSchema>;

/** Fields of the draft that only someone with exception.assess may change. */
export const ASSESSMENT_FIELDS = [
  "threatScenario",
  "vulnerabilities",
  "consequences",
  "inherentLikelihood",
  "impactRatings",
  "inherentRationale",
  "residualLikelihood",
  "residualImpact",
  "residualRationale",
  "overrideRationale",
  "projectedLikelihood",
  "projectedImpact",
  "projectedRationale",
  "targetLikelihood",
  "targetImpact",
  "targetRationale",
  "confidence",
] as const;

export const stepDecisionSchema = z
  .object({
    stepId: z.string().min(1).max(64),
    /** The version the decision is for. A newer version makes the decision stale. */
    versionId: z.string().min(1).max(64),
    rowVersion: z.coerce.number().int().positive(),
    decision: z.enum(["APPROVE", "REJECT"]),
    rationale: text(10, 4000),
    conditions: optionalText(4000),
    /** Shorten the authorization. Never lengthens it. */
    approvedExpirationDate: z.preprocess(blank, isoDate.optional()),
  });

export const informationRequestSchema = z.object({
  rowVersion: z.coerce.number().int().positive(),
  question: text(10, 4000),
});

export const withdrawSchema = z.object({
  rowVersion: z.coerce.number().int().positive(),
  rationale: text(10, 2000),
});

const rowVersion = z.coerce.number().int().positive();

export const renewalStartSchema = z.object({
  rowVersion,
  justification: text(20, 4000),
  progressSummary: text(20, 4000),
});

/** Suspension, reinstatement, revocation and withdrawing a renewal: a reason the audit history keeps. */
export const lifecycleReasonSchema = z.object({ rowVersion, reason: text(10, 2000) });

export const closureRequestSchema = z.object({
  rowVersion,
  summary: text(10, 4000),
  /** Where the evidence of remediation is: a reference, ticket or document identifier. Not verified. */
  evidence: text(5, 2000),
});

export const closureValidationSchema = z.object({
  rowVersion,
  decision: z.enum(["CLOSE", "RETURN"]),
  note: text(10, 2000),
});

export const reviewSchema = z.object({
  rowVersion,
  outcome: z.enum(enumValues(ExceptionReviewOutcome)),
  notes: text(10, 4000),
  /** Defaults to the category's review frequency, never after the expiration date. */
  nextReviewDate: z.preprocess(blank, isoDate.optional()),
});

export const riskLinkSchema = z.object({
  riskNumber: z.string().trim().min(1, "Enter a risk number.").max(32),
  /** PROPOSED is set only when a risk is proposed from the exception, never by hand. */
  relationship: z.preprocess(blank, z.enum(["CREATED_FROM", "AFFECTS", "INTRODUCES"] as const satisfies readonly ExceptionRiskRelationship[]).default("AFFECTS")),
  rationale: text(10, 2000),
});

export const riskUnlinkSchema = z.object({
  riskId: z.string().min(1).max(64),
  rationale: text(10, 2000),
});

// ───────────────────────────── Register ─────────────────────────────

export const EFFECTIVE_STATUSES = enumValues(ExceptionStatus);
const flag = z.preprocess((v) => (v === "1" || v === "true" || v === true ? true : undefined), z.literal(true).optional());
const optionalLevel = z.preprocess(blank, z.coerce.number().int().min(1).max(10).optional());
const optionalDay = z.preprocess(blank, isoDate.optional());
export const CLOSURE_FILTERS = ["validated", "on_time", "late"] as const;
export const EXCEPTION_SORT_FIELDS = ["exceptionNumber", "title", "status", "residualScore", "currentExpirationDate", "createdAt"] as const;

/** The register's columns in display order. The exception ID is always shown; the rest can be chosen per view. */
export const EXCEPTION_COLUMNS = [
  { key: "exceptionNumber", label: "Exception ID", sort: "exceptionNumber", required: true },
  { key: "title", label: "Title", sort: "title", firstDir: "asc" },
  { key: "category", label: "Category" },
  { key: "owner", label: "Exception owner" },
  { key: "residual", label: "Residual", sort: "residualScore" },
  { key: "appetite", label: "Appetite" },
  { key: "status", label: "Status", sort: "status" },
  { key: "authorization", label: "Authorization" },
  { key: "expires", label: "Expires", sort: "currentExpirationDate", firstDir: "asc" },
  { key: "risks", label: "Risks" },
] as const satisfies readonly RegisterColumn<(typeof EXCEPTION_SORT_FIELDS)[number]>[];

/** Register filters. Shared by the list, the CSV export, the API and the preset pages. */
export const exceptionFilterSchema = z.object({
  q: z.preprocess(blank, z.string().trim().max(200).optional()),
  /** Effective status: derived from dates, so an exception past its expiry is EXPIRED whatever is stored. */
  status: optionalEnum(ExceptionStatus),
  validity: z.preprocess(blank, z.enum(["valid", "not_valid"]).optional()),
  residualRating: z.preprocess(blank, z.enum([...enumValues(RiskRating), "UNASSESSED"]).optional()),
  appetiteStatus: optionalEnum(AppetiteStatus),
  categoryId: optionalId,
  businessUnitId: optionalId,
  regionId: optionalId,
  /** Any of the named owners or the requester. */
  ownerId: optionalId,
  riskNumber: z.preprocess(blank, z.string().trim().max(32).optional()),
  expiringWithinDays: z.preprocess(blank, z.coerce.number().int().min(0).max(3650).optional()),
  /** The caller's own exceptions: requested, owned or assessed. Applied by the service from the session. */
  mine: flag,
  emergency: flag,
  /** Authorized, with the next periodic review date passed. */
  reviewOverdue: flag,
  /** Expired, or with a periodic review overdue. */
  overdue: flag,
  /** At least one linked risk is flagged for reassessment. */
  reassessment: flag,
  legalEntityId: optionalId,
  /** Awaiting a first decision: submitted, under review, information required or pending approval. */
  pending: flag,
  crownJewel: flag,
  sox: flag,
  /** Current residual likelihood and impact. */
  likelihood: optionalLevel,
  impact: optionalLevel,
  /** Calendar-day ranges (UTC, inclusive) on when the exception was requested, its authorization started, it was last approved, and it ended. */
  createdFrom: optionalDay,
  createdTo: optionalDay,
  effectiveFrom: optionalDay,
  effectiveTo: optionalDay,
  approvedFrom: optionalDay,
  approvedTo: optionalDay,
  closedFrom: optionalDay,
  closedTo: optionalDay,
  /** Has a recorded approval of a submitted version. */
  approved: flag,
  /** Has been authorized at least once. */
  everAuthorized: flag,
  /** Renewed at least this many times. */
  minRenewals: z.preprocess(blank, z.coerce.number().int().min(1).max(100).optional()),
  /** Closed through independent validation; on time when the closure was requested before the exception expired, late when after. */
  closure: z.preprocess(blank, z.enum(CLOSURE_FILTERS).optional()),
  /** Deviates from a policy in the Policy Library (a linked policy version, not only a free-text reference). */
  deviatesFromPolicy: flag,
  /** Exceptions with a vendor in scope. */
  scopeVendor: flag,
});
export type ExceptionFilters = z.infer<typeof exceptionFilterSchema>;

export const exceptionListQuerySchema = exceptionFilterSchema.extend({
  page: z.preprocess(blank, z.coerce.number().int().min(1).max(100000).default(1)),
  pageSize: z.preprocess(blank, z.coerce.number().int().min(1).max(100).default(25)),
  sort: z.preprocess(blank, z.enum(EXCEPTION_SORT_FIELDS).default("exceptionNumber")),
  dir: z.preprocess(blank, z.enum(["asc", "desc"]).default("desc")),
});
export type ExceptionListQuery = z.infer<typeof exceptionListQuerySchema>;
