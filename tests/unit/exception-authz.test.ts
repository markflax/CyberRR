import { describe, expect, it } from "vitest";
import { RoleKey } from "@/generated/prisma/enums";
import {
  can,
  canOnException,
  canViewException,
  exceptionApprovalBlocker,
  exceptionVisibilityWhere,
  type ExceptionAccessFields,
  type ExceptionStepSubject,
  type RequestContext,
} from "@/server/authz/authorize";
import { grantScope } from "@/server/authz/permissions";

const ALL_ROLES = Object.values(RoleKey);

function ctx(roles: RoleKey[], userId = "me", organizationId = "org-a"): RequestContext {
  return { userId, organizationId, roles, name: "Test", email: "t@example.test", correlationId: "c" };
}

function exception(overrides: Partial<ExceptionAccessFields> = {}): ExceptionAccessFields {
  return {
    organizationId: "org-a",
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

function step(overrides: Partial<ExceptionStepSubject> = {}): ExceptionStepSubject {
  return {
    kind: "SECURITY_CONCURRENCE",
    status: "PENDING",
    eligibleRoles: ["CYBER_RISK_MANAGER", "CISO"],
    namedApproverId: null,
    requesterId: "requester",
    submittedById: "submitter",
    assessorId: "assessor",
    otherDeciderIds: [],
    ...overrides,
  };
}

describe("exception permissions", () => {
  it("lets every role view exceptions, subject to clearance", () => {
    for (const role of ALL_ROLES) expect(can(ctx([role]), "exception.view")).toBe(true);
  });

  it("grants creation to requesting roles and not to oversight or administration", () => {
    const creators = ALL_ROLES.filter((r) => can(ctx([r]), "exception.create")).sort();
    expect(creators).toEqual(["BUSINESS_RISK_OWNER", "CISO", "CONTROL_OWNER", "CYBER_RISK_MANAGER", "RISK_ASSESSOR", "SECURITY_ANALYST", "TREATMENT_OWNER"]);
  });

  it("limits security concurrence to the cyber risk manager and CISO", () => {
    expect(ALL_ROLES.filter((r) => can(ctx([r]), "exception.securityReview")).sort()).toEqual(["CISO", "CYBER_RISK_MANAGER"]);
  });

  it("limits risk acceptance to the business owner (own records), risk approver and CISO", () => {
    expect(ALL_ROLES.filter((r) => can(ctx([r]), "exception.accept")).sort()).toEqual(["BUSINESS_RISK_OWNER", "CISO", "RISK_APPROVER"]);
    expect(grantScope(["BUSINESS_RISK_OWNER"], "exception.accept")).toBe("party");
  });

  it("gives the system administrator no exception decision rights", () => {
    for (const p of ["exception.create", "exception.edit", "exception.assess", "exception.securityReview", "exception.accept"] as const) {
      expect(can(ctx(["SYSTEM_ADMINISTRATOR"]), p)).toBe(false);
    }
  });

  it("grants export to exactly the roles that can export risks", () => {
    for (const role of ALL_ROLES) expect(can(ctx([role]), "exception.export")).toBe(can(ctx([role]), "risk.export"));
  });
});

describe("exception record access", () => {
  it("hides other organizations' exceptions", () => {
    expect(canViewException(ctx(["CISO"], "me", "org-b"), exception())).toBe(false);
  });

  it("applies classification clearance, except for named parties", () => {
    expect(canViewException(ctx(["READ_ONLY_USER"]), exception())).toBe(false);
    expect(canViewException(ctx(["READ_ONLY_USER"]), exception({ classification: "INTERNAL" }))).toBe(true);
    expect(canViewException(ctx(["SECURITY_ANALYST"]), exception({ classification: "RESTRICTED" }))).toBe(false);
    expect(canViewException(ctx(["SECURITY_ANALYST"], "requester"), exception({ classification: "RESTRICTED" }))).toBe(true);
    expect(canViewException(ctx(["TREATMENT_OWNER"], "assessor"), exception({ classification: "RESTRICTED" }))).toBe(true);
  });

  it("limits party-scoped editing to named parties", () => {
    expect(canOnException(ctx(["SECURITY_ANALYST"], "someone"), "exception.edit", exception())).toBe(false);
    expect(canOnException(ctx(["SECURITY_ANALYST"], "requester"), "exception.edit", exception())).toBe(true);
    expect(canOnException(ctx(["CYBER_RISK_MANAGER"], "someone"), "exception.edit", exception())).toBe(true);
  });

  it("builds a visibility filter scoped to the caller's organization", () => {
    const where = exceptionVisibilityWhere(ctx(["BOARD_VIEWER"]));
    expect(where.organizationId).toBe("org-a");
    expect(JSON.stringify(where)).toContain('"in":["PUBLIC","INTERNAL"]');
  });
});

describe("exception approval blocker", () => {
  it("lets an eligible, independent reviewer decide", () => {
    expect(exceptionApprovalBlocker(ctx(["CYBER_RISK_MANAGER"], "reviewer"), step())).toBeNull();
  });

  it("refuses the requester, submitter and assessor", () => {
    expect(exceptionApprovalBlocker(ctx(["CISO"], "requester"), step())).toMatch(/you requested/);
    expect(exceptionApprovalBlocker(ctx(["CISO"], "submitter"), step())).toMatch(/you submitted/);
    expect(exceptionApprovalBlocker(ctx(["CISO"], "assessor"), step())).toMatch(/you assessed/);
  });

  it("refuses a second decision by the same person on the same version", () => {
    expect(exceptionApprovalBlocker(ctx(["CISO"], "ciso"), step({ kind: "TIER_APPROVAL", eligibleRoles: ["CISO"], otherDeciderIds: ["ciso"] }))).toMatch(
      /already decided another step/,
    );
  });

  it("requires the step's role and the matching permission", () => {
    expect(exceptionApprovalBlocker(ctx(["RISK_APPROVER"], "x"), step())).toMatch(/authority/);
    expect(exceptionApprovalBlocker(ctx(["RISK_APPROVER"], "x"), step({ kind: "TIER_APPROVAL", eligibleRoles: ["CISO"] }))).toMatch(/requires: CISO/);
  });

  it("lets only the named owner decide business risk acceptance", () => {
    const acceptance = step({ kind: "RISK_ACCEPTANCE", eligibleRoles: [], namedApproverId: "risk-owner" });
    expect(exceptionApprovalBlocker(ctx(["BUSINESS_RISK_OWNER"], "risk-owner"), acceptance)).toBeNull();
    expect(exceptionApprovalBlocker(ctx(["BUSINESS_RISK_OWNER"], "other-owner"), acceptance)).toMatch(/named accountable risk owner/);
    expect(exceptionApprovalBlocker(ctx(["CISO"], "ciso"), acceptance)).toMatch(/named accountable risk owner/);
  });

  it("refuses steps that are not pending", () => {
    for (const status of ["WAITING", "APPROVED", "REJECTED", "INVALIDATED"] as const) {
      expect(exceptionApprovalBlocker(ctx(["CISO"], "ciso"), step({ status }))).toMatch(/not awaiting/);
    }
  });
});
