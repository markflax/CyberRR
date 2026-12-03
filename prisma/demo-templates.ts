/**
 * DEMONSTRATION ASSESSMENT TEMPLATES (G14).
 *
 * The cyber risk manager adds the Enterprise cybersecurity starter template, maps two of its
 * questions to controls, writes what the version changes and submits it; the CISO, who did not
 * edit it, approves it, which publishes version 1. The compliance manager adds the Ransomware
 * readiness starter and leaves it in draft. Two questions are added to the question library.
 * Starter templates are original writing and stay labelled "starter template, review before use".
 */
import type { RequestContext } from "@/server/authz/authorize";
import type { Db } from "@/server/db";
import { addStarterTemplate, createLibraryItem, decideTemplateStep, getBuilderVersion, mapControl, submitVersion, updateVersion } from "@/server/domains/assessmenttemplate/service";

/** Starter question key → demo control key. */
const MAPPINGS: [string, string][] = [
  ["Q5", "C4"],
  ["Q8", "C13"],
];

export async function seedDemoTemplates(db: Db, as: (key: string) => RequestContext, refs: { controls: Map<string, string> }) {
  const author = as("marcus");
  const control = (key: string) => {
    const id = refs.controls.get(key);
    if (!id) throw new Error(`unknown control "${key}"`);
    return id;
  };

  const enterprise = await addStarterTemplate(author, { key: "enterprise-cybersecurity" });
  let view = await getBuilderVersion(author, enterprise.versionId);
  const questionId = new Map(view.sections.flatMap((s) => s.questions.map((q) => [q.key, q.id] as const)));
  for (const [questionKey, controlKey] of MAPPINGS) {
    const id = questionId.get(questionKey);
    if (!id) throw new Error(`starter question "${questionKey}" not found`);
    view = await getBuilderVersion(author, enterprise.versionId);
    await mapControl(author, enterprise.versionId, { questionId: id, controlId: control(controlKey), rowVersion: view.version.rowVersion });
  }
  view = await getBuilderVersion(author, enterprise.versionId);
  await updateVersion(author, enterprise.versionId, {
    introduction: view.version.introduction ?? "",
    changeSummary: "First version, adopted from the starter template with two questions mapped to controls (demo).",
    rowVersion: view.version.rowVersion,
  });
  view = await getBuilderVersion(author, enterprise.versionId);
  await submitVersion(author, enterprise.versionId, { rowVersion: view.version.rowVersion, contentSha256: view.contentSha256 });
  const step = await db.approvalStep.findFirst({ where: { instance: { templateVersionId: enterprise.versionId }, status: "PENDING" }, select: { id: true, recordVersionId: true, contentSha256: true } });
  if (!step) throw new Error("no pending template approval step");
  await decideTemplateStep(as("dana"), {
    stepId: step.id,
    recordVersionId: step.recordVersionId,
    contentSha256: step.contentSha256,
    decision: "APPROVE",
    rationale: "Reviewed the questions, conditions and scoring; suitable for the annual enterprise assessment (demo).",
  });

  const ransomware = await addStarterTemplate(as("andre"), { key: "ransomware-readiness" });

  await createLibraryItem(author, {
    category: "Governance",
    type: "YES_NO",
    prompt: "Has the risk owner confirmed the scope of this assessment in writing?",
    helpText: "A short email or ticket is enough.",
    options: [],
    minValue: "",
    maxValue: "",
    evidenceDescription: "",
    scoring: null,
  });
  await createLibraryItem(author, {
    category: "Recovery",
    type: "NUMERIC",
    prompt: "How many whole hours would it take to restore the most important system from backup?",
    helpText: "Use the result of the most recent restore test.",
    options: [],
    minValue: "0",
    maxValue: "720",
    evidenceDescription: "",
    scoring: { kind: "bands", bands: [{ min: 0, max: 24, score: 100 }, { min: 25, max: 72, score: 50 }, { min: 73, max: 720, score: 0 }] },
  });

  return { templates: 2, published: 1, drafts: 1, libraryItems: 2, ransomwareTemplate: ransomware.templateNumber, enterpriseVersionId: enterprise.versionId };
}
