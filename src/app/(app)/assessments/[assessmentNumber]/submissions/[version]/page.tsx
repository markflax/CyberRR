import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Alert, Badge, EmptyState, Field, PageHeader, Panel, Prose, StatusBadge } from "@/components/ui";
import { ASSESSMENT_EVIDENCE_ROLE_LABEL, ASSESSMENT_STATUS_LABEL, EVIDENCE_REQUEST_STATUS_LABEL } from "@/lib/assessment-records";
import { ASSESSMENT_TYPE_LABEL, SCORING_RULE_NOTE, SEVERITY_LABEL } from "@/lib/assessment-templates";
import { fmtDate, fmtDateTime, label } from "@/lib/format";
import type { AnswerValue } from "@/lib/template-logic";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getAssessmentSubmission, type AssessmentSubmission } from "@/server/domains/assessmentrecord/service";

type Props = { params: Promise<{ assessmentNumber: string; version: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await params;
  return { title: `${p.assessmentNumber} submission ${p.version}` };
}

function answerText(value: AnswerValue | null, choiceLabel: string | null): string {
  if (value === null) return "Not answered";
  if (choiceLabel) return choiceLabel;
  if (value === true) return "Yes";
  if (value === false) return "No";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "Not answered";
  return String(value);
}

const evidenceRole = (role: string) => (role in ASSESSMENT_EVIDENCE_ROLE_LABEL ? ASSESSMENT_EVIDENCE_ROLE_LABEL[role as keyof typeof ASSESSMENT_EVIDENCE_ROLE_LABEL] : label(role));

/**
 * One submission exactly as it was submitted, read back from its record version: the answers,
 * evaluation, evidence and methodology. It is what reviewers decided on, and for the approved
 * submission, what the assessment is bound to.
 */
export default async function AssessmentSubmissionPage({ params }: Props) {
  const { assessmentNumber, version } = await params;
  const ctx = await getContext();
  let s: AssessmentSubmission;
  try {
    s = await getAssessmentSubmission(ctx, assessmentNumber, version);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const c = s.content;
  const a = c.assessment;
  const base = `/assessments/${s.assessment.assessmentNumber}`;
  return (
    <>
      <Breadcrumbs items={[{ label: "All Assessments", href: "/assessments/all" }, { label: s.assessment.assessmentNumber, href: `${base}?tab=submissions` }, { label: `Submission ${s.version}` }]} />
      <PageHeader
        title={`${a.title}: submission ${s.version}`}
        description={`Submitted ${fmtDateTime(s.createdAt)} by ${s.createdBy.name}. ${s.reason}. The assessment is now ${ASSESSMENT_STATUS_LABEL[s.assessment.status].toLowerCase()}.`}
        actions={<Link className="btn" href={base}>Back to the assessment</Link>}
      />
      <div className="space-y-3" data-testid="assessment-submission">
        {s.approved && <Alert tone="success">This is the approved submission. The assessment is bound to it and its score is never recalculated.</Alert>}
        {s.integrity === "changed" ? (
          <Alert tone="error">The stored content no longer matches its fingerprint. Report this to the administrator; the audit history records who submitted it.</Alert>
        ) : (
          <p className="text-muted">
            Content fingerprint <span className="font-mono text-xs">{s.contentSha256}</span>, recomputed and matching.
          </p>
        )}
        <Panel title="Methodology">
          <dl>
            <Field name="Template">
              {c.methodology.template.templateNumber} {c.methodology.template.name}, version {c.methodology.template.version} <span className="font-mono text-xs">{c.methodology.template.contentSha256.slice(0, 12)}</span>
            </Field>
            <Field name="Scoring model version">{c.methodology.scoringModelVersion}</Field>
            <Field name="Score" >
              <span className="font-mono" data-testid="submission-score">{c.evaluation.score.value === null ? "Not scored" : `${c.evaluation.score.value} / 100`}</span>
            </Field>
            <Field name="Rule">{c.methodology.scoringRule}. {SCORING_RULE_NOTE}</Field>
            <Field name="Inputs">
              {c.evaluation.score.contributions.length === 0 ? (
                <span className="text-muted">No scored answers</span>
              ) : (
                <ul className="text-xs">
                  {c.evaluation.score.contributions.map((x) => (
                    <li key={x.key}>
                      <span className="font-mono">{x.key}</span>: score {x.score} × weight {x.weight}
                    </li>
                  ))}
                </ul>
              )}
            </Field>
          </dl>
        </Panel>
        <Panel title="Set-up as submitted">
          <dl>
            <Field name="Type">{ASSESSMENT_TYPE_LABEL[a.assessmentType]}</Field>
            <Field name="Scope"><Prose>{a.scope}</Prose></Field>
            <Field name="Owner">{a.owner.name}</Field>
            <Field name="Lead assessor">{a.assessor?.name ?? "Not named"}</Field>
            <Field name="Reviewers">{a.reviewers.map((r) => r.name).join(", ") || "None named"}</Field>
            <Field name="Organization">{[a.businessUnit, a.legalEntity, a.region].filter(Boolean).join(" · ") || "Not set"}</Field>
            <Field name="Assets">{a.assets.map((x) => `${x.number} ${x.name}`).join(", ") || "None"}</Field>
            <Field name="Processes">{a.processes.map((x) => `${x.number} ${x.name}`).join(", ") || "None"}</Field>
            <Field name="Regulatory applicability">{a.frameworks.map((x) => x.name).join(", ") || "None"}</Field>
            <Field name="Data classification">{label(a.classification)}{a.crownJewel ? ", crown jewel in scope" : ""}</Field>
            <Field name="Dates">Start {a.startDate ? fmtDate(a.startDate) : "not set"} · due {a.dueDate ? fmtDate(a.dueDate) : "not set"}</Field>
            <Field name="Executive summary">{a.executiveSummary ? <Prose>{a.executiveSummary}</Prose> : <span className="text-muted">Not written</span>}</Field>
            <Field name="Assumptions">{a.assumptions ? <Prose>{a.assumptions}</Prose> : <span className="text-muted">None recorded</span>}</Field>
          </dl>
        </Panel>
        {c.sections.map((sec) => (
          <Panel key={sec.key} title={`${sec.key} ${sec.title}`}>
            <table className="w-full border-collapse">
              <thead>
                <tr>{["Question", "Answer", "Score", "Answered by"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {sec.questions.map((q) => (
                  <tr key={q.key} data-submitted-question={q.key}>
                    <td className="td min-w-64">
                      <span className="font-mono text-xs">{q.key}</span> {q.prompt}
                      {!q.visible && <p className="text-xs text-muted">Not asked for these answers.</p>}
                    </td>
                    <td className="td" data-testid={`answer-${q.key}`}>
                      {answerText(q.answer, q.answerLabel)}
                      {q.note && <p className="text-xs text-muted">{q.note}</p>}
                    </td>
                    <td className="td font-mono">{q.score ?? "—"}</td>
                    <td className="td">{q.answeredBy?.name ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        ))}
        <Panel title="Evidence">
          {c.evidence.length === 0 ? (
            <EmptyState title="No documents" />
          ) : (
            <ul className="divide-y divide-line">
              {c.evidence.map((e) => (
                <li key={e.evidenceNumber} className="px-3 py-2">
                  <span className="font-mono text-xs">{e.evidenceNumber}</span> {e.title} · {evidenceRole(e.role)}
                </li>
              ))}
            </ul>
          )}
          {c.evidenceRequests.length > 0 && (
            <ul className="divide-y divide-line border-t border-line">
              {c.evidenceRequests.map((r, i) => (
                <li key={i} className="px-3 py-2">
                  <StatusBadge value={EVIDENCE_REQUEST_STATUS_LABEL[r.status]} /> {r.questionKey ?? "Whole assessment"}: {r.description}
                  {r.responseNote && <p className="text-muted">{r.responseNote}{r.evidenceNumber ? ` (${r.evidenceNumber})` : ""}</p>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Findings these answers would raise" actions="For the reviewer; findings are raised in the Findings register">
          {c.potentialFindings.length === 0 ? (
            <EmptyState title="None" />
          ) : (
            <ul className="space-y-1 p-3">
              {c.potentialFindings.map((f) => (
                <li key={`${f.question}-${f.key}`}>
                  <Badge className="border-line">{SEVERITY_LABEL[f.severity]}</Badge> <span className="font-mono text-xs">{f.question}</span> {f.title}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Review">
          {s.runs.length === 0 ? (
            <EmptyState title="No review run" />
          ) : (
            s.runs.map((run) => (
              <div key={run.id} className="space-y-1 p-3">
                <p>
                  <StatusBadge value={run.status} /> submitted by {run.submittedBy.name} on {fmtDateTime(run.submittedAt)}
                  {run.completedAt && `, ended ${fmtDateTime(run.completedAt)}`}
                </p>
                <ul className="list-disc pl-5">
                  {run.steps.map((st) => (
                    <li key={st.id}>
                      {st.stageLabel}, {st.label}: {st.decision ? `${st.decision.decision === "APPROVE" ? "approved" : "returned"} by ${st.decision.decidedBy.name} on ${fmtDateTime(st.decision.decidedAt)}: ${st.decision.rationale}` : st.status.toLowerCase()}
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </Panel>
      </div>
    </>
  );
}
