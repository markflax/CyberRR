import { describe, expect, it } from "vitest";
import { RoleKey } from "@/generated/prisma/enums";
import {
  approvalBlocker,
  can,
  canOnRisk,
  canViewRisk,
  riskVisibilityWhere,
  type RequestContext,
  type RiskAccessFields,
} from "@/server/authz/authorize";
import { PERMISSIONS, ROLE_GRANTS, grantScope, requiredApproverRoles, visibleClassifications } from "@/server/authz/permissions";

const ALL_ROLES = Object.values(RoleKey);

function ctx(roles: RoleKey[], userId = "me", organizationId = "org-a"): RequestContext {
  return { userId, organizationId, roles, name: "Test", email: "t@example.test", correlationId: "c" };
}

function risk(overrides: Partial<RiskAccessFields> = {}): RiskAccessFields {
  return {
    organizationId: "org-a",
    classification: "INTERNAL",
    ownerId: "owner",
    executiveSponsorId: null,
    securityRiskManagerId: null,
    assessorId: null,
    createdById: "creator",
    ...overrides,
  };
}

describe("role matrix", () => {
  it("defines grants for all sixteen roles using only known permissions", () => {
    expect(ALL_ROLES).toHaveLength(16);
    for (const role of ALL_ROLES) {
      for (const permission of Object.keys(ROLE_GRANTS[role])) expect(PERMISSIONS).toContain(permission);
    }
  });

  it("lets every role view the dashboard and risks", () => {
    for (const role of ALL_ROLES) {
      expect(can(ctx([role]), "dashboard.view")).toBe(true);
      expect(can(ctx([role]), "risk.view")).toBe(true);
    }
  });

  it("limits approval authority to the CISO and Risk Approver", () => {
    const approvers = ALL_ROLES.filter((r) => can(ctx([r]), "risk.approve"));
    expect(approvers.sort()).toEqual(["CISO", "RISK_APPROVER"]);
  });

  it("keeps platform administration separate from risk governance", () => {
    const admin = ctx(["SYSTEM_ADMINISTRATOR"]);
    for (const p of ["risk.create", "risk.edit", "risk.assess", "risk.approve", "risk.accept", "risk.close"] as const) {
      expect(can(admin, p)).toBe(false);
    }
    expect(can(admin, "config.manage")).toBe(true);
    expect(can(admin, "user.manage")).toBe(true);
  });

  it("gives read-only roles no change permissions", () => {
    const reads = ["dashboard.view", "risk.view", "risk.export", "audit.view", "exception.view", "exception.export"];
    const changes = PERMISSIONS.filter((p) => !reads.includes(p));
    for (const role of ["READ_ONLY_USER", "BOARD_VIEWER", "EXECUTIVE", "INTERNAL_AUDITOR", "LEGAL_REVIEWER", "FINANCE_REVIEWER"] as RoleKey[]) {
      for (const p of changes) expect(can(ctx([role]), p), `${role} ${p}`).toBe(false);
    }
  });

  it("restricts audit history to oversight roles", () => {
    const viewers = ALL_ROLES.filter((r) => can(ctx([r]), "audit.view")).sort();
    expect(viewers).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER", "INTERNAL_AUDITOR", "RISK_APPROVER", "SYSTEM_ADMINISTRATOR"]);
  });

  it("takes the broadest scope across multiple roles", () => {
    expect(grantScope(["BUSINESS_RISK_OWNER"], "risk.edit")).toBe("party");
    expect(grantScope(["BUSINESS_RISK_OWNER", "CYBER_RISK_MANAGER"], "risk.edit")).toBe("any");
    expect(grantScope(["READ_ONLY_USER"], "risk.edit")).toBeNull();
  });
});

describe("record-level access", () => {
  it("denies every action on a risk in another organization", () => {
    const outsider = ctx(["CISO"], "me", "org-b");
    expect(canViewRisk(outsider, risk())).toBe(false);
    for (const p of PERMISSIONS) expect(canOnRisk(outsider, p, risk())).toBe(false);
  });

  it("limits party-scoped roles to risks they are named on", () => {
    const owner = ctx(["BUSINESS_RISK_OWNER"], "owner");
    const other = ctx(["BUSINESS_RISK_OWNER"], "someone-else");
    expect(canOnRisk(owner, "risk.edit", risk())).toBe(true);
    expect(canOnRisk(other, "risk.edit", risk())).toBe(false);
    expect(canOnRisk(other, "risk.view", risk())).toBe(true);
  });

  it("applies confidentiality clearance", () => {
    const restricted = risk({ classification: "RESTRICTED" });
    const confidential = risk({ classification: "CONFIDENTIAL" });
    expect(canViewRisk(ctx(["CISO"]), restricted)).toBe(true);
    expect(canViewRisk(ctx(["INTERNAL_AUDITOR"]), restricted)).toBe(true);
    expect(canViewRisk(ctx(["EXECUTIVE"]), restricted)).toBe(false);
    expect(canViewRisk(ctx(["SECURITY_ANALYST"]), restricted)).toBe(false);
    expect(canViewRisk(ctx(["EXECUTIVE"]), confidential)).toBe(true);
    expect(canViewRisk(ctx(["BOARD_VIEWER"]), confidential)).toBe(false);
    expect(canViewRisk(ctx(["READ_ONLY_USER"]), risk())).toBe(true);
  });

  it("lets a named party see a risk above their clearance", () => {
    const restricted = risk({ classification: "RESTRICTED" });
    expect(canViewRisk(ctx(["BUSINESS_RISK_OWNER"], "owner"), restricted)).toBe(true);
    expect(canViewRisk(ctx(["BUSINESS_RISK_OWNER"], "nobody"), restricted)).toBe(false);
  });

  it("builds a list filter that matches the record-level rule", () => {
    const where = riskVisibilityWhere(ctx(["BOARD_VIEWER"], "me"));
    expect(where.organizationId).toBe("org-a");
    expect(where.OR).toContainEqual({ classification: { in: ["PUBLIC", "INTERNAL"] } });
    expect(where.OR).toContainEqual({ ownerId: "me" });
    expect(visibleClassifications(["CISO"])).toEqual(["PUBLIC", "INTERNAL", "CONFIDENTIAL", "RESTRICTED"]);
  });
});

describe("approval authority and segregation of duties", () => {
  const subject = { assessorId: "assessor", submittedById: "assessor", riskOwnerId: "owner", residualRating: "HIGH", appetiteStatus: "OUTSIDE_APPETITE" };

  it("allows an independent approver", () => {
    expect(approvalBlocker(ctx(["RISK_APPROVER"], "approver"), subject)).toBeNull();
  });

  it("blocks roles without approval authority", () => {
    expect(approvalBlocker(ctx(["CYBER_RISK_MANAGER"], "x"), subject)).toMatch(/approval authority/);
  });

  it("blocks the assessor, the submitter and the risk owner from approving", () => {
    expect(approvalBlocker(ctx(["CISO"], "assessor"), subject)).toMatch(/Segregation of duties/);
    expect(approvalBlocker(ctx(["CISO"], "sub"), { ...subject, submittedById: "sub" })).toMatch(/submitted/);
    expect(approvalBlocker(ctx(["CISO", "BUSINESS_RISK_OWNER"], "owner"), subject)).toMatch(/accountable owner/);
  });

  it("escalates critical or out-of-tolerance assessments to the CISO", () => {
    expect(requiredApproverRoles({ residualRating: "CRITICAL", appetiteStatus: "OUTSIDE_TOLERANCE" })).toEqual(["CISO"]);
    expect(requiredApproverRoles({ residualRating: "HIGH", appetiteStatus: "OUTSIDE_TOLERANCE" })).toEqual(["CISO"]);
    expect(requiredApproverRoles({ residualRating: "HIGH", appetiteStatus: "OUTSIDE_APPETITE" })).toEqual(["RISK_APPROVER", "CISO"]);
    const critical = { ...subject, residualRating: "CRITICAL", appetiteStatus: "OUTSIDE_TOLERANCE" };
    expect(approvalBlocker(ctx(["RISK_APPROVER"], "approver"), critical)).toMatch(/requires approval by: CISO/);
    expect(approvalBlocker(ctx(["CISO"], "ciso"), critical)).toBeNull();
  });
});
