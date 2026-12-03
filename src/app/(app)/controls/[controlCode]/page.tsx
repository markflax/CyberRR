import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import clsx from "clsx";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { EvidenceAddForm, EvidenceLinkExistingForm } from "@/components/EvidenceForms";
import { ROLE_STATE_LABEL } from "@/components/evidence/badges";
import { EvidenceDocumentCard } from "@/components/evidence/EvidenceDocumentCard";
import { catalogOptions, classificationsFrom, roleOptions } from "@/components/evidence/options";
import { ActivityPanel } from "@/components/record/ActivityPanel";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { RelatedRecordsPanel } from "@/components/record/RelatedRecordsPanel";
import { Alert, EmptyState, ExceptionStatusBadge, Field, Panel, Prose, StatusBadge } from "@/components/ui";
import { label } from "@/lib/format";
import { currentTab } from "@/lib/record-tabs";
import { getContext } from "@/server/auth/session";
import { can, type RequestContext } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { CONTROL_EVIDENCE_ROLES, CONTROL_REQUIRED_ROLES } from "@/server/domains/control/evidence-rules";
import { getControlDetail, type ControlDetail } from "@/server/domains/control/service";
import { getEvidenceFormOptions, getEvidenceWorkspace, listLinkableEvidence } from "@/server/domains/evidence/service";
import { listRecordTimeline } from "@/server/platform/comments/service";
import { CONTROL_TABS } from "../tabs";

type Props = { params: Promise<{ controlCode: string }>; searchParams: Promise<{ tab?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).controlCode };
}

export default async function ControlDetailPage({ params, searchParams }: Props) {
  const { controlCode } = await params;
  const { tab: tabParam } = await searchParams;
  const ctx = await getContext();
  let detail: ControlDetail;
  try {
    detail = await getControlDetail(ctx, controlCode);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { control } = detail;
  const tab = currentTab(CONTROL_TABS, tabParam);

  return (
    <>
      <Breadcrumbs items={[{ label: "Controls Library", href: "/controls" }, { label: control.controlCode }]} />
      <RecordHeader
        identifier={control.controlCode}
        testId="control-header"
        badges={<StatusBadge value={control.implementationStatus} />}
        title={control.name}
        subtitle={control.objective ?? undefined}
        summary={
          <>
            <Summary name="Nature">{label(control.nature)}</Summary>
            <Summary name="Automation">{label(control.automation)}</Summary>
            <Summary name="Owner">{control.owner?.name ?? <span className="font-medium text-moderate">No owner</span>}</Summary>
            <Summary name="Linked risks">{detail.risks.rows.length + detail.risks.hidden}</Summary>
          </>
        }
      />
      <RecordTabs label="Control sections" tabs={CONTROL_TABS} current={tab} basePath={`/controls/${control.controlCode}`} />

      {tab === "overview" && <OverviewTab detail={detail} />}
      {tab === "relationships" && <RelationshipsTab detail={detail} />}
      {tab === "evidence" && <EvidenceTab detail={detail} ctx={ctx} />}
      {tab === "history" && <ActivityPanel record={{ type: "CONTROL", id: control.id }} timeline={await listRecordTimeline(ctx, { type: "CONTROL", id: control.id })} title="History" />}
    </>
  );
}

function OverviewTab({ detail }: { detail: ControlDetail }) {
  const { control } = detail;
  return (
    <Panel title="Control">
      <dl>
        <Field name="Name">{control.name}</Field>
        <Field name="Objective">{control.objective}</Field>
        <Field name="Description"><Prose>{control.description}</Prose></Field>
        <Field name="Nature">{label(control.nature)}</Field>
        <Field name="Automation">{label(control.automation)}</Field>
        <Field name="Implementation">{label(control.implementationStatus)}</Field>
        <Field name="Owner">{control.owner ? `${control.owner.name}${control.owner.title ? `, ${control.owner.title}` : ""}` : null}</Field>
      </dl>
      <p className="px-3 py-2 text-xs text-muted">
        Effectiveness is asserted per risk, in each risk&apos;s assessment, and is not stored on the control. Evidence held here supports those assessments.
      </p>
    </Panel>
  );
}

function RelationshipsTab({ detail }: { detail: ControlDetail }) {
  return (
    <div className="space-y-3">
      <RelatedRecordsPanel title="Risks that rely on it" note="Set in each risk's assessment." count={detail.risks.rows.length} hidden={detail.risks.hidden} noun="risk" empty="No risks rely on this control">
        <table className="w-full border-collapse">
          <thead>
            <tr>{["Risk", "Title"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {detail.risks.rows.map((r) => (
              <tr key={r.id}>
                <td className="td font-mono text-xs"><Link className="link" href={`/risks/${r.riskNumber}`}>{r.riskNumber}</Link></td>
                <td className="td">{r.title}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </RelatedRecordsPanel>
      <RelatedRecordsPanel title="Exceptions that name it" note="Set in the exception's controls step." count={detail.exceptions.rows.length} hidden={detail.exceptions.hidden} noun="exception" empty="No exceptions name this control">
        <table className="w-full border-collapse">
          <thead>
            <tr>{["Exception", "Title", "Status", "Control status in the exception"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {detail.exceptions.rows.map((x) => (
              <tr key={x.id}>
                <td className="td font-mono text-xs"><Link className="link" href={`/exceptions/${x.exceptionNumber}`}>{x.exceptionNumber}</Link></td>
                <td className="td">{x.title}</td>
                <td className="td"><ExceptionStatusBadge status={x.status} /></td>
                <td className="td">{label(x.controlStatus)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </RelatedRecordsPanel>
    </div>
  );
}

async function EvidenceTab({ detail, ctx }: { detail: ControlDetail; ctx: RequestContext }) {
  const subject = { type: "CONTROL" as const, id: detail.control.id };
  const [workspace, candidates, options] = await Promise.all([
    getEvidenceWorkspace(ctx, subject, CONTROL_REQUIRED_ROLES),
    listLinkableEvidence(ctx, subject),
    can(ctx, "evidence.view") ? getEvidenceFormOptions(ctx) : Promise.resolve({ people: [] }),
  ]);
  const roles = roleOptions(CONTROL_EVIDENCE_ROLES);
  return (
    <div className="space-y-4">
      <Panel title="Evidence coverage" actions={workspace.completeness.complete ? "Design and operating evidence present" : "Design and operating evidence expected"}>
        <ul className="space-y-1 p-3">
          {workspace.completeness.roles.map((r) => (
            <li key={r.role}>
              {label(r.role)}: <span className={clsx(["MISSING", "EXPIRED", "REJECTED"].includes(r.state) && "font-semibold text-critical")}>{ROLE_STATE_LABEL[r.state]}</span>
            </li>
          ))}
        </ul>
        <p className="px-3 pb-2 text-xs text-muted">Coverage says whether documents are held, current and not rejected. It is not a conclusion that the control is effective.</p>
      </Panel>
      <Panel title="Evidence" actions="Held once in the evidence library and linked here">
        {workspace.hiddenCount > 0 && (
          <div className="p-3">
            <Alert tone="info">{workspace.hiddenCount} linked evidence item(s) not visible to you. They still count toward coverage.</Alert>
          </div>
        )}
        {workspace.documents.length === 0 ? (
          <EmptyState title="No evidence linked to this control" />
        ) : (
          workspace.documents.map((doc) => (
            <EvidenceDocumentCard
              key={doc.id}
              doc={doc}
              subject={subject}
              frozen={false}
              frozenMessage=""
              can={workspace.can}
              downloadUrl={(v) => `/api/v1/evidence/${doc.id}/versions/${v}`}
              versionUploadUrl={`/api/v1/evidence/${doc.id}/versions`}
            />
          ))
        )}
      </Panel>
      {workspace.can.add && (
        <Panel title="Add evidence">
          <EvidenceAddForm
            subject={subject}
            uploadUrl="/api/v1/evidence/upload"
            uploadSubjectFields
            recordNoun="control"
            kinds={roles}
            classifications={classificationsFrom("INTERNAL")}
            defaultClassification="INTERNAL"
            canManage={workspace.can.manage}
            catalog={catalogOptions(options.people)}
          />
        </Panel>
      )}
      {workspace.can.add && can(ctx, "evidence.view") && (
        <Panel title="Link existing evidence" actions="Reuse a document already in the evidence library">
          {candidates.length === 0 ? (
            <EmptyState title="No library documents can be linked here">Documents must be current and visible to you.</EmptyState>
          ) : (
            <EvidenceLinkExistingForm subject={subject} candidates={candidates} roles={roles} canManage={workspace.can.manage} />
          )}
        </Panel>
      )}
    </div>
  );
}
