import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { ContractClauseForm, LegalSignOffForm } from "@/components/VendorG24Forms";
import { Alert, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { CONTRACT_DISCLAIMER, contractClauseLabel, contractClauseStatusLabel } from "@/lib/vendor-contract";
import { getContext } from "@/server/auth/session";
import { canOnVendor } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { getVendorContractDetail } from "@/server/domains/vendor/contracts/service";

type Props = { params: Promise<{ contractNumber: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await params).contractNumber };
}

export default async function VendorContractDetailPage({ params }: Props) {
  const { contractNumber } = await params;
  const ctx = await getContext();
  let detail: Awaited<ReturnType<typeof getVendorContractDetail>>;
  try {
    detail = await getVendorContractDetail(ctx, contractNumber);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const { contract, clauses } = detail;
  const canManage = canOnVendor(ctx, "vendor.manage", contract.vendor);
  const canLegal = ctx.roles.includes("LEGAL_REVIEWER");

  return (
    <>
      <Breadcrumbs items={[{ label: "Contract Reviews", href: "/vendors/contracts" }, { label: contractNumber }]} />
      <PageHeader
        title={contractNumber}
        description={
          <>
            {CONTRACT_DISCLAIMER}{" "}
            <Link className="link" href={`/vendors/inventory/${contract.vendor.vendorNumber}`}>
              {contract.vendor.legalName} ({contract.vendor.vendorNumber})
            </Link>
          </>
        }
      />
      <Panel>
        <dl className="mb-4 grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted">Contract end</dt>
            <dd>{contract.contractEndDate ? fmtDate(contract.contractEndDate) : "Not recorded"}</dd>
          </div>
          <div>
            <dt className="text-muted">Renewal</dt>
            <dd>{contract.renewalDate ? fmtDate(contract.renewalDate) : "Not recorded"}</dd>
          </div>
          <div>
            <dt className="text-muted">Expiry (derived)</dt>
            <dd>
              <StatusBadge value={contract.expiry === "NOT_RECORDED" ? "Not recorded" : contract.expiry.replace("_", " ")} />
            </dd>
          </div>
          <div>
            <dt className="text-muted">Legal sign-off</dt>
            <dd>
              {contract.legalSignOffAt
                ? `${fmtDateTime(contract.legalSignOffAt)} by ${contract.legalSignOffBy?.name ?? "unknown"}`
                : "Not recorded"}
            </dd>
          </div>
        </dl>
        {!contract.canAdvanceOnboarding && contract.advanceBlockReason && (
          <Alert tone="warning">{contract.advanceBlockReason}</Alert>
        )}
        <h2 className="mb-2 text-lg font-semibold">Security checklist</h2>
        {clauses.map((c) => (
          <div key={c.requirement}>
            <ContractClauseForm
              contractNumber={contractNumber}
              requirement={c.requirement}
              rowVersion={c.rowVersion}
              currentStatus={c.status}
              canManage={canManage}
              canLegal={canLegal}
            />
            {c.status && (
              <p className="pb-2 text-xs text-muted">
                Recorded as {contractClauseStatusLabel(c.status)} ({contractClauseLabel(c.requirement)})
              </p>
            )}
          </div>
        ))}
        <LegalSignOffForm contractNumber={contractNumber} rowVersion={contract.rowVersion} canLegal={canLegal} signed={!!contract.legalSignOffAt} />
      </Panel>
    </>
  );
}