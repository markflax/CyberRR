import { describe, expect, it } from "vitest";
import { csvCell } from "@/server/csv";
import { REPORT_DATASET_KEYS } from "@/server/platform/reporting/datasets/registry";
import { Readable } from "node:stream";
import ExcelJS from "exceljs";
import { reportRowsToCsv, reportRowsToXlsx } from "@/server/domains/report-builder/export";
import { can } from "@/server/authz/authorize";
import { PERMISSIONS, ROLE_GRANTS } from "@/server/authz/permissions";
import { RoleKey } from "@/generated/prisma/enums";

describe("G32 report builder", () => {
  it("matches registered dataset keys to the database check constraint", () => {
    expect([...REPORT_DATASET_KEYS].sort()).toEqual(["controls", "exceptions", "findings", "risks", "vendors"]);
  });

  it("round-trips risk-like rows through exceljs xlsx write and read", async () => {
    const header = ["Risk ID", "Title", "Residual score"];
    const rows = [{ riskId: "CYB-2026-0001", title: "Phishing awareness", residualScore: 12 }];
    const columnKeys = ["riskId", "title", "residualScore"];
    const buffer = await reportRowsToXlsx(header, rows, columnKeys, "Risks");
    const book = new ExcelJS.Workbook();
    await book.xlsx.read(Readable.from(buffer));
    const sheet = book.getWorksheet("Risks");
    expect(sheet).toBeDefined();
    expect(sheet!.rowCount).toBe(2);
    expect(sheet!.getRow(1).getCell(1).value).toBe("Risk ID");
    expect(sheet!.getRow(1).getCell(2).value).toBe("Title");
    expect(sheet!.getRow(1).getCell(3).value).toBe("Residual score");
    expect(sheet!.getRow(2).getCell(1).value).toBe("CYB-2026-0001");
    expect(sheet!.getRow(2).getCell(2).value).toBe("Phishing awareness");
    expect(sheet!.getRow(2).getCell(3).value).toBe(12);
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