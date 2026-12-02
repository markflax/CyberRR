import type { Metadata } from "next";
import { Alert, Badge, EmptyState, PageHeader, Panel, RatingBadge } from "@/components/ui";
import { AppetiteProposalForm, DecisionForm, ScoringProposalForm } from "@/components/MethodologyForms";
import { fmtDate, fmtDateTime, RATING_CLASS } from "@/lib/format";
import { can, type RequestContext } from "@/server/authz/authorize";
import { getContext } from "@/server/auth/session";
import { getMethodologyOverview } from "@/server/domains/scoring/overview";
import { getRiskFormOptions } from "@/server/domains/risk/service";

export const metadata: Metadata = { title: "Risk methodology" };

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "Active",
  PENDING_APPROVAL: "Awaiting approval",
  SUPERSEDED: "Superseded",
  REJECTED: "Rejected",
  DRAFT: "Draft",
};

const STATUS_CLASS: Record<string, string> = {
  ACTIVE: RATING_CLASS.LOW,
  PENDING_APPROVAL: RATING_CLASS.MODERATE,
  SUPERSEDED: RATING_CLASS.UNKNOWN,
  REJECTED: RATING_CLASS.CRITICAL,
  DRAFT: RATING_CLASS.UNKNOWN,
};

export default async function MethodologyPage() {
  const ctx = await getContext();
  const [{ definition, versions, appetite, appetiteHistory }, options] = await Promise.all([
    getMethodologyOverview(ctx),
    getRiskFormOptions(ctx),
  ]);
  const canEdit = can(ctx, "methodology.edit");
  const rating = (score: number) => definition.bands.find((b) => score >= b.minScore && score <= b.maxScore)?.rating;
  const likelihoodDesc = [...definition.likelihoodLevels].reverse();
  const pendingScoring = versions.filter((v) => v.status === "PENDING_APPROVAL");
  const pendingAppetite = appetiteHistory.filter((s) => s.status === "PENDING_APPROVAL");
  const maxScore = definition.likelihoodLevels.length * definition.impactLevels.length;
  const currentBand = (r: string) => definition.bands.find((b) => b.rating === r);

  return (
    <>
      <PageHeader
        title="Risk methodology"
        description="The scoring model and appetite thresholds in force. This scale is the organization's configurable default; it is not mandated by NIST or any other framework."
      />
      <Alert tone="info">
        A change is proposed, then approved by a different person before it takes effect. Each assessment records the methodology and appetite it was scored under. Approved
        assessments are never recalculated when the methodology changes.
      </Alert>

      {pendingScoring.length + pendingAppetite.length > 0 && (
        <div className="mt-3">
          <Panel title="Awaiting a decision">
            <ul className="divide-y divide-line">
              {pendingScoring.map((v) => (
                <li key={v.id} className="space-y-2 px-3 py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-medium">Scoring methodology version {v.version}</span>
                    <span className="text-sm text-muted">Proposed by {v.createdBy?.name ?? "an unknown user"} on {fmtDate(v.createdAt)}</span>
                  </div>
                  {v.changeSummary && <p>{v.changeSummary}</p>}
                  <p className="text-sm text-muted">
                    Bands: {v.bands.map((b) => `${b.rating} ${b.minScore}–${b.maxScore}`).join(" · ")}
                  </p>
                  <ChangeDecision kind="scoring" id={v.id} proposedById={v.createdById} ctx={ctx} />
                </li>
              ))}
              {pendingAppetite.map((s) => (
                <li key={s.id} className="space-y-2 px-3 py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-medium">
                      Appetite statement &ldquo;{s.name}&rdquo; v{s.version} · {s.category?.name ?? "All categories (enterprise)"}
                    </span>
                    <span className="text-sm text-muted">Proposed by {s.createdBy?.name ?? "an unknown user"} on {fmtDate(s.createdAt)}</span>
                  </div>
                  {s.changeSummary && <p>{s.changeSummary}</p>}
                  <p className="text-sm">
                    Within appetite up to <span className="tabular-nums">{s.appetiteMaxScore}</span>, within tolerance up to{" "}
                    <span className="tabular-nums">{s.toleranceMaxScore}</span>.
                  </p>
                  <ChangeDecision kind="appetite" id={s.id} proposedById={s.createdById} ctx={ctx} />
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}

      {canEdit && (
        <div className="mt-3 grid gap-3 xl:grid-cols-2">
          <Panel title="Propose a scoring change">
            <div className="p-3">
              {pendingScoring.length > 0 ? (
                <p className="text-muted">A scoring change is already awaiting a decision. Decide it above before proposing another.</p>
              ) : (
                <ScoringProposalForm
                  likelihood={definition.likelihoodLevels}
                  impact={definition.impactLevels}
                  thresholds={{
                    lowMax: currentBand("LOW")?.maxScore ?? 0,
                    moderateMax: currentBand("MODERATE")?.maxScore ?? 0,
                    highMax: currentBand("HIGH")?.maxScore ?? 0,
                  }}
                  maxScore={maxScore}
                />
              )}
            </div>
          </Panel>
          <Panel title="Propose an appetite change">
            <div className="p-3">
              <AppetiteProposalForm categories={options.categories} />
            </div>
          </Panel>
        </div>
      )}

      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        <Panel title={`${definition.modelName} v${definition.version} · active`}>
          <dl>
            <Row name="Calculation">Score = likelihood × impact</Row>
            <Row name="Overall impact">Highest rated applicable impact dimension</Row>
            <Row name="Residual risk">Assessed independently with evidence. Never derived as a percentage reduction of inherent risk.</Row>
          </dl>
          <table className="w-full border-collapse">
            <thead>
              <tr><th scope="col" className="th">Rating</th><th scope="col" className="th">Score range</th></tr>
            </thead>
            <tbody>
              {definition.bands.map((b) => (
                <tr key={b.rating}>
                  <td className="td"><RatingBadge rating={b.rating} /></td>
                  <td className="td tabular-nums">{b.minScore} to {b.maxScore}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <Panel title="Scoring matrix">
          <div className="overflow-x-auto p-3">
            <table className="border-collapse text-center">
              <caption className="sr-only">Score and rating for each combination of likelihood and impact</caption>
              <thead>
                <tr>
                  <th scope="col" className="px-2 py-1 text-left text-xs text-muted">Likelihood ↓ / Impact →</th>
                  {definition.impactLevels.map((i) => <th key={i.value} scope="col" className="px-2 py-1 text-xs font-medium">{i.value} {i.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {likelihoodDesc.map((l) => (
                  <tr key={l.value}>
                    <th scope="row" className="px-2 py-1 text-left text-xs font-medium whitespace-nowrap">{l.value} {l.label}</th>
                    {definition.impactLevels.map((i) => {
                      const score = l.value * i.value;
                      const r = rating(score);
                      return (
                        <td key={i.value} className="p-0.5">
                          <span className={`block rounded border px-2 py-1.5 font-mono text-xs ${r ? RATING_CLASS[r] : RATING_CLASS.UNKNOWN}`} title={r ?? "No band"}>
                            {score}<span className="sr-only"> {r}</span>
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <LevelTable title="Likelihood scale" levels={definition.likelihoodLevels} />
        <LevelTable title="Impact scale" levels={definition.impactLevels} />

        <Panel title="Risk appetite and tolerance" className="xl:col-span-2">
          {appetite.length === 0 ? (
            <EmptyState title="No appetite statement is active">Residual risk cannot be evaluated against appetite until one is approved.</EmptyState>
          ) : (
            <table className="w-full border-collapse">
              <thead>
                <tr>{["Applies to", "Statement", "Within appetite up to", "Tolerance up to", "Version", "Effective"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
              </thead>
              <tbody>
                {appetite.map((a) => (
                  <tr key={a.id} className="align-top">
                    <td className="td whitespace-nowrap">{a.category?.name ?? "All categories (enterprise)"}</td>
                    <td className="td"><span className="font-medium">{a.name}</span><p className="text-muted">{a.statement}</p></td>
                    <td className="td tabular-nums">{a.appetiteMaxScore}</td>
                    <td className="td tabular-nums">{a.toleranceMaxScore}</td>
                    <td className="td tabular-nums">{a.version}</td>
                    <td className="td whitespace-nowrap">{fmtDate(a.effectiveFrom)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="border-t border-line px-3 py-2 text-muted">
            A residual score above the appetite maximum is outside appetite; above the tolerance maximum it is outside tolerance. A category statement takes precedence over the enterprise statement. Accepting a risk does not change its appetite status.
          </p>
        </Panel>

        <Panel title="Methodology version history" className="xl:col-span-2">
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Model", "Version", "Status", "Effective from", "Proposed by", "Approved by", "Assessments using it", "Change summary"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {versions.map((v) => (
                <tr key={v.id} className="align-top">
                  <td className="td">{v.scoringModel.name}</td>
                  <td className="td tabular-nums">{v.version}</td>
                  <td className="td"><Badge className={STATUS_CLASS[v.status] ?? RATING_CLASS.UNKNOWN}>{STATUS_LABEL[v.status] ?? v.status}</Badge></td>
                  <td className="td whitespace-nowrap">{fmtDate(v.effectiveFrom)}</td>
                  <td className="td">{v.createdBy?.name ?? <span className="text-muted">Seeded or bootstrapped</span>}</td>
                  <td className="td">
                    {v.approvedBy?.name ?? <span className="text-muted">{v.status === "REJECTED" ? "Rejected" : "Not recorded"}</span>}
                    {v.rejectedBy && <span className="block text-sm text-muted">Rejected by {v.rejectedBy.name}</span>}
                  </td>
                  <td className="td tabular-nums">{v._count.assessments}</td>
                  <td className="td">
                    {v.changeSummary ?? <span className="text-muted">—</span>}
                    {v.decisionRationale && <span className="block text-sm text-muted">Decision: {v.decisionRationale}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <Panel title="Appetite statement history" className="xl:col-span-2">
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Applies to", "Statement", "Version", "Status", "Appetite / tolerance", "Proposed", "Decided by", "Change summary"].map((h) => <th key={h} scope="col" className="th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {appetiteHistory.map((s) => (
                <tr key={s.id} className="align-top">
                  <td className="td whitespace-nowrap">{s.category?.name ?? "All categories (enterprise)"}</td>
                  <td className="td">{s.name}</td>
                  <td className="td tabular-nums">{s.version}</td>
                  <td className="td"><Badge className={STATUS_CLASS[s.status] ?? RATING_CLASS.UNKNOWN}>{STATUS_LABEL[s.status] ?? s.status}</Badge></td>
                  <td className="td tabular-nums">{s.appetiteMaxScore} / {s.toleranceMaxScore}</td>
                  <td className="td whitespace-nowrap">{fmtDateTime(s.createdAt)}<span className="block text-sm text-muted">{s.createdBy?.name ?? "Seeded or bootstrapped"}</span></td>
                  <td className="td">
                    {s.approvedBy?.name ?? s.rejectedBy?.name ?? <span className="text-muted">—</span>}
                    {s.approvedAt && <span className="block text-sm text-muted">Approved {fmtDate(s.approvedAt)}</span>}
                  </td>
                  <td className="td">
                    {s.changeSummary ?? <span className="text-muted">—</span>}
                    {s.decisionRationale && <span className="block text-sm text-muted">Decision: {s.decisionRationale}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line px-3 py-2 text-muted">
            Only the statement marked Active applies to new assessments. Superseded and rejected statements are kept for the record.
          </p>
        </Panel>
      </div>
    </>
  );
}

function ChangeDecision({ kind, id, proposedById, ctx }: { kind: "scoring" | "appetite"; id: string; proposedById: string | null; ctx: RequestContext }) {
  const proposedByMe = proposedById !== null && proposedById === ctx.userId;
  if (proposedByMe) {
    return <p className="text-sm text-muted">You proposed this change. A different person must approve or reject it.</p>;
  }
  if (!can(ctx, "methodology.approve")) {
    return <p className="text-sm text-muted">Awaiting a decision by a person with approval rights.</p>;
  }
  return <DecisionForm kind={kind} id={id} />;
}

function Row({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[11rem_1fr] gap-2 border-b border-line px-3 py-1.5">
      <dt className="text-muted">{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function LevelTable({ title, levels }: { title: string; levels: { value: number; label: string; definition: string }[] }) {
  return (
    <Panel title={title}>
      <table className="w-full border-collapse">
        <thead>
          <tr><th scope="col" className="th">Level</th><th scope="col" className="th">Label</th><th scope="col" className="th">Definition</th></tr>
        </thead>
        <tbody>
          {levels.map((l) => (
            <tr key={l.value} className="align-top">
              <td className="td tabular-nums">{l.value}</td>
              <td className="td whitespace-nowrap font-medium">{l.label}</td>
              <td className="td">{l.definition}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}
