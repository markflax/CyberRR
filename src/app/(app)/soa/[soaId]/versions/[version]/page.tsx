import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { RecordHeader, SummaryItem as Summary } from "@/components/record/RecordHeader";
import { Alert, Badge, EmptyState, Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { SOA_APPLICABILITY_LABEL, SOA_DISCLAIMER, SOA_IMPLEMENTATION_LABEL, SOA_LICENSED_TEXT_NOTE } from "@/lib/soa";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { SOA_DIFF_FIELD_LABEL } from "@/server/domains/soa/rules";
import { getSoaVersion } from "@/server/domains/soa/service";

type Props = { params: Promise<{ soaId: string; version: string }> };

export const metadata: Metadata = { title: "Published Statement of Applicability" };

const hidden = (n: number) => (n ? `${n} not visible to you` : "");
const shown = (v: string | null) => v ?? "—";

export default async function SoaVersionPage({ params }: Props) {
  const { soaId, version } = await params;
  const ctx = await getContext();
  let data: Awaited<ReturnType<typeof getSoaVersion>>;
  try {
    data = await getSoaVersion(ctx, soaId, version);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { soa: s, publication: p, content, entries, diff } = data;
  return (
    <>
      <Breadcrumbs items={[{ label: "Statement of Applicability", href: "/soa" }, { label: s.title, href: `/soa/${s.id}?tab=versions` }, { label: `Version ${p.version}` }]} />
      <RecordHeader
        identifier={`${content.framework.name} ${content.framework.version} · version ${p.version}`}
        testId="soa-version-header"
        badges={<Badge>Published</Badge>}
        title={content.soa.title}
        subtitle={content.soa.scopeStatement}
        summary={
          <>
            <Summary name="Approved">{fmtDateTime(p.publishedAt)}</Summary>
            <Summary name="Approved by">{p.publishedBy.name}</Summary>
            <Summary name="Entries">{content.entries.length}</Summary>
            <Summary name="Licensed text">{content.licensedText === "included" ? "Included" : "Left out"}</Summary>
            <Summary name="Fingerprint"><span className="font-mono text-xs">{p.contentSha256.slice(0, 12)}</span></Summary>
          </>
        }
        actions={
          data.can.export && (
            <div className="flex flex-wrap gap-2">
              <a className="btn" href={`/api/v1/soa/${s.id}/export?version=${p.version}`}>Export CSV</a>
              <a className="btn" href={`/soa/${s.id}/print?version=${p.version}`}>Print</a>
            </div>
          )
        }
      />
      <Alert tone="info">{SOA_DISCLAIMER} This version is immutable: it is shown exactly as it was approved.</Alert>
      {content.licensedText === "excluded" && <div className="mt-2"><Alert tone="warning">{SOA_LICENSED_TEXT_NOTE}</Alert></div>}

      <div className="mt-3 space-y-3">
        <Panel title={diff ? `Changes from version ${p.version - 1}` : "Changes"}>
          {!diff ? (
            <EmptyState title="This is the first published version" />
          ) : diff.statement.length === 0 && diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0 ? (
            <EmptyState title="No changes" />
          ) : (
            <div className="space-y-2 p-3" data-testid="soa-diff">
              {diff.statement.map((c) => (
                <p key={c.field}><span className="label">{SOA_DIFF_FIELD_LABEL[c.field]}</span> {shown(c.from)} → {shown(c.to)}</p>
              ))}
              {diff.added.length > 0 && <p><span className="label">Added</span> {diff.added.join(", ")}</p>}
              {diff.removed.length > 0 && <p><span className="label">Removed</span> {diff.removed.join(", ")}</p>}
              {diff.changed.length > 0 && (
                <table className="w-full border-collapse">
                  <thead>
                    <tr>{["Reference", "Field", "Before", "After"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {diff.changed.flatMap((c) =>
                      c.fields.map((f, i) => (
                        <tr key={`${c.reference}-${f.field}`} data-reference={c.reference}>
                          <td className="td font-mono">{i === 0 ? c.reference : ""}</td>
                          <td className="td">{SOA_DIFF_FIELD_LABEL[f.field]}</td>
                          <td className="td">{shown(f.from)}</td>
                          <td className="td">{shown(f.to)}</td>
                        </tr>
                      )),
                    )}
                  </tbody>
                </table>
              )}
              <p className="text-muted">{diff.unchanged} entr{diff.unchanged === 1 ? "y" : "ies"} unchanged.</p>
            </div>
          )}
        </Panel>
        <Panel title="Entries">
          <table className="w-full border-collapse" data-testid="soa-version-entries">
            <thead>
              <tr>{["Reference", "Title", "Applicability", "Justification", "Implementation", "Owner", "Controls", "Risks", "Evidence", "Review date"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={`${e.source}:${e.reference}`} data-reference={e.reference}>
                  <td className="td whitespace-nowrap font-mono">{e.reference}{e.source === "ORGANIZATION" && <Badge className="ml-1">Organization</Badge>}</td>
                  <td className="td">{e.title ?? <span className="text-muted">—</span>}</td>
                  <td className="td">{e.applicability ? SOA_APPLICABILITY_LABEL[e.applicability] : "Not decided"}</td>
                  <td className="td">{e.inclusionJustification ?? e.exclusionJustification ?? "—"}</td>
                  <td className="td">{e.implementationStatus ? SOA_IMPLEMENTATION_LABEL[e.implementationStatus] : "—"}</td>
                  <td className="td">{e.owner?.name ?? "—"}</td>
                  <td className="td">{e.controls.map((c) => c.code).join(", ") || "—"}</td>
                  <td className="td">{[e.risks.map((r) => r.number).join(", "), hidden(e.hiddenRisks)].filter(Boolean).join("; ") || "—"}</td>
                  <td className="td">{[e.evidence.map((d) => d.number).join(", "), hidden(e.hiddenEvidence)].filter(Boolean).join("; ") || "—"}</td>
                  <td className="td whitespace-nowrap">{e.reviewDueOn ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    </>
  );
}
