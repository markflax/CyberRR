import { describe, expect, it } from "vitest";
import type { RoleKey } from "@/generated/prisma/enums";
import {
  canOnException,
  canOnRisk,
  canViewException,
  canViewRisk,
  exceptionVisibilityWhere,
  requireOrganizationWide,
  riskVisibilityWhere,
  type ExceptionAccessFields,
  type RequestContext,
  type RiskAccessFields,
} from "@/server/authz/authorize";
import { expandScope, recordInScope, scopeWhere, scopeWriteBlocker, type UserScope } from "@/server/authz/scope";

const UNITS = [
  { id: "bu-emea-uk", legalEntityId: "le-uk", regionId: "r-emea" },
  { id: "bu-emea-de", legalEntityId: "le-de", regionId: "r-emea" },
  { id: "bu-amer-us", legalEntityId: "le-us", regionId: "r-amer" },
  { id: "bu-loose", legalEntityId: null, regionId: null },
];

const NONE = { businessUnitIds: [], legalEntityIds: [], regionIds: [] };
const dims = (o: Partial<{ businessUnitId: string; legalEntityId: string; regionId: string }> = {}) => ({
  businessUnitId: o.businessUnitId ?? null,
  legalEntityId: o.legalEntityId ?? null,
  regionId: o.regionId ?? null,
});

function ctx(roles: RoleKey[], scope: UserScope | null, userId = "me", organizationId = "org-a"): RequestContext {
  return { userId, organizationId, roles, scope, name: "Test", email: "t@example.test", correlationId: "c" };
}

function risk(overrides: Partial<RiskAccessFields> = {}): RiskAccessFields {
  return {
    organizationId: "org-a",
    ...dims(),
    classification: "INTERNAL",
    ownerId: "owner",
    executiveSponsorId: null,
    securityRiskManagerId: null,
    assessorId: null,
    createdById: "creator",
    ...overrides,
  };
}

function exception(overrides: Partial<ExceptionAccessFields> = {}): ExceptionAccessFields {
  return {
    organizationId: "org-a",
    ...dims(),
    classification: "CONFIDENTIAL",
    requesterId: "requester",
    exceptionOwnerId: "owner",
    businessOwnerId: null,
    riskOwnerId: "risk-owner",
    technicalOwnerId: null,
    controlOwnerId: null,
    assessment: { assessorId: "assessor" },
    ...overrides,
  };
}

const emea = expandScope({ ...NONE, regionIds: ["r-emea"] }, UNITS)!;
const uk = expandScope({ ...NONE, businessUnitIds: ["bu-emea-uk"] }, UNITS)!;

describe("building a scope", () => {
  it("is null, meaning organization-wide, when nothing is assigned", () => {
    expect(expandScope(NONE, UNITS)).toBeNull();
  });

  it("keeps an assigned business unit as it is", () => {
    expect(uk).toEqual({ businessUnitIds: ["bu-emea-uk"], legalEntityIds: [], regionIds: [] });
  });

  it("expands a region to the business units under it and keeps the region itself", () => {
    expect(emea).toEqual({ businessUnitIds: ["bu-emea-de", "bu-emea-uk"], legalEntityIds: [], regionIds: ["r-emea"] });
  });

  it("expands a legal entity to the business units under it", () => {
    const de = expandScope({ ...NONE, legalEntityIds: ["le-de"] }, UNITS)!;
    expect(de.businessUnitIds).toEqual(["bu-emea-de"]);
    expect(de.legalEntityIds).toEqual(["le-de"]);
  });

  it("combines assignments and lists each business unit once", () => {
    const both = expandScope({ businessUnitIds: ["bu-emea-uk", "bu-loose"], legalEntityIds: ["le-uk"], regionIds: ["r-emea"] }, UNITS)!;
    expect(both.businessUnitIds).toEqual(["bu-emea-de", "bu-emea-uk", "bu-loose"]);
  });
});

describe("whether a record is inside a scope", () => {
  it("is always inside when the scope is null", () => {
    expect(recordInScope(null, dims())).toBe(true);
  });

  it("matches on the record's own business unit, legal entity or region", () => {
    expect(recordInScope(emea, dims({ regionId: "r-emea" }))).toBe(true);
    expect(recordInScope(emea, dims({ businessUnitId: "bu-emea-de" }))).toBe(true);
    expect(recordInScope(expandScope({ ...NONE, legalEntityIds: ["le-uk"] }, UNITS), dims({ legalEntityId: "le-uk" }))).toBe(true);
  });

  it("reaches a record that names only its business unit through the unit's region", () => {
    expect(recordInScope(emea, dims({ businessUnitId: "bu-emea-uk" }))).toBe(true);
    expect(recordInScope(emea, dims({ businessUnitId: "bu-amer-us" }))).toBe(false);
  });

  it("excludes a record in another unit, entity or region", () => {
    expect(recordInScope(uk, dims({ businessUnitId: "bu-emea-de" }))).toBe(false);
    expect(recordInScope(emea, dims({ regionId: "r-amer" }))).toBe(false);
    expect(recordInScope(emea, dims({ legalEntityId: "le-us" }))).toBe(false);
  });

  it("excludes a record that names no business unit, legal entity or region", () => {
    expect(recordInScope(emea, dims())).toBe(false);
  });

  it("is one match across the three, not all three", () => {
    expect(recordInScope(emea, dims({ businessUnitId: "bu-amer-us", regionId: "r-emea" }))).toBe(true);
  });
});

describe("the database filter matches the in-memory rule", () => {
  it("lists each non-empty dimension as an alternative", () => {
    expect(scopeWhere(emea)).toEqual({ OR: [{ businessUnitId: { in: ["bu-emea-de", "bu-emea-uk"] } }, { regionId: { in: ["r-emea"] } }] });
    expect(scopeWhere(uk)).toEqual({ OR: [{ businessUnitId: { in: ["bu-emea-uk"] } }] });
  });

  it("matches nothing for a scope with no dimension, so a malformed scope fails closed", () => {
    expect(scopeWhere({ businessUnitIds: [], legalEntityIds: [], regionIds: [] })).toEqual({ OR: [] });
  });
});

describe("placing a record outside the caller's scope", () => {
  it("is allowed without a scope and inside one", () => {
    expect(scopeWriteBlocker(null, dims())).toBeNull();
    expect(scopeWriteBlocker(emea, dims({ businessUnitId: "bu-emea-uk" }))).toBeNull();
  });

  it("is refused outside it, and when no unit, entity or region is named", () => {
    expect(scopeWriteBlocker(emea, dims({ regionId: "r-amer" }))).toMatch(/inside your access/);
    expect(scopeWriteBlocker(emea, dims())).not.toBeNull();
  });
});

describe("risk visibility with a scope", () => {
  const inEmea = risk({ regionId: "r-emea" });
  const inAmer = risk({ regionId: "r-amer" });
  const analyst = ctx(["CYBER_RISK_MANAGER"], emea);

  it("hides a risk outside the scope even from a role that holds the permission on any record", () => {
    expect(canViewRisk(analyst, inEmea)).toBe(true);
    expect(canViewRisk(analyst, inAmer)).toBe(false);
    expect(canOnRisk(analyst, "risk.edit", inAmer)).toBe(false);
    expect(canOnRisk(analyst, "risk.edit", inEmea)).toBe(true);
  });

  it("keeps the same role organization-wide without a scope", () => {
    expect(canViewRisk(ctx(["CYBER_RISK_MANAGER"], null), inAmer)).toBe(true);
  });

  it("keeps a named party's access to their own risk outside the scope", () => {
    for (const field of ["ownerId", "executiveSponsorId", "securityRiskManagerId", "assessorId", "createdById"] as const) {
      expect(canViewRisk(ctx(["CYBER_RISK_MANAGER"], emea, "me"), risk({ regionId: "r-amer", ownerId: "someone", [field]: "me" })), field).toBe(true);
    }
  });

  it("still applies clearance inside the scope", () => {
    expect(canViewRisk(ctx(["SECURITY_ANALYST"], emea), risk({ regionId: "r-emea", classification: "RESTRICTED" }))).toBe(false);
  });

  it("is refused across organizations whatever the scope", () => {
    expect(canViewRisk(ctx(["CISO"], emea, "me", "org-b"), inEmea)).toBe(false);
  });

  it("filters lists the same way: scope and clearance together, or a named party", () => {
    const where = riskVisibilityWhere(ctx(["SECURITY_ANALYST"], emea, "me"));
    expect(where).toEqual({
      organizationId: "org-a",
      OR: [
        { AND: [{ classification: { in: ["PUBLIC", "INTERNAL", "CONFIDENTIAL"] } }, scopeWhere(emea)] },
        { ownerId: "me" },
        { executiveSponsorId: "me" },
        { securityRiskManagerId: "me" },
        { assessorId: "me" },
        { createdById: "me" },
      ],
    });
  });

  it("leaves the list filter as it was without a scope", () => {
    const where = riskVisibilityWhere(ctx(["SECURITY_ANALYST"], null, "me"));
    expect(where.OR?.[0]).toEqual({ classification: { in: ["PUBLIC", "INTERNAL", "CONFIDENTIAL"] } });
  });
});

describe("exception visibility with a scope", () => {
  const inEmea = exception({ regionId: "r-emea" });
  const inAmer = exception({ regionId: "r-amer" });
  const manager = ctx(["CYBER_RISK_MANAGER"], emea);

  it("hides an exception outside the scope", () => {
    expect(canViewException(manager, inEmea)).toBe(true);
    expect(canViewException(manager, inAmer)).toBe(false);
    expect(canOnException(manager, "exception.edit", inAmer)).toBe(false);
  });

  it("keeps access for the requester, the named owners and the assessor", () => {
    expect(canViewException(ctx(["CYBER_RISK_MANAGER"], emea, "requester"), inAmer)).toBe(true);
    expect(canViewException(ctx(["CYBER_RISK_MANAGER"], emea, "risk-owner"), inAmer)).toBe(true);
    expect(canViewException(ctx(["CYBER_RISK_MANAGER"], emea, "assessor"), inAmer)).toBe(true);
  });

  it("filters lists the same way", () => {
    const where = exceptionVisibilityWhere(ctx(["SECURITY_ANALYST"], emea, "me"));
    expect(where.OR?.[0]).toEqual({ AND: [{ classification: { in: ["PUBLIC", "INTERNAL", "CONFIDENTIAL"] } }, scopeWhere(emea)] });
    expect(where.OR).toContainEqual({ requesterId: "me" });
  });
});

describe("views that cover the whole organization", () => {
  it("are refused to a scoped caller and allowed to an unscoped one", () => {
    expect(() => requireOrganizationWide(ctx(["CISO"], emea))).toThrow(/whole organization/);
    expect(() => requireOrganizationWide(ctx(["CISO"], null))).not.toThrow();
  });
});
