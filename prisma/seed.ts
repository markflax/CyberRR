/**
 * Seeds the FICTIONAL demonstration organization.
 *
 * Everything is created through the same domain services the application uses, acting as
 * the demo personas, so the data obeys authorization, segregation of duties, scoring and
 * workflow rules and carries a real audit history. Timestamps are those of the seed run:
 * the demo therefore contains no overdue reviews or treatments.
 *
 * Usage:   npm run db:seed
 * Removal: npm run db:remove-demo -- --confirm
 */
import "dotenv/config";
import { getDb } from "@/server/db";
import { CONTROLS, DEMO_ORG, PEOPLE } from "./demo-data";
import { seedDemoOrganization } from "./demo-organization";

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed demonstration data when NODE_ENV=production.");
  const db = getDb();
  if (await db.organization.findUnique({ where: { slug: DEMO_ORG.slug } })) {
    throw new Error("The demonstration organization already exists. Remove it first with `npm run db:remove-demo -- --confirm`.");
  }

  const { organizationId, emailOf, counts, exceptionCounts, inventory, evidence, policies, frameworks, findings, controlTests, soa, templates, assessments } = await seedDemoOrganization(db, DEMO_ORG);

  const total = await db.risk.count({ where: { organizationId } });
  const exceptions = await db.exception.count({ where: { organizationId } });
  console.log(`Seeded "${DEMO_ORG.name}" (fictional): ${PEOPLE.length} personas, ${CONTROLS.length} controls, ${total} risks, ${exceptions} exceptions.`);
  console.log(`Risk states: ${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(", ")}`);
  console.log(`Inventory (simulated): ${inventory.assets} assets, ${inventory.processes} business processes, ${inventory.riskLinks} risk links.`);
  console.log(`Evidence library (fictional): ${evidence.documents} control documents, ${evidence.reviews} reviews, ${evidence.reused} reused on an exception.`);
  console.log(`Policy Library (fictional): ${policies.documents} documents, ${policies.published} in force, ${policies.inReview} in review, ${policies.drafts} in draft, ${policies.campaigns} acknowledgement campaign, ${policies.delegations} planned delegation.`);
  console.log(`Framework Library (public catalogs; demo decisions): ${frameworks.frameworks} frameworks, ${frameworks.requirements} requirements, ${frameworks.mappings} mappings (${frameworks.approved} approved, ${frameworks.inReview} in review, ${frameworks.drafts} draft).`);
  console.log(`Findings and remediation (fictional): ${findings.findings} findings (${findings.closed} closed), ${findings.actions} remediation actions (${findings.validated} validated), ${findings.exceptionPlans} exception remediation plan.`);
  console.log(`Control testing (fictional): ${controlTests.plans} test plans, ${controlTests.tests} tests (${controlTests.reviewed} reviewed), ${controlTests.deficiencies} control deficiency.`);
  console.log(`Statement of Applicability (fictional decisions on the ISO/IEC 27001:2022 identifiers, no licensed text): ${soa.entries} entries, ${soa.published} published version, ${soa.draftChanges} later draft change.`);
  console.log(`Assessment templates (starter templates, demo decisions): ${templates.templates} templates, ${templates.published} published version, ${templates.drafts} draft, ${templates.libraryItems} library questions.`);
  console.log(`Assessments (fictional answers on the starter template): ${assessments.assessments} assessments, ${assessments.approved} approved, ${assessments.inProgress} in progress.`);
  console.log(`Exception states: ${Object.entries(exceptionCounts).map(([k, v]) => `${k}=${v}`).join(", ")}`);
  console.log("Development sign-in personas (no passwords; development only):");
  for (const p of PEOPLE) console.log(`  ${emailOf(p).padEnd(48)} ${p.roles.join(", ")}`);
}

main()
  .then(() => getDb().$disconnect())
  .catch(async (error) => {
    console.error(error instanceof Error ? error.message : error);
    if (error && typeof error === "object" && "issues" in error) console.error(JSON.stringify((error as { issues: unknown }).issues));
    await getDb().$disconnect();
    process.exit(1);
  });
