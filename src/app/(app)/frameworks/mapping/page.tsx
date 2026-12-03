import type { Metadata } from "next";
import Link from "next/link";
import { FilterSelect } from "@/components/FilterSelect";
import { ExportButton } from "@/components/register/ExportButton";
import { Alert, Badge, EmptyState, PageHeader, Panel, StatusBadge } from "@/components/ui";
import { fmtDate, label } from "@/lib/format";
import { COVERAGE_CLASS, COVERAGE_LABEL, COVERAGE_OPTIONS, MAPPING_STATUSES } from "@/lib/frameworks";
import { flatParams, type SearchParams } from "@/lib/register";
import { getContext } from "@/server/auth/session";
import { AppError } from "@/server/errors";
import { getMappingMatrix } from "@/server/domains/framework/mapping";

export const metadata: Metadata = { title: "Framework Mapping" };

export default async function FrameworkMappingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = flatParams(await searchParams);
  const ctx = await getContext();
  let data: Awaited<ReturnType<typeof getMappingMatrix>>;
  try {
    data = await getMappingMatrix(ctx, params);
  } catch (e) {
    if (e instanceof AppError && e.code === "VALIDATION") {
      return (
        <>
          <PageHeader title="Framework Mapping" />
          <Alert tone="error">The filters are not valid. <Link className="link" href="/frameworks/mapping">Clear them</Link>.</Alert>
        </>
      );
    }
    throw e;
  }
  const { frameworks, matrix, rows, filters } = data;
  return (
    <>
      <PageHeader
        title="Framework Mapping"
        description="Which controls are mapped to which framework requirements, with the coverage each mapping claims. Mappings are made from a requirement and approved by someone independent of the mapping."
        actions={data.can.export && <ExportButton href="/api/v1/frameworks/mappings/export" params={{ ...filters, current: filters.current }} />}
      />
      <Alert tone="info">
        <span data-testid="mapping-disclaimer">{data.disclaimer}</span> A mapping records that a control is intended to address a requirement; whether the control works is shown by its tests and evidence.
      </Alert>
      <div className="mt-3 space-y-3">
        <Panel title="Matrix: active versions" actions="Strongest approved coverage per framework; open drafts and reviews counted separately">
          {frameworks.length === 0 || matrix.length === 0 ? (
            <EmptyState title={frameworks.length === 0 ? "No framework has an active version" : "No control is mapped yet"}>
              Mappings are made from a requirement in the <Link className="link" href="/frameworks">Framework Library</Link>.
            </EmptyState>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse" data-testid="mapping-matrix">
                <thead>
                  <tr>
                    <th scope="col" className="th">Control</th>
                    {frameworks.map((f) => (
                      <th key={f.id} scope="col" className="th">
                        {f.name}
                        <span className="block font-normal text-muted">{f.versions[0]?.label}{f.applicability ? ` · ${label(f.applicability.status).toLowerCase()}` : " · applicability not decided"}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matrix.map((r) => (
                    <tr key={r.control.id} data-control={r.control.controlCode}>
                      <th scope="row" className="td text-left font-normal">
                        <Link className="link font-mono text-xs" href={`/controls/${r.control.controlCode}`}>{r.control.controlCode}</Link> {r.control.name}
                      </th>
                      {r.cells.map((c) => (
                        <td key={c.frameworkId} className="td">
                          {c.strongest ? <Badge className={COVERAGE_CLASS[c.strongest]}>{COVERAGE_LABEL[c.strongest]}</Badge> : <span className="text-muted">Not mapped</span>}
                          {c.approved > 0 && <span className="ml-1 text-xs text-muted">{c.approved} approved</span>}
                          {c.open > 0 && <span className="ml-1 text-xs text-moderate">{c.open} open</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <form className="flex flex-wrap items-end gap-2" action="/frameworks/mapping">
          <FilterSelect name="framework" labelText="Framework" value={filters.framework} options={frameworks.map((f) => [f.key, f.name] as const)} />
          <FilterSelect name="status" labelText="Status" value={filters.status} options={MAPPING_STATUSES.map((s) => [s, label(s)] as const)} />
          <FilterSelect name="coverage" labelText="Coverage" value={filters.coverage} options={COVERAGE_OPTIONS.map((o) => [o.id, o.name] as const)} />
          <div>
            <label className="label" htmlFor="f-current">Versions</label>
            <select id="f-current" name="current" defaultValue={filters.current} className="input">
              <option value="yes">Active versions only</option>
              <option value="all">Include superseded versions</option>
            </select>
          </div>
          <div className="min-w-56">
            <label className="label" htmlFor="f-q">Search</label>
            <input id="f-q" name="q" defaultValue={filters.q ?? ""} className="input" placeholder="Control or requirement" />
          </div>
          {filters.controlId && <input type="hidden" name="controlId" value={filters.controlId} />}
          <button type="submit" className="btn">Filter</button>
          <Link className="link" href="/frameworks/mapping">Clear</Link>
        </form>

        <Panel title="Mapping register" actions={`${rows.length}${rows.length === 500 ? " (first 500)" : ""} mapping${rows.length === 1 ? "" : "s"}`}>
          {rows.length === 0 ? (
            <EmptyState title="No mappings match" />
          ) : (
            <table className="w-full border-collapse" data-testid="mapping-register">
              <thead>
                <tr>{["Control", "Framework", "Requirement", "Coverage", "Status", "Approved", ""].map((h, i) => <th key={h || i} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.id}>
                    <td className="td"><Link className="link font-mono text-xs" href={`/controls/${m.control.controlCode}`}>{m.control.controlCode}</Link> {m.control.name}</td>
                    <td className="td">
                      {m.requirement.frameworkVersion.framework.name} <span className="text-muted">{m.requirement.frameworkVersion.label}</span>
                      {m.requirement.frameworkVersion.status !== "ACTIVE" && <span className="ml-1 text-xs text-muted">(superseded)</span>}
                    </td>
                    <td className="td">
                      <Link className="link font-mono text-xs" href={`/frameworks/${m.requirement.frameworkVersion.framework.key}/requirements/${m.requirement.id}`}>{m.requirement.identifier}</Link> {m.requirement.title}
                    </td>
                    <td className="td"><Badge className={COVERAGE_CLASS[m.coverage]}>{COVERAGE_LABEL[m.coverage]}</Badge></td>
                    <td className="td"><StatusBadge value={m.status} /></td>
                    <td className="td whitespace-nowrap">{m.approvedAt ? fmtDate(m.approvedAt) : "—"}</td>
                    <td className="td"><Link className="link" href={`/frameworks/mapping/${m.id}`}>Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </>
  );
}
