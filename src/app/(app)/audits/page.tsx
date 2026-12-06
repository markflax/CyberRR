import type { Metadata } from "next";
import Link from "next/link";
import { FilterSelect } from "@/components/FilterSelect";
import { FilterPanel } from "@/components/register/RegisterFilters";
import { RegisterTable } from "@/components/register/RegisterTable";
import { Alert, EmptyState, PageHeader, StatusBadge } from "@/components/ui";
import { fmtDate, label, qs } from "@/lib/format";
import { flatParams, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";
import { AUDIT_REQUEST_COLUMNS } from "@/server/domains/audit-engagement/schemas";
import { listAuditEngagements, listAuditRequests } from "@/server/domains/audit-engagement/service";

export const metadata: Metadata = { title: "Audit engagements" };

const PATH = "/audits";

function requestFiltersActive(params: Record<string, string | undefined>) {
  return !!(params.openRequests || params.overdueRequests || params.pendingReview);
}

const ENGAGEMENT_COLUMNS = [
  { key: "engagementNumber", label: "Engagement ID", required: true },
  { key: "name", label: "Name" },
  { key: "status", label: "Status" },
  { key: "auditorFirm", label: "Auditor firm" },
  { key: "owner", label: "Owner" },
  { key: "requests", label: "Requests" },
] as const;

export default async function AuditEngagementsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getContext();
  if (!can(ctx, "audit.engagement.view")) {
    return <Alert tone="error">Your role does not include viewing audit engagements.</Alert>;
  }
  const params = flatParams(await searchParams);
  const showRequests = requestFiltersActive(params);
  let error: string | null = null;
  let engagementResult: Awaited<ReturnType<typeof listAuditEngagements>> | null = null;
  let requestResult: Awaited<ReturnType<typeof listAuditRequests>> | null = null;
  try {
    if (showRequests) requestResult = await listAuditRequests(ctx, params);
    else engagementResult = await listAuditEngagements(ctx, params);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") {
      error = "One of the filters in the address is not valid.";
    } else throw e;
  }
  const canManage = can(ctx, "audit.engagement.manage");
  const href = (overrides: Record<string, string | number | undefined>) => `${PATH}${qs({ ...params, ...overrides })}`;

  if (showRequests && requestResult) {
    const totalPages = Math.max(1, Math.ceil(requestResult.total / requestResult.pageSize));
    return (
      <>
        <PageHeader
          title="Audit requests"
          description="Provided-by-client requests matching the dashboard filter."
          actions={
            <>
              <Link className="btn" href="/reporting/audits">
                Audit readiness dashboard
              </Link>
              <Link className="btn" href={PATH}>
                All engagements
              </Link>
            </>
          }
        />
        {error && <Alert tone="error">{error}</Alert>}
        <RegisterTable
          noun={["request", "requests"]}
          total={requestResult.total}
          page={requestResult.page}
          totalPages={totalPages}
          columns={AUDIT_REQUEST_COLUMNS}
          sort={params.sort ?? "dueOn"}
          dir={(params.dir as "asc" | "desc") ?? "asc"}
          hrefFor={href}
          rows={requestResult.rows}
          rowKey={(r) => r.id}
          cell={(row, key) => {
            switch (key) {
              case "requestNumber":
                return (
                  <td className="td whitespace-nowrap font-mono text-xs">
                    <Link className="link" href={`${PATH}/requests/${row.requestNumber}`}>
                      {row.requestNumber}
                    </Link>
                  </td>
                );
              case "title":
                return (
                  <td className="td min-w-56">
                    <Link className="hover:underline" href={`${PATH}/requests/${row.requestNumber}`}>
                      {row.title}
                    </Link>
                  </td>
                );
              case "engagement":
                return (
                  <td className="td whitespace-nowrap">
                    <Link className="link" href={`${PATH}/${row.engagement.engagementNumber}`}>
                      {row.engagement.engagementNumber}
                    </Link>
                  </td>
                );
              case "submissionStatus":
                return (
                  <td className="td">
                    <StatusBadge value={row.submissionStatus} />
                  </td>
                );
              case "reviewStatus":
                return <td className="td">{label(row.reviewStatus)}</td>;
              case "dueOn":
                return <td className="td whitespace-nowrap">{fmtDate(row.dueOn)}</td>;
              case "owner":
                return <td className="td whitespace-nowrap">{row.owner.name}</td>;
              case "evidence":
                return <td className="td tabular-nums">{row._count.evidenceLinks}</td>;
              default:
                return <td className="td" />;
            }
          }}
          empty={<EmptyState title="No audit requests">No requests match these filters.</EmptyState>}
        />
      </>
    );
  }

  const totalPages = engagementResult ? Math.max(1, Math.ceil(engagementResult.total / engagementResult.pageSize)) : 1;

  return (
    <>
      <PageHeader
        title="Audit engagements"
        description="Internal and external audit engagements with provided-by-client request tracking."
        actions={
          <>
            <Link className="btn" href="/reporting/audits">
              Audit readiness dashboard
            </Link>
            {canManage && (
              <Link className="btn btn-primary" href={`${PATH}/new`}>
                New engagement
              </Link>
            )}
          </>
        }
      />
      <FilterPanel
        action={PATH}
        label="Filter engagements"
        search={{ value: params.q, placeholder: "ID, name or auditor firm" }}
        hidden={{ sort: params.sort, dir: params.dir, status: params.status }}
        chips={[]}
      >
        <FilterSelect
          name="status"
          labelText="Status"
          value={params.status}
          options={[
            ["PLANNED", "Planned"],
            ["IN_PROGRESS", "In progress"],
            ["FIELDWORK_COMPLETE", "Fieldwork complete"],
            ["CLOSED", "Closed"],
          ]}
        />
      </FilterPanel>
      {error && <Alert tone="error">{error}</Alert>}
      {engagementResult && (
        <RegisterTable
          noun={["engagement", "engagements"]}
          total={engagementResult.total}
          page={engagementResult.page}
          totalPages={totalPages}
          columns={ENGAGEMENT_COLUMNS}
          sort="engagementNumber"
          dir="desc"
          hrefFor={href}
          rows={engagementResult.rows}
          rowKey={(r) => r.id}
          cell={(row, key) => {
            switch (key) {
              case "engagementNumber":
                return (
                  <td className="td whitespace-nowrap font-mono text-xs">
                    <Link className="link" href={`${PATH}/${row.engagementNumber}`}>
                      {row.engagementNumber}
                    </Link>
                  </td>
                );
              case "name":
                return (
                  <td className="td min-w-56">
                    <Link className="hover:underline" href={`${PATH}/${row.engagementNumber}`}>
                      {row.name}
                    </Link>
                  </td>
                );
              case "status":
                return (
                  <td className="td">
                    <StatusBadge value={row.status} />
                  </td>
                );
              case "auditorFirm":
                return <td className="td">{row.auditorFirm}</td>;
              case "owner":
                return <td className="td whitespace-nowrap">{row.owner.name}</td>;
              case "requests":
                return <td className="td tabular-nums">{row._count.requests}</td>;
              default:
                return <td className="td" />;
            }
          }}
          empty={
            <EmptyState title="No audit engagements">
              {canManage ? (
                <Link className="link" href={`${PATH}/new`}>
                  Create the first engagement
                </Link>
              ) : (
                "No engagements are visible to you."
              )}
            </EmptyState>
          }
        />
      )}
    </>
  );
}