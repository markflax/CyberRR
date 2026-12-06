import { describe, expect, it } from "vitest";
import { can } from "@/server/authz/authorize";
import { PERMISSIONS, ROLE_GRANTS } from "@/server/authz/permissions";
import type { RequestContext } from "@/server/authz/authorize";

const ctx = (roles: RequestContext["roles"]): RequestContext => ({
  userId: "u",
  organizationId: "o",
  roles,
  scope: null,
  name: "U",
  email: "u@example.test",
  correlationId: "c",
});

describe("integration.view (G20)", () => {
  it("remains in the permission table after G21", () => {
    expect(PERMISSIONS).toContain("integration.view");
    expect(PERMISSIONS).toHaveLength(104);
  });

  it("is granted to administrators, risk leads and internal audit", () => {
    for (const role of Object.keys(ROLE_GRANTS) as RequestContext["roles"]) {
      expect(can(ctx([role]), "integration.view"), role).toBe(
        ["SYSTEM_ADMINISTRATOR", "CISO", "CYBER_RISK_MANAGER", "INTERNAL_AUDITOR"].includes(role),
      );
    }
  });
});