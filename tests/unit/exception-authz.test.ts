import { describe, expect, it } from "vitest";
import { RoleKey } from "@/generated/prisma/enums";
import {
  can,
  canOnException,
  canViewEvidence,
  canViewException,
  exceptionApprovalBlocker,
  evidenceVisibilityWhere,
  exceptionVisibilityWhere,
  type ExceptionAccessFields,
  type ExceptionStepSubject,
  type RequestContext,
} from "@/server/authz/authorize";
import { EXTERNAL_ROLES, grantScope } from "@/server/authz/permissions";
import type { UserScope } from "@/server/authz/scope";

const ALL_ROLES = Object.values(RoleKey);

function ctx(roles: RoleKey[], userId = "me", organizationId = "org-a", scope: UserScope | null = null): RequestContext {
  return { userId, organizationId, roles, scope, name: "Test", email: "t@example.test", correlationId: "c" };
}

function exception(overrides: Partial<ExceptionAccessFields> = {}): ExceptionAccessFields {
  return {
    organizationId: "org-a",
    businessUnitId: null,
    legalEntityId: null,
    regionId: null,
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
  it("lets every internal role view exceptions, subject to clearance, and no external role (G31: board viewers excluded)", () => {
    for (const role of ALL_ROLES) {
      const expected = !EXTERNAL_ROLES.includes(role) && role !== "BOARD_VIEWER";
      expect(can(ctx([role]), "exception.view"), role).toBe(expected);
    }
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

  it("limits suspension and closure validation to the cyber risk manager and CISO, and revocation to the CISO", () => {
    const holders = (p: Parameters<typeof can>[1]) => ALL_ROLES.filter((r) => can(ctx([r]), p)).sort();
    expect(holders("exception.suspend")).toEqual(["CISO", "CYBER_RISK_MANAGER"]);
    expect(holders("exception.validateClosure")).toEqual(["CISO", "CYBER_RISK_MANAGER"]);
    expect(holders("exception.revoke")).toEqual(["CISO"]);
    for (const p of ["exception.suspend", "exception.revoke", "exception.validateClosure", "exception.review"] as const) {
      expect(can(ctx(["SYSTEM_ADMINISTRATOR"]), p)).toBe(false);
      expect(can(ctx(["INTERNAL_AUDITOR"]), p)).toBe(false);
    }
  });

  it("lets owners record periodic reviews of their own exceptions and the cyber risk team review any", () => {
    expect(ALL_ROLES.filter((r) => can(ctx([r]), "exception.review")).sort()).toEqual([
      "BUSINESS_RISK_OWNER",
      "CISO",
      "CONTROL_OWNER",
      "CYBER_RISK_MANAGER",
      "SECURITY_ANALYST",
    ]);
    expect(grantScope(["CONTROL_OWNER"], "exception.review")).toBe("party");
    expect(canOnException(ctx(["CONTROL_OWNER"], "someone"), "exception.review", exception())).toBe(false);
    expect(canOnException(ctx(["CONTROL_OWNER"], "requester"), "exception.review", exception())).toBe(true);
    expect(canOnException(ctx(["CYBER_RISK_MANAGER"], "someone"), "exception.review", exception())).toBe(true);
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
    expect(exceptionVisibilityWhere(ctx(["BOARD_VIEWER"]))).toEqual({ id: "__none__" });
    const where = exceptionVisibilityWhere(ctx(["READ_ONLY_USER"]));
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

  it("gives emergency approval to holders of accept authority in the emergency roles only", () => {
    const emergency = step({ kind: "EMERGENCY_APPROVAL", eligibleRoles: ["CISO"] });
    expect(exceptionApprovalBlocker(ctx(["CISO"], "ciso"), emergency)).toBeNull();
    expect(exceptionApprovalBlocker(ctx(["CYBER_RISK_MANAGER"], "crm"), emergency)).toMatch(/authority/);
    expect(exceptionApprovalBlocker(ctx(["RISK_APPROVER"], "approver"), emergency)).toMatch(/requires: CISO/);
  });

  it("gives the retrospective review to security reviewers who did not approve the emergency", () => {
    const review = step({ kind: "RETROSPECTIVE_REVIEW", eligibleRoles: ["CYBER_RISK_MANAGER", "CISO"] });
    expect(exceptionApprovalBlocker(ctx(["CYBER_RISK_MANAGER"], "crm"), review)).toBeNull();
    expect(exceptionApprovalBlocker(ctx(["RISK_APPROVER"], "approver"), review)).toMatch(/authority/);
    expect(exceptionApprovalBlocker(ctx(["CISO"], "ciso"), { ...review, otherDeciderIds: ["ciso"] })).toMatch(/already decided another step/);
  });

  it("refuses steps that are not pending", () => {
    for (const status of ["WAITING", "APPROVED", "REJECTED", "INVALIDATED"] as const) {
      expect(exceptionApprovalBlocker(ctx(["CISO"], "ciso"), step({ status }))).toMatch(/not awaiting/);
    }
  });
});

describe("evidence documents", () => {
  it("lets the uploader see a document above their clearance, and no one else", () => {
    const analyst = ctx(["SECURITY_ANALYST"], "uploader");
    expect(canViewEvidence(analyst, { classification: "RESTRICTED", createdById: "uploader" })).toBe(true);
    expect(canViewEvidence(analyst, { classification: "RESTRICTED", createdById: "someone-else" })).toBe(false);
  });
  it("follows role clearance, not party membership", () => {
    expect(canViewEvidence(ctx(["SECURITY_ANALYST"]), { classification: "CONFIDENTIAL", createdById: "x" })).toBe(true);
    expect(canViewEvidence(ctx(["SECURITY_ANALYST"]), { classification: "RESTRICTED", createdById: "x" })).toBe(false);
    expect(canViewEvidence(ctx(["CISO"]), { classification: "RESTRICTED", createdById: "x" })).toBe(true);
    expect(canViewEvidence(ctx(["READ_ONLY_USER"]), { classification: "CONFIDENTIAL", createdById: "x" })).toBe(false);
  });
  it("builds a filter that admits documents with no version above clearance, or the uploader's or owner's own", () => {
    expect(evidenceVisibilityWhere(ctx(["SECURITY_ANALYST"], "u1"))).toEqual({
      OR: [
        { versions: { none: { classification: { notIn: ["PUBLIC", "INTERNAL", "CONFIDENTIAL"] } } } },
        { createdById: "u1" },
        { AND: [{ ownerId: { not: null } }, { ownerId: "u1" }] },
      ],
    });
  });
  it("lets only the CISO and Cyber Risk Manager manage required flags, holds and superseding", () => {
    const holders = ALL_ROLES.filter((role) => grantScope([role], "exception.evidenceManage") !== null);
    expect(holders.sort()).toEqual(["CISO", "CYBER_RISK_MANAGER"]);
  });
  it("limits comments to roles with the comment permission, and to named parties for most of them", () => {
    expect(grantScope(["CISO"], "exception.comment")).toBe("any");
    expect(grantScope(["SECURITY_ANALYST"], "exception.comment")).toBe("party");
    expect(grantScope(["READ_ONLY_USER"], "exception.comment")).toBeNull();
    expect(grantScope(["BOARD_VIEWER"], "exception.comment")).toBeNull();
  });
  it("lets a party attach evidence only where they may edit, and a stranger not at all", () => {
    const record = exception({ requesterId: "requester" });
    expect(canOnException(ctx(["SECURITY_ANALYST"], "requester"), "exception.edit", record)).toBe(true);
    expect(canOnException(ctx(["SECURITY_ANALYST"], "stranger"), "exception.edit", record)).toBe(false);
    expect(canOnException(ctx(["CISO"], "requester", "org-b"), "exception.edit", record)).toBe(false);
  });
});
