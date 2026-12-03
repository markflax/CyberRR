import { describe, expect, it } from "vitest";
import { classificationAtLeast, supersedeBlocker } from "@/server/domains/evidence/rules";
import { mergeActivity } from "@/server/domains/exception/activity";
import {
  EVIDENCE_FROZEN_STATUSES,
  evidenceCompleteness,
  evidenceFrozen,
  FROZEN_MESSAGE,
  requiredKindsOf,
} from "@/server/domains/exception/evidence-rules";
import { fmtBytes } from "@/lib/format";

const open = { frozen: false, frozenMessage: "closed" };

describe("classification floor", () => {
  it("allows the same or a higher classification, never a lower one", () => {
    expect(classificationAtLeast("CONFIDENTIAL", "CONFIDENTIAL")).toBe(true);
    expect(classificationAtLeast("RESTRICTED", "CONFIDENTIAL")).toBe(true);
    expect(classificationAtLeast("INTERNAL", "CONFIDENTIAL")).toBe(false);
    expect(classificationAtLeast("PUBLIC", "INTERNAL")).toBe(false);
  });
});

describe("when evidence can be superseded", () => {
  const doc = { required: false, legalHold: false, supersededAt: null };
  it("allows ordinary evidence on an open record", () => {
    expect(supersedeBlocker(doc, open)).toBeNull();
  });
  it("refuses required evidence, held evidence, superseded evidence and a closed record", () => {
    expect(supersedeBlocker({ ...doc, required: true }, open)).toMatch(/required/);
    expect(supersedeBlocker({ ...doc, legalHold: true }, open)).toMatch(/legal hold/);
    expect(supersedeBlocker({ ...doc, supersededAt: new Date() }, open)).toMatch(/already been superseded/);
    expect(supersedeBlocker(doc, { frozen: true, frozenMessage: "closed" })).toBe("closed");
  });
  it("reports a hold before a required flag", () => {
    expect(supersedeBlocker({ ...doc, required: true, legalHold: true }, open)).toMatch(/legal hold/);
  });
});

describe("exceptions closed to evidence changes", () => {
  it("freezes finished exceptions only", () => {
    expect([...EVIDENCE_FROZEN_STATUSES].sort()).toEqual(["CLOSED", "REJECTED", "REVOKED", "WITHDRAWN"]);
    for (const status of ["ACTIVE", "DRAFT", "SUSPENDED", "EXPIRED", "PENDING_CLOSURE_VALIDATION"] as const) expect(evidenceFrozen(status), status).toBe(false);
    expect(evidenceFrozen("CLOSED")).toBe(true);
    expect(FROZEN_MESSAGE).toMatch(/closed to changes/);
  });
});

describe("required documentation", () => {
  it("reads the document kinds from a category's requirements", () => {
    expect(requiredKindsOf(["obligations", "doc:LEGAL_COMPLIANCE_ASSESSMENT", "scope:SYSTEM", "doc:MEETING_NOTES"])).toEqual(["LEGAL_COMPLIANCE_ASSESSMENT", "MEETING_NOTES"]);
    expect(requiredKindsOf([])).toEqual([]);
  });

  const required = ["LEGAL_COMPLIANCE_ASSESSMENT"] as const;
  const doc = (over: Partial<Parameters<typeof evidenceCompleteness>[0]["documents"][number]> = {}) => ({
    kind: "LEGAL_COMPLIANCE_ASSESSMENT" as const,
    supersededAt: null,
    latestScanStatus: "CLEAN" as const,
    ...over,
  });

  it("is missing when nothing satisfies a kind", () => {
    const result = evidenceCompleteness({ requiredKinds: required, referenceKinds: [], documents: [] });
    expect(result).toMatchObject({ complete: false, missing: ["LEGAL_COMPLIANCE_ASSESSMENT"], unscanned: 0 });
  });
  it("is present for a clean file, a note or a link", () => {
    for (const status of ["CLEAN", "NOT_APPLICABLE"] as const) {
      expect(evidenceCompleteness({ requiredKinds: required, referenceKinds: [], documents: [doc({ latestScanStatus: status })] }).kinds[0]?.state).toBe("PRESENT");
    }
  });
  it("says so when the satisfying file was not scanned", () => {
    const result = evidenceCompleteness({ requiredKinds: required, referenceKinds: [], documents: [doc({ latestScanStatus: "NOT_SCANNED" })] });
    expect(result.kinds[0]?.state).toBe("UNSCANNED");
    expect(result).toMatchObject({ complete: true, unscanned: 1 });
  });
  it("counts a typed reference from the request as reference only", () => {
    const result = evidenceCompleteness({ requiredKinds: required, referenceKinds: ["LEGAL_COMPLIANCE_ASSESSMENT"], documents: [] });
    expect(result.kinds[0]?.state).toBe("REFERENCE_ONLY");
    expect(result.complete).toBe(true);
  });
  it("ignores superseded documents and documents with no version", () => {
    expect(evidenceCompleteness({ requiredKinds: required, referenceKinds: [], documents: [doc({ supersededAt: new Date() })] }).complete).toBe(false);
    expect(evidenceCompleteness({ requiredKinds: required, referenceKinds: [], documents: [doc({ latestScanStatus: null })] }).complete).toBe(false);
  });
  it("prefers a scanned document over an unscanned one for the same kind", () => {
    const result = evidenceCompleteness({
      requiredKinds: required,
      referenceKinds: [],
      documents: [doc({ latestScanStatus: "NOT_SCANNED" }), doc({ latestScanStatus: "CLEAN" })],
    });
    expect(result.kinds[0]?.state).toBe("PRESENT");
  });
  it("lists each required kind once", () => {
    expect(evidenceCompleteness({ requiredKinds: ["MEETING_NOTES", "MEETING_NOTES"], referenceKinds: [], documents: [] }).kinds).toHaveLength(1);
  });
});

describe("activity timeline", () => {
  it("merges events and comments newest first with a stable order for equal times", () => {
    const t = (s: string) => new Date(s);
    const entries = mergeActivity(
      [{ id: "e1", occurredAt: t("2026-01-01T10:00:00Z") }, { id: "e2", occurredAt: t("2026-01-01T12:00:00Z") }],
      [{ id: "c1", createdAt: t("2026-01-01T11:00:00Z") }, { id: "c2", createdAt: t("2026-01-01T12:00:00Z") }],
    );
    expect(entries.map((e) => e.id)).toEqual(["e2", "c2", "c1", "e1"]);
  });
});

describe("file size display", () => {
  it("formats bytes, kilobytes and megabytes", () => {
    expect(fmtBytes(0)).toBe("0 B");
    expect(fmtBytes(1023)).toBe("1023 B");
    expect(fmtBytes(1536)).toBe("1.5 KB");
    expect(fmtBytes(10 * 1024 * 1024)).toBe("10.0 MB");
    expect(fmtBytes(null)).toBe("—");
  });
});
