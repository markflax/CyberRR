import { randomUUID } from "node:crypto";
import { recordAudit } from "@/server/audit/audit";
import type { Db } from "@/server/db";
import { DEFAULT_EXCEPTION_POLICY, DEFAULT_POLICY_NAME } from "@/server/domains/exception/policy";
import { DEFAULT_EXCEPTION_CATEGORIES } from "@/server/domains/exception/taxonomy";
import { createDefaultWorkflowDefinitions } from "@/server/platform/workflow/definitions";
import { ensureScoringModelCatalog } from "@/server/domains/assessment-config/service";
import { DEFAULT_PRIORITIZATION_WEIGHTS } from "@/server/domains/prioritization/engine";
import { DEFAULT_BANDS, DEFAULT_IMPACT_LEVELS, DEFAULT_LIKELIHOOD_LEVELS } from "@/server/domains/scoring/engine";

/** Initial risk taxonomy. Administrators can extend it; retired categories are kept for history. */
export const DEFAULT_CATEGORIES = [
  "Identity and access management",
  "Privileged access",
  "Ransomware",
  "Malware",
  "Cloud security",
  "Endpoint security",
  "Network security",
  "Application security",
  "Data protection",
  "Privacy",
  "Vulnerability management",
  "Third-party security",
  "Supply chain security",
  "Business continuity",
  "Disaster recovery",
  "Incident response",
  "Insider threats",
  "Social engineering",
  "Business email compromise",
  "Fraud",
  "Artificial intelligence",
  "Emerging technology",
  "Security governance",
  "Regulatory compliance",
  "Physical security",
  "Operational technology",
  "IoT",
  "Mergers and acquisitions",
  "DevSecOps",
  "Technology obsolescence",
  "Workforce and skills",
  "Financial reporting systems",
  "Concentration risk",
  "Systemic risk",
];

export interface BootstrapOptions {
  name: string;
  slug: string;
  isDemo?: boolean;
  /** Maximum residual score within appetite and within tolerance. Organization-specific; must be approved by governance. */
  appetiteMaxScore?: number;
  toleranceMaxScore?: number;
  /**
   * First System Administrator, created in the same transaction. Needed for a real organization,
   * because users can otherwise only be added by an existing administrator.
   */
  administrator?: { name: string; email: string };
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Problems with bootstrap options, in plain language. An empty list means valid. */
export function bootstrapProblems(options: BootstrapOptions): string[] {
  const problems: string[] = [];
  if (options.name.trim().length < 2 || options.name.length > 200) problems.push("The organization name must be 2 to 200 characters.");
  if (!SLUG_RE.test(options.slug) || options.slug.length > 60) {
    problems.push("The slug must be lower-case letters, digits and single hyphens, at most 60 characters.");
  }
  const admin = options.administrator;
  if (admin) {
    if (admin.name.trim().length < 2 || admin.name.length > 120) problems.push("The administrator name must be 2 to 120 characters.");
    if (!EMAIL_RE.test(admin.email.trim()) || admin.email.length > 254) problems.push("The administrator email address is not valid.");
  }
  return problems;
}

/**
 * Creates an organization with the default taxonomy, the default qualitative 5x5 scoring
 * methodology (version 1, active), an enterprise-wide appetite statement, and the default
 * exception categories and exception policy (version 1, active).
 * Used by the seed script and by integration tests.
 */
export async function bootstrapOrganization(db: Db, options: BootstrapOptions) {
  const problems = bootstrapProblems(options);
  if (problems.length > 0) throw new Error(problems.join(" "));
  return db.$transaction(async (tx) => {
    const now = new Date();
    const organization = await tx.organization.create({
      data: { name: options.name, slug: options.slug, isDemo: options.isDemo ?? false },
    });
    const organizationId = organization.id;

    await tx.riskCategory.createMany({ data: DEFAULT_CATEGORIES.map((name) => ({ organizationId, name })) });

    const model = await tx.scoringModel.create({
      data: {
        organizationId,
        name: "Qualitative 5×5",
        description: "Likelihood × impact on five-point scales; overall impact is the highest rated dimension.",
        matrixSize: "FIVE",
      },
    });
    await tx.organization.update({ where: { id: organizationId }, data: { activeRiskScoringModelId: model.id } });
    const version = await tx.scoringModelVersion.create({
      data: {
        organizationId,
        scoringModelId: model.id,
        version: 1,
        isActive: true,
        status: "ACTIVE",
        effectiveFrom: now,
        changeSummary: "Initial default methodology.",
        levels: {
          create: [
            ...DEFAULT_LIKELIHOOD_LEVELS.map((l) => ({ kind: "LIKELIHOOD" as const, ...l })),
            ...DEFAULT_IMPACT_LEVELS.map((l) => ({ kind: "IMPACT" as const, ...l })),
          ],
        },
        bands: { create: DEFAULT_BANDS },
      },
    });
    await ensureScoringModelCatalog(tx, organizationId, now);
    await tx.prioritizationRuleVersion.create({
      data: {
        organizationId,
        version: 1,
        isActive: true,
        status: "ACTIVE",
        effectiveFrom: now,
        weights: { ...DEFAULT_PRIORITIZATION_WEIGHTS },
        changeSummary: "Initial default treatment prioritization weights.",
      },
    });
    await tx.findingRuleDefaultVersion.create({
      data: {
        organizationId,
        version: 1,
        isActive: true,
        status: "ACTIVE",
        effectiveFrom: now,
        defaultSeverity: "MODERATE",
        changeSummary: "Initial default severity for generated assessment findings.",
      },
    });

    const appetiteMaxScore = options.appetiteMaxScore ?? 9;
    const toleranceMaxScore = options.toleranceMaxScore ?? 14;
    const appetite = await tx.appetiteStatement.create({
      data: {
        organizationId,
        name: "Enterprise cyber risk appetite",
        // Worded from the thresholds so the statement can never disagree with the numbers it governs.
        statement:
          `The organization retains cyber risk without further treatment only where the residual score is ${appetiteMaxScore} or lower. ` +
          `A residual score above ${appetiteMaxScore} is outside appetite and requires an approved treatment plan; ` +
          `a residual score above ${toleranceMaxScore} is outside tolerance and requires CISO approval and executive escalation.`,
        appetiteMaxScore,
        toleranceMaxScore,
        isActive: true,
        status: "ACTIVE",
        changeSummary: "Initial enterprise appetite statement.",
        effectiveFrom: now,
      },
    });

    const riskCategoryIds = new Map((await tx.riskCategory.findMany({ where: { organizationId } })).map((c) => [c.name, c.id]));
    const exceptionCategoryIds = new Map<string, string>();
    // Parents are listed before their subcategories.
    for (const c of DEFAULT_EXCEPTION_CATEGORIES) {
      const created = await tx.exceptionCategory.create({
        data: {
          organizationId,
          code: c.code,
          name: c.name,
          parentId: c.parent ? exceptionCategoryIds.get(c.parent) : null,
          riskCategoryId: c.riskCategory ? (riskCategoryIds.get(c.riskCategory) ?? null) : null,
          reviewFrequencyDays: c.reviewFrequencyDays,
          maxDurationDays: c.maxDurationDays ?? null,
          requirements: c.requirements,
        },
      });
      exceptionCategoryIds.set(c.code, created.id);
    }
    await tx.exceptionPolicyVersion.create({
      data: {
        organizationId,
        version: 1,
        status: "ACTIVE",
        isActive: true,
        policy: DEFAULT_EXCEPTION_POLICY,
        changeSummary: `Initial default exception policy (${DEFAULT_POLICY_NAME}). Project defaults subject to organizational approval.`,
        effectiveFrom: now,
      },
    });
    await createDefaultWorkflowDefinitions(tx, organizationId, now);

    let administrator: { id: string; email: string; name: string } | null = null;
    if (options.administrator) {
      const email = options.administrator.email.trim().toLowerCase();
      if ((await tx.user.count({ where: { email } })) > 0) throw new Error("The administrator email address is already in use.");
      administrator = await tx.user.create({
        data: {
          organizationId,
          name: options.administrator.name.trim(),
          email,
          roles: { create: [{ organizationId, role: "SYSTEM_ADMINISTRATOR" }] },
        },
        select: { id: true, email: true, name: true },
      });
      // The first audit entry of the organization. There is no earlier actor, so it is attributed
      // to the administrator being created and marked as coming from the bootstrap command.
      await recordAudit(
        tx,
        { userId: administrator.id, organizationId, roles: ["SYSTEM_ADMINISTRATOR"], scope: null, name: administrator.name, email, correlationId: randomUUID() },
        {
          action: "organization.bootstrapped",
          recordType: "Organization",
          recordId: organizationId,
          recordLabel: organization.slug,
          newValues: {
            name: organization.name,
            administrator: email,
            scoringModel: `${model.name} v${version.version}`,
            appetiteMaxScore,
            toleranceMaxScore,
          },
          sourceSystem: "bootstrap-command",
        },
      );
    }

    const categories = await tx.riskCategory.findMany({ where: { organizationId } });
    return { organization, scoringModel: model, scoringVersion: version, appetite, categories, administrator };
  });
}
