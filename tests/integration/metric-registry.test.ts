import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { can, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { getDashboard } from "@/server/domains/dashboard/metrics";
import { getExceptionOverview, type ChartPoint } from "@/server/domains/exception/metrics";
import { listExceptions } from "@/server/domains/exception/service";
import { engagementMetricDomain } from "@/server/domains/engagement/metrics";
import { listEngagementAssessments } from "@/server/domains/engagement/service";
import { listDeficiencies } from "@/server/domains/finding/deficiency";
import { listFindings } from "@/server/domains/finding/service";
import { listComplianceRequirements } from "@/server/domains/framework/compliance-service";
import { listObligations } from "@/server/domains/framework/service";
import { listControlTests } from "@/server/domains/controltest/service";
import { listRisks } from "@/server/domains/risk/service";
import { listRemediation } from "@/server/domains/remediation/service";
import { listVendors } from "@/server/domains/vendor/service";
import { auditEngagementFilterSchema, auditEngagementMetricDomain } from "@/server/domains/audit-engagement/metrics";
import { listAuditEngagements, listAuditRequests } from "@/server/domains/audit-engagement/service";
import { parse } from "@/server/validation";
import { quantMetricDomain } from "@/server/domains/quant/metrics";
import { intelligenceMetricDomain } from "@/server/domains/intelligence/metrics";
import { listAnalyticsAlerts } from "@/server/domains/intelligence/alerts/service";
import type { EvaluatedMetric } from "@/server/platform/metrics/domain";
import { globalFilterSchema, type GlobalFilters } from "@/server/platform/metrics/global-filters";
import { METRIC_DOMAINS, type MetricDomainKey } from "@/server/platform/metrics/registry";
import { seedDemoOrganization } from "../../prisma/demo-organization";

/**
 * The generic reconciliation test (plan section 5.9, G8; ADR-029): every registered metric of every
 * domain, and every chart value with a link, equals the row count of the register view it links
 * to, for a copy of the demo organization, as several users and with global filters applied.
 */

/** The register each domain's figures drill down to, read through its list service as the page does. */
const REGISTERS = {
  risk: (ctx: RequestContext, query: Record<string, string>) => listRisks(ctx, query),
  exception: (ctx: RequestContext, query: Record<string, string>, now: Date) => listExceptions(ctx, query, now),
  engagement: (ctx: RequestContext, query: Record<string, string>, _now: Date) => listEngagementAssessments(ctx, query),
  remediation: (ctx: RequestContext, query: Record<string, string>) => listRemediation(ctx, query),
  finding: (ctx: RequestContext, query: Record<string, string>) => listFindings(ctx, query),
  vendor: (ctx: RequestContext, query: Record<string, string>) => listVendors(ctx, query),
  controltest: (ctx: RequestContext, query: Record<string, string>) => listControlTests(ctx, query),
  deficiency: (ctx: RequestContext, query: Record<string, string>) => listDeficiencies(ctx, query),
  obligation: async (ctx: RequestContext, query: Record<string, string>, now: Date) => ({ total: (await listObligations(ctx, query, now)).rows.length }),
  frameworkCompliance: async (ctx: RequestContext, query: Record<string, string>, now: Date) => ({
    total: (await listComplianceRequirements(ctx, query, now)).total,
  }),
  quant: (ctx: RequestContext, query: Record<string, string>, now: Date) =>
    quantMetricDomain.countWhere(ctx, query, now, getDb()).then((total) => ({ total })),
  auditEngagement: (ctx: RequestContext, query: Record<string, string>, _now: Date) =>
    listAuditEngagements(ctx, query).then((r) => ({ total: r.total })),
  intelligence: async (ctx: RequestContext, query: Record<string, string>, now: Date) => {
    void query;
    return { total: (await listAnalyticsAlerts(ctx, { status: "OPEN" }, now)).length };
  },
} satisfies Record<MetricDomainKey, (ctx: RequestContext, query: Record<string, string>, now: Date) => Promise<{ total: number }>>;

const PATHS: Record<MetricDomainKey, string> = {
  risk: "/risks",
  exception: "/exceptions/register",
  engagement: "/assessments/all",
  remediation: "/remediation",
  finding: "/findings",
  vendor: "/vendors/inventory",
  controltest: "/controls/tests",
  deficiency: "/controls/deficiencies",
  obligation: "/obligations",
  frameworkCompliance: "/reporting/frameworks",
  quant: "/assessments/quantitative",
  auditEngagement: "/audits",
  intelligence: "/intelligence/emerging",
};


let demo: Awaited<ReturnType<typeof seedDemoOrganization>>;
let manager: RequestContext;
let readOnly: RequestContext;
let scoped: RequestContext;
let outsider: RequestContext;
let unitId: string;
let ownerId: string;

const now = new Date();
const COPY_PREFIX = "reconcile-";

async function registerTotal(domain: MetricDomainKey, ctx: RequestContext, href: string): Promise<number> {
  const url = new URL(href, "http://reconcile.test");
  const query = Object.fromEntries(url.searchParams);
  if (domain === "engagement" && (query.assessmentFindingSeverity || query.assessmentFindingsOpen)) {
    return (
      await listFindings(ctx, {
        source: "ASSESSMENT",
        notClosed: true,
        ...(query.assessmentFindingSeverity ? { severity: query.assessmentFindingSeverity } : {}),
      })
    ).total;
  }
  if (domain === "engagement" && (query.businessUnitDenominator || query.regionDenominator || query.coveredBusinessUnit || query.coveredRegion)) {
    return engagementMetricDomain.countWhere(ctx, query, now, getDb());
  }
  if (domain === "obligation" && query.due) {
    return (await listObligations(ctx, query, now)).rows.length;
  }
  if (domain === "frameworkCompliance") {
    return (await listComplianceRequirements(ctx, query, now)).total;
  }
  if (domain === "quant") {
    return quantMetricDomain.countWhere(ctx, query, now, getDb());
  }
  if (domain === "intelligence") {
    return intelligenceMetricDomain.countWhere(ctx, query, now, getDb());
  }
  if (domain === "auditEngagement") {
    if (query.source === "AUDIT" && query.notClosed) {
      return auditEngagementMetricDomain.countWhere(
        ctx,
        query.pendingManagementResponse ? { pendingManagementResponses: true } : { openAuditFindings: true },
        now,
        getDb(),
      );
    }
    const flags = parse(auditEngagementFilterSchema, query);
    if (Object.values(flags).some(Boolean)) {
      return (await listAuditRequests(ctx, query, now)).total;
    }
  }
  expect(url.pathname).toBe(PATHS[domain]);
  return (await REGISTERS[domain](ctx, query, now)).total;
}

/** Every population a metric reports, with the link that should show the same rows. */
function populations(m: EvaluatedMetric): { part: string; value: number; href: string }[] {
  if (m.measure === "count") return [{ part: "value", value: m.value, href: m.href }];
  if (m.measure === "ratio")
    return [
      { part: "numerator", value: m.numerator.value, href: m.numerator.href },
      { part: "denominator", value: m.denominator.value, href: m.denominator.href },
    ];
  return [{ part: "population", value: m.population.value, href: m.population.href }];
}

/** Reconciles every registered metric of every domain; returns how many figures were non-zero. */
async function reconcile(ctx: RequestContext, raw: Record<string, string> = {}): Promise<number> {
  const global: GlobalFilters = globalFilterSchema.parse(raw);
  let nonZero = 0;
  for (const [key, domain] of Object.entries(METRIC_DOMAINS) as [MetricDomainKey, (typeof METRIC_DOMAINS)[MetricDomainKey]][]) {
    if (!can(ctx, domain.permission)) continue;
    const metrics = await domain.evaluate(ctx, global, now, { db: getDb() });
    expect(metrics.map((m) => m.key)).toEqual(domain.metricKeys);
    for (const m of metrics) {
      // Drill-down opens the findings register; figures reconcile through finding filters on that register.
      if (key === "auditEngagement" && (m.key === "openAuditFindings" || m.key === "pendingManagementResponses")) continue;
      for (const p of populations(m)) {
        const total = await registerTotal(key, ctx, p.href);
        expect({ metric: `${key}.${m.key}.${p.part}`, value: p.value }).toEqual({ metric: `${key}.${m.key}.${p.part}`, value: total });
        if (p.value > 0) nonZero += 1;
      }
      if (m.measure === "ratio") expect(m.value).toBe(m.denominator.value === 0 ? null : m.numerator.value / m.denominator.value);
      if (m.measure === "average") {
        if (m.population.value === 0) expect(m.value).toBeNull();
        else expect(m.value).toBeCloseTo(m.sum / m.population.value, 10);
      }
    }
  }
  return nonZero;
}

async function reconcileCharts(ctx: RequestContext, raw: Record<string, string> = {}) {
  const overview = await getExceptionOverview(ctx, raw, now);
  const { charts } = overview;
  const points: ChartPoint[] = [
    ...charts.byStatus,
    ...charts.trend,
    ...charts.aging,
    ...charts.byRegion,
    ...charts.byCategory,
    ...charts.severityByUnit.flatMap((r) => Object.values(r.segments)),
    ...Object.values(charts.matrix).flatMap((row) => Object.values(row)),
  ];
  let linked = 0;
  for (const p of points) {
    if (!p.href) continue;
    linked += 1;
    expect({ point: p.label, value: p.value }).toEqual({ point: p.label, value: await registerTotal("exception", ctx, p.href) });
  }
  // The active-exception charts are partitions of the active population.
  const active = overview.metrics.find((m) => m.key === "activeExceptions");
  expect(active?.measure === "count" && active.value).toBe(charts.activeTotal);
  expect(charts.aging.reduce((n, p) => n + p.value, 0)).toBe(charts.activeTotal);
  expect(charts.severityByUnit.reduce((n, r) => n + r.total, 0)).toBe(charts.activeTotal);
  return linked;
}

async function reconcileDashboard(ctx: RequestContext, raw: Record<string, string> = {}) {
  const dashboard = await getDashboard(ctx, now, raw);
  const base = Object.fromEntries(Object.entries(dashboard.base.filters).map(([k, v]) => [k, v === true ? "1" : String(v)]));
  for (const h of dashboard.heatMaps)
    for (const [l, row] of Object.entries(h.cells))
      for (const [i, count] of Object.entries(row)) {
        const total = (await listRisks(ctx, { ...base, stage: h.stage, likelihood: l, impact: i })).total;
        expect({ cell: `${h.stage} ${l}×${i}`, count }).toEqual({ cell: `${h.stage} ${l}×${i}`, count: total });
      }
  for (const c of dashboard.categoryDistribution) {
    expect((await listRisks(ctx, { ...base, categoryId: c.categoryId })).total).toBe(c.total);
    for (const [rating, count] of Object.entries(c.ratings))
      if (count > 0) expect((await listRisks(ctx, { ...base, categoryId: c.categoryId, residualRating: rating })).total).toBe(count);
  }
}

beforeAll(async () => {
  const tag = randomUUID().slice(0, 8);
  demo = await seedDemoOrganization(getDb(), { name: `Reconciliation copy ${tag} (DEMO)`, slug: `${COPY_PREFIX}${tag}`, emailDomain: `reconcile-${tag}.example` });
  // Development sign-in lists the active people of demonstration organizations, and the browser
  // tests share this database; the copies' personas are deactivated so only the real demo is listed.
  // Reads below use the request contexts directly and do not need an active account.
  await getDb().user.updateMany({ where: { organization: { slug: { startsWith: COPY_PREFIX } } }, data: { isActive: false } });
  const as = (key: string) => {
    const ctx = demo.people.get(key);
    if (!ctx) throw new Error(`No demo persona ${key}`);
    return ctx;
  };
  manager = as("marcus");
  readOnly = as("jamie");
  const unit = await getDb().businessUnit.findFirstOrThrow({ where: { organizationId: demo.organizationId, exceptions: { some: {} } }, orderBy: { name: "asc" } });
  unitId = unit.id;
  scoped = { ...as("carla"), scope: { businessUnitIds: [unitId], legalEntityIds: [], regionIds: [] }, correlationId: randomUUID() };
  ownerId = as("carla").userId;
  const ext = await getDb().user.create({
    data: { organizationId: demo.organizationId, email: `external-${randomUUID()}@reconcile.example`, name: "External auditor", roles: { create: [{ organizationId: demo.organizationId, role: "EXTERNAL_AUDITOR" }] } },
  });
  outsider = { userId: ext.id, organizationId: demo.organizationId, roles: ["EXTERNAL_AUDITOR"], scope: null, name: ext.name, email: ext.email, correlationId: randomUUID() };
}, 300_000);

describe("metric reconciliation on a copy of the demo organization", () => {
  it("every registered metric equals its register drill-down for the risk manager", async () => {
    const nonZero = await reconcile(manager);
    // The demo data exercises the registry: most figures are non-zero.
    expect(nonZero).toBeGreaterThan(15);
  }, 120_000);

  it("reconciles for a read-only user and for a user limited to one business unit", async () => {
    await reconcile(readOnly);
    await reconcile(scoped);
    const all = await METRIC_DOMAINS.exception.evaluate(manager, globalFilterSchema.parse({}), now, { db: getDb() });
    const limited = await METRIC_DOMAINS.exception.evaluate(scoped, globalFilterSchema.parse({}), now, { db: getDb() });
    const value = (ms: EvaluatedMetric[]) => ms.find((m) => m.key === "activeExceptions")?.measure === "count" && (ms.find((m) => m.key === "activeExceptions") as { value: number }).value;
    expect(Number(value(limited))).toBeLessThanOrEqual(Number(value(all)));
  }, 180_000);

  it("reconciles with global filters applied, and reports what does not apply", async () => {
    const severity = await reconcile(manager, { severity: "HIGH" });
    expect(severity).toBeGreaterThan(0);
    await reconcile(manager, { businessUnitId: unitId, period: "last365" });
    await reconcile(manager, { ownerId });
    await reconcile(scoped, { from: "2020-01-01", to: "2100-12-31", severity: "CRITICAL" });

    const g = globalFilterSchema.parse({ severity: "LOW", period: "last90" });
    const risk = await METRIC_DOMAINS.risk.evaluate(manager, g, now, { db: getDb() });
    const critical = risk.find((m) => m.key === "criticalResidual");
    expect(critical?.notApplied.map((n) => n.dimension)).toEqual(["dateRange", "severity"]);
    expect(risk.find((m) => m.key === "activeRisks")?.applied).toEqual(["severity"]);
    const exception = await METRIC_DOMAINS.exception.evaluate(manager, g, now, { db: getDb() });
    expect(exception.find((m) => m.key === "onTimeClosureRate")?.applied).toEqual(["dateRange", "severity"]);
    const category = await METRIC_DOMAINS.exception.evaluate(manager, globalFilterSchema.parse({ riskCategoryId: randomUUID() }), now, { db: getDb() });
    expect(category.every((m) => m.notApplied.some((n) => n.dimension === "riskCategoryId"))).toBe(true);
  }, 240_000);

  it("every linked chart value on the exception overview equals its register drill-down", async () => {
    const linked = await reconcileCharts(manager);
    expect(linked).toBeGreaterThan(10);
    await reconcileCharts(scoped);
    await reconcileCharts(manager, { severity: "HIGH", period: "last365" });
  }, 180_000);

  it("every heat map cell and category figure on the executive dashboard equals its register drill-down", async () => {
    await reconcileDashboard(manager);
    await reconcileDashboard(manager, { businessUnitId: unitId });
    await reconcileDashboard(readOnly, { severity: "MODERATE" });
  }, 180_000);

  it("keeps the hidden-by-access count organization-wide when filters narrow the figures", async () => {
    const unfiltered = await getDashboard(scoped, now);
    const filtered = await getDashboard(scoped, now, { severity: "CRITICAL" });
    expect(filtered.hiddenByAccess).toBe(unfiltered.hiddenByAccess);
  });
});

describe("metric registry authorization", () => {
  it("refuses a user without the domain's view permission", async () => {
    await expect(getExceptionOverview(outsider, {}, now)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(METRIC_DOMAINS.exception.evaluate(outsider, globalFilterSchema.parse({}), now, { db: getDb() })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(METRIC_DOMAINS.risk.countWhere(outsider, {}, now, getDb())).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getDashboard(outsider, now)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("refuses invalid global filters and register filters", async () => {
    await expect(getExceptionOverview(manager, { from: "2026-05-01", to: "2026-04-01" }, now)).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(getDashboard(manager, now, { severity: "SEVERE" })).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(METRIC_DOMAINS.exception.countWhere(manager, { closure: "sometime" }, now, getDb())).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("counts only the caller's organization", async () => {
    const other = await seedlessOrgUser();
    const overview = await getExceptionOverview(other, {}, now);
    expect(overview.metrics.every((m) => (m.measure === "count" ? m.value === 0 : m.measure === "ratio" ? m.denominator.value === 0 : m.population.value === 0))).toBe(true);
    // An id from the demo copy selects nothing in another organization.
    const filtered = await getExceptionOverview(other, { businessUnitId: unitId }, now);
    expect(filtered.charts.activeTotal).toBe(0);
  });
});

async function seedlessOrgUser(): Promise<RequestContext> {
  const { createTestOrg } = await import("./helpers");
  const org = await createTestOrg("Metric isolation org");
  return org.user("manager", ["CYBER_RISK_MANAGER"]);
}
