import { afterEach, describe, expect, it } from "vitest";
import { resetEnabledModulesCacheForTests } from "@/lib/modules";
import { getMyWork } from "@/server/domains/workspace/service";
import { globalSearch, enabledSearchGroups } from "@/server/platform/search/service";
import { createTestOrg } from "./helpers";

describe("product scope (ENABLED_MODULES)", () => {
  const prev = process.env.ENABLED_MODULES;
  afterEach(() => {
    process.env.ENABLED_MODULES = prev;
    resetEnabledModulesCacheForTests();
  });

  it("limits search and My Work to risk and exception by default", async () => {
    process.env.ENABLED_MODULES = "risk,exception";
    resetEnabledModulesCacheForTests();
    expect(enabledSearchGroups().map((g) => g.type)).toEqual(["RISK", "EXCEPTION"]);

    const { user } = await createTestOrg("Scope org");
    const ciso = await user("ciso", ["CISO"]);
    const work = await getMyWork(ciso);
    expect(work.approvals.policies).toHaveLength(0);
    expect(work.approvals.mappings).toHaveLength(0);
    expect(work.policyReviews).toBeNull();
    expect(work.findings).toBeNull();

    const { groups } = await globalSearch(ciso, { q: "CYB" });
    expect(groups.every((g) => g.type === "RISK" || g.type === "EXCEPTION")).toBe(true);
  });

  it("restores extra search types when a module is re-enabled via env", async () => {
    process.env.ENABLED_MODULES = "risk,exception,control";
    resetEnabledModulesCacheForTests();
    expect(enabledSearchGroups().some((g) => g.type === "CONTROL")).toBe(true);
  });
});