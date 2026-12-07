import { describe, expect, it } from "vitest";
import { RoleKey } from "@/generated/prisma/enums";
import { can, type RequestContext } from "@/server/authz/authorize";
import { PERMISSIONS } from "@/server/authz/permissions";

const ALL_ROLES = Object.values(RoleKey);

function ctx(roles: RoleKey[]): RequestContext {
  return { userId: "u1", organizationId: "org", roles, scope: null, name: "Test", email: "t@test", correlationId: "c" };
}

const holders = (p: (typeof PERMISSIONS)[number]) => ALL_ROLES.filter((r) => can(ctx([r]), p)).sort();

describe("quant permissions (G19)", () => {
  it("registers four quant permissions", () => {
    expect(PERMISSIONS.filter((p) => p.startsWith("quant."))).toHaveLength(4);
    expect(PERMISSIONS).toHaveLength(109);
  });

  it("gives manage and approve to risk roles appropriately", () => {
    expect(holders("quant.manage")).toEqual(expect.arrayContaining(["CISO", "CYBER_RISK_MANAGER", "RISK_ASSESSOR"]));
    expect(holders("quant.approve")).toEqual(expect.arrayContaining(["CISO", "RISK_APPROVER"]));
    expect(holders("quant.export")).toEqual(expect.arrayContaining(["FINANCE_REVIEWER", "INTERNAL_AUDITOR"]));
  });

  it("gives no external role any quant permission", () => {
    for (const role of ["EXTERNAL_AUDITOR", "VENDOR_RESPONDENT"] as RoleKey[]) {
      for (const p of PERMISSIONS.filter((x) => x.startsWith("quant."))) {
        expect(can(ctx([role]), p), `${role} ${p}`).toBe(false);
      }
    }
  });
});