import { describe, expect, it } from "vitest";
import { csvCell } from "@/server/csv";
import { REPORT_DATASET_KEYS } from "@/server/platform/reporting/datasets/registry";
import { reportRowsToCsv } from "@/server/domains/report-builder/export";
import { can } from "@/server/authz/authorize";
import { PERMISSIONS, ROLE_GRANTS } from "@/server/authz/permissions";
import { RoleKey } from "@/generated/prisma/enums";

describe("G32 report builder", () => {
  it("matches registered dataset keys to the database check constraint", () => {
    expect([...REPORT_DATASET_KEYS].sort()).toEqual(["controls", "exceptions", "findings", "risks", "vendors"]);
  });

  it("neutralizes formula injection in CSV exports", () => {
    const csv = reportRowsToCsv(["Title"], [{ title: "=cmd|'/c calc'!A0" }], ["title"]);
    expect(csv).toContain("'=cmd");
    expect(csvCell("=1+1")).toBe("'=1+1");
  });

  it("keeps BOARD_VIEWER and external roles off reporting.template permissions", () => {
    for (const p of PERMISSIONS) {
      if (!p.startsWith("reporting.template.")) continue;
      expect(can({ userId: "b", organizationId: "o", roles: ["BOARD_VIEWER"], scope: null, name: "B", email: "b@test", correlationId: "c" }, p)).toBe(false);
      expect(can({ userId: "e", organizationId: "o", roles: ["EXTERNAL_AUDITOR"], scope: null, name: "E", email: "e@test", correlationId: "c" }, p)).toBe(false);
      expect(can({ userId: "v", organizationId: "o", roles: ["VENDOR_RESPONDENT"], scope: null, name: "V", email: "v@test", correlationId: "c" }, p)).toBe(false);
    }
    expect(Object.keys(ROLE_GRANTS.BOARD_VIEWER)).toEqual(["reporting.board.view"]);
  });

  it("registers reporting.template permissions for CISO and cyber risk manager", () => {
    expect(ROLE_GRANTS.CISO["reporting.template.manage"]).toBe("any");
    expect(ROLE_GRANTS.CYBER_RISK_MANAGER["reporting.template.manage"]).toBe("any");
    for (const role of [RoleKey.READ_ONLY_USER, RoleKey.SECURITY_ANALYST] as const) {
      expect(ROLE_GRANTS[role]["reporting.template.manage"]).toBeUndefined();
      expect(ROLE_GRANTS[role]["reporting.template.view"]).toBe("any");
    }
  });
});