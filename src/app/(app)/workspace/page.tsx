import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { AcknowledgeButton, DelegationForm, NotificationLink, RevokeDelegationForm } from "@/components/MyWorkForms";
import { Alert, AppetiteBadge, Badge, EmptyState, PageHeader, Panel, RatingBadge, StatusBadge } from "@/components/ui";
import { RATING_CLASS, fmtDate, fmtDateTime, label } from "@/lib/format";
import { REMEDIATION_STATUS_LABEL } from "@/lib/findings";
import { MAPPING_DISCLAIMER } from "@/lib/frameworks";
import { SOA_DISCLAIMER } from "@/lib/soa";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getMyWork, type getWorkspace } from "@/server/domains/workspace/service";
import { isoDay, todayUtc } from "@/server/validation";

export const metadata: Metadata = { title: "My Work" };

const GROUP_LABEL = { IN_PROGRESS: "In progress", AWAITING_APPROVAL: "Awaiting approval", RETURNED: "Returned for rework" } as const;

export default async function WorkspacePage({ searchParams }: { searchParams: Promise<{ delegation?: string }> }) {
  const ctx = await getContext();
  const { delegation } = await searchParams;
  const work = await getMyWork(ctx);
  const ws = work.risk;
  const today = isoDay(todayUtc(work.generatedAt));
  const toDecideCount = (ws?.approvals.toDecide.total ?? 0) + work.approvals.exceptions.length + work.approvals.policies.filter((p) => !p.escalated).length + work.approvals.mappings.filter((m) => !m.escalated).length + work.approvals.soas.filter((m) => !m.escalated).length + work.approvals.templates.filter((m) => !m.escalated).length + work.approvals.assessments.filter((m) => !m.escalated).length;

  return (
    <>
      <PageHeader
        title="My Work"
        description={`What is waiting for you across the platform, read from each module under the same access rules as its own pages. Each list shows up to ${work.limit} items; the counts are complete. Read ${fmtDateTime(work.generatedAt)}.`}
      />

      <div className="space-y-3">
        {delegation === "created" && <Alert tone="success">Delegation saved.</Alert>}

        <Panel
          title="Notifications"
          actions={
            <Link className="link" href="/notifications">
              {work.notifications.unread} unread · open the inbox
            </Link>
          }
        >
          <div data-testid="my-notifications">
            {work.notifications.rows.length === 0 ? (
              <p className="px-3 py-2 text-muted">No unread notifications. Reminders appear here after the scheduled reminders job runs.</p>
            ) : (
              <ul className="divide-y divide-line">
                {work.notifications.rows.map((n) => (
                  <li key={n.id} className="px-3 py-1.5" data-notification={n.ruleKey}>
                    <NotificationLink id={n.id} href={n.href} title={n.title} unread />
                    <span className="ml-2 text-muted">{n.body}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Panel>

        <Panel title="My approvals" actions={<span className="text-muted">{toDecideCount} to decide{ws ? ` · ${ws.approvals.submitted.total} submitted by me` : ""}</span>}>
          <div className="space-y-4 py-2">
            {ws && (
              <>
                {ws.approvals.truncated && (
                  <p className="px-3 text-muted">There are more pending approvals than this page reads; the counts below cover the oldest requests only. The Approvals page lists them in full.</p>
                )}
                <section data-testid="approvals-to-decide" aria-labelledby="to-decide">
                  <h3 id="to-decide" className="px-3 pb-1 text-xs font-semibold uppercase text-muted">
                    Waiting for my decision
                  </h3>
                  {ws.approvals.toDecide.rows.length === 0 ? (
                    <p className="px-3 text-muted">Nothing is waiting for your decision. Requests you assessed, submitted or own the risk of are not offered to you.</p>
                  ) : (
                    <>
                      <ApprovalTable rows={ws.approvals.toDecide.rows} />
                      <More shown={ws.approvals.toDecide.rows.length} total={ws.approvals.toDecide.total} />
                      <p className="px-3 pt-1">
                        <Link className="link" href="/approvals">
                          Decide on the Approvals page
                        </Link>
                      </p>
                    </>
                  )}
                </section>
                <section data-testid="approvals-submitted" aria-labelledby="submitted">
                  <h3 id="submitted" className="px-3 pb-1 text-xs font-semibold uppercase text-muted">
                    Submitted by me, not yet decided
                  </h3>
                  {ws.approvals.submitted.rows.length === 0 ? (
                    <p className="px-3 text-muted">You have nothing waiting on someone else.</p>
                  ) : (
                    <>
                      <ApprovalTable rows={ws.approvals.submitted.rows} />
                      <More shown={ws.approvals.submitted.rows.length} total={ws.approvals.submitted.total} />
                    </>
                  )}
                </section>
              </>
            )}
            <section data-testid="exception-approvals" aria-labelledby="exception-approvals-h">
              <h3 id="exception-approvals-h" className="px-3 pb-1 text-xs font-semibold uppercase text-muted">
                Exception steps waiting for my decision
              </h3>
              {work.approvals.exceptions.length === 0 ? (
                <p className="px-3 text-muted">No exception step is waiting for you. Exceptions you requested, own or assessed are not offered to you.</p>
              ) : (
                <Table headers={["Exception", "Step", "Requested by", "Submitted", "Target"]}>
                  {work.approvals.exceptions.map((a) => (
                    <tr key={a.stepId} data-exception-approval={a.exceptionNumber} className="hover:bg-surface-2">
                      <td className="td min-w-64">
                        <Link className="hover:underline" href={`/exceptions/${a.exceptionNumber}`}>
                          <span className="link font-mono text-xs">{a.exceptionNumber}</span> {a.title}
                        </Link>
                      </td>
                      <td className="td">{label(a.kind)}</td>
                      <td className="td">{a.requester}</td>
                      <td className="td whitespace-nowrap">{fmtDateTime(a.submittedAt)}</td>
                      <td className="td whitespace-nowrap">
                        {a.slaDueAt ? fmtDate(a.slaDueAt) : <span className="text-muted">No target</span>}
                        {a.overdue && <Badge className={`ml-1 ${RATING_CLASS.CRITICAL}`}>Overdue</Badge>}
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </section>
            <section data-testid="policy-approvals" aria-labelledby="policy-approvals-h">
              <h3 id="policy-approvals-h" className="px-3 pb-1 text-xs font-semibold uppercase text-muted">
                Policy steps waiting for my decision or escalated to me
              </h3>
              {work.approvals.policies.length === 0 ? (
                <p className="px-3 text-muted">No policy step is waiting for you. Versions you submitted, wrote or own are not offered to you.</p>
              ) : (
                <Table headers={["Policy", "Step", "Submitted by", "Target", "Status"]}>
                  {work.approvals.policies.map((p) => (
                    <tr key={p.stepId} data-policy-approval={p.policyNumber} className="hover:bg-surface-2">
                      <td className="td min-w-64">
                        <Link className="hover:underline" href={`/policies/${p.policyNumber}?tab=versions`}>
                          <span className="link font-mono text-xs">{p.policyNumber}</span> {p.title} <span className="text-muted">v{p.versionNumber}</span>
                        </Link>
                      </td>
                      <td className="td">
                        {p.step} <span className="text-muted">({p.stage})</span>
                      </td>
                      <td className="td">{p.submittedBy}</td>
                      <td className="td whitespace-nowrap">
                        {p.slaDueAt ? fmtDate(p.slaDueAt) : <span className="text-muted">No target</span>}
                        {p.overdue && <Badge className={`ml-1 ${RATING_CLASS.CRITICAL}`}>Overdue</Badge>}
                      </td>
                      <td className="td">
                        {p.escalated ? (
                          <span className="text-muted">Escalated to you for follow-up{p.blocker ? `: ${p.blocker}` : ""}</span>
                        ) : p.onBehalfOfName ? (
                          <span>For your decision, on behalf of {p.onBehalfOfName}</span>
                        ) : (
                          <span>For your decision</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </section>
            {work.approvals.mappings.length > 0 && (
              <section data-testid="mapping-approvals" aria-labelledby="mapping-approvals-h">
                <h3 id="mapping-approvals-h" className="px-3 pb-1 text-xs font-semibold uppercase text-muted">
                  Control mapping steps waiting for my decision or escalated to me
                </h3>
                <p className="px-3 pb-1 text-muted">{MAPPING_DISCLAIMER}</p>
                <Table headers={["Mapping", "Step", "Submitted by", "Target", "Status"]}>
                  {work.approvals.mappings.map((m) => (
                    <tr key={m.stepId} data-mapping-approval={m.mappingId} className="hover:bg-surface-2">
                      <td className="td min-w-64">
                        <Link className="link" href={`/frameworks/mapping/${m.mappingId}`}>{m.title}</Link> <span className="text-muted">{m.controlName}</span>
                      </td>
                      <td className="td">
                        {m.step} <span className="text-muted">({m.stage})</span>
                      </td>
                      <td className="td">{m.submittedBy}</td>
                      <td className="td whitespace-nowrap">
                        {m.slaDueAt ? fmtDate(m.slaDueAt) : <span className="text-muted">No target</span>}
                        {m.overdue && <Badge className={`ml-1 ${RATING_CLASS.CRITICAL}`}>Overdue</Badge>}
                      </td>
                      <td className="td">
                        {m.escalated ? <span className="text-muted">Escalated to you for follow-up{m.blocker ? `: ${m.blocker}` : ""}</span> : <span>For your decision</span>}
                      </td>
                    </tr>
                  ))}
                </Table>
              </section>
            )}
            {work.approvals.soas.length > 0 && (
              <section data-testid="soa-approvals" aria-labelledby="soa-approvals-h">
                <h3 id="soa-approvals-h" className="px-3 pb-1 text-xs font-semibold uppercase text-muted">
                  Statement of Applicability steps waiting for my decision or escalated to me
                </h3>
                <p className="px-3 pb-1 text-muted">{SOA_DISCLAIMER}</p>
                <Table headers={["Statement", "Step", "Submitted by", "Target", "Status"]}>
                  {work.approvals.soas.map((m) => (
                    <tr key={m.stepId} data-soa-approval={m.soaId} className="hover:bg-surface-2">
                      <td className="td min-w-64">
                        <Link className="link" href={`/soa/${m.soaId}?tab=approval`}>{m.title}</Link> <span className="text-muted">{m.framework}</span>
                      </td>
                      <td className="td">
                        {m.step} <span className="text-muted">({m.stage})</span>
                      </td>
                      <td className="td">{m.submittedBy}</td>
                      <td className="td whitespace-nowrap">
                        {m.slaDueAt ? fmtDate(m.slaDueAt) : <span className="text-muted">No target</span>}
                        {m.overdue && <Badge className={`ml-1 ${RATING_CLASS.CRITICAL}`}>Overdue</Badge>}
                      </td>
                      <td className="td">
                        {m.escalated ? <span className="text-muted">Escalated to you for follow-up{m.blocker ? `: ${m.blocker}` : ""}</span> : <span>For your decision</span>}
                      </td>
                    </tr>
                  ))}
                </Table>
              </section>
            )}
            {work.approvals.templates.length > 0 && (
              <section data-testid="template-approvals" aria-labelledby="template-approvals-h">
                <h3 id="template-approvals-h" className="px-3 pb-1 text-xs font-semibold uppercase text-muted">
                  Assessment template steps waiting for my decision or escalated to me
                </h3>
                <Table headers={["Template version", "Step", "Submitted by", "Target", "Status"]}>
                  {work.approvals.templates.map((m) => (
                    <tr key={m.stepId} data-template-approval={m.versionId} className="hover:bg-surface-2">
                      <td className="td min-w-64">
                        <Link className="link" href={`/assessments/templates/${m.templateNumber}?tab=approval`}>{m.title}</Link> <span className="text-muted">{m.templateNumber}</span>
                      </td>
                      <td className="td">
                        {m.step} <span className="text-muted">({m.stage})</span>
                      </td>
                      <td className="td">{m.submittedBy}</td>
                      <td className="td whitespace-nowrap">
                        {m.slaDueAt ? fmtDate(m.slaDueAt) : <span className="text-muted">No target</span>}
                        {m.overdue && <Badge className={`ml-1 ${RATING_CLASS.CRITICAL}`}>Overdue</Badge>}
                      </td>
                      <td className="td">
                        {m.escalated ? <span className="text-muted">Escalated to you for follow-up{m.blocker ? `: ${m.blocker}` : ""}</span> : <span>For your decision</span>}
                      </td>
                    </tr>
                  ))}
                </Table>
              </section>
            )}
            {work.approvals.assessments.length > 0 && (
              <section data-testid="assessment-step-approvals" aria-labelledby="assessment-approvals-h">
                <h3 id="assessment-approvals-h" className="px-3 pb-1 text-xs font-semibold uppercase text-muted">
                  Assessment review steps waiting for my decision or escalated to me
                </h3>
                <Table headers={["Assessment", "Step", "Submitted by", "Target", "Status"]}>
                  {work.approvals.assessments.map((m) => (
                    <tr key={m.stepId} data-assessment-approval={m.assessmentNumber} className="hover:bg-surface-2">
                      <td className="td min-w-64">
                        <Link className="link font-mono text-xs" href={`/assessments/${m.assessmentNumber}?tab=review`}>{m.assessmentNumber}</Link> {m.title}
                      </td>
                      <td className="td">
                        {m.step} <span className="text-muted">({m.stage})</span>
                      </td>
                      <td className="td">{m.submittedBy}</td>
                      <td className="td whitespace-nowrap">
                        {m.slaDueAt ? fmtDate(m.slaDueAt) : <span className="text-muted">No target</span>}
                        {m.overdue && <Badge className={`ml-1 ${RATING_CLASS.CRITICAL}`}>Overdue</Badge>}
                      </td>
                      <td className="td">
                        {m.escalated ? <span className="text-muted">Escalated to you for follow-up{m.blocker ? `: ${m.blocker}` : ""}</span> : <span>For your decision</span>}
                      </td>
                    </tr>
                  ))}
                </Table>
              </section>
            )}
          </div>
        </Panel>

        {work.assessments && (
          <Panel
            title="Assessments to answer or review"
            actions={
              <span className="text-muted">
                {work.assessments.toAnswer.length} to answer · {work.assessments.requests.length} evidence requests · {work.assessments.reviewing.length} to review
              </span>
            }
          >
            <div className="space-y-4 py-2" data-testid="my-assessments">
              {work.assessments.toAnswer.length === 0 && work.assessments.requests.length === 0 && work.assessments.reviewing.length === 0 && (
                <p className="px-3 text-muted">No assessment is waiting for you.</p>
              )}
              {work.assessments.toAnswer.length > 0 && (
                <Table headers={["Assessment", "Questions I answer, unanswered", "Due", ""]}>
                  {work.assessments.toAnswer.map((a) => (
                    <tr key={a.assessmentNumber} data-my-assessment={a.assessmentNumber} className="hover:bg-surface-2">
                      <td className="td min-w-64">
                        <Link className="link font-mono text-xs" href={`/assessments/${a.assessmentNumber}?tab=questionnaire`}>{a.assessmentNumber}</Link> {a.title}
                        {a.lead && <span className="ml-1 text-muted">(lead assessor)</span>}
                      </td>
                      <td className="td tabular-nums">{a.unanswered}</td>
                      <td className="td whitespace-nowrap">
                        {a.dueDate ? fmtDate(a.dueDate) : <span className="text-muted">No date</span>}
                        {a.overdue && <Badge className={`ml-1 ${RATING_CLASS.CRITICAL}`}>Overdue</Badge>}
                      </td>
                      <td className="td">{a.canSubmit ? "Submit when complete" : <span className="text-muted">Answer</span>}</td>
                    </tr>
                  ))}
                </Table>
              )}
              {work.assessments.requests.length > 0 && (
                <Table headers={["Evidence requested", "Assessment", "Question", "Due"]}>
                  {work.assessments.requests.map((r) => (
                    <tr key={r.id} className="hover:bg-surface-2">
                      <td className="td min-w-64">{r.description}</td>
                      <td className="td">
                        <Link className="link font-mono text-xs" href={`/assessments/${r.assessmentNumber}?tab=evidence`}>{r.assessmentNumber}</Link>
                      </td>
                      <td className="td font-mono text-xs">{r.questionKey ?? "Whole assessment"}</td>
                      <td className="td whitespace-nowrap">{r.dueOn ? fmtDate(r.dueOn) : <span className="text-muted">No date</span>}</td>
                    </tr>
                  ))}
                </Table>
              )}
              {work.assessments.reviewing.length > 0 && (
                <Table headers={["In review, I am a named reviewer", "Status", "Submitted"]}>
                  {work.assessments.reviewing.map((r) => (
                    <tr key={r.id} className="hover:bg-surface-2">
                      <td className="td min-w-64">
                        <Link className="link font-mono text-xs" href={`/assessments/${r.assessmentNumber}?tab=review`}>{r.assessmentNumber}</Link> {r.title}
                      </td>
                      <td className="td">{label(r.status)}</td>
                      <td className="td">{r.submittedAt ? fmtDate(r.submittedAt) : "—"}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </div>
          </Panel>
        )}

        <Panel title="Policy acknowledgements" actions={<span className="text-muted">{work.acknowledgements.length} requested</span>}>
          <div id="acknowledgements" data-testid="my-acknowledgements">
            {work.acknowledgements.length === 0 ? (
              <p className="px-3 py-2 text-muted">Nobody has asked you to acknowledge a policy.</p>
            ) : (
              <Table headers={["Policy", "Due", "Message", ""]}>
                {work.acknowledgements.map((a) => (
                  <tr key={a.acknowledgementId} data-acknowledgement={a.policyNumber} className="hover:bg-surface-2">
                    <td className="td min-w-64">
                      <Link className="hover:underline" href={`/policies/${a.policyNumber}`}>
                        <span className="link font-mono text-xs">{a.policyNumber}</span> {a.title} <span className="text-muted">v{a.versionNumber}</span>
                      </Link>
                    </td>
                    <td className="td whitespace-nowrap">
                      {fmtDate(a.dueOn)}
                      {a.overdue && <Badge className={`ml-1 ${RATING_CLASS.CRITICAL}`}>Overdue</Badge>}
                    </td>
                    <td className="td">{a.message ?? <span className="text-muted">—</span>}</td>
                    <td className="td">
                      <AcknowledgeButton acknowledgementId={a.acknowledgementId} reference={`${a.policyNumber} v${a.versionNumber}`} />
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </Panel>

        {work.remediation && (
          <Panel
            title="My remediation actions"
            actions={
              <span className="text-muted">
                {work.remediation.owned.total} unfinished · {work.remediation.owned.overdue} overdue · {work.remediation.awaitingValidation.total} for me to validate
              </span>
            }
          >
            <div className="space-y-4 py-2" data-testid="my-remediation">
              <section aria-labelledby="remediation-owned-h">
                <h3 id="remediation-owned-h" className="px-3 pb-1 text-xs font-semibold uppercase text-muted">
                  Actions I own
                </h3>
                {work.remediation.owned.rows.length === 0 ? (
                  <p className="px-3 text-muted">You own no unfinished remediation action.</p>
                ) : (
                  <>
                    <RemediationRows rows={work.remediation.owned.rows} today={today} />
                    <More shown={work.remediation.owned.rows.length} total={work.remediation.owned.total} />
                  </>
                )}
              </section>
              {work.remediation.awaitingValidation.total > 0 && (
                <section aria-labelledby="remediation-validate-h" data-testid="remediation-to-validate">
                  <h3 id="remediation-validate-h" className="px-3 pb-1 text-xs font-semibold uppercase text-muted">
                    Completion reported, waiting for validation
                  </h3>
                  <RemediationRows rows={work.remediation.awaitingValidation.rows} today={today} />
                  <More shown={work.remediation.awaitingValidation.rows.length} total={work.remediation.awaitingValidation.total} />
                </section>
              )}
            </div>
          </Panel>
        )}

        {work.findings && (
          <Panel title="My findings" actions={<span className="text-muted">{work.findings.total} not closed · {work.findings.overdue} past target date</span>}>
            <div data-testid="my-findings">
              {work.findings.rows.length === 0 ? (
                <p className="px-3 py-2 text-muted">You own no open finding.</p>
              ) : (
                <>
                  <Table headers={["Finding", "Severity", "Status", "Target date", "Actions"]}>
                    {work.findings.rows.map((f) => (
                      <tr key={f.id} data-finding={f.findingNumber} className="hover:bg-surface-2">
                        <td className="td min-w-64">
                          <Link className="hover:underline" href={`/findings/${f.findingNumber}`}>
                            <span className="link font-mono text-xs">{f.findingNumber}</span> {f.title}
                          </Link>
                        </td>
                        <td className="td">
                          <Badge className={RATING_CLASS[f.severity]}>{label(f.severity)}</Badge>
                        </td>
                        <td className="td">
                          <StatusBadge value={f.status} />
                        </td>
                        <td className="td whitespace-nowrap">
                          {f.targetDate ? fmtDate(f.targetDate) : <span className="text-muted">Not set</span>}
                          {f.targetDate && isoDay(f.targetDate) < today && <Badge className={`ml-1 ${RATING_CLASS.CRITICAL}`}>Overdue</Badge>}
                        </td>
                        <td className="td tabular-nums">{f._count.remediation}</td>
                      </tr>
                    ))}
                  </Table>
                  <More shown={work.findings.rows.length} total={work.findings.total} />
                </>
              )}
            </div>
          </Panel>
        )}

        {work.findingsToTriage && (
          <Panel title="Findings to triage" actions={<span className="text-muted">{work.findingsToTriage.total} proposed by assessment rules</span>}>
            <div data-testid="findings-to-triage">
              {work.findingsToTriage.rows.length === 0 ? (
                <p className="px-3 py-2 text-muted">No proposed finding is waiting for you.</p>
              ) : (
                <>
                  <Table headers={["Proposed finding", "Severity", "Assessment", "Proposed on"]}>
                    {work.findingsToTriage.rows.map((f) => (
                      <tr key={f.id} data-finding={f.findingNumber} className="hover:bg-surface-2">
                        <td className="td min-w-64">
                          <Link className="hover:underline" href={`/findings/${f.findingNumber}`}>
                            <span className="link font-mono text-xs">{f.findingNumber}</span> {f.title}
                          </Link>
                        </td>
                        <td className="td">
                          <Badge className={RATING_CLASS[f.severity]}>{label(f.severity)}</Badge>
                        </td>
                        <td className="td font-mono text-xs">{f.assessment?.assessmentNumber}</td>
                        <td className="td whitespace-nowrap">{fmtDate(f.identifiedOn)}</td>
                      </tr>
                    ))}
                  </Table>
                  <More shown={work.findingsToTriage.rows.length} total={work.findingsToTriage.total} />
                </>
              )}
            </div>
          </Panel>
        )}

        {work.controlTests && (
          <Panel title="My control tests" actions={<span className="text-muted">{work.controlTests.drafts} drafts · {work.controlTests.awaitingReview} for me to review</span>}>
            <div data-testid="my-control-tests">
              {work.controlTests.rows.length === 0 ? (
                <p className="px-3 py-2 text-muted">You have no control test to finish or review.</p>
              ) : (
                <>
                  <Table headers={["Test", "Control", "Status", "Period", "Tester"]}>
                    {work.controlTests.rows.map((t) => (
                      <tr key={t.id} data-test={t.testNumber} className="hover:bg-surface-2">
                        <td className="td whitespace-nowrap">
                          <Link className="link font-mono text-xs" href={`/controls/tests/${t.testNumber}`}>
                            {t.testNumber}
                          </Link>
                        </td>
                        <td className="td min-w-56">
                          <span className="font-mono text-xs">{t.control.controlCode}</span> {t.control.name}
                        </td>
                        <td className="td">
                          <StatusBadge value={t.status} />
                        </td>
                        <td className="td whitespace-nowrap">
                          {fmtDate(t.periodStart)} to {fmtDate(t.periodEnd)}
                        </td>
                        <td className="td whitespace-nowrap">{t.tester.name}</td>
                      </tr>
                    ))}
                  </Table>
                  <More shown={work.controlTests.rows.length} total={work.controlTests.drafts + work.controlTests.awaitingReview} />
                </>
              )}
            </div>
          </Panel>
        )}

        {ws && (
          <>
            <Panel
              title="My risks"
              actions={
                <span className="text-muted">
                  {ws.risks.total} open · <span data-testid="risks-unassessed">{ws.risks.unassessed} unassessed</span> · {ws.risks.outsideAppetite} outside appetite
                </span>
              }
            >
              <div data-testid="my-risks">
                {ws.risks.rows.length === 0 ? (
                  <EmptyState title="You are not named on any open risk">Risks where you are the accountable owner, executive sponsor or risk manager appear here.</EmptyState>
                ) : (
                  <>
                    <Table headers={["Risk", "Your role", "Residual", "Appetite", "Lifecycle", "Next review"]}>
                      {ws.risks.rows.map((r) => (
                        <tr key={r.riskNumber} data-risk={r.riskNumber} className="hover:bg-surface-2">
                          <td className="td min-w-64">
                            <RiskLink riskNumber={r.riskNumber} title={r.title} />
                          </td>
                          <td className="td">{r.yourRoles.join(", ")}</td>
                          <td className="td">
                            <RatingBadge rating={r.residualRating} score={r.residualScore} />
                          </td>
                          <td className="td">
                            <AppetiteBadge status={r.appetiteStatus} />
                          </td>
                          <td className="td">
                            <StatusBadge value={r.lifecycleStatus} />
                          </td>
                          <td className="td whitespace-nowrap">
                            {fmtDate(r.nextReviewDate)}
                            {r.reviewOverdue && <Badge className={`ml-1 ${RATING_CLASS.CRITICAL}`}>Overdue</Badge>}
                          </td>
                        </tr>
                      ))}
                    </Table>
                    <More shown={ws.risks.rows.length} total={ws.risks.total} />
                  </>
                )}
              </div>
            </Panel>

            <Panel title="My assessments" actions={<span className="text-muted">{ws.assessments.total} not yet approved</span>}>
              <div data-testid="my-assessments">
                {ws.assessments.rows.length === 0 ? (
                  <EmptyState title="You have no assessments in progress">Assessments you start appear here until they are approved.</EmptyState>
                ) : (
                  <>
                    <Table headers={["Risk", "Version", "State", "Last changed", "Next step"]}>
                      {ws.assessments.rows.map((a) => (
                        <tr key={a.id} data-assessment={a.riskNumber} className="hover:bg-surface-2">
                          <td className="td min-w-64">
                            <RiskLink riskNumber={a.riskNumber} title={a.title} tab="assessment" />
                          </td>
                          <td className="td">v{a.version}</td>
                          <td className="td">
                            <Badge className={a.group === "RETURNED" ? RATING_CLASS.HIGH : "border-line bg-surface-2 text-fg"}>{GROUP_LABEL[a.group]}</Badge>
                            {a.group === "IN_PROGRESS" && <span className="ml-2 text-muted">step {a.wizardStep} of 13</span>}
                          </td>
                          <td className="td whitespace-nowrap">{fmtDateTime(a.updatedAt)}</td>
                          <td className="td">
                            {a.group === "IN_PROGRESS" ? (
                              <Link className="link" href={`/risks/${a.riskNumber}/assess`}>
                                Continue
                              </Link>
                            ) : (
                              <Link className="link" href={`/risks/${a.riskNumber}?tab=${a.group === "RETURNED" ? "approvals" : "assessment"}`}>
                                {a.group === "RETURNED" ? "See the decision" : "Open"}
                              </Link>
                            )}
                          </td>
                        </tr>
                      ))}
                    </Table>
                    <More shown={ws.assessments.rows.length} total={ws.assessments.total} />
                  </>
                )}
              </div>
            </Panel>
            <Panel
              title="My treatments"
              actions={
                <span className="text-muted">
                  {ws.treatments.owned.total} open · {ws.treatments.owned.overdue} overdue · {ws.treatments.awaitingValidation.total} to validate
                </span>
              }
            >
              <div className="space-y-4 py-2">
                <section data-testid="my-treatments" aria-labelledby="owned-treatments">
                  <h3 id="owned-treatments" className="px-3 pb-1 text-xs font-semibold uppercase text-muted">
                    Treatments I own
                  </h3>
                  {ws.treatments.owned.rows.length === 0 ? (
                    <p className="px-3 text-muted">You own no unfinished treatments on risks you can see.</p>
                  ) : (
                    <>
                      <Table headers={["Treatment", "Risk", "Status", "Due"]}>
                        {ws.treatments.owned.rows.map((t) => (
                          <tr key={t.id} data-treatment={t.treatmentNumber} className="hover:bg-surface-2">
                            <td className="td min-w-64">
                              <span className="font-mono text-xs">{t.treatmentNumber}</span> {t.action}
                            </td>
                            <td className="td">
                              <RiskLink riskNumber={t.riskNumber} title={t.riskTitle} tab="treatment" />
                            </td>
                            <td className="td">
                              <StatusBadge value={t.status} />
                            </td>
                            <td className="td whitespace-nowrap">
                              {fmtDate(t.currentDueDate)}
                              {t.currentDueDate.getTime() !== t.originalDueDate.getTime() && <span className="ml-1 text-muted">(was {fmtDate(t.originalDueDate)})</span>}
                              {t.due === "OVERDUE" && <Badge className={`ml-1 ${RATING_CLASS.CRITICAL}`}>Overdue</Badge>}
                              {t.due === "DUE_SOON" && <Badge className={`ml-1 ${RATING_CLASS.MODERATE}`}>Due soon</Badge>}
                              {t.due === null && <span className="ml-1 text-muted">awaiting validation</span>}
                            </td>
                          </tr>
                        ))}
                      </Table>
                      <More shown={ws.treatments.owned.rows.length} total={ws.treatments.owned.total} />
                    </>
                  )}
                </section>
                <section data-testid="treatments-to-validate" aria-labelledby="validate-treatments">
                  <h3 id="validate-treatments" className="px-3 pb-1 text-xs font-semibold uppercase text-muted">
                    Completed work waiting for my validation
                  </h3>
                  {ws.treatments.awaitingValidation.rows.length === 0 ? (
                    <p className="px-3 text-muted">Nothing is waiting for you to validate. Work you own or reported complete is not offered to you.</p>
                  ) : (
                    <>
                      <Table headers={["Treatment", "Risk", "Owner", "Reported complete"]}>
                        {ws.treatments.awaitingValidation.rows.map((t) => (
                          <tr key={t.id} data-treatment={t.treatmentNumber} className="hover:bg-surface-2">
                            <td className="td min-w-64">
                              <span className="font-mono text-xs">{t.treatmentNumber}</span> {t.action}
                            </td>
                            <td className="td">
                              <RiskLink riskNumber={t.riskNumber} title={t.riskTitle} tab="treatment" />
                            </td>
                            <td className="td">{t.ownerName}</td>
                            <td className="td whitespace-nowrap">{fmtDateTime(t.completedAt)}</td>
                          </tr>
                        ))}
                      </Table>
                      <More shown={ws.treatments.awaitingValidation.rows.length} total={ws.treatments.awaitingValidation.total} />
                    </>
                  )}
                </section>
              </div>
            </Panel>
          </>
        )}

        {work.exceptions && (
          <Panel title="My exception deadlines" actions={<span className="text-muted">{work.exceptions.expiring.length} expiring · {work.exceptions.expired.length} expired · {work.exceptions.reviewDue.length} reviews due</span>}>
            <div className="space-y-4 py-2" data-testid="my-exception-deadlines">
              <DeadlineList
                title={`Expiring within ${work.exceptions.windowDays ?? 30} days`}
                empty="None of your exceptions expire soon."
                rows={work.exceptions.expiring.map((x) => ({ key: x.id, href: `/exceptions/${x.exceptionNumber}`, id: x.exceptionNumber, title: x.title, date: x.currentExpirationDate, note: null }))}
              />
              <DeadlineList
                title="Expired in the last 30 days"
                empty="None of your exceptions expired recently."
                rows={work.exceptions.expired.map((x) => ({ key: x.id, href: `/exceptions/${x.exceptionNumber}`, id: x.exceptionNumber, title: x.title, date: x.currentExpirationDate, note: "Expired" }))}
              />
              <DeadlineList
                title="Periodic reviews due within 14 days or overdue"
                empty="No review of your exceptions is due."
                rows={work.exceptions.reviewDue.map((x) => ({ key: x.id, href: `/exceptions/${x.exceptionNumber}`, id: x.exceptionNumber, title: x.title, date: x.nextReviewDate, note: x.nextReviewDate && isoDay(x.nextReviewDate) < today ? "Overdue" : null }))}
              />
            </div>
          </Panel>
        )}

        {work.evidence && (
          <Panel title="Evidence expiring" actions={<span className="text-muted">{work.evidence.length} documents</span>}>
            <div className="py-2" data-testid="my-evidence-deadlines">
              <DeadlineList
                title="Documents you own, or uploaded without an owner, expiring within 30 days or expired in the last 30"
                empty="None of your evidence is expiring."
                rows={work.evidence.map((e) => ({ key: e.id, href: `/evidence/${e.evidenceNumber}`, id: e.evidenceNumber, title: e.title, date: e.expiresOn, note: e.expiry === "EXPIRED" ? "Expired" : null }))}
              />
            </div>
          </Panel>
        )}

        {work.policyReviews && (
          <Panel title="Policy reviews due" actions={<span className="text-muted">{work.policyReviews.length} documents</span>}>
            <div className="py-2" data-testid="my-policy-reviews">
              <DeadlineList
                title="Documents you own due for review within 30 days or overdue"
                empty="None of your policy documents is due for review."
                rows={work.policyReviews.map((p) => ({ key: p.versionId, href: `/policies/${p.policyNumber}`, id: `${p.policyNumber} v${p.versionNumber}`, title: p.title, date: p.reviewDate, note: p.overdue ? "Overdue" : null }))}
              />
            </div>
          </Panel>
        )}

        {(work.delegations.canDelegate || work.delegations.received.length > 0) && (
          <Panel title="Approval delegations">
            <div id="delegations" className="space-y-4 py-2" data-testid="my-delegations">
              <p className="px-3 text-muted">
                While you are away, another policy approver can decide policy approval steps that need your role, on your behalf. Both of you are recorded on each decision, and neither of you may decide a
                version you submitted, wrote or own. Risk assessments and exceptions are not delegated.
              </p>
              <DelegationTable title="Delegated by me" rows={work.delegations.given} other="delegate" />
              <DelegationTable title="Delegated to me" rows={work.delegations.received} other="delegator" />
              {work.delegations.canDelegate && can(ctx, "policy.approve") && (
                <section aria-labelledby="new-delegation">
                  <h3 id="new-delegation" className="px-3 pb-1 text-xs font-semibold uppercase text-muted">
                    Delegate my policy approvals
                  </h3>
                  {work.delegations.candidates.length === 0 ? (
                    <p className="px-3 text-muted">Nobody else in your organization can approve policies, so there is no one to delegate to.</p>
                  ) : (
                    <DelegationForm candidates={work.delegations.candidates} today={today} />
                  )}
                </section>
              )}
            </div>
          </Panel>
        )}
      </div>
    </>
  );
}

type DelegationRow = Awaited<ReturnType<typeof getMyWork>>["delegations"]["given"][number];

function DelegationTable({ title, rows, other }: { title: string; rows: DelegationRow[]; other: "delegate" | "delegator" }) {
  return (
    <section aria-label={title}>
      <h3 className="px-3 pb-1 text-xs font-semibold uppercase text-muted">{title}</h3>
      {rows.length === 0 ? (
        <p className="px-3 text-muted">None.</p>
      ) : (
        <Table headers={[other === "delegate" ? "To" : "From", "Days", "State", "Decisions taken", "Reason", ""]}>
          {rows.map((d) => (
            <tr key={d.id} data-delegation={d[other].name} className="hover:bg-surface-2">
              <td className="td">{d[other].name}</td>
              <td className="td whitespace-nowrap">
                {d.firstDay} to {d.lastDay}
              </td>
              <td className="td">
                <StatusBadge value={d.state} />
              </td>
              <td className="td">{d.decisions}</td>
              <td className="td">{d.state === "REVOKED" ? `${d.reason} Revoked: ${d.revocationReason ?? ""}` : d.reason}</td>
              <td className="td">{(d.state === "IN_FORCE" || d.state === "UPCOMING") && <RevokeDelegationForm id={d.id} who={d[other].name} />}</td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}

function DeadlineList({ title, empty, rows }: { title: string; empty: string; rows: { key: string; href: string; id: string; title: string; date: Date | null; note: string | null }[] }) {
  return (
    <section aria-label={title}>
      <h3 className="px-3 pb-1 text-xs font-semibold uppercase text-muted">{title}</h3>
      {rows.length === 0 ? (
        <p className="px-3 text-muted">{empty}</p>
      ) : (
        <Table headers={["Record", "Date"]}>
          {rows.map((r) => (
            <tr key={r.key} className="hover:bg-surface-2">
              <td className="td min-w-64">
                <Link className="hover:underline" href={r.href}>
                  <span className="link font-mono text-xs">{r.id}</span> {r.title}
                </Link>
              </td>
              <td className="td whitespace-nowrap">
                {fmtDate(r.date)}
                {r.note && <Badge className={`ml-1 ${RATING_CLASS.CRITICAL}`}>{r.note}</Badge>}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}

function RiskLink({ riskNumber, title, tab }: { riskNumber: string; title: string; tab?: string }) {
  return (
    <Link className="hover:underline" href={`/risks/${riskNumber}${tab ? `?tab=${tab}` : ""}`}>
      <span className="link font-mono text-xs">{riskNumber}</span> {title}
    </Link>
  );
}

function Table({ headers, children }: { headers: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h} scope="col" className="th">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function More({ shown, total }: { shown: number; total: number }) {
  if (shown >= total) return null;
  return <p className="px-3 py-1.5 text-muted">Showing {shown} of {total}.</p>;
}

type ApprovalRows = Awaited<ReturnType<typeof getWorkspace>>["approvals"]["toDecide"]["rows"];

function ApprovalTable({ rows }: { rows: ApprovalRows }) {
  return (
    <Table headers={["Risk", "Assessment", "Residual", "Appetite", "Submitted by", "Submitted"]}>
      {rows.map((a) => (
        <tr key={a.id} data-approval={a.riskNumber} className="hover:bg-surface-2">
          <td className="td min-w-64">
            <RiskLink riskNumber={a.riskNumber} title={a.title} tab="approvals" />
          </td>
          <td className="td">v{a.version}</td>
          <td className="td">
            <RatingBadge rating={a.residualRating} score={a.residualScore} />
          </td>
          <td className="td">
            <AppetiteBadge status={a.appetiteStatus} />
          </td>
          <td className="td">{a.requestedByName}</td>
          <td className="td whitespace-nowrap">{fmtDateTime(a.requestedAt)}</td>
        </tr>
      ))}
    </Table>
  );
}

type RemediationRow = NonNullable<Awaited<ReturnType<typeof getMyWork>>["remediation"]>["owned"]["rows"][number];

function RemediationRows({ rows, today }: { rows: RemediationRow[]; today: string }) {
  return (
    <Table headers={["Action", "Owner", "Status", "Due"]}>
      {rows.map((a) => (
        <tr key={a.id} data-remediation={a.actionNumber} className="hover:bg-surface-2">
          <td className="td min-w-64">
            <Link className="hover:underline" href={`/remediation/${a.actionNumber}`}>
              <span className="link font-mono text-xs">{a.actionNumber}</span> {a.title}
            </Link>
          </td>
          <td className="td">{a.owner.name}</td>
          <td className="td">{REMEDIATION_STATUS_LABEL[a.status] ?? label(a.status)}</td>
          <td className="td whitespace-nowrap">
            {fmtDate(a.currentDueDate)}
            {(a.status === "PLANNED" || a.status === "IN_PROGRESS") && isoDay(a.currentDueDate) < today && <Badge className={`ml-1 ${RATING_CLASS.CRITICAL}`}>Overdue</Badge>}
          </td>
        </tr>
      ))}
    </Table>
  );
}
