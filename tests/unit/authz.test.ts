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
import type { UserScope } from "@/server/authz/scope";
import { EXTERNAL_ROLES, PERMISSIONS, ROLE_GRANTS, grantScope, requiredApproverRoles, visibleClassifications } from "@/server/authz/permissions";

const ALL_ROLES = Object.values(RoleKey);
const INTERNAL_ROLES = ALL_ROLES.filter((r) => !EXTERNAL_ROLES.includes(r));

function ctx(roles: RoleKey[], userId = "me", organizationId = "org-a", scope: UserScope | null = null): RequestContext {
  return { userId, organizationId, roles, scope, name: "Test", email: "t@example.test", correlationId: "c" };
}

function risk(overrides: Partial<RiskAccessFields> = {}): RiskAccessFields {
  return {
    organizationId: "org-a",
    businessUnitId: null,
    legalEntityId: null,
    regionId: null,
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
  it("defines grants for all twenty-two roles using only known permissions", () => {
    expect(ALL_ROLES).toHaveLength(22);
    expect(PERMISSIONS).toHaveLength(112);
    for (const role of ALL_ROLES) {
      for (const permission of Object.keys(ROLE_GRANTS[role])) expect(PERMISSIONS).toContain(permission);
    }
  });

  it("lets every internal role view the dashboard and risks, except board viewers (G31)", () => {
    for (const role of INTERNAL_ROLES) {
      if (role === "BOARD_VIEWER") {
        expect(can(ctx([role]), "dashboard.view")).toBe(false);
        expect(can(ctx([role]), "risk.view")).toBe(false);
        continue;
      }
      expect(can(ctx([role]), "dashboard.view")).toBe(true);
      expect(can(ctx([role]), "risk.view")).toBe(true);
    }
  });

  it("gives the external auditor no permission and the vendor respondent portal-only grants", () => {
    expect([...EXTERNAL_ROLES].sort()).toEqual(["EXTERNAL_AUDITOR", "VENDOR_RESPONDENT"]);
    expect(Object.keys(ROLE_GRANTS.EXTERNAL_AUDITOR).sort()).toEqual(["auditorPortal.view"]);
    for (const p of PERMISSIONS) {
      const expected = p === "auditorPortal.view";
      expect(can(ctx(["EXTERNAL_AUDITOR"]), p), `EXTERNAL_AUDITOR ${p}`).toBe(expected);
    }
    expect(Object.keys(ROLE_GRANTS.VENDOR_RESPONDENT).sort()).toEqual(["vendorPortal.respond", "vendorPortal.upload", "vendorPortal.view"].sort());
    for (const p of PERMISSIONS) {
      const expected = p.startsWith("vendorPortal.");
      expect(can(ctx(["VENDOR_RESPONDENT"]), p), `VENDOR_RESPONDENT ${p}`).toBe(expected);
    }
    expect(canViewRisk(ctx(["VENDOR_RESPONDENT"], "x"), risk({ classification: "PUBLIC", ownerId: "x" }))).toBe(false);
  });

  it("gives the four new internal roles view access only, at a clearance below Restricted, except that a control tester maintains and reviews evidence and performs control tests", () => {
    const viewOnly = ["dashboard.view", "risk.view", "exception.view", "inventory.view", "evidence.view", "policy.view", "control.view", "framework.view", "soa.view", "template.view", "finding.view"];
    expect(Object.keys(ROLE_GRANTS.VENDOR_MANAGER).sort()).toEqual(
      [...viewOnly, "vendor.view", "vendor.manage", "vendor.tier", "vendor.export", "vendor.comment"].sort(),
    );
    expect(Object.keys(ROLE_GRANTS.PROCUREMENT).sort()).toEqual(
      [...viewOnly, "vendor.view", "vendor.manage", "vendor.export", "vendor.comment"].sort(),
    );
    expect(Object.keys(ROLE_GRANTS.PRIVACY_OFFICER).sort()).toEqual(
      [...viewOnly, "vendor.view", "template.manage", "engagement.view", "engagement.manage", "engagement.respond"].sort(),
    );
    expect(Object.keys(ROLE_GRANTS.CONTROL_TESTER).sort()).toEqual(
      [...viewOnly, "vendor.view", "evidence.manage", "evidence.review", "control.test", "engagement.view", "engagement.respond"].sort(),
    );
    expect(grantScope(["CONTROL_TESTER"], "evidence.manage")).toBe("party");
    for (const role of ["CONTROL_TESTER", "VENDOR_MANAGER", "PROCUREMENT", "PRIVACY_OFFICER"] as RoleKey[]) {
      expect(visibleClassifications([role]), role).not.toContain("RESTRICTED");
    }
    expect(visibleClassifications(["CONTROL_TESTER"])).toContain("CONFIDENTIAL");
    expect(visibleClassifications(["VENDOR_MANAGER"])).not.toContain("CONFIDENTIAL");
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

  it("limits board viewers to published board records only (G31)", () => {
    const board = ctx(["BOARD_VIEWER"]);
    expect(can(board, "reporting.board.view")).toBe(true);
    expect(can(board, "dashboard.view")).toBe(false);
    expect(can(board, "reporting.snapshot.view")).toBe(false);
    expect(can(board, "reporting.board.prepare")).toBe(false);
  });

  it("gives read-only roles no change permissions, apart from internal audit's control testing (G12)", () => {
    const reads = ["dashboard.view", "risk.view", "risk.export", "audit.view", "exception.view", "exception.export", "inventory.view", "inventory.export", "vendor.view", "vendor.export", "evidence.view", "evidence.export", "policy.view", "policy.export", "control.view", "control.export", "framework.view", "framework.export", "soa.view", "soa.export", "template.view", "template.export", "finding.view", "finding.export", "engagement.view", "engagement.export", "quant.view", "quant.export", "reporting.snapshot.view", "reporting.board.view", "reporting.template.view", "audit.engagement.view", "intelligence.alert.view"];
    const changes = PERMISSIONS.filter((p) => !reads.includes(p));
    const AUDIT_TESTING = ["control.planTests", "control.test", "control.reviewTest", "control.classifyDeficiency"];
    for (const role of ["READ_ONLY_USER", "EXECUTIVE", "INTERNAL_AUDITOR", "LEGAL_REVIEWER", "FINANCE_REVIEWER"] as RoleKey[]) {
      // An executive may be named a policy's approval authority (ADR-026); internal audit plans,
      // performs and reviews control tests and finalizes deficiency classifications (ADR-033).
      const allowed = (p: string) =>
        (role === "EXECUTIVE" && (p === "policy.approve" || p === "reporting.board.approve"))
        || (role === "INTERNAL_AUDITOR" && (AUDIT_TESTING.includes(p) || p === "integration.view" || p === "reporting.snapshot.view" || p.startsWith("audit.engagement.")));
      for (const p of changes) expect(can(ctx([role]), p), `${role} ${p}`).toBe(allowed(p));
    }
  });

  it("limits evidence review and export, and gives practitioners evidence management over their own documents only", () => {
    const reviewers = ALL_ROLES.filter((r) => can(ctx([r]), "evidence.review")).sort();
    expect(reviewers).toEqual(["CISO", "COMPLIANCE_MANAGER", "CONTROL_TESTER", "CYBER_RISK_MANAGER", "RISK_ASSESSOR"]);
    const exporters = ALL_ROLES.filter((r) => can(ctx([r]), "evidence.export")).sort();
    expect(exporters).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER", "INTERNAL_AUDITOR"]);
    for (const role of ["SECURITY_ANALYST", "BUSINESS_RISK_OWNER", "CONTROL_OWNER", "TREATMENT_OWNER", "RISK_ASSESSOR", "CONTROL_TESTER"] as RoleKey[]) {
      expect(grantScope([role], "evidence.manage"), role).toBe("party");
    }
    expect(grantScope(["CYBER_RISK_MANAGER"], "evidence.manage")).toBe("any");
    expect(can(ctx(["EXTERNAL_AUDITOR"]), "evidence.view")).toBe(false);
    expect(can(ctx(["VENDOR_RESPONDENT"]), "evidence.view")).toBe(false);
    expect(can(ctx(["VENDOR_RESPONDENT"]), "vendorPortal.upload")).toBe(true);
  });

  it("restricts audit history to oversight roles", () => {
    const viewers = ALL_ROLES.filter((r) => can(ctx([r]), "audit.view")).sort();
    expect(viewers).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER", "INTERNAL_AUDITOR", "RISK_APPROVER", "SYSTEM_ADMINISTRATOR"]);
  });

  it("limits audit engagement read access to oversight, owners and executives", () => {
    const viewers = ALL_ROLES.filter((r) => can(ctx([r]), "audit.engagement.view")).sort();
    expect(viewers).toEqual([
      "BUSINESS_RISK_OWNER",
      "CISO",
      "COMPLIANCE_MANAGER",
      "CONTROL_OWNER",
      "CYBER_RISK_MANAGER",
      "EXECUTIVE",
      "INTERNAL_AUDITOR",
      "SYSTEM_ADMINISTRATOR",
      "TREATMENT_OWNER",
    ]);
    for (const role of ["BOARD_VIEWER", "READ_ONLY_USER", "VENDOR_MANAGER", "SECURITY_ANALYST", "RISK_ASSESSOR"] as RoleKey[]) {
      expect(can(ctx([role]), "audit.engagement.view"), role).toBe(false);
    }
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
    expect(riskVisibilityWhere(ctx(["BOARD_VIEWER"], "me"))).toEqual({ id: "__none__" });
    const where = riskVisibilityWhere(ctx(["READ_ONLY_USER"], "me"));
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
