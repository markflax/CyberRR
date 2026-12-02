/**
 * Creates a real (non-demo) organization with the default methodology, appetite statement and
 * categories, and its first System Administrator. Everything is created in one transaction.
 *
 *   npm run org:bootstrap -- --name "Example Corp" --slug example-corp \
 *     --admin-name "Jane Doe" --admin-email jane.doe@example.com
 *
 * The administrator signs in through Microsoft Entra ID with that email address and adds the
 * other users from Users and Permissions. The System Administrator role cannot assess or
 * approve risk. No password or secret is created or printed by this command.
 *
 * It runs against DATABASE_URL as the runtime role. Check which database that is before
 * running it; the command prints the database name and asks for --confirm.
 */
import "dotenv/config";
import { bootstrapOrganization, bootstrapProblems } from "@/server/bootstrap/organization";
import { getDb } from "@/server/db";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  const value = i >= 0 ? process.argv[i + 1] : undefined;
  return value && !value.startsWith("--") ? value : undefined;
}

async function main() {
  const name = arg("name");
  const slug = arg("slug");
  const adminName = arg("admin-name");
  const adminEmail = arg("admin-email");
  if (!name || !slug || !adminName || !adminEmail) {
    throw new Error('Usage: npm run org:bootstrap -- --name "<organization>" --slug <slug> --admin-name "<full name>" --admin-email <email> [--confirm]');
  }
  const options = { name, slug, isDemo: false, administrator: { name: adminName, email: adminEmail } };
  const problems = bootstrapProblems(options);
  if (problems.length > 0) throw new Error(problems.join(" "));

  const db = getDb();
  try {
    const [where] = await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
    if ((await db.organization.count({ where: { slug } })) > 0) throw new Error(`An organization with slug "${slug}" already exists.`);
    console.log(`Database: ${where?.db}`);
    console.log(`Organization: ${name} (${slug})`);
    console.log(`First administrator: ${adminName} <${adminEmail.trim().toLowerCase()}>`);
    if (!process.argv.includes("--confirm")) {
      console.log("Nothing was created. Re-run with --confirm to create the organization.");
      return;
    }
    const result = await bootstrapOrganization(db, options);
    console.log(`Created organization ${result.organization.id} with ${result.categories.length} categories, ${result.scoringModel.name} v${result.scoringVersion.version} and the default appetite statement.`);
    console.log("Review the appetite and tolerance thresholds with governance before relying on them; they are project defaults.");
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
