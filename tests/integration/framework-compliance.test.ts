import { describe, expect, it } from "vitest";
import { getDb } from "@/server/db";
import { compileFrameworkCompliance, countComplianceRequirements } from "@/server/domains/framework/compliance-service";
import { seedDemoOrganization } from "../../prisma/demo-organization";

describe("framework compliance dashboard (G29)", () => {
  it("reconciles gap counts with the compliance register per framework", async () => {
    const slug = `g29-${Date.now()}`;
    const demo = await seedDemoOrganization(getDb(), { name: "Compliance reconcile (DEMO)", slug, emailDomain: `${slug}.example` });
    await getDb().user.updateMany({ where: { organization: { slug } }, data: { isActive: false } });
    const ctx = demo.people.get("marcus");
    if (!ctx) throw new Error("demo persona");
    const compiled = await compileFrameworkCompliance(ctx);
    const frameworks = [...new Set(compiled.map((r) => r.frameworkKey))];
    expect(frameworks.length).toBeGreaterThanOrEqual(2);
    for (const framework of frameworks) {
      const gaps = compiled.filter((r) => r.frameworkKey === framework && r.postures.has("gap")).length;
      const counted = await countComplianceRequirements(ctx, { framework, posture: "gap" });
      expect({ framework, gaps }).toEqual({ framework, gaps: counted });
    }
  }, 120_000);
});