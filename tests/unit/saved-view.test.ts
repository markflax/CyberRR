import { describe, expect, it } from "vitest";
import {
  MAX_SAVED_VIEWS_PER_USER,
  createViewSchema,
  currentViewQuery,
  sameQuery,
  viewIdSchema,
  viewNameSchema,
  viewQuerySchema,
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
    expect(parsed).toEqual({ name: "Open breaches", query: { appetiteStatus: "OUTSIDE_TOLERANCE" } });
    expect(createViewSchema.safeParse({ query: {} }).success).toBe(false);
  });

  it("does not accept an organization or user in the input", () => {
    const parsed = createViewSchema.parse({ name: "Mine", query: {}, organizationId: "o1", userId: "u1" });
    expect(parsed).toEqual({ name: "Mine", query: {} });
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
