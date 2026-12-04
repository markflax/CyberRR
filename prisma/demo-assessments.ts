/**
 * DEMONSTRATION ASSESSMENTS (G15).
 *
 * Both run on the published Enterprise cybersecurity starter template (version 1) through the
 * services, so every step is authorized and audited like a real one. The cyber risk manager sets
 * them up with the COO as business owner and the cyber risk assessor as lead assessor, and assigns
 * the "Protection and detection" section to the senior security analyst.
 *
 * - The annual assessment is answered, submitted, reviewed by the compliance manager and approved
 *   by the Director, Enterprise Risk, so it has an approved submission in Assessment History. Its
 *   incident response answer matches the template's finding rule F1, so submitting it proposes a
 *   finding (G16) that waits in Assessment Findings for the cyber risk manager, the CISO or the
 *   compliance manager to triage.
 * - The APAC assessment is in progress, with an open evidence request, so it shows in My Work.
 *
 * The answers are fictional.
 */
import type { RequestContext } from "@/server/authz/authorize";
import type { Db } from "@/server/db";
import {
  assignAssessmentWork,
  createAssessment,
  decideAssessmentStep,
  launchAssessment,
  requestAssessmentEvidence,
  saveAssessmentResponse,
  submitAssessment,
  updateAssessmentSummary,
} from "@/server/domains/assessmentrecord/service";

const DAY = 86_400_000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export async function seedDemoAssessments(db: Db, as: (key: string) => RequestContext, refs: { templateVersionId: string; units: Map<string, string>; regions: Map<string, string> }) {
  const manager = as("marcus");
  const lead = as("tomasz");
  const analyst = as("priya");
  const today = new Date();
  const rowVersion = async (id: string) => (await db.assessment.findUniqueOrThrow({ where: { id }, select: { rowVersion: true } })).rowVersion;

  async function setUp(title: string, scope: string, extra: Record<string, unknown>) {
    const a = await createAssessment(manager, {
      templateVersionId: refs.templateVersionId,
      title,
      scope,
      ownerId: as("margaret").userId,
      assessorId: lead.userId,
      reviewerIds: [as("andre").userId],
      classification: "INTERNAL",
      crownJewel: false,
      startDate: isoDay(new Date(today.getTime() - 21 * DAY)),
      dueDate: isoDay(new Date(today.getTime() + 14 * DAY)),
      ...extra,
    });
    await assignAssessmentWork(manager, a.id, { rowVersion: await rowVersion(a.id), target: "section", key: "S2", assigneeId: analyst.userId, reason: "Security operations answers protection and detection (demo)." });
    await launchAssessment(manager, a.id, { rowVersion: await rowVersion(a.id) });
    return a;
  }
  const answer = (ctx: RequestContext, id: string, questionKey: string, value: unknown, note?: string) => saveAssessmentResponse(ctx, id, { questionKey, value, note, rowVersion: 0 });

  const annual = await setUp("Annual enterprise cybersecurity assessment (demo)", "The whole organization: governance, protection, detection and incident response across every business unit (demo).", {
    reassessmentDueOn: isoDay(new Date(today.getTime() + 365 * DAY)),
  });
  await answer(lead, annual.id, "Q1", true, "The CISO reports to the audit committee twice a year (demo).");
  await answer(lead, annual.id, "Q3", "partial");
  await answer(analyst, annual.id, "Q5", 86);
  await answer(analyst, annual.id, "Q6", true);
  await answer(analyst, annual.id, "Q8", "adhoc", "The last tabletop exercise was run when the auditors asked for one (demo).");
  await answer(analyst, annual.id, "Q9", isoDay(new Date(today.getTime() - 120 * DAY)));
  await updateAssessmentSummary(lead, annual.id, {
    rowVersion: await rowVersion(annual.id),
    executiveSummary: "Governance is in place and monitoring covers most endpoints. The policy set is only partly in place and should be completed this year (demo).",
    assumptions: "Answers describe the weakest business unit where practice differs (demo).",
  });
  await submitAssessment(lead, annual.id, { rowVersion: await rowVersion(annual.id) });
  for (const decider of ["andre", "helen"]) {
    const step = await db.approvalStep.findFirst({ where: { instance: { assessmentId: annual.id, status: "IN_PROGRESS" }, status: "PENDING" }, select: { id: true, recordVersionId: true, contentSha256: true } });
    if (!step) throw new Error("no pending assessment step");
    await decideAssessmentStep(as(decider), {
      stepId: step.id,
      recordVersionId: step.recordVersionId,
      contentSha256: step.contentSha256,
      decision: "APPROVE",
      rationale: "Reviewed the answers, the evidence and the score against the scope (demo).",
    });
  }

  const apac = await setUp("Enterprise cybersecurity assessment: APAC (demo)", "Operations run from the APAC offices and venues, including their local monitoring arrangements (demo).", {
    regionId: refs.regions.get("APAC"),
    businessUnitId: refs.units.get("Event Technology"),
  });
  await answer(lead, apac.id, "Q1", false);
  await answer(lead, apac.id, "Q2", "The regional managing director reports quarterly to the group CISO; there is no separate board discussion (demo).");
  await requestAssessmentEvidence(manager, apac.id, { questionKey: "Q4", description: "The most recent regional cyber risk paper presented to management (demo).", dueOn: isoDay(new Date(today.getTime() + 7 * DAY)) });

  return { assessments: 2, approved: 1, inProgress: 1 };
}
