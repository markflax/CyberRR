import type { Metadata } from "next";
import { CreateUnitForm, EditUnit } from "@/components/OrganizationAdmin";
import { Alert, PageHeader, Panel } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { listOrganizationStructure } from "@/server/domains/organization/service";

export const metadata: Metadata = { title: "Organization Structure" };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default async function OrganizationStructurePage() {
  const ctx = await getContext();
  if (!can(ctx, "config.manage")) return <Alert tone="error">You are not authorized to manage the organization structure.</Alert>;
  let structure: Awaited<ReturnType<typeof listOrganizationStructure>>;
  try {
    structure = await listOrganizationStructure(ctx);
  } catch (e) {
    if (e instanceof AppError && e.code === "FORBIDDEN") return <Alert tone="error">The organization structure is managed by administrators with organization-wide access.</Alert>;
    throw e;
  }
  const { legalEntities, regions, businessUnits } = structure;
  const leOptions = legalEntities.map((l) => ({ id: l.id, name: l.name }));
  const regionOptions = regions.map((r) => ({ id: r.id, name: r.name }));
  const unitFields = [
    { key: "name" as const, label: "Name" },
    { key: "legalEntityId" as const, label: "Legal entity", options: leOptions },
    { key: "regionId" as const, label: "Region", options: regionOptions },
  ];

  return (
    <>
      <PageHeader
        title="Organization Structure"
        description="Legal entities, regions and business units. Records are placed in them, and users can be limited to them. Nothing here is deleted, because records and scope assignments refer to it; every change is recorded in audit history."
      />
      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title={`Business units (${businessUnits.length})`} className="xl:col-span-2">
          <div data-testid="business-units">
            {businessUnits.map((b) => (
              <EditUnit key={b.id} change="updateBusinessUnit" noun="business unit" row={b} fields={unitFields}>
                <div className="font-medium">{b.name}</div>
                <div className="text-xs text-muted">
                  {b.legalEntity?.name ?? "No legal entity"} · {b.region?.name ?? "No region"} · {plural(b._count.risks, "risk", "risks")}, {plural(b._count.assets, "asset", "assets")},{" "}
                  {plural(b._count.businessProcesses, "process", "processes")}, {plural(b._count.scopeAssignments, "scope assignment", "scope assignments")}
                </div>
              </EditUnit>
            ))}
          </div>
          <CreateUnitForm change="createBusinessUnit" noun="business unit" fields={unitFields} />
        </Panel>
        <Panel title={`Legal entities (${legalEntities.length})`}>
          {legalEntities.map((l) => (
            <EditUnit key={l.id} change="updateLegalEntity" noun="legal entity" row={l} fields={[{ key: "name", label: "Name" }, { key: "country", label: "Country" }]}>
              <div className="font-medium">{l.name}</div>
              <div className="text-xs text-muted">
                {l.country ?? "Country not recorded"} · {plural(l._count.businessUnits, "business unit", "business units")}
              </div>
            </EditUnit>
          ))}
          <CreateUnitForm change="createLegalEntity" noun="legal entity" fields={[{ key: "name", label: "Name" }, { key: "country", label: "Country" }]} />
        </Panel>
        <Panel title={`Regions (${regions.length})`}>
          {regions.map((r) => (
            <EditUnit key={r.id} change="updateRegion" noun="region" row={r} fields={[{ key: "name", label: "Name" }]}>
              <div className="font-medium">{r.name}</div>
              <div className="text-xs text-muted">{plural(r._count.businessUnits, "business unit", "business units")}</div>
            </EditUnit>
          ))}
          <CreateUnitForm change="createRegion" noun="region" fields={[{ key: "name", label: "Name" }]} />
        </Panel>
      </div>
    </>
  );
}
