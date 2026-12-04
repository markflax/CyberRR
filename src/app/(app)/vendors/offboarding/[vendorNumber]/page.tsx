import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { OffboardingItemForms } from "@/components/VendorG24Forms";
import { PageHeader, Panel } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { vendorAccessFields } from "@/lib/vendor-access";
import { getContext } from "@/server/auth/session";
import { canOnVendor } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { getVendorByNumber } from "@/server/domains/vendor/service";
import { getVendorOffboardingDetail } from "@/server/domains/vendor/offboarding/service";

type Props = { params: Promise<{ vendorNumber: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `Offboarding ${(await params).vendorNumber}` };
}

export default async function VendorOffboardingDetailPage({ params }: Props) {
  const { vendorNumber } = await params;
  const ctx = await getContext();
  let data: Awaited<ReturnType<typeof getVendorOffboardingDetail>>;
  let vendor;
  try {
    [data, vendor] = await Promise.all([getVendorOffboardingDetail(ctx, vendorNumber), getVendorByNumber(ctx, vendorNumber)]);
  } catch (e) {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  }
  const off = data.offboarding!;
  const canManage = canOnVendor(ctx, "vendor.manage", vendorAccessFields(vendor));

  return (
    <>
      <Breadcrumbs items={[{ label: "Offboarding", href: "/vendors/offboarding" }, { label: vendorNumber }]} />
      <PageHeader
        title={`Offboarding ${vendorNumber}`}
        description={
          <>
            Complete and validate each step. You cannot validate work you reported complete.{" "}
            <Link className="link" href={`/vendors/inventory/${vendorNumber}`}>
              {vendor.legalName}
            </Link>
          </>
        }
      />
      <Panel>
        <p className="mb-4 text-sm text-muted">
          Started {fmtDateTime(off.startedAt)} by {off.startedBy.name}
        </p>
        {off.items.map((item) => (
          <OffboardingItemForms
            key={item.kind}
            vendorNumber={vendorNumber}
            kind={item.kind}
            rowVersion={item.rowVersion}
            status={item.status}
            isAssignee={item.assignedOwnerId === ctx.userId}
            canManage={canManage}
          />
        ))}
      </Panel>
    </>
  );
}