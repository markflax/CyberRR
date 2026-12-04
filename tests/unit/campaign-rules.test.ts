import { describe, expect, it } from "vitest";
import { nextScheduleRun, reassessmentOnAfterApproval, scheduleDueOn } from "@/server/domains/campaign/rules";

describe("assessment schedule recurrence (G18)", () => {
  it("advances monthly runs in UTC with month-end clamping", () => {
    const jan31 = new Date(Date.UTC(2026, 0, 31));
    expect(nextScheduleRun(jan31, "MONTHLY").toISOString().slice(0, 10)).toBe("2026-02-28");
  });

  it("adds assessment due days from the run date", () => {
    const run = new Date(Date.UTC(2026, 5, 1));
    expect(scheduleDueOn(run, 30).toISOString().slice(0, 10)).toBe("2026-07-01");
  });

  it("sets reassessment from approval completion in whole months", () => {
    const approved = new Date(Date.UTC(2026, 0, 31));
    expect(reassessmentOnAfterApproval(approved, 1).toISOString().slice(0, 10)).toBe("2026-02-28");
  });
});