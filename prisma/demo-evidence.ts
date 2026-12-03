/**
 * FICTIONAL DEMONSTRATION EVIDENCE for the evidence library (G4).
 *
 * Every document below is an invented note, labelled as demo evidence. Documents are added to
 * controls through the evidence service by the control owners, reviewed by the demo risk assessor
 * (never by the uploader), and one is reused on an open exception, so the library shows
 * catalog fields, review outcomes, an expired item and reuse across records.
 */
import type { Db } from "@/server/db";
import type { RequestContext } from "@/server/authz/authorize";
import { EVIDENCE_FROZEN_STATUSES } from "@/server/domains/exception/evidence-rules";
import { createEvidence, linkExistingEvidence, reviewEvidenceVersion } from "@/server/domains/evidence/service";
import { isoDay } from "@/server/validation";

interface DemoEvidence {
  control: string;
  by: string;
  role: "DESIGN_EVIDENCE" | "OPERATING_EVIDENCE" | "IMPLEMENTATION_EVIDENCE";
  title: string;
  type: string;
  method: string;
  source?: string;
  owner?: string;
  /** Days from today: collected (negative) and valid until. */
  collected: number;
  expires?: number;
  review?: "ACCEPTED" | "REJECTED";
  classification?: "INTERNAL" | "CONFIDENTIAL";
  /** Reuse on an open exception that names this control. */
  reuse?: boolean;
}

const ITEMS: DemoEvidence[] = [
  { control: "C1", by: "sam", role: "DESIGN_EVIDENCE", title: "Conditional access policy export (demo)", type: "CONFIGURATION", method: "SYSTEM_EXPORT", source: "Entra ID (demo)", owner: "sam", collected: -20, expires: 340, review: "ACCEPTED" },
  { control: "C1", by: "sam", role: "OPERATING_EVIDENCE", title: "MFA sign-in sample, last quarter (demo)", type: "LOG_EXTRACT", method: "SYSTEM_EXPORT", source: "Entra ID (demo)", owner: "sam", collected: -15, expires: 75, classification: "CONFIDENTIAL", reuse: true },
  { control: "C3", by: "lucia", role: "OPERATING_EVIDENCE", title: "Backup restore test report (demo)", type: "TEST_RESULT", method: "MANUAL_UPLOAD", owner: "lucia", collected: -120, expires: -10, review: "ACCEPTED" },
  { control: "C4", by: "lucia", role: "DESIGN_EVIDENCE", title: "EDR coverage report (demo)", type: "REPORT", method: "AUTOMATED_COLLECTION", source: "EDR console (demo)", owner: "lucia", collected: -5, expires: 20 },
  { control: "C10", by: "sam", role: "OPERATING_EVIDENCE", title: "Quarterly access review sign-off (demo)", type: "ATTESTATION", method: "ATTESTATION", owner: "sam", collected: -40, review: "REJECTED" },
];

const daysFrom = (now: Date, days: number) => isoDay(new Date(now.getTime() + days * 86_400_000));

export async function seedDemoEvidence(db: Db, as: (key: string) => RequestContext, refs: { controls: Map<string, string> }) {
  const now = new Date();
  const reviewer = as("tomasz");
  const counts = { documents: 0, reviews: 0, reused: 0 };
  for (const item of ITEMS) {
    const controlId = refs.controls.get(item.control);
    if (!controlId) throw new Error(`unknown control "${item.control}"`);
    const by = as(item.by);
    const created = await createEvidence(by, { type: "CONTROL", id: controlId }, {
      role: item.role,
      title: item.title,
      contentKind: "NOTE",
      classification: item.classification ?? "INTERNAL",
      body: `# ${item.title}\n\nThis is **fictional demo evidence** for control ${item.control}. No real system was examined.`,
      labels: "demo",
      evidenceType: item.type,
      collectionMethod: item.method,
      sourceSystem: item.source,
      ownerId: item.owner ? as(item.owner).userId : undefined,
      collectedAt: daysFrom(now, item.collected),
      expiresOn: item.expires === undefined ? undefined : daysFrom(now, item.expires),
    });
    counts.documents++;
    if (item.review) {
      await reviewEvidenceVersion(reviewer, created.evidenceId, {
        version: 1,
        status: item.review,
        note: item.review === "REJECTED" ? "The sign-off covers only two of the five in-scope systems (demo review)." : "Matches the control design (demo review).",
      });
      counts.reviews++;
    }
    if (item.reuse) {
      const exception = await db.exception.findFirst({
        where: {
          organizationId: by.organizationId,
          status: { notIn: [...EVIDENCE_FROZEN_STATUSES] },
          classification: { in: ["PUBLIC", "INTERNAL", item.classification ?? "INTERNAL"] },
          controls: { some: { controlId } },
        },
        orderBy: { exceptionNumber: "asc" },
        select: { id: true },
      });
      if (exception) {
        await linkExistingEvidence(as("marcus"), created.evidenceId, { subjectType: "EXCEPTION", subjectId: exception.id, role: "CONTROL_VALIDATION" });
        counts.reused++;
      }
    }
  }
  return counts;
}
