import Link from "next/link";
import { Alert, EmptyState, PageHeader } from "@/components/ui";
import { fmtDateTime, qs } from "@/lib/format";
import { listAuditEvents } from "@/server/audit/query";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { AppError } from "@/server/errors";

export type Params = Record<string, string | string[] | undefined>;

/**
 * Organization audit history with filters. `recordTypes` with one entry fixes the record type
 * (the exception module's view); with `restricted`, the history shows only those record types (a
 * blade's change history). The caller still needs audit.view.
 */
export async function AuditHistory({
  basePath,
  title,
  description,
  recordTypes,
  restricted = false,
  searchParams,
}: {
  basePath: string;
  title: string;
  description: string;
  recordTypes: string[];
  restricted?: boolean;
  searchParams: Promise<Params>;
}) {
  const ctx = await getContext();
  if (!can(ctx, "audit.view")) return <Alert tone="error">You are not authorized to view the organization audit history.</Alert>;

  const raw = await searchParams;
  const params: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const value = Array.isArray(v) ? v[0] : v;
    if (value) params[k] = value;
  }
  const fixedType = recordTypes.length === 1 ? recordTypes[0] : undefined;
  if (fixedType) delete params.recordType;

  let result: Awaited<ReturnType<typeof listAuditEvents>> | null = null;
  try {
    result = await listAuditEvents(ctx, fixedType ? { ...params, recordType: fixedType } : params, restricted ? recordTypes : undefined);
  } catch (e) {
    if (!(e instanceof AppError && e.code === "VALIDATION")) throw e;
  }
  const totalPages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;

  return (
    <>
      <PageHeader title={title} description={description} />
      <form method="get" action={basePath} className="panel mb-3 grid grid-cols-2 gap-2 p-3 md:grid-cols-5" aria-label="Filter audit history">
        <div>
          <label className="label" htmlFor="q">Record or actor</label>
          <input id="q" name="q" type="search" className="input" defaultValue={params.q ?? ""} placeholder="CYB-2026-0001 or a name" />
        </div>
        {!fixedType && (
          <div>
            <label className="label" htmlFor="recordType">Record type</label>
            <select id="recordType" name="recordType" className="input" defaultValue={params.recordType ?? ""}>
              <option value="">Any</option>
              {recordTypes.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        )}
        <div>
          <label className="label" htmlFor="actorType">Actor</label>
          <select id="actorType" name="actorType" className="input" defaultValue={params.actorType ?? ""}>
            <option value="">People and services</option>
            <option value="USER">People</option>
            <option value="SYSTEM">System services</option>
            <option value="INTEGRATION">Integrations</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="action">Action starts with</label>
          <input id="action" name="action" className="input" defaultValue={params.action ?? ""} placeholder="risk. or assessment.approved" />
        </div>
        <div className="flex items-end gap-2">
          <button type="submit" className="btn btn-primary">Apply filters</button>
          <Link href={basePath} className="btn">Clear</Link>
        </div>
      </form>

      {!result ? (
        <Alert tone="error">One of the filters is not valid. Clear the filters to continue.</Alert>
      ) : (
        <div className="panel">
          <div className="flex items-center justify-between border-b border-line px-3 py-1.5 text-muted">
            <span>{result.total} {result.total === 1 ? "event" : "events"}</span>
            <span>Page {result.page} of {totalPages}</span>
          </div>
          {result.total === 0 ? (
            <EmptyState title="No audit events match these filters" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr>{["When", "Actor", "Action", "Record", "Rationale", "Change"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {result.rows.map((e) => (
                    <tr key={e.id} className="align-top hover:bg-surface-2">
                      <td className="td whitespace-nowrap">{fmtDateTime(e.occurredAt)}</td>
                      <td className="td">
                        {e.actorLabel}
                        {e.actorType !== "USER" && (
                          <span className="ml-1 rounded border border-line bg-surface-2 px-1 text-[10px] font-semibold uppercase text-muted" title={`Service identity: ${e.serviceIdentity ?? "unknown"}. Not a person.`}>
                            {e.actorType === "SYSTEM" ? "System" : "Integration"}
                          </span>
                        )}
                      </td>
                      <td className="td font-mono text-xs">{e.action}</td>
                      <td className="td">
                        {e.recordType}
                        {e.recordLabel && <span className="ml-1 font-mono text-xs text-muted">{e.recordLabel}</span>}
                      </td>
                      <td className="td max-w-xs">{e.rationale ?? <span className="text-muted">—</span>}</td>
                      <td className="td">
                        {e.previousValues || e.newValues ? (
                          <details>
                            <summary className="cursor-pointer text-accent">View values</summary>
                            <pre className="mt-1 max-w-md overflow-x-auto whitespace-pre-wrap text-xs">{JSON.stringify({ previous: e.previousValues, new: e.newValues }, null, 2)}</pre>
                          </details>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {totalPages > 1 && (
            <nav aria-label="Pagination" className="flex items-center justify-end gap-2 px-3 py-2">
              {result.page > 1 && <Link className="btn h-7" href={`${basePath}${qs({ ...params, page: result.page - 1 })}`}>Previous</Link>}
              {result.page < totalPages && <Link className="btn h-7" href={`${basePath}${qs({ ...params, page: result.page + 1 })}`}>Next</Link>}
            </nav>
          )}
        </div>
      )}
    </>
  );
}
