import { describe, expect, it } from "vitest";
import { EXTERNAL_ROLES, ROLE_GRANTS } from "@/server/authz/permissions";
import { DUE_SOON_DAYS, assessmentGroup, daysUntil, dueState, partyRolesOn } from "@/server/domains/workspace/rules";

const TODAY = new Date("2026-12-02T00:00:00Z");
const day = (offset: number) => new Date(TODAY.getTime() + offset * 86_400_000);

describe("treatment due state", () => {
  it("is overdue from the day after the due date, as in the register's overdue filter", () => {
    expect(dueState(day(-1), TODAY)).toBe("OVERDUE");
    expect(dueState(day(-90), TODAY)).toBe("OVERDUE");
    expect(dueState(day(0), TODAY)).toBe("DUE_SOON");
  });

  it("is due soon through the last day of the window and later after it", () => {
    expect(dueState(day(DUE_SOON_DAYS), TODAY)).toBe("DUE_SOON");
    expect(dueState(day(DUE_SOON_DAYS + 1), TODAY)).toBe("LATER");
  });

  it("counts calendar days in UTC", () => {
    expect(daysUntil(day(5), TODAY)).toBe(5);
    expect(daysUntil(day(-2), TODAY)).toBe(-2);
  });
});

describe("how a person is named on a risk", () => {
  const risk = { ownerId: "u1", executiveSponsorId: "u2", securityRiskManagerId: "u1" };

  it("lists every capacity, in the register's order", () => {
    expect(partyRolesOn("u1", risk)).toEqual(["Accountable owner", "Risk manager"]);
    expect(partyRolesOn("u2", risk)).toEqual(["Executive sponsor"]);
  });

  it("is empty for anyone else, and for a risk with nobody named", () => {
    expect(partyRolesOn("u3", risk)).toEqual([]);
    expect(partyRolesOn("u1", { ownerId: null, executiveSponsorId: null, securityRiskManagerId: null })).toEqual([]);
  });
});

describe("assessment grouping", () => {
  it("groups the states that need attention and leaves history out", () => {
    expect(assessmentGroup("DRAFT")).toBe("IN_PROGRESS");
    expect(assessmentGroup("SUBMITTED")).toBe("AWAITING_APPROVAL");
    expect(assessmentGroup("REJECTED")).toBe("RETURNED");
    expect(assessmentGroup("APPROVED")).toBeNull();
    expect(assessmentGroup("SUPERSEDED")).toBeNull();
  });
});

describe("who may use saved views and the workspace", () => {
  it("is every role that can view the register, because both read only what the register would show (G31: board viewers excluded)", () => {
    for (const [role, grants] of Object.entries(ROLE_GRANTS)) {
      const expected =
        EXTERNAL_ROLES.some((r) => r === role) || role === "BOARD_VIEWER" ? undefined : "any";
      expect(grants["risk.view"], role).toBe(expected);
    }
  });

});
