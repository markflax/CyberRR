import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ApplicabilityForm, VersionDecisionForm } from "@/components/FrameworkForms";
import { EventsPanel } from "@/components/record/EventsPanel";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { Alert, EmptyState, Field, Panel, StatusBadge } from "@/components/ui";
import { fmtDate, fmtDateTime, label, qs } from "@/lib/format";
import { CONTENT_SCOPE_LABEL, LICENCE_LABEL, MAPPING_DISCLAIMER, VERSION_STATUS_LABEL } from "@/lib/frameworks";
import { currentTab } from "@/lib/record-tabs";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getFrameworkDetail, listFrameworkActivity, type FrameworkDetail } from "@/server/domains/framework/service";
import { FRAMEWORK_TABS as TABS } from "../tabs";

type Props = { params: Promise<{ key: string }>; searchParams: Promise<{ tab?: string; version?: string; q?: string }> };


export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).key };
}

export default async function FrameworkPage({ params, searchParams }: Props) {
  const { key } = await params;
  const sp = await searchParams;
  const ctx = await getContext();
  let detail: FrameworkDetail;
  try {
    detail = await getFrameworkDetail(ctx, key, { version: sp.version, q: sp.q });
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { framework, selected } = detail;
  const tab = currentTab(TABS, sp.tab);
  const active = detail.versions.find((v) => v.status === "ACTIVE");
  return (
    <>
      <Breadcrumbs items={[{ label: "Framework Library", href: "/frameworks" }, { label: framework.name }]} />
      <RecordHeader
        identifier={framework.key}
        testId="framework-header"
        badges={<StatusBadge value={framework.kind} />}
        title={framework.name}
        subtitle={framework.description ?? undefined}
        summary={
          <>
            <Summary name="Publisher">{framework.publisher ?? <span className="text-muted">Not recorded</span>}</Summary>
            <Summary name="Active version">{active?.label ?? <span className="text-moderate">None active</span>}</Summary>
            <Summary name="Licence">{active ? LICENCE_LABEL[active.licenceType] : "—"}</Summary>
            <Summary name="Applies">{detail.applicability ? label(detail.applicability.status) : <span className="text-muted">Not decided</span>}</Summary>
            <Summary name="Versions">{detail.versions.length}</Summary>
          </>
        }
      />
      <RecordTabs label="Framework sections" tabs={TABS} current={tab} basePath={`/frameworks/${framework.key}`} />

      {tab === "overview" && <RequirementsTab detail={detail} />}
      {tab === "versions" && <VersionsTab detail={detail} />}
      {tab === "applicability" && (
        <Panel title="Does this framework apply?">
          <p className="px-3 pt-2 text-muted">Nothing is assumed to apply. Record whether it does, why, and where; the decision is audited.</p>
          {detail.applicability && (
            <dl className="mt-2">
              <Field name="Decision">{label(detail.applicability.status)}</Field>
              <Field name="Justification">{detail.applicability.justification}</Field>
              <Field name="Scope">{detail.applicability.scopeDescription}</Field>
              <Field name="Decided">{fmtDateTime(detail.applicability.decidedAt)} by {detail.applicability.decidedBy.name}</Field>
            </dl>
          )}
          {detail.can.manage && <ApplicabilityForm frameworkKey={framework.key} current={detail.applicability} />}
        </Panel>
      )}
      {tab === "history" && <EventsPanel events={await listFrameworkActivity(ctx, framework.key)} />}
      {selected && tab === "overview" && detail.can.export && (
        <p className="mt-2 text-muted">
          <a className="link" href={`/api/v1/frameworks/versions/${selected.id}/requirements/export`}>Export requirements as CSV</a>
          {selected.licenceType === "CUSTOMER_LICENSED" && (
            <>
              {" "}(licensed text left out) · <a className="link" href={`/api/v1/frameworks/versions/${selected.id}/requirements/export?licensedText=include`}>with licensed text</a>
            </>
          )}
        </p>
      )}
    </>
  );
}

function RequirementsTab({ detail }: { detail: FrameworkDetail }) {
  const { selected, framework } = detail;
  if (!selected) return <Panel><EmptyState title="This framework has no versions" /></Panel>;
  const base = `/frameworks/${framework.key}`;
  return (
    <div className="space-y-3">
      {selected.status !== "ACTIVE" && (
        <Alert tone="warning">
          You are viewing version {selected.label}, which is {VERSION_STATUS_LABEL[selected.status]?.toLowerCase()}. New mappings are made only to the active version; mappings to a superseded version stay readable.
        </Alert>
      )}
      <form className="flex flex-wrap items-end gap-2" action={base}>
        <input type="hidden" name="tab" value="overview" />
        <div>
          <label className="label" htmlFor="req-version">Version</label>
          <select id="req-version" name="version" defaultValue={selected.label} className="input">
            {detail.versions.map((v) => <option key={v.id} value={v.label}>{v.label} ({VERSION_STATUS_LABEL[v.status]})</option>)}
          </select>
        </div>
        <div className="min-w-64">
          <label className="label" htmlFor="req-q">Search</label>
          <input id="req-q" name="q" defaultValue={detail.query.q ?? ""} className="input" placeholder="Identifier, title or text" />
        </div>
        <button type="submit" className="btn">Show</button>
      </form>
      <Panel title={`${framework.name} ${selected.label}: requirements`} actions={<span className="text-muted">{MAPPING_DISCLAIMER}</span>}>
        {detail.requirements.length === 0 ? (
          <EmptyState title="No requirements match" />
        ) : (
          <table className="w-full border-collapse" data-testid="requirement-list">
            <thead>
              <tr>{["Identifier", "Title", "Category", "Approved mappings", "Open mappings"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {detail.requirements.map((r) => (
                <tr key={r.id} data-requirement={r.identifier}>
                  <td className="td whitespace-nowrap font-mono text-xs">
                    <Link className="link" href={`${base}/requirements/${r.id}`}>{r.identifier}</Link>
                  </td>
                  <td className="td">
                    {r.title ?? <span className="text-muted">No title held</span>}
                    {r.obligation && <span className="ml-1 text-xs text-muted">(obligation)</span>}
                  </td>
                  <td className="td text-xs text-muted">{r.category}</td>
                  <td className="td tabular-nums">{r.approved || <span className="text-muted">Not mapped</span>}</td>
                  <td className="td tabular-nums">{r.open || ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {detail.total > detail.requirements.length && (
          <p className="px-3 py-2 text-muted">Showing the first {detail.requirements.length} of {detail.total}. Search to narrow the list.</p>
        )}
      </Panel>
      {detail.query.q && <p><Link className="link" href={`${base}${qs({ tab: "overview", version: selected.label })}`}>Clear the search</Link></p>}
    </div>
  );
}

function VersionsTab({ detail }: { detail: FrameworkDetail }) {
  return (
    <div className="space-y-3">
      {detail.versions.map((v) => (
        <Panel key={v.id} title={`Version ${v.label}`} actions={<StatusBadge value={VERSION_STATUS_LABEL[v.status] ?? v.status} />}>
          <dl>
            <Field name="Licence">{LICENCE_LABEL[v.licenceType]}</Field>
            <Field name="Content held">{CONTENT_SCOPE_LABEL[v.contentScope]}</Field>
            <Field name="Attribution">{v.attribution}</Field>
            <Field name="Source">{[v.sourceName, v.sourceUrl].filter(Boolean).join(" · ") || null}</Field>
            <Field name="Source version">{v.sourceVersion}</Field>
            <Field name="Published">{v.publishedOn ? fmtDate(v.publishedOn) : null}</Field>
            <Field name="Imported">{fmtDateTime(v.importedAt)} by {v.importedBy.name}, from {label(v.importFormat)}</Field>
            <Field name="Content fingerprint"><span className="font-mono text-xs">{v.contentSha256}</span></Field>
            <Field name="Requirements">{v.requirementCount}</Field>
            {v.licenceAttestation && <Field name="Licence attestation">{v.licenceAttestation}</Field>}
            {v.decidedBy && <Field name="Decision">{fmtDateTime(v.decidedAt)} by {v.decidedBy.name}: {v.decisionRationale}</Field>}
            {v.supersededAt && <Field name="Superseded">{fmtDateTime(v.supersededAt)}</Field>}
          </dl>
          {v.status === "PENDING_APPROVAL" && (
            <div className="p-3">
              {v.decisionBlocker ? <p className="text-muted">{v.decisionBlocker}</p> : <VersionDecisionForm versionId={v.id} label={v.label} />}
            </div>
          )}
        </Panel>
      ))}
    </div>
  );
}
