import Link from "next/link";
import type { EvidenceSubjectType } from "@/generated/prisma/enums";
import { EvidenceDocumentActions } from "@/components/EvidenceForms";
import { Markdown } from "@/components/Markdown";
import { fmtBytes, fmtDate, fmtDateTime, label } from "@/lib/format";
import { isoDay } from "@/server/validation";
import type { EvidenceDocumentView } from "@/server/domains/evidence/service";
import { supersedeBlocker } from "@/server/domains/evidence/rules";
import { ExpiryBadge, ReviewBadge } from "./badges";

const SCAN_NOTE: Record<string, string> = {
  NOT_SCANNED: "Not scanned: no malware scanner is configured",
  CLEAN: "Scanned: clean",
};

/**
 * One document as a record's evidence tab shows it: catalog facts, the latest version, its history,
 * and the actions the server allows. The same card serves every kind of record.
 */
export function EvidenceDocumentCard({
  doc,
  subject,
  frozen,
  frozenMessage,
  can,
  downloadUrl,
  versionUploadUrl,
}: {
  doc: EvidenceDocumentView;
  subject: { type: EvidenceSubjectType; id: string };
  frozen: boolean;
  frozenMessage: string;
  can: { add: boolean; manage: boolean };
  downloadUrl: (version: number) => string;
  versionUploadUrl: string;
}) {
  const latest = doc.versions[0];
  const superseded = doc.supersededAt !== null;
  const blocker = doc.lockedElsewhere && !frozen ? "This document supports a record that is closed to changes, so it cannot be superseded." : supersedeBlocker(doc, { frozen, frozenMessage });
  return (
    <section className="space-y-2 border-b border-line p-3 last:border-b-0" aria-label={`Evidence: ${doc.title}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold">{doc.title}</h3>
        <Link className="font-mono text-xs text-accent underline" href={`/evidence/${doc.evidenceNumber}`}>{doc.evidenceNumber}</Link>
        <span className="text-xs text-muted">{label(doc.role)}</span>
        <span className="text-xs text-muted">{label(doc.classification)}</span>
        {doc.required && <span className="rounded border border-line px-1 text-xs">Required</span>}
        {doc.legalHold && <span className="rounded border border-moderate/40 bg-moderate-bg px-1 text-xs text-moderate">Legal hold</span>}
        {superseded && <span className="rounded border border-line px-1 text-xs">Superseded</span>}
        <ReviewBadge status={doc.reviewStatus} version={doc.reviewedVersion} />
        <ExpiryBadge state={doc.expiry} expiresOn={doc.expiresOn} />
        {doc.linkCount > 1 && <span className="text-xs text-muted">Supports {doc.linkCount} records</span>}
      </div>
      {doc.description && <p className="text-muted">{doc.description}</p>}
      {doc.labels.length > 0 && <p className="text-xs text-muted">Labels: {doc.labels.join(", ")}</p>}
      {superseded && <p className="text-xs text-muted">Superseded {fmtDate(doc.supersededAt)} by {doc.supersededBy?.name}: {doc.supersededReason}</p>}
      {doc.retainUntil && <p className="text-xs text-muted">Keep until {fmtDate(doc.retainUntil)}</p>}
      {doc.lockedElsewhere && !superseded && <p className="text-xs text-muted">Another record this document supports is closed to changes, so it takes no new versions.</p>}
      {latest && (
        <div className="rounded border border-line p-2">
          <p className="text-xs text-muted">Version {latest.version}, {fmtDateTime(latest.createdAt)}, {latest.createdBy.name}</p>
          {latest.contentKind === "FILE" && (
            <p>
              <a className="text-accent underline" href={downloadUrl(latest.version)}>
                Download {latest.fileName}
              </a>{" "}
              <span className="text-xs text-muted">
                {fmtBytes(latest.sizeBytes)}, SHA-256 {latest.sha256?.slice(0, 12)}…, {SCAN_NOTE[latest.scanStatus] ?? ""}
              </span>
            </p>
          )}
          {latest.contentKind === "NOTE" && latest.body && <Markdown source={latest.body} />}
          {latest.contentKind === "LINK" && latest.externalUrl && (
            <p>
              <a className="break-all text-accent underline" href={latest.externalUrl} target="_blank" rel="noopener noreferrer nofollow">{latest.externalUrl}</a>{" "}
              <span className="text-xs text-muted">External link, not checked by the platform</span>
            </p>
          )}
        </div>
      )}
      {doc.versions.length > 1 && (
        <details>
          <summary className="cursor-pointer text-xs">Version history ({doc.versions.length})</summary>
          <ul className="mt-1 space-y-1 text-xs">
            {doc.versions.map((v) => (
              <li key={v.id}>
                Version {v.version}, {fmtDateTime(v.createdAt)}, {v.createdBy.name}
                {v.changeNote ? `: ${v.changeNote}` : ""}
                {v.contentKind === "FILE" && (
                  <>
                    {" "}
                    <a className="text-accent underline" href={downloadUrl(v.version)}>Download {v.fileName}</a>
                  </>
                )}
                {v.contentKind === "LINK" && <> {v.externalUrl}</>}
                {v.contentKind === "NOTE" && <> Note, {v.body?.length ?? 0} characters</>}
              </li>
            ))}
          </ul>
        </details>
      )}
      <EvidenceDocumentActions
        subject={subject}
        versionUploadUrl={versionUploadUrl}
        evidenceId={doc.id}
        title={doc.title}
        rowVersion={doc.rowVersion}
        required={doc.required}
        legalHold={doc.legalHold}
        retainUntil={doc.retainUntil ? isoDay(doc.retainUntil) : ""}
        superseded={superseded}
        canAdd={can.add && !doc.lockedElsewhere}
        canManage={can.manage}
        supersedeBlocker={blocker}
      />
    </section>
  );
}
