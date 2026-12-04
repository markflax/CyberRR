import { describe, expect, it } from "vitest";
import { VendorTier } from "@/generated/prisma/enums";
import { recommendVendorTier, tierLabel } from "@/server/domains/vendor/tiering/engine";
import { TIER_FACTOR_KEYS } from "@/server/domains/vendor/tiering/model";

const allHigh = Object.fromEntries(TIER_FACTOR_KEYS.map((k) => [k, "HIGH"])) as Record<(typeof TIER_FACTOR_KEYS)[number], "HIGH">;

describe("recommendVendorTier", () => {
  it("returns a conservative tier when any factor is not recorded", () => {
    const result = recommendVendorTier({ ...allHigh, dataVolume: "NOT_RECORDED" });
    expect(result.complete).toBe(false);
    expect(result.recommendedTier).toBe(VendorTier.TIER_4_LOW);
    expect(result.explanation[0]).toMatch(/not recorded/i);
  });

  it("maps a high uniform score to tier 1 and explains each factor", () => {
    const result = recommendVendorTier(allHigh);
    expect(result.complete).toBe(true);
    expect(result.recommendedTier).toBe(VendorTier.TIER_1_CRITICAL);
    expect(result.explanation.some((line) => line.includes("Business criticality"))).toBe(true);
    expect(result.explanation.at(-1)).toMatch(tierLabel(VendorTier.TIER_1_CRITICAL));
  });

  it("maps low factors to tier 4", () => {
    const low = Object.fromEntries(TIER_FACTOR_KEYS.map((k) => [k, "LOW"])) as Record<(typeof TIER_FACTOR_KEYS)[number], "LOW">;
    const result = recommendVendorTier(low);
    expect(result.recommendedTier).toBe(VendorTier.TIER_4_LOW);
  });
});