import { describe, expect, it } from "vitest";
import {
  MAX_SAVED_VIEWS_PER_USER,
  VIEW_MODULES,
  createViewSchema,
  currentViewQuery,
  isViewModule,
  sameColumns,
  sameQuery,
  viewColumnsSchemaFor,
  viewIdSchema,
  viewNameSchema,
  viewPath,
  viewQuerySchema,
  viewQuerySchemaFor,
} from "@/server/domains/savedview/rules";

describe("saved view name", () => {
  it("trims the name and needs at least two characters", () => {
    expect(viewNameSchema.parse("  High and above  ")).toBe("High and above");
    expect(viewNameSchema.safeParse(" a ").success).toBe(false);
    expect(viewNameSchema.safeParse("   ").success).toBe(false);
    expect(viewNameSchema.safeParse(undefined).success).toBe(false);
  });

  it("allows 80 characters and no more", () => {
    expect(viewNameSchema.safeParse("x".repeat(80)).success).toBe(true);
    expect(viewNameSchema.safeParse("x".repeat(81)).success).toBe(false);
  });

  it("keeps the limit per user a small, fixed number", () => {
    expect(MAX_SAVED_VIEWS_PER_USER).toBe(25);
  });
});

describe("saved view query", () => {
  it("keeps register filters and sort order as canonical URL parameter strings", () => {
    const query = viewQuerySchema.parse({
      residualRating: "HIGH",
      appetiteStatus: "OUTSIDE_APPETITE",
      noOwner: "1",
      identifiedWithinDays: "30",
      sort: "nextReviewDate",
      dir: "asc",
    });
    expect(query).toEqual({
      appetiteStatus: "OUTSIDE_APPETITE",
      dir: "asc",
      identifiedWithinDays: "30",
      noOwner: "1",
      residualRating: "HIGH",
      sort: "nextReviewDate",
    });
  });

  it("drops paging, blank values and keys the register does not know", () => {
    const query = viewQuerySchema.parse({ page: "3", pageSize: "100", q: "", categoryId: "", organizationId: "other-org", bogus: "x", lifecycleStatus: "MONITORING" });
    expect(query).toEqual({ lifecycleStatus: "MONITORING" });
  });

  it("does not store the register's default sort, so equal registers compare equal", () => {
    expect(viewQuerySchema.parse({ sort: "residualScore", dir: "desc" })).toEqual({});
    expect(viewQuerySchema.parse({ sort: "residualScore", dir: "asc" })).toEqual({ dir: "asc" });
    expect(viewQuerySchema.parse({ sort: "title" })).toEqual({ sort: "title" });
  });

  it("trims search text", () => {
    expect(viewQuerySchema.parse({ q: "  backup  " })).toEqual({ q: "backup" });
  });

  it("treats a missing query as the unfiltered register", () => {
    expect(viewQuerySchema.parse(undefined)).toEqual({});
    expect(viewQuerySchema.parse(null)).toEqual({});
  });

  it("is stable when applied to its own output", () => {
    const once = viewQuerySchema.parse({ noOwner: "true", reviewOverdue: "1", likelihood: "4", impact: "5", stage: "residual", sort: "title", dir: "asc" });
    expect(viewQuerySchema.parse(once)).toEqual(once);
  });

  it.each([
    [{ appetiteStatus: "NOT_A_STATUS" }],
    [{ residualRating: "SEVERE" }],
    [{ likelihood: "99" }],
    [{ sort: "password" }],
    [{ dir: "sideways" }],
    [{ identifiedWithinDays: "0" }],
    [{ q: "x".repeat(201) }],
  ])("refuses a query the register would refuse: %j", (raw) => {
    expect(viewQuerySchema.safeParse(raw).success).toBe(false);
  });
});

describe("creating a view", () => {
  it("needs a name and canonicalizes the query", () => {
    const parsed = createViewSchema.parse({ name: " Open breaches ", query: { appetiteStatus: "OUTSIDE_TOLERANCE", page: "2" } });
    expect(parsed).toEqual({ module: "risks", name: "Open breaches", query: { appetiteStatus: "OUTSIDE_TOLERANCE" }, columns: [] });
    expect(createViewSchema.safeParse({ query: {} }).success).toBe(false);
  });

  it("does not accept an organization or user in the input", () => {
    const parsed = createViewSchema.parse({ name: "Mine", query: {}, organizationId: "o1", userId: "u1" });
    expect(parsed).toEqual({ module: "risks", name: "Mine", query: {}, columns: [] });
  });

  it("validates the query with the chosen register's own filters", () => {
    const parsed = createViewSchema.parse({ module: "exceptions", name: "Emergencies", query: { emergency: "true", status: "ACTIVE", sort: "title", dir: "asc" } });
    expect(parsed).toEqual({ module: "exceptions", name: "Emergencies", query: { dir: "asc", emergency: "1", sort: "title", status: "ACTIVE" }, columns: [] });
    // A risk filter is not an exception filter: it is dropped, not carried into the view.
    expect(createViewSchema.parse({ module: "exceptions", name: "Owners", query: { noOwner: "1" } }).query).toEqual({});
    const bad = createViewSchema.safeParse({ module: "exceptions", name: "Bad", query: { status: "MONITORING" } });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.path[0]).toBe("query");
  });

  it("refuses a register that does not exist", () => {
    expect(createViewSchema.safeParse({ module: "unknown", name: "Mine", query: {} }).success).toBe(false);
    expect(createViewSchema.safeParse({ module: "RISKS", name: "Mine", query: {} }).success).toBe(false);
  });

  it("stores a canonical column selection and refuses unknown columns", () => {
    expect(createViewSchema.parse({ name: "Narrow", query: {}, columns: ["residual", "title"] }).columns).toEqual(["riskNumber", "title", "residual"]);
    const bad = createViewSchema.safeParse({ name: "Bad", query: {}, columns: ["password"] });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.path[0]).toBe("columns");
  });
});

describe("registers that keep views", () => {
  it("knows the risk, exception, inventory, evidence, policy, control, findings, remediation, control test and deficiency registers and where they are", () => {
    expect(VIEW_MODULES).toEqual(["risks", "exceptions", "assets", "processes", "evidence", "policies", "controls", "findings", "remediation", "controltests", "deficiencies", "engagements", "vendors"]);
    expect(viewPath("controltests")).toBe("/controls/tests");
    expect(viewPath("deficiencies")).toBe("/controls/deficiencies");
    expect(viewPath("engagements")).toBe("/assessments/all");
    expect(viewPath("findings")).toBe("/findings");
    expect(viewPath("remediation")).toBe("/remediation");
    expect(viewPath("risks")).toBe("/risks");
    expect(viewPath("exceptions")).toBe("/exceptions/register");
    expect(viewPath("assets")).toBe("/inventory/assets");
    expect(viewPath("processes")).toBe("/inventory/processes");
    expect(viewPath("vendors")).toBe("/vendors/inventory");
    expect(viewPath("evidence")).toBe("/evidence");
    expect(viewPath("policies")).toBe("/policies");
    expect(isViewModule("exceptions")).toBe(true);
    expect(viewPath("controls")).toBe("/controls");
    expect(isViewModule("controls")).toBe(true);
    expect(isViewModule("frameworks")).toBe(false);
  });

  it("validates policy views with the library filters", () => {
    expect(viewQuerySchemaFor("policies").parse({ state: "REVIEW_OVERDUE", documentType: "STANDARD", sort: "policyNumber", dir: "asc" })).toEqual({ state: "REVIEW_OVERDUE", documentType: "STANDARD" });
    expect(viewQuerySchemaFor("policies").safeParse({ state: "RETIRED" }).success).toBe(false);
    expect(viewQuerySchemaFor("policies").safeParse({ sort: "riskNumber" }).success).toBe(false);
  });

  it("validates inventory views with the inventory filters", () => {
    expect(viewQuerySchemaFor("assets").parse({ sort: "assetNumber", dir: "asc", crownJewel: "1", dataClassification: "NOT_RECORDED" })).toEqual({ crownJewel: "1", dataClassification: "NOT_RECORDED" });
    expect(viewQuerySchemaFor("assets").safeParse({ kind: "SPACESHIP" }).success).toBe(false);
    expect(viewQuerySchemaFor("assets").safeParse({ sort: "riskNumber" }).success).toBe(false);
    expect(viewQuerySchemaFor("processes").parse({ criticality: "NOT_RECORDED", sort: "rtoMinutes" })).toEqual({ criticality: "NOT_RECORDED", sort: "rtoMinutes" });
    expect(viewColumnsSchemaFor("processes").safeParse(["inherent"]).success).toBe(false);
  });

  it("leaves out each register's own default sort", () => {
    expect(viewQuerySchemaFor("exceptions").parse({ sort: "exceptionNumber", dir: "desc" })).toEqual({});
    expect(viewQuerySchemaFor("exceptions").parse({ sort: "residualScore" })).toEqual({ sort: "residualScore" });
    expect(viewQuerySchemaFor("exceptions").safeParse({ sort: "riskNumber" }).success).toBe(false);
  });

  it("keeps columns empty for the default set and in register order otherwise", () => {
    const risks = viewColumnsSchemaFor("risks");
    expect(risks.parse(undefined)).toEqual([]);
    expect(risks.parse(["nextReview", "owner"])).toEqual(["riskNumber", "owner", "nextReview"]);
    expect(risks.safeParse(Array.from({ length: 41 }, () => "title")).success).toBe(false);
    expect(viewColumnsSchemaFor("exceptions").safeParse(["inherent"]).success).toBe(false);
    expect(sameColumns(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameColumns(["a", "b"], ["b", "a"])).toBe(false);
  });
});

describe("comparing queries", () => {
  it("recognizes the same register however the address spells it", () => {
    const a = currentViewQuery({ sort: "residualScore", dir: "desc", residualRating: "HIGH", page: "4" });
    const b = currentViewQuery({ residualRating: "HIGH" });
    expect(a).not.toBeNull();
    expect(sameQuery(a!, b!)).toBe(true);
    expect(sameQuery(a!, { residualRating: "CRITICAL" })).toBe(false);
    expect(sameQuery({ a: "1" }, { a: "1", b: "2" })).toBe(false);
  });

  it("reports an address that is not a valid register query", () => {
    expect(currentViewQuery({ appetiteStatus: "NOPE" })).toBeNull();
  });
});

describe("view identifier", () => {
  it("must be a non-empty string of reasonable length", () => {
    expect(viewIdSchema.safeParse("abc").success).toBe(true);
    expect(viewIdSchema.safeParse("").success).toBe(false);
    expect(viewIdSchema.safeParse({ $ne: "x" }).success).toBe(false);
    expect(viewIdSchema.safeParse("x".repeat(65)).success).toBe(false);
  });
});
