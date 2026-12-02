import { describe, expect, it } from "vitest";
import { label } from "@/lib/format";

describe("label", () => {
  it("turns enum values into readable labels", () => {
    expect(label("TREATMENT_IN_PROGRESS")).toBe("Treatment in Progress");
    expect(label("BUSINESS_RISK_OWNER")).toBe("Business Risk Owner");
    expect(label(null)).toBe("");
  });

  it("keeps acronyms in capitals", () => {
    expect(label("CISO")).toBe("CISO");
    expect(label("IAM_MFA")).toBe("Iam MFA");
  });
});
