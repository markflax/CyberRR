import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import clsx from "clsx";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ApplicabilityForm, CompensationForm, DesignationForm, RemoveControlLinkButton } from "@/components/ControlForms";
import { EvidenceAddForm, EvidenceLinkExistingForm } from "@/components/EvidenceForms";
import { ROLE_STATE_LABEL } from "@/components/evidence/badges";
import { EvidenceDocumentCard } from "@/components/evidence/EvidenceDocumentCard";
import { catalogOptions, classificationsFrom, roleOptions } from "@/components/evidence/options";
import { ActivityPanel } from "@/components/record/ActivityPanel";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { RelatedRecordsPanel } from "@/components/record/RelatedRecordsPanel";
import { Alert, Badge, EmptyState, ExceptionStatusBadge, Field, Panel, Prose, StatusBadge } from "@/components/ui";
import { designationLabel, SCOPE_TYPE_OPTIONS } from "@/lib/controls";
import { fmtDate, label } from "@/lib/format";
import { COVERAGE_CLASS, COVERAGE_LABEL, MAPPING_DISCLAIMER } from "@/lib/frameworks";
import { currentTab } from "@/lib/record-tabs";
import { getContext } from "@/server/auth/session";
import { can, type RequestContext } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { CONTROL_EVIDENCE_ROLES, CONTROL_REQUIRED_ROLES } from "@/server/domains/control/evidence-rules";
import { getControlDetail, getControlFormOptions, listCompensationCandidates, type ControlDetail } from "@/server/domains/control/service";
import { listControlMappings } from "@/server/domains/framework/mapping";
import { getEvidenceFormOptions, getEvidenceWorkspace, listLinkableEvidence } from "@/server/domains/evidence/service";
import { listAssetChoices } from "@/server/domains/inventory/service";
import { listRecordTimeline } from "@/server/platform/comments/service";
import { ControlDeficienciesTab, ControlTestingTab } from "../_components/TestingTabs";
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
      <Breadcrumbs items={[{ label: "Control Library", href: "/controls" }, { label: control.controlCode }]} />
      <RecordHeader
        identifier={control.controlCode}
        testId="control-header"
        badges={<StatusBadge value={control.implementationStatus} />}
        title={control.name}
        subtitle={control.objective ?? undefined}
        actions={
          detail.can.manage && (
            <Link className="btn" href={`/controls/${control.controlCode}/edit`}>
              Edit control
            </Link>
          )
        }
        summary={
          <>
            <Summary name="Domain">{control.domain ? label(control.domain) : <NotRecorded />}</Summary>
            <Summary name="Nature">{label(control.nature)}</Summary>
            <Summary name="Owner">{control.owner?.name ?? <span className="font-medium text-moderate">No owner</span>}</Summary>
            <Summary name="Key control">{designationLabel(control.keyControl)}</Summary>
            <Summary name="SOX relevant">{designationLabel(control.soxRelevant)}</Summary>
            <Summary name="Linked risks">{detail.risks.rows.length + detail.risks.hidden}</Summary>
          </>
        }
      />
      <RecordTabs label="Control sections" tabs={CONTROL_TABS} current={tab} basePath={`/controls/${control.controlCode}`} />

      {tab === "overview" && <OverviewTab detail={detail} />}
      {tab === "relationships" && <RelationshipsTab detail={detail} ctx={ctx} />}
      {tab === "evidence" && <EvidenceTab detail={detail} ctx={ctx} />}
      {tab === "testing" && <ControlTestingTab ctx={ctx} controlId={control.id} controlCode={control.controlCode} />}
      {tab === "deficiencies" && <ControlDeficienciesTab ctx={ctx} controlCode={control.controlCode} />}
      {tab === "history" && <ActivityPanel record={{ type: "CONTROL", id: control.id }} timeline={await listRecordTimeline(ctx, { type: "CONTROL", id: control.id })} title="History" />}
    </>
  );
}

function NotRecorded() {
  return <span className="text-muted">Not recorded</span>;
}

const person = (p: { name: string; title: string | null } | null) => (p ? `${p.name}${p.title ? `, ${p.title}` : ""}` : null);
const optional = (value: string | null) => (value ? label(value) : <NotRecorded />);

function OverviewTab({ detail }: { detail: ControlDetail }) {
  const { control } = detail;
  return (
    <div className="space-y-3">
      <Panel title="Control">
        <dl>
          <Field name="Name">{control.name}</Field>
          <Field name="Objective">{control.objective ?? <NotRecorded />}</Field>
          <Field name="Description"><Prose>{control.description}</Prose></Field>
          <Field name="Domain">{optional(control.domain)}</Field>
          <Field name="Category">{control.category ?? <NotRecorded />}</Field>
          <Field name="Control type">{optional(control.controlType)}</Field>
          <Field name="Nature">{label(control.nature)}</Field>
          <Field name="Automation">{label(control.automation)}</Field>
          <Field name="Implementation">{label(control.implementationStatus)}</Field>
          <Field name="How it is implemented"><Prose>{control.implementationDescription}</Prose></Field>
          <Field name="Operating frequency">{optional(control.frequency)}</Field>
          <Field name="Testing frequency">{optional(control.testingFrequency)}</Field>
          <Field name="Maturity">{optional(control.maturity)}</Field>
          <Field name="Evidence expected"><Prose>{control.evidenceRequirements}</Prose></Field>
        </dl>
        <p className="px-3 py-2 text-xs text-muted">
          Effectiveness is asserted per risk, in each risk&apos;s assessment, and is not stored on the control. Maturity is the owner&apos;s view of how established the control is, not an effectiveness rating.
        </p>
      </Panel>
      <Panel title="People">
        <dl>
          <Field name="Control owner">{person(control.owner) ?? <span className="font-medium text-moderate">No owner</span>}</Field>
          <Field name="Control operator">{person(control.operator) ?? <NotRecorded />}</Field>
          <Field name="Business owner">{person(control.businessOwner) ?? <NotRecorded />}</Field>
        </dl>
      </Panel>
      <Panel title="Designation" actions={detail.can.classify ? "Set by the CISO, a risk manager or a compliance manager" : undefined}>
        <dl>
          <Field name="Key control">{designationLabel(control.keyControl)}</Field>
          <Field name="SOX relevant">{designationLabel(control.soxRelevant)}</Field>
        </dl>
        {detail.can.classify && (
          <div className="px-3 pb-3">
            <DesignationForm
              controlId={control.id}
              rowVersion={control.rowVersion}
              keyControl={control.keyControl === null ? "NOT_RECORDED" : control.keyControl ? "YES" : "NO"}
              soxRelevant={control.soxRelevant === null ? "NOT_RECORDED" : control.soxRelevant ? "YES" : "NO"}
            />
          </div>
        )}
      </Panel>
      <Panel title="Record">
        <dl>
          <Field name="Recorded">{fmtDate(control.createdAt)}{control.createdBy ? ` by ${control.createdBy.name}` : ""}</Field>
          <Field name="Last changed">{control.updatedAt ? fmtDate(control.updatedAt) : <NotRecorded />}</Field>
        </dl>
      </Panel>
    </div>
  );
}

const SCOPE_LABEL = Object.fromEntries(SCOPE_TYPE_OPTIONS.map((o) => [o.id, o.name]));

type Scope = ControlDetail["applicability"]["rows"][number];

function scopeName(s: Scope): React.ReactNode {
  if (s.asset) {
    return (
      <>
        <Link className="link" href={`/inventory/assets/${s.asset.assetNumber}`}>
          {s.asset.assetNumber}
        </Link>{" "}
        {s.asset.name}
        {s.asset.status === "RETIRED" && <span className="ml-1 text-xs text-muted">(retired)</span>}
      </>
    );
  }
  return s.businessUnit?.name ?? s.legalEntity?.name ?? s.region?.name ?? null;
}

const scopeText = (s: Scope) => s.asset?.assetNumber ?? s.businessUnit?.name ?? s.legalEntity?.name ?? s.region?.name ?? "";

async function RelationshipsTab({ detail, ctx }: { detail: ControlDetail; ctx: RequestContext }) {
  const { control } = detail;
  const manage = detail.can.manage;
  const [options, assets, candidates] = manage
    ? await Promise.all([getControlFormOptions(ctx), listAssetChoices(ctx), listCompensationCandidates(ctx, control.id)])
    : [null, [], []];
  const mappings = await listControlMappings(ctx, control.id);
  const compensating = new Set(detail.compensatedBy.map((c) => c.compensatingControlId));
  const reciprocal = new Set(detail.compensates.map((c) => c.controlId));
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
      <RelatedRecordsPanel title="Policies it implements" note="Linked from the policy, in the Policy Library." count={detail.policies.rows.length} hidden={detail.policies.hidden} noun="policy" empty="No policies are linked to this control">
        <table className="w-full border-collapse">
          <thead>
            <tr>{["Policy", "Title", "Type", "Linked"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {detail.policies.rows.map((p) => (
              <tr key={p.id}>
                <td className="td font-mono text-xs"><Link className="link" href={`/policies/${p.policyNumber}`}>{p.policyNumber}</Link></td>
                <td className="td">{p.title}</td>
                <td className="td">{label(p.documentType)}</td>
                <td className="td whitespace-nowrap">{fmtDate(p.linkedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </RelatedRecordsPanel>
      {mappings && (
        <Panel title="Framework mappings" actions={<Link className="link" href={`/frameworks/mapping?controlId=${control.id}`}>Open in the mapping register</Link>}>
          <p className="px-3 pt-2 text-muted" data-testid="mapping-disclaimer">{MAPPING_DISCLAIMER} Mappings are made from a requirement in the Framework Library and approved by someone who did not write them and does not own this control.</p>
          {mappings.length === 0 ? (
            <EmptyState title="This control is not mapped to any framework requirement" />
          ) : (
            <table className="w-full border-collapse" data-testid="control-mappings">
              <thead>
                <tr>{["Framework", "Requirement", "Coverage", "Status", ""].map((h, i) => <th key={h || i} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {mappings.map((m) => (
                  <tr key={m.id}>
                    <td className="td">
                      {m.requirement.frameworkVersion.framework.name} <span className="text-muted">{m.requirement.frameworkVersion.label}</span>
                      {m.requirement.frameworkVersion.status !== "ACTIVE" && <span className="ml-1 text-xs text-muted">({label(m.requirement.frameworkVersion.status).toLowerCase()})</span>}
                    </td>
                    <td className="td"><span className="font-mono text-xs">{m.requirement.identifier}</span> {m.requirement.title}</td>
                    <td className="td"><Badge className={COVERAGE_CLASS[m.coverage]}>{COVERAGE_LABEL[m.coverage]}</Badge></td>
                    <td className="td"><StatusBadge value={m.status} /></td>
                    <td className="td"><Link className="link" href={`/frameworks/mapping/${m.id}`}>Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      )}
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
      <RelatedRecordsPanel
        title="Where it applies"
        note="No entries means where it applies is not recorded, not that it applies everywhere."
        count={detail.applicability.rows.length}
        hidden={detail.applicability.hidden}
        noun="asset"
        empty="Where this control applies is not recorded"
        footer={
          manage &&
          options && (
            <ApplicabilityForm
              controlId={control.id}
              controlCode={control.controlCode}
              choices={{
                BUSINESS_UNIT: options.businessUnits,
                LEGAL_ENTITY: options.legalEntities,
                REGION: options.regions,
                ASSET: assets.map((a) => ({ id: a.id, name: `${a.assetNumber} · ${a.name}` })),
              }}
            />
          )
        }
      >
        <table className="w-full border-collapse">
          <thead>
            <tr>{["Applies to", "Name", "Recorded", ...(manage ? [""] : [])].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {detail.applicability.rows.map((s) => (
              <tr key={s.id}>
                <td className="td whitespace-nowrap">{SCOPE_LABEL[s.scopeType]}</td>
                <td className="td">{scopeName(s)}</td>
                <td className="td whitespace-nowrap text-xs">{fmtDate(s.createdAt)}{s.createdBy ? ` by ${s.createdBy.name}` : ""}</td>
                {manage && <td className="td"><RemoveControlLinkButton kind="applicability" controlId={control.id} rowId={s.id} name={`${SCOPE_LABEL[s.scopeType]} ${scopeText(s)}`} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </RelatedRecordsPanel>
      <RelatedRecordsPanel
        title="Compensating controls"
        note="Other controls relied on where this one is weak or not operating, with the reason."
        count={detail.compensatedBy.length}
        hidden={0}
        noun="control"
        empty="No compensating controls are recorded"
        footer={
          manage && (
            <CompensationForm
              controlId={control.id}
              controlCode={control.controlCode}
              candidates={candidates.filter((c) => !compensating.has(c.id) && !reciprocal.has(c.id)).map((c) => ({ id: c.id, name: `${c.controlCode} · ${c.name}` }))}
            />
          )
        }
      >
        <table className="w-full border-collapse">
          <thead>
            <tr>{["Control", "Name", "Why it compensates", "Recorded", ...(manage ? [""] : [])].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {detail.compensatedBy.map((c) => (
              <tr key={c.id}>
                <td className="td font-mono text-xs"><Link className="link" href={`/controls/${c.compensatingControl.controlCode}`}>{c.compensatingControl.controlCode}</Link></td>
                <td className="td">{c.compensatingControl.name}{c.compensatingControl.implementationStatus === "RETIRED" && <span className="ml-1 text-xs text-muted">(retired)</span>}</td>
                <td className="td whitespace-pre-wrap">{c.rationale}</td>
                <td className="td whitespace-nowrap text-xs">{fmtDate(c.createdAt)}{c.createdBy ? ` by ${c.createdBy.name}` : ""}</td>
                {manage && <td className="td"><RemoveControlLinkButton kind="compensation" controlId={control.id} rowId={c.id} name={`compensating control ${c.compensatingControl.controlCode}`} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </RelatedRecordsPanel>
      <RelatedRecordsPanel title="Controls it compensates for" note="Recorded on the other control." count={detail.compensates.length} hidden={0} noun="control" empty="This control is not recorded as compensating for another">
        <table className="w-full border-collapse">
          <thead>
            <tr>{["Control", "Name", "Why it compensates"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {detail.compensates.map((c) => (
              <tr key={c.id}>
                <td className="td font-mono text-xs"><Link className="link" href={`/controls/${c.control.controlCode}`}>{c.control.controlCode}</Link></td>
                <td className="td">{c.control.name}</td>
                <td className="td whitespace-pre-wrap">{c.rationale}</td>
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
