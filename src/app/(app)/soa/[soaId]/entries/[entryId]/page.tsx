import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { RecordHeader, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { SoaEntryForm, SoaLinkForm, SoaRemoveEntryForm, SoaUnlinkButton } from "@/components/SoaForms";
import { Alert, Badge, EmptyState, Field, Panel, Prose, StatusBadge } from "@/components/ui";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { COVERAGE_LABEL } from "@/lib/frameworks";
import { SOA_APPLICABILITY_LABEL, SOA_IMPLEMENTATION_LABEL, SOA_LICENSED_TEXT_NOTE } from "@/lib/soa";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getSoaEntryDetail, type SoaEntryDetail } from "@/server/domains/soa/service";

type Props = { params: Promise<{ soaId: string; entryId: string }> };

export const metadata: Metadata = { title: "Statement of Applicability entry" };

export default async function SoaEntryPage({ params }: Props) {
  const { soaId, entryId } = await params;
  const ctx = await getContext();
  let detail: SoaEntryDetail;
  try {
    detail = await getSoaEntryDetail(ctx, soaId, entryId);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { soa: s, entry: e } = detail;
  const organization = e.control !== null;
  const title = e.control?.name ?? e.requirement?.title ?? e.reference;
  return (
    <>
      <Breadcrumbs items={[{ label: "Statement of Applicability", href: "/soa" }, { label: s.title, href: `/soa/${s.id}` }, { label: e.reference }]} />
      <RecordHeader
        identifier={`${s.frameworkVersion.framework.name} ${s.frameworkVersion.label} · ${e.reference}`}
        testId="soa-entry-header"
        badges={<>{organization && <Badge>Organization control</Badge>} <StatusBadge value={s.status} /></>}
        title={title}
        summary={
          <>
            <Summary name="Applicability">{e.applicability ? SOA_APPLICABILITY_LABEL[e.applicability] : <span className="text-moderate">Not decided</span>}</Summary>
            <Summary name="Implementation">{e.implementationStatus ? SOA_IMPLEMENTATION_LABEL[e.implementationStatus] : "—"}</Summary>
            <Summary name="Owner">{e.owner?.name ?? "No owner"}</Summary>
            <Summary name="Review date">{e.reviewDueOn ? fmtDate(e.reviewDueOn) : "—"}</Summary>
            <Summary name="Risks">{detail.risks.length + detail.hiddenRisks}</Summary>
            <Summary name="Evidence">{detail.evidence.length + detail.hiddenEvidence}</Summary>
          </>
        }
      />
      {!organization && !detail.licensedText && e.description && <Alert tone="warning">{SOA_LICENSED_TEXT_NOTE}</Alert>}
      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        <div className="space-y-3">
          <Panel title="Decision">
            {detail.can.edit ? (
              <SoaEntryForm
                entryId={e.id}
                reference={e.reference}
                rowVersion={e.rowVersion}
                people={detail.people}
                values={{
                  applicability: e.applicability,
                  inclusionJustification: e.inclusionJustification,
                  exclusionJustification: e.exclusionJustification,
                  implementationStatus: e.implementationStatus,
                  ownerId: e.ownerId,
                  reviewDueOn: e.reviewDueOn ? fmtDate(e.reviewDueOn) : "",
                  description: e.description,
                }}
              />
            ) : (
              <dl>
                <Field name="Applicability">{e.applicability ? SOA_APPLICABILITY_LABEL[e.applicability] : "Not decided"}</Field>
                <Field name="Justification for inclusion"><Prose>{e.inclusionJustification}</Prose></Field>
                <Field name="Justification for exclusion"><Prose>{e.exclusionJustification}</Prose></Field>
                <Field name="Implementation status">{e.implementationStatus ? SOA_IMPLEMENTATION_LABEL[e.implementationStatus] : null}</Field>
                <Field name="Responsible owner">{e.owner?.name ?? null}</Field>
                <Field name="Review date">{e.reviewDueOn ? fmtDate(e.reviewDueOn) : null}</Field>
                <Field name="Control description"><Prose>{e.description}</Prose></Field>
              </dl>
            )}
            <p className="px-3 pb-3 text-xs text-muted">Last changed {fmtDateTime(e.updatedAt)}{e.updatedBy ? ` by ${e.updatedBy.name}` : ""}.</p>
          </Panel>
          {detail.can.remove && (
            <Panel title="Remove">
              <SoaRemoveEntryForm soaId={s.id} entryId={e.id} rowVersion={e.rowVersion} />
            </Panel>
          )}
        </div>
        <div className="space-y-3">
          <Panel title={organization ? "Control" : "Requirement"}>
            <dl>
              {e.control ? (
                <Field name="Control"><Link className="link" href={`/controls/${e.control.controlCode}`}>{e.control.controlCode}</Link> {e.control.name}</Field>
              ) : (
                <>
                  <Field name="Identifier"><span className="font-mono">{e.requirement?.identifier}</span></Field>
                  <Field name="Title">{e.requirement?.title ?? <span className="text-muted">Not held: the platform ships identifiers only</span>}</Field>
                  <Field name="Text">{e.requirement?.description ? <Prose>{e.requirement.description}</Prose> : <span className="text-muted">Not held</span>}</Field>
                </>
              )}
            </dl>
          </Panel>
          {!organization && (
            <Panel title="Mapped controls" actions="Control mappings to this requirement, from the Framework Mapping register.">
              {detail.mappings.length === 0 ? (
                <EmptyState title="No control is mapped to this requirement" />
              ) : (
                <ul className="divide-y divide-line">
                  {detail.mappings.map((m) => (
                    <li key={m.id} className="flex flex-wrap items-center gap-2 p-3">
                      <Link className="link font-mono" href={`/frameworks/mapping/${m.id}`}>{m.control.controlCode}</Link>
                      <span>{m.control.name}</span>
                      <Badge>{COVERAGE_LABEL[m.coverage]}</Badge>
                      <StatusBadge value={m.status} />
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
          <Panel title="Associated risks">
            {detail.risks.length === 0 && detail.hiddenRisks === 0 ? (
              <EmptyState title="No risk is linked" />
            ) : (
              <ul className="divide-y divide-line" data-testid="soa-entry-risks">
                {detail.risks.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-2 p-3">
                    <span><Link className="link font-mono" href={`/risks/${l.risk.riskNumber}`}>{l.risk.riskNumber}</Link> {l.risk.title}</span>
                    {detail.can.edit && <SoaUnlinkButton entryId={e.id} kind="risk" linkId={l.id} name={l.risk.riskNumber} />}
                  </li>
                ))}
                {detail.hiddenRisks > 0 && <li className="p-3 text-muted">{detail.hiddenRisks} linked risk{detail.hiddenRisks === 1 ? " is" : "s are"} not visible to you.</li>}
              </ul>
            )}
            {detail.can.edit && <SoaLinkForm entryId={e.id} kind="risk" options={detail.riskOptions} />}
          </Panel>
          <Panel title="Implementation evidence">
            {detail.evidence.length === 0 && detail.hiddenEvidence === 0 ? (
              <EmptyState title="No evidence is linked" />
            ) : (
              <ul className="divide-y divide-line" data-testid="soa-entry-evidence">
                {detail.evidence.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-2 p-3">
                    <span><Link className="link font-mono" href={`/evidence/${l.evidence.evidenceNumber}`}>{l.evidence.evidenceNumber}</Link> {l.evidence.title}</span>
                    {detail.can.edit && <SoaUnlinkButton entryId={e.id} kind="evidence" linkId={l.id} name={l.evidence.evidenceNumber} />}
                  </li>
                ))}
                {detail.hiddenEvidence > 0 && <li className="p-3 text-muted">{detail.hiddenEvidence} linked evidence item{detail.hiddenEvidence === 1 ? " is" : "s are"} not visible to you.</li>}
              </ul>
            )}
            {detail.can.edit && <SoaLinkForm entryId={e.id} kind="evidence" options={detail.evidenceOptions} />}
          </Panel>
        </div>
      </div>
    </>
  );
}
