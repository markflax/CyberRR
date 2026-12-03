import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/PrintButton";
import { SOA_APPLICABILITY_LABEL, SOA_DISCLAIMER, SOA_IMPLEMENTATION_LABEL, SOA_LICENSED_TEXT_NOTE } from "@/lib/soa";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getSoaPrint } from "@/server/domains/soa/service";

type Props = { params: Promise<{ soaId: string }>; searchParams: Promise<{ version?: string }> };

export const metadata: Metadata = { title: "Statement of Applicability (print)" };

const list = (items: string[], hidden: number) => [items.join("; "), hidden ? `${hidden} not visible to you` : ""].filter(Boolean).join("; ") || "—";

/**
 * A version of a statement laid out for printing or saving as PDF from the browser, outside the
 * application shell. Requires soa.export, like the CSV, and is audited each time it is opened.
 */
export default async function SoaPrintPage({ params, searchParams }: Props) {
  const { soaId } = await params;
  const { version } = await searchParams;
  const ctx = await getContext();
  let data: Awaited<ReturnType<typeof getSoaPrint>>;
  try {
    data = await getSoaPrint(ctx, soaId, version === undefined ? {} : { version });
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { content, entries, approval } = data;
  return (
    <main className="mx-auto max-w-[1400px] p-6 text-[12px] print:p-0">
      <div className="mb-4 flex gap-2 print:hidden">
        <PrintButton />
        <Link className="btn" href={`/soa/${soaId}`}>Back to the statement</Link>
      </div>
      <header className="mb-4 space-y-1">
        <h1 className="text-xl font-semibold">{content.soa.title}</h1>
        <p>Statement of Applicability · {content.framework.name} {content.framework.version}</p>
        <p data-testid="soa-print-approval">{approval ? `Version ${approval.version}, approved by ${approval.approvedBy} on ${approval.approvedOn}` : "Working copy: draft, not approved"}</p>
        <p className="whitespace-pre-wrap"><span className="font-semibold">Scope: </span>{content.soa.scopeStatement}</p>
        <p className="text-muted">{SOA_DISCLAIMER}</p>
        {content.licensedText === "excluded" && <p className="text-muted">{SOA_LICENSED_TEXT_NOTE}</p>}
        <p className="font-mono text-[10px] text-muted">Fingerprint {data.contentSha256}</p>
      </header>
      <table className="w-full border-collapse" data-testid="soa-print">
        <thead>
          <tr>
            {["Reference", "Title", "Applicability", "Justification", "Implementation", "Evidence", "Controls", "Owner", "Risks", "Review date"].map((h) => (
              <th key={h} scope="col" className="border border-line px-1 py-0.5 text-left align-bottom">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={`${e.source}:${e.reference}`} className="break-inside-avoid align-top">
              <td className="border border-line px-1 py-0.5 font-mono whitespace-nowrap">{e.reference}{e.source === "ORGANIZATION" ? " (organization)" : ""}</td>
              <td className="border border-line px-1 py-0.5">{e.title ?? "—"}</td>
              <td className="border border-line px-1 py-0.5">{e.applicability ? SOA_APPLICABILITY_LABEL[e.applicability] : "Not decided"}</td>
              <td className="border border-line px-1 py-0.5">{e.inclusionJustification ?? e.exclusionJustification ?? "—"}</td>
              <td className="border border-line px-1 py-0.5">{e.implementationStatus ? SOA_IMPLEMENTATION_LABEL[e.implementationStatus] : "—"}</td>
              <td className="border border-line px-1 py-0.5">{list(e.evidence.map((d) => `${d.number} ${d.title}`), e.hiddenEvidence)}</td>
              <td className="border border-line px-1 py-0.5">{e.controls.map((c) => c.code).join(", ") || "—"}</td>
              <td className="border border-line px-1 py-0.5">{e.owner?.name ?? "—"}</td>
              <td className="border border-line px-1 py-0.5">{list(e.risks.map((r) => `${r.number} ${r.title}`), e.hiddenRisks)}</td>
              <td className="border border-line px-1 py-0.5 whitespace-nowrap">{e.reviewDueOn ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
