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

/**
 * Identifier catalogs of licensed publications (G13, ADR-034): the numbering and structure only,
 * with no titles or text, so that a Statement of Applicability can be prepared before the customer
 * enters or imports licensed text. Each file must be an identifiers-only licence holding identifiers
 * only, and must name the licensed publication it numbers.
 */
export const IDENTIFIER_CATALOG_FILES = ["iso-iec-27001-2022.json"] as const;

export const SHIPPED_CATALOG_FILES = [...BUILT_IN_CATALOG_FILES, ...IDENTIFIER_CATALOG_FILES] as const;

export const CATALOG_DIR = join(process.cwd(), "src", "server", "domains", "framework", "catalogs");

export interface BuiltInCatalog {
  file: string;
  catalog: CatalogFile;
  /** SHA-256 of the file as shipped. Recorded on the version it creates. */
  sha256: string;
}

const cache = new Map<string, BuiltInCatalog>();

/**
 * Loads and validates one shipped catalog. A file that fails the rules is a build error, not a
 * runtime state. A public catalog is public domain or open and names no licensed publication; an
 * identifier catalog is identifiers only, holds no title or text, and names one.
 */
export function loadBuiltInCatalog(file: string): BuiltInCatalog {
  const hit = cache.get(file);
  if (hit) return hit;
  const identifiersOnly = (IDENTIFIER_CATALOG_FILES as readonly string[]).includes(file);
  if (!identifiersOnly && !(BUILT_IN_CATALOG_FILES as readonly string[]).includes(file)) throw new Error(`Unknown built-in catalog ${file}.`);
  const text = readFileSync(join(CATALOG_DIR, file), "utf8");
  const parsed = parseCatalogJson(text);
  if (!parsed.ok) throw new Error(`Built-in catalog ${file} is invalid: ${parsed.problems.map((p) => p.message).join(" ")}`);
  const { catalog } = parsed;
  const problems = [...structureProblems(catalog.requirements), ...licenceProblems(catalog.framework, catalog.version, catalog.requirements)];
  const licenceKept = identifiersOnly
    ? catalog.version.licenceType === "IDENTIFIERS_ONLY"
      && catalog.version.contentScope === "IDENTIFIERS_ONLY"
      && licensedContentMatch(catalog.framework) !== null
      && catalog.requirements.every((r) => !r.title && !r.description && !r.category && !r.sourceReference && !r.obligation)
    : !licensedContentMatch(catalog.framework) && ["PUBLIC_DOMAIN", "OPEN_WITH_ATTRIBUTION"].includes(catalog.version.licenceType);
  if (problems.length || !licenceKept) {
    throw new Error(`Built-in catalog ${file} breaks the licence-content rules.`);
  }
  const loaded = { file, catalog, sha256: createHash("sha256").update(text).digest("hex") };
  cache.set(file, loaded);
  return loaded;
}

/** The shipped public catalogs. */
export function builtInCatalogs(): BuiltInCatalog[] {
  return BUILT_IN_CATALOG_FILES.map(loadBuiltInCatalog);
}

/** The shipped identifier catalogs of licensed publications. */
export function identifierCatalogs(): BuiltInCatalog[] {
  return IDENTIFIER_CATALOG_FILES.map(loadBuiltInCatalog);
}

/** The shipped catalog for a file name, if any. */
export function findBuiltInCatalog(file: string): BuiltInCatalog | null {
  return (SHIPPED_CATALOG_FILES as readonly string[]).includes(file) ? loadBuiltInCatalog(file) : null;
}
