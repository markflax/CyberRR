import { describe, expect, it } from "vitest";
import {
  mappingAddresses,
  requirementCompliancePostures,
  requirementMatchesPosture,
  type MappedControlInput,
} from "@/server/domains/framework/compliance";

const control = (overrides: Partial<MappedControlInput> = {}): MappedControlInput => ({
  coverage: "FULL",
  overallEffectiveness: "EFFECTIVE",
  evidenceComplete: true,
  openDeficiency: false,
  ...overrides,
});

describe("requirement compliance postures", () => {
  it("counts applicable and gap separately on an applicable framework with no addressing mapping", () => {
    const postures = requirementCompliancePostures({ frameworkApplies: true, mappedControls: [] });
    expect(postures.has("applicable")).toBe(true);
    expect(postures.has("gap")).toBe(true);
    expect(postures.has("mapped")).toBe(false);
  });

  it("treats validated coverage and mapped the same for approved addressing mappings", () => {
    const postures = requirementCompliancePostures({ frameworkApplies: true, mappedControls: [control()] });
    expect(postures.has("mapped")).toBe(true);
    expect(postures.has("validatedCoverage")).toBe(true);
    expect(postures.has("gap")).toBe(false);
  });

  it("keeps evidence, testing and deficiencies as separate postures", () => {
    const postures = requirementCompliancePostures({
      frameworkApplies: true,
      mappedControls: [control({ evidenceComplete: false, overallEffectiveness: "NOT_TESTED", openDeficiency: true })],
    });
    expect(postures.has("insufficientEvidence")).toBe(true);
    expect(postures.has("notAssessed")).toBe(true);
    expect(postures.has("deficiency")).toBe(true);
  });

  it("ignores NONE and NOT_APPLICABLE mappings for addressing counts", () => {
    const postures = requirementCompliancePostures({
      frameworkApplies: true,
      mappedControls: [control({ coverage: "NONE" }), control({ coverage: "NOT_APPLICABLE" })],
    });
    expect(postures.has("mapped")).toBe(false);
    expect(postures.has("gap")).toBe(true);
  });

  it("marks not applicable when the framework does not apply", () => {
    expect(requirementMatchesPosture({ frameworkApplies: false, mappedControls: [] }, "notApplicable")).toBe(true);
    expect(requirementMatchesPosture({ frameworkApplies: false, mappedControls: [] }, "applicable")).toBe(false);
  });
});

describe("mappingAddresses", () => {
  it("includes full, partial and supporting only", () => {
    expect(mappingAddresses("FULL")).toBe(true);
    expect(mappingAddresses("PARTIAL")).toBe(true);
    expect(mappingAddresses("SUPPORTING")).toBe(true);
    expect(mappingAddresses("NONE")).toBe(false);
  });
});