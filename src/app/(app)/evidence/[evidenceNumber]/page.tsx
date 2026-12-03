import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ChangeSummary } from "@/components/ChangeSummary";
import { EvidenceCatalogForm, EvidenceDocumentActions, EvidenceLinkToRecordForm, EvidenceReviewForm, type LinkTarget } from "@/components/EvidenceForms";
import { Markdown } from "@/components/Markdown";
import { ExpiryBadge, ReviewBadge } from "@/components/evidence/badges";
import { catalogOptions, roleOptions } from "@/components/evidence/options";
import { RecordHeader, RecordTabs, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { Alert, EmptyState, Field, Panel } from "@/components/ui";
import { fmtBytes, fmtDate, fmtDateTime, label } from "@/lib/format";
import { currentTab } from "@/lib/record-tabs";
import { getContext } from "@/server/auth/session";
import type { RequestContext } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { getEvidenceDetail, getEvidenceFormOptions, listEvidenceActivity, listEvidenceLinkTargets, type EvidenceDetail } from "@/server/domains/evidence/service";
import { isoDay } from "@/server/validation";
import { EVIDENCE_TABS } from "../tabs";

type Props = { params: Promise<{ evidenceNumber: string }>; searchParams: Promise<{ tab?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).evidenceNumber };
}

const SUBJECT_NOUN: Record<string, string> = { CONTROL: "Control", ASSESSMENT_CONTROL: "Assessed control", EXCEPTION: "Exception" };
const SCAN_NOTE: Record<string, string> = { NOT_SCANNED: "Not scanned: no malware scanner is configured", CLEAN: "Scanned: clean", NOT_APPLICABLE: "" };
const notRecorded = <span className="text-muted">Not recorded</span>;
const day = (d: Date | null) => (d ? isoDay(d) : "");

export default async function EvidenceDetailPage({ params, searchParams }: Props) {
  const { evidenceNumber } = await params;
  const { tab: tabParam } = await searchParams;
  const ctx = await getContext();
  let detail: EvidenceDetail;
  try {
    detail = await getEvidenceDetail(ctx, evidenceNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { evidence } = detail;
  const tab = currentTab(EVIDENCE_TABS, tabParam);
  const superseded = evidence.supersededAt !== null;

  return (
    <>
      <Breadcrumbs items={[{ label: "Evidence Library", href: "/evidence" }, { label: evidence.evidenceNumber }]} />
      {superseded && (
        <div className="mb-2">
          <Alert tone="warning">
            Superseded on {fmtDate(evidence.supersededAt)} by {evidence.supersededBy?.name ?? "an unknown user"}: {evidence.supersededReason}. It stays on every record it supported and takes no new versions or links.
          </Alert>
        </div>
      )}
      <RecordHeader
        identifier={evidence.evidenceNumber}
        testId="evidence-header"
        badges={
          <>
            <span className="text-xs text-muted">{label(evidence.classification)}</span>
            <ReviewBadge status={evidence.reviewStatus} version={evidence.reviewedVersion} />
            <ExpiryBadge state={evidence.expiry} expiresOn={evidence.expiresOn} />
            {evidence.legalHold && <span className="rounded border border-moderate/40 bg-moderate-bg px-1 text-xs text-moderate">Legal hold</span>}
          </>
        }
        title={evidence.title}
        subtitle={evidence.description ?? undefined}
        summary={
          <>
            <Summary name="Type">{evidence.evidenceType ? label(evidence.evidenceType) : notRecorded}</Summary>
            <Summary name="Owner">{evidence.owner?.name ?? <span className="text-muted">Not assigned</span>}</Summary>
            <Summary name="Collected">{evidence.collectedAt ? fmtDate(evidence.collectedAt) : notRecorded}</Summary>
            <Summary name="Valid until">{evidence.expiresOn ? fmtDate(evidence.expiresOn) : <span className="text-muted">No expiry recorded</span>}</Summary>
            <Summary name="Latest version">{evidence.versions[0]?.version ?? "—"}</Summary>
            <Summary name="Supports">{detail.links.rows.length + detail.links.hidden} record(s)</Summary>
          </>
        }
      />

      <RecordTabs label="Evidence sections" tabs={EVIDENCE_TABS} current={tab} basePath={`/evidence/${evidence.evidenceNumber}`} />

      {tab === "overview" && <OverviewTab detail={detail} ctx={ctx} />}
      {tab === "relationships" && <RelationshipsTab detail={detail} ctx={ctx} />}
      {tab === "history" && <HistoryTab ctx={ctx} evidenceId={evidence.id} />}
    </>
  );
}

async function OverviewTab({ detail, ctx }: { detail: EvidenceDetail; ctx: RequestContext }) {
  const { evidence, can } = detail;
  const latest = evidence.versions[0];
  const download = (v: number) => `/api/v1/evidence/${evidence.id}/versions/${v}`;
  const options = can.manage ? catalogOptions((await getEvidenceFormOptions(ctx)).people) : null;
  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <Panel title="Catalog" actions="A value not recorded is shown as such">
        <dl>
          <Field name="Evidence type">{evidence.evidenceType ? label(evidence.evidenceType) : null}</Field>
          <Field name="Source system">{evidence.sourceSystem}</Field>
          <Field name="Collection method">{evidence.collectionMethod ? label(evidence.collectionMethod) : null}</Field>
          <Field name="Collected">{evidence.collectedAt ? fmtDateTime(evidence.collectedAt) : null}</Field>
          <Field name="Reporting period">{evidence.reportingPeriodStart || evidence.reportingPeriodEnd ? `${fmtDate(evidence.reportingPeriodStart)} to ${fmtDate(evidence.reportingPeriodEnd)}` : null}</Field>
          <Field name="Valid until">{evidence.expiresOn ? `${fmtDate(evidence.expiresOn)} (${label(evidence.expiry)})` : null}</Field>
          <Field name="Evidence owner">{evidence.owner?.name ?? null}</Field>
          <Field name="Labels">{evidence.labels.length ? evidence.labels.join(", ") : null}</Field>
          <Field name="Uploaded by">{`${evidence.createdBy.name}, ${fmtDateTime(evidence.createdAt)}`}</Field>
          <Field name="Keep until">{evidence.retainUntil ? fmtDate(evidence.retainUntil) : null}</Field>
        </dl>
      </Panel>

      <Panel title="Review" actions="Each review applies to one version and cannot be changed">
        <div className="space-y-2 p-3">
          {latest && (
            <p>
              Latest version {latest.version}: <ReviewBadge status={evidence.reviewedVersion === latest.version ? evidence.reviewStatus : null} version={latest.version} />
            </p>
          )}
          {can.review && !can.reviewBlocker && latest && <EvidenceReviewForm evidenceId={evidence.id} version={latest.version} />}
          {can.review && can.reviewBlocker && <Alert tone="info">{can.reviewBlocker}</Alert>}
          {evidence.reviews.length === 0 ? (
            <p className="text-muted">No reviews recorded.</p>
          ) : (
            <table className="w-full border-collapse">
              <thead>
                <tr>{["Version", "Outcome", "Reviewer", "When", "Note"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {evidence.reviews.map((r) => (
                  <tr key={r.id}>
                    <td className="td">{r.evidenceVersion.version}</td>
                    <td className="td">{label(r.status)}</td>
                    <td className="td">{r.reviewer.name}</td>
                    <td className="td whitespace-nowrap">{fmtDateTime(r.reviewedAt)}</td>
                    <td className="td">{r.note ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Panel>

      <Panel title="Versions" actions="Versions are kept; nothing is deleted" className="xl:col-span-2">
        <div className="space-y-2 p-3">
          {detail.lockedElsewhere && !evidence.supersededAt && (
            <Alert tone="info">A record this document supports is closed to changes, so it takes no new versions. Add a new document instead.</Alert>
          )}
          {evidence.versions.map((v) => (
            <div key={v.id} className="rounded border border-line p-2">
              <p className="text-xs text-muted">
                Version {v.version}, {label(v.classification)}, {fmtDateTime(v.createdAt)}, {v.createdBy.name}
                {v.changeNote ? `: ${v.changeNote}` : ""}
              </p>
              {v.contentKind === "FILE" && (
                <p>
                  <a className="text-accent underline" href={download(v.version)}>Download {v.fileName}</a>{" "}
                  <span className="text-xs text-muted">{fmtBytes(v.sizeBytes)}, SHA-256 {v.sha256?.slice(0, 12)}…{SCAN_NOTE[v.scanStatus] ? `, ${SCAN_NOTE[v.scanStatus]}` : ""}</span>
                </p>
              )}
              {v.contentKind === "NOTE" && v.body && <Markdown source={v.body} />}
              {v.contentKind === "LINK" && v.externalUrl && (
                <p>
                  <a className="break-all text-accent underline" href={v.externalUrl} target="_blank" rel="noopener noreferrer nofollow">{v.externalUrl}</a>{" "}
                  <span className="text-xs text-muted">External link, not checked by the platform</span>
                </p>
              )}
            </div>
          ))}
          <EvidenceDocumentActions
            subject={null}
            versionUploadUrl={`/api/v1/evidence/${evidence.id}/versions`}
            evidenceId={evidence.id}
            title={evidence.title}
            rowVersion={evidence.rowVersion}
            required={false}
            legalHold={evidence.legalHold}
            retainUntil={day(evidence.retainUntil)}
            superseded={evidence.supersededAt !== null}
            canAdd={can.addVersion}
            canManage={false}
            supersedeBlocker={null}
          />
        </div>
      </Panel>

      {options && (
        <Panel title="Edit catalog" className="xl:col-span-2">
          <EvidenceCatalogForm
            evidenceId={evidence.id}
            rowVersion={evidence.rowVersion}
            initial={{
              evidenceType: evidence.evidenceType ?? "",
              sourceSystem: evidence.sourceSystem ?? "",
              collectionMethod: evidence.collectionMethod ?? "",
              collectedAt: day(evidence.collectedAt),
              ownerId: evidence.ownerId ?? "",
              reportingPeriodStart: day(evidence.reportingPeriodStart),
              reportingPeriodEnd: day(evidence.reportingPeriodEnd),
              expiresOn: day(evidence.expiresOn),
            }}
            description={evidence.description ?? ""}
            labels={evidence.labels.join(", ")}
            options={options}
          />
        </Panel>
      )}
    </div>
  );
}

async function RelationshipsTab({ detail, ctx }: { detail: EvidenceDetail; ctx: RequestContext }) {
  const { evidence, links } = detail;
  const targets: LinkTarget[] = detail.can.link
    ? (await listEvidenceLinkTargets(ctx, evidence.id)).map((t) => ({ type: t.type, label: SUBJECT_NOUN[t.type] ?? label(t.type), options: t.options, roles: roleOptions(t.roles) }))
    : [];
  return (
    <div className="space-y-3">
      <Panel title="Records this document supports" actions="The purpose of the document is recorded on each link">
        {links.hidden > 0 && (
          <div className="p-3">
            <Alert tone="info">{links.hidden} linked record(s) not visible to you.</Alert>
          </div>
        )}
        {links.rows.length === 0 ? (
          <EmptyState title="No linked records you can see" />
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Record", "Kind", "Purpose", "Required", "Linked"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {links.rows.map((l) => (
                <tr key={l.linkId}>
                  <td className="td">
                    <Link className="link font-mono text-xs" href={l.href}>{l.label}</Link> {l.title}
                  </td>
                  <td className="td">{SUBJECT_NOUN[l.type] ?? label(l.type)}</td>
                  <td className="td">{label(l.role)}</td>
                  <td className="td">{l.required ? "Yes" : "No"}</td>
                  <td className="td whitespace-nowrap">{fmtDate(l.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      {targets.length > 0 && (
        <Panel title="Link to another record" actions="Reuse this document instead of uploading it again">
          <EvidenceLinkToRecordForm evidenceId={evidence.id} targets={targets} />
        </Panel>
      )}
    </div>
  );
}

async function HistoryTab({ ctx, evidenceId }: { ctx: RequestContext; evidenceId: string }) {
  const events = await listEvidenceActivity(ctx, evidenceId);
  return (
    <Panel title="History" actions="Audit events for this document, newest first. The audit record is append-only.">
      {events.length === 0 ? (
        <EmptyState title="No events recorded" />
      ) : (
        <table className="w-full border-collapse">
          <thead>
            <tr>{["When", "Who", "Action", "Change", "Rationale"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id}>
                <td className="td whitespace-nowrap">{fmtDateTime(e.occurredAt)}</td>
                <td className="td whitespace-nowrap">{e.actorLabel.replace(/ <.*>$/, "")}</td>
                <td className="td whitespace-nowrap font-mono text-xs">{e.action}</td>
                <td className="td"><ChangeSummary previous={e.previousValues} next={e.newValues} /></td>
                <td className="td">{e.rationale ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
