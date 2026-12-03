import { describe, expect, it } from "vitest";
import { CONTROL_EVIDENCE_ROLES, CONTROL_REQUIRED_ROLES, ASSESSMENT_CONTROL_EVIDENCE_ROLES } from "@/server/domains/control/evidence-rules";
import { EXPIRING_SOON_DAYS, expiryBounds, expiryState, linkClassificationBlocker, reviewBlocker, roleCompleteness, type RoleDocument } from "@/server/domains/evidence/rules";
import { evidenceCompleteness } from "@/server/domains/exception/evidence-rules";
import { evidenceFilterSchema, evidenceListQuerySchema } from "@/server/domains/evidence/schemas";
import { isViewModule, viewPath, viewQuerySchemaFor } from "@/server/domains/savedview/rules";

const DAY = 86_400_000;
const today = new Date("2026-12-03T15:00:00Z");
const day = (offset: number) => new Date(Date.UTC(2026, 11, 3) + offset * DAY);

describe("classification floor on linking", () => {
  it("lets a document support a record classified at or below it", () => {
    expect(linkClassificationBlocker("CONFIDENTIAL", "CONFIDENTIAL")).toBeNull();
    expect(linkClassificationBlocker("RESTRICTED", "INTERNAL")).toBeNull();
  });

  it("refuses a record classified above the document and says what to do, instead of raising it silently", () => {
    expect(linkClassificationBlocker("INTERNAL", "CONFIDENTIAL")).toBe(
      "This document is classified internal and the record is confidential. Add a version classified confidential or higher first, then link it.",
    );
    expect(linkClassificationBlocker("CONFIDENTIAL", "RESTRICTED")).toMatch(/restricted or higher/);
  });
});

describe("expiry", () => {
  it("is derived from the valid-until date: valid through the day, expired from the next", () => {
    expect(expiryState(null, today)).toBe("NO_EXPIRY");
    expect(expiryState(day(0), today)).toBe("EXPIRING_SOON");
    expect(expiryState(day(-1), today)).toBe("EXPIRED");
    expect(expiryState(day(EXPIRING_SOON_DAYS), today)).toBe("EXPIRING_SOON");
    expect(expiryState(day(EXPIRING_SOON_DAYS + 1), today)).toBe("VALID");
  });

  it("uses UTC calendar days, whatever the time of day", () => {
    expect(expiryState(day(0), new Date("2026-12-03T23:59:59Z"))).toBe("EXPIRING_SOON");
    expect(expiryState(day(0), new Date("2026-12-04T00:00:00Z"))).toBe("EXPIRED");
  });

  it("gives list filters the same day boundaries", () => {
    expect(expiryBounds(today)).toEqual({ today: day(0), soon: day(EXPIRING_SOON_DAYS) });
  });
});

describe("review", () => {
  const base = { reviewerId: "reviewer", versionUploadedById: "uploader", version: 2, latestVersion: 2, supersededAt: null, status: "ACCEPTED" as const, note: null };

  it("allows someone other than the uploader to review the latest version", () => {
    expect(reviewBlocker(base)).toBeNull();
    expect(reviewBlocker({ ...base, status: "REJECTED", note: "Covers only two of five systems." })).toBeNull();
  });

  it("never lets the uploader review their own version", () => {
    expect(reviewBlocker({ ...base, reviewerId: "uploader" })).toBe("You uploaded this version, so someone else must review it.");
  });

  it("reviews only the latest version of a current document, and needs a reason to reject", () => {
    expect(reviewBlocker({ ...base, version: 1 })).toMatch(/latest version/);
    expect(reviewBlocker({ ...base, supersededAt: today })).toMatch(/superseded/);
    expect(reviewBlocker({ ...base, status: "REJECTED", note: "too short" })).toMatch(/at least 10 characters/);
  });
});

describe("completeness by role", () => {
  const doc = (role: string, overrides: Partial<RoleDocument> = {}): RoleDocument => ({ role, supersededAt: null, latestScanStatus: "NOT_APPLICABLE", ...overrides });

  it("marks each required role present, missing, expired or rejected", () => {
    const result = roleCompleteness({
      requiredRoles: ["DESIGN_EVIDENCE", "OPERATING_EVIDENCE", "IMPLEMENTATION_EVIDENCE", "OTHER_SUPPORTING"],
      documents: [doc("DESIGN_EVIDENCE"), doc("OPERATING_EVIDENCE", { expiresOn: day(-1) }), doc("IMPLEMENTATION_EVIDENCE", { reviewStatus: "REJECTED" })],
      today,
    });
    expect(result.roles).toEqual([
      { role: "DESIGN_EVIDENCE", state: "PRESENT" },
      { role: "OPERATING_EVIDENCE", state: "EXPIRED" },
      { role: "IMPLEMENTATION_EVIDENCE", state: "REJECTED" },
      { role: "OTHER_SUPPORTING", state: "MISSING" },
    ]);
    expect(result).toMatchObject({ missing: ["OTHER_SUPPORTING"], expired: 1, rejected: 1, complete: false });
  });

  it("takes the strongest document for a role, and ignores superseded documents", () => {
    const result = roleCompleteness({
      requiredRoles: ["OPERATING_EVIDENCE"],
      documents: [doc("OPERATING_EVIDENCE", { expiresOn: day(-5) }), doc("OPERATING_EVIDENCE", { latestScanStatus: "NOT_SCANNED" }), doc("OPERATING_EVIDENCE", { supersededAt: day(-2) })],
      today,
    });
    expect(result.roles).toEqual([{ role: "OPERATING_EVIDENCE", state: "UNSCANNED" }]);
    expect(result.complete).toBe(true);
    expect(roleCompleteness({ requiredRoles: ["OPERATING_EVIDENCE"], documents: [doc("OPERATING_EVIDENCE", { supersededAt: day(-2) })], today }).complete).toBe(false);
  });

  it("counts an accepted document that has not expired, and an expiring-soon one, as present", () => {
    const result = roleCompleteness({ requiredRoles: ["DESIGN_EVIDENCE"], documents: [doc("DESIGN_EVIDENCE", { reviewStatus: "ACCEPTED", expiresOn: day(3) })], today });
    expect(result.roles).toEqual([{ role: "DESIGN_EVIDENCE", state: "PRESENT" }]);
  });

  it("keeps the exception shape, where a typed reference covers a kind", () => {
    const result = evidenceCompleteness({
      requiredKinds: ["LEGAL_COMPLIANCE_ASSESSMENT", "BUSINESS_JUSTIFICATION"],
      referenceKinds: ["BUSINESS_JUSTIFICATION"],
      documents: [{ kind: "LEGAL_COMPLIANCE_ASSESSMENT", supersededAt: null, latestScanStatus: "CLEAN", reviewStatus: "REJECTED" }],
      today,
    });
    expect(result.kinds).toEqual([
      { kind: "LEGAL_COMPLIANCE_ASSESSMENT", state: "REJECTED" },
      { kind: "BUSINESS_JUSTIFICATION", state: "REFERENCE_ONLY" },
    ]);
    expect(result.complete).toBe(false);
  });

  it("requires design and operating evidence on a control, out of the roles a control accepts", () => {
    expect(CONTROL_REQUIRED_ROLES.every((r) => CONTROL_EVIDENCE_ROLES.includes(r))).toBe(true);
    expect([...CONTROL_REQUIRED_ROLES]).toEqual(["DESIGN_EVIDENCE", "OPERATING_EVIDENCE"]);
    expect(ASSESSMENT_CONTROL_EVIDENCE_ROLES).toContain("EFFECTIVENESS_EVIDENCE");
  });
});

describe("library register query", () => {
  it("accepts the register's filters and refuses unknown values", () => {
    expect(evidenceFilterSchema.parse({ review: "NOT_REVIEWED", expiry: "EXPIRED", subjectType: "CONTROL", status: "CURRENT" })).toMatchObject({ review: "NOT_REVIEWED", expiry: "EXPIRED", subjectType: "CONTROL" });
    expect(evidenceFilterSchema.safeParse({ subjectType: "RISK" }).success).toBe(false);
    expect(evidenceListQuerySchema.parse({})).toMatchObject({ page: 1, pageSize: 25, sort: "evidenceNumber", dir: "desc" });
  });

  it("is a saved-view register at /evidence", () => {
    expect(isViewModule("evidence")).toBe(true);
    expect(viewPath("evidence")).toBe("/evidence");
    expect(viewQuerySchemaFor("evidence").parse({ expiry: "EXPIRING_SOON", page: "2", organizationId: "x", sort: "evidenceNumber", dir: "desc" })).toEqual({ expiry: "EXPIRING_SOON" });
  });
});
