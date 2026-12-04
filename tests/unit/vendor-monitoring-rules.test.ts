import { describe, expect, it } from "vitest";
import { analyzeConcentration } from "@/server/domains/vendor/monitoring/concentration";
import { signalRequiresReviewTask } from "@/server/domains/vendor/monitoring/thresholds";
import { matchKevToVendors } from "@/server/domains/vendor/monitoring/kev-match";

describe("G25 monitoring rules", () => {
  it("flags two critical vendors on one provider", () => {
    const flags = analyzeConcentration([
      {
        vendorNumber: "VND-1",
        vendorName: "A",
        vendorCriticality: "CRITICAL",
        providerKey: "p:aws",
        providerLabel: "CloudHost",
        geography: "US",
        hasViableAlternative: true,
        kind: "HOSTING_PROVIDER",
      },
      {
        vendorNumber: "VND-2",
        vendorName: "B",
        vendorCriticality: "CRITICAL",
        providerKey: "p:aws",
        providerLabel: "CloudHost",
        geography: "US",
        hasViableAlternative: true,
        kind: "HOSTING_PROVIDER",
      },
    ]);
    expect(flags.some((f) => f.kind === "SHARED_CRITICAL_PROVIDER")).toBe(true);
  });

  it("requires review only after verification", () => {
    expect(
      signalRequiresReviewTask({ signalType: "BREACH_REPORT", severity: "HIGH", verificationStatus: "UNVERIFIED" }),
    ).toBe(false);
    expect(
      signalRequiresReviewTask({ signalType: "BREACH_REPORT", severity: "HIGH", verificationStatus: "VERIFIED" }),
    ).toBe(true);
  });

  it("matches KEV rows to vendor product mappings", () => {
    const pairs = matchKevToVendors(
      [{ vendorId: "v1", vendorProjectPattern: "Microsoft", productPattern: "Office" }],
      [{ id: "t1", cveId: "CVE-1", vendorProject: "Microsoft Corporation", product: "Office 365" }],
    );
    expect(pairs).toEqual([{ vendorId: "v1", indicator: { id: "t1", cveId: "CVE-1", vendorProject: "Microsoft Corporation", product: "Office 365" } }]);
  });
});