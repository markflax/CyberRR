import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { licenceProblems, licensedContentMatch, parseCatalogJson, structureProblems, type CatalogFile } from "./catalog";

/**
 * The public catalogs shipped with the product (G10, section 10 of the plan). Each file is built by
 * `scripts/build-framework-catalogs.ts` from the publisher's machine-readable or official text,
 * with the source URL, the version and a hash of what was retrieved recorded in the file.
 *
 * Only public-domain or openly licensed content is shipped. ISO, SIG, CAIQ and every other licensed
 * catalog is imported by the customer under their own licence; a unit test checks every file here
 * against the licence-content rules.
 */
export const BUILT_IN_CATALOG_FILES = [
  "nist-csf-2.0.json",
  "nist-sp-800-53-r5.json",
  "gdpr-2016-679.json",
  "hipaa-security-rule.json",
  "sec-cybersecurity-disclosure.json",
] as const;

export const CATALOG_DIR = join(process.cwd(), "src", "server", "domains", "framework", "catalogs");

export interface BuiltInCatalog {
  file: string;
  catalog: CatalogFile;
  /** SHA-256 of the file as shipped. Recorded on the version it creates. */
  sha256: string;
}

const cache = new Map<string, BuiltInCatalog>();

/** Loads and validates one shipped catalog. A file that fails the rules is a build error, not a runtime state. */
export function loadBuiltInCatalog(file: string): BuiltInCatalog {
  const hit = cache.get(file);
  if (hit) return hit;
  if (!(BUILT_IN_CATALOG_FILES as readonly string[]).includes(file)) throw new Error(`Unknown built-in catalog ${file}.`);
  const text = readFileSync(join(CATALOG_DIR, file), "utf8");
  const parsed = parseCatalogJson(text);
  if (!parsed.ok) throw new Error(`Built-in catalog ${file} is invalid: ${parsed.problems.map((p) => p.message).join(" ")}`);
  const { catalog } = parsed;
  const problems = [...structureProblems(catalog.requirements), ...licenceProblems(catalog.framework, catalog.version, catalog.requirements)];
  if (problems.length || licensedContentMatch(catalog.framework) || !["PUBLIC_DOMAIN", "OPEN_WITH_ATTRIBUTION"].includes(catalog.version.licenceType)) {
    throw new Error(`Built-in catalog ${file} breaks the licence-content rules.`);
  }
  const loaded = { file, catalog, sha256: createHash("sha256").update(text).digest("hex") };
  cache.set(file, loaded);
  return loaded;
}

export function builtInCatalogs(): BuiltInCatalog[] {
  return BUILT_IN_CATALOG_FILES.map(loadBuiltInCatalog);
}

/** The shipped catalog for a framework key and version label, if any. */
export function findBuiltInCatalog(file: string): BuiltInCatalog | null {
  return (BUILT_IN_CATALOG_FILES as readonly string[]).includes(file) ? loadBuiltInCatalog(file) : null;
}
