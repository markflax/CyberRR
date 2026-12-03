import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { DeadlineDueForm, DeadlineForm, MapControlForm, ObligationForm, RetireDeadlineForm } from "@/components/FrameworkForms";
import { Alert, Badge, EmptyState, Field, Panel, Prose, StatusBadge } from "@/components/ui";
import { fmtDate, label } from "@/lib/format";
import { COVERAGE_CLASS, COVERAGE_LABEL, DEADLINE_KIND_LABEL, LICENCE_LABEL, MAPPING_DISCLAIMER, periodText, VERSION_STATUS_LABEL } from "@/lib/frameworks";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getRequirementDetail } from "@/server/domains/framework/service";

type Props = { params: Promise<{ key: string; requirementId: string }> };

export const metadata: Metadata = { title: "Requirement" };

const STATE_TEXT: Record<string, string> = {
  OVERDUE: "Overdue",
  DUE_SOON: "Due within 30 days",
  SCHEDULED: "Scheduled",
  NOT_SCHEDULED: "No due date set",
  ON_EVENT: "Runs from its event",
  RETENTION: "Retention period",
};

export default async function RequirementPage({ params }: Props) {
  const { key, requirementId } = await params;
  const ctx = await getContext();
  let detail: Awaited<ReturnType<typeof getRequirementDetail>>;
  try {
    detail = await getRequirementDetail(ctx, requirementId);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { requirement: r, obligation } = detail;
  const version = r.frameworkVersion;
  const framework = version.framework;
  if (framework.key !== key) notFound();
  const base = `/frameworks/${framework.key}`;
  const reqHref = (id: string) => `${base}/requirements/${id}`;
  return (
    <>
      <Breadcrumbs items={[{ label: "Framework Library", href: "/frameworks" }, { label: framework.name, href: `${base}?version=${encodeURIComponent(version.label)}` }, { label: r.identifier }]} />
      <div className="mb-3">
        <p className="font-mono text-xs text-muted">{framework.name} {version.label}</p>
        <h1 className="text-lg font-semibold" data-testid="requirement-title">
          <span className="font-mono">{r.identifier}</span> {r.title}
        </h1>
      </div>
      <div className="space-y-3">
        {version.status !== "ACTIVE" && (
          <Alert tone="warning">
            This requirement belongs to version {version.label}, which is {VERSION_STATUS_LABEL[version.status]?.toLowerCase()}. Its mappings stay readable; new mappings are made to the active version.
          </Alert>
        )}
        <Panel title="Requirement">
          <dl>
            <Field name="Identifier"><span className="font-mono">{r.identifier}</span></Field>
            <Field name="Title">{r.title ?? (version.contentScope === "IDENTIFIERS_ONLY" ? <span className="text-muted">Not held: identifiers only under this licence</span> : null)}</Field>
            <Field name="Text">
              {r.description ? <Prose>{r.description}</Prose> : <span className="text-muted">{version.contentScope === "FULL_TEXT" ? "No text in the source" : "Not held under this licence"}</span>}
            </Field>
            <Field name="Category">{r.category}</Field>
            <Field name="Parent">{r.parent && <Link className="link" href={reqHref(r.parent.id)}>{r.parent.identifier} {r.parent.title}</Link>}</Field>
            <Field name="Source reference">{r.sourceReference}</Field>
            <Field name="Licence">{LICENCE_LABEL[version.licenceType]}{version.attribution ? `. ${version.attribution}` : ""}</Field>
          </dl>
          {r.children.length > 0 && (
            <div className="border-t border-line px-3 py-2">
              <p className="label">Contains</p>
              <ul className="space-y-0.5">
                {r.children.map((c) => (
                  <li key={c.id}><Link className="link font-mono text-xs" href={reqHref(c.id)}>{c.identifier}</Link> {c.title}</li>
                ))}
              </ul>
            </div>
          )}
        </Panel>

        {(r.successors.length > 0 || r.predecessors.length > 0) && (
          <Panel title="Succession between versions" actions="Recorded at import. Mappings are never carried forward automatically.">
            <table className="w-full border-collapse" data-testid="succession">
              <thead>
                <tr>{["Direction", "Version", "Requirement", "Relation"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {r.predecessors.map((p) => (
                  <tr key={p.id}>
                    <td className="td">Earlier</td>
                    <td className="td">{p.fromRequirement.frameworkVersion.label}</td>
                    <td className="td"><Link className="link font-mono text-xs" href={reqHref(p.fromRequirement.id)}>{p.fromRequirement.identifier}</Link> {p.fromRequirement.title}</td>
                    <td className="td">{label(p.relation)}</td>
                  </tr>
                ))}
                {r.successors.map((s) => (
                  <tr key={s.id}>
                    <td className="td">Later</td>
                    <td className="td">{s.toRequirement?.frameworkVersion.label ?? "—"}</td>
                    <td className="td">
                      {s.toRequirement ? <><Link className="link font-mono text-xs" href={reqHref(s.toRequirement.id)}>{s.toRequirement.identifier}</Link> {s.toRequirement.title}</> : <span className="text-muted">Withdrawn</span>}
                    </td>
                    <td className="td">{label(s.relation)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        )}

        <Panel title="Controls mapped to it">
          <p className="px-3 pt-2 text-muted" data-testid="mapping-disclaimer">{MAPPING_DISCLAIMER}</p>
          {r.mappings.length === 0 ? (
            <EmptyState title="Not mapped">No control is mapped to this requirement. Unmapped is not the same as not covered.</EmptyState>
          ) : (
            <table className="w-full border-collapse" data-testid="requirement-mappings">
              <thead>
                <tr>{["Control", "Coverage", "Status", "Approved", ""].map((h, i) => <th key={h || i} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {r.mappings.map((m) => (
                  <tr key={m.id}>
                    <td className="td"><Link className="link font-mono text-xs" href={`/controls/${m.control.controlCode}`}>{m.control.controlCode}</Link> {m.control.name}</td>
                    <td className="td"><Badge className={COVERAGE_CLASS[m.coverage]}>{COVERAGE_LABEL[m.coverage]}</Badge></td>
                    <td className="td"><StatusBadge value={m.status} /></td>
                    <td className="td whitespace-nowrap">{m.approvedAt ? `${fmtDate(m.approvedAt)} by ${m.approvedBy?.name ?? "unknown"}` : "—"}</td>
                    <td className="td"><Link className="link" href={`/frameworks/mapping/${m.id}`}>Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {detail.can.map && <MapControlForm requirementId={r.id} controls={detail.controls.map((c) => ({ id: c.id, name: `${c.controlCode} ${c.name}` }))} />}
        </Panel>

        {framework.kind === "REGULATION" && (
          <Panel title="Obligation" actions={obligation ? `${obligation.regulator} · ${obligation.jurisdiction}` : undefined}>
            {obligation ? (
              <>
                <dl>
                  <Field name="Regulator">{obligation.regulator}</Field>
                  <Field name="Jurisdiction">{obligation.jurisdiction}</Field>
                  <Field name="Type">{label(obligation.obligationType)}</Field>
                  <Field name="Owner">{obligation.owner?.name ?? <span className="text-moderate">Not assigned</span>}</Field>
                  <Field name="Note"><Prose>{obligation.note}</Prose></Field>
                </dl>
                <table className="w-full border-collapse" data-testid="deadlines">
                  <thead>
                    <tr>{["Deadline", "Kind", "Period", "From", "Recurs", "Next due", "State", ""].map((h, i) => <th key={h || i} scope="col" className="th">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {obligation.deadlines.map((d) => (
                      <tr key={d.id} className={d.retiredAt ? "text-muted" : undefined}>
                        <td className="td">{d.label}{d.retiredAt && " (retired)"}</td>
                        <td className="td">{DEADLINE_KIND_LABEL[d.kind]}</td>
                        <td className="td">{periodText(d.periodValue, d.periodUnit) ?? "—"}</td>
                        <td className="td">{d.trigger ?? "—"}</td>
                        <td className="td">{d.recurrenceMonths ? `Every ${d.recurrenceMonths} months` : "—"}</td>
                        <td className="td whitespace-nowrap">{d.nextDueOn ? fmtDate(d.nextDueOn) : "—"}</td>
                        <td className="td">{d.state ? STATE_TEXT[d.state] : "Retired"}</td>
                        <td className="td">
                          {detail.can.manageObligation && !d.retiredAt && (
                            <div className="flex flex-wrap items-end gap-2">
                              {(d.kind === "RECURRING" || d.kind === "FIXED_DATE") && <DeadlineDueForm deadline={{ id: d.id, label: d.label, nextDueOn: d.nextDueOn ? fmtDate(d.nextDueOn) : "", rowVersion: d.rowVersion }} />}
                              <RetireDeadlineForm deadline={{ id: d.id, label: d.label, rowVersion: d.rowVersion }} />
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="px-3 py-2 text-xs text-muted">The platform records deadlines and when they fall due. It never decides whether an event triggers one, or whether an incident is material.</p>
                {detail.can.manageObligation && (
                  <>
                    <ObligationForm requirementId={r.id} obligation={obligation} people={detail.people} />
                    <DeadlineForm obligationId={obligation.id} />
                  </>
                )}
              </>
            ) : detail.can.manageObligation ? (
              <ObligationForm requirementId={r.id} obligation={null} people={detail.people} />
            ) : (
              <EmptyState title="No obligation details recorded" />
            )}
          </Panel>
        )}
      </div>
    </>
  );
}
