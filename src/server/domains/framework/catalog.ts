import { z } from "zod";
import { CONTENT_SCOPES, DEADLINE_KINDS, FRAMEWORK_KINDS, LICENCE_TYPES, OBLIGATION_TYPES, PERIOD_UNITS } from "@/lib/frameworks";
import { CsvParseError, parseCsv } from "@/server/csv";

/**
 * Framework catalogs as data (GRC platform plan G10 and section 10). Three import formats are
 * normalized into one shape: the documented CyberRR catalog JSON, a CSV of requirements, and an
 * OSCAL catalog (NIST publishes SP 800-53 and CSF 2.0 this way). Everything here is pure: it parses,
 * validates and applies the licence-content rules, and never touches the database.
 */

export const CATALOG_FORMAT = "cyberrr-framework-catalog";
export const MAX_REQUIREMENTS = 5000;
export const MAX_IMPORT_BYTES = 900 * 1024;
/** Keys that would collide with the library's own pages (/frameworks/import, /frameworks/mapping). */
export const RESERVED_KEYS: readonly string[] = ["import", "mapping", "new"];

const identifier = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9][A-Za-z0-9 .:()_/\-[\]§]*$/, "Use letters, digits, spaces and . : ( ) _ / - [ ] §.");
const nullableText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().max(max).nullable().optional().default(null));

export const deadlineSchema = z
  .object({
    label: z.string().trim().min(3).max(200),
    kind: z.enum(DEADLINE_KINDS),
    periodValue: z.number().int().min(1).max(1000).nullable().optional().default(null),
    periodUnit: z.enum(PERIOD_UNITS).nullable().optional().default(null),
    trigger: nullableText(500),
    recurrenceMonths: z.number().int().min(1).max(120).nullable().optional().default(null),
  })
  .strict();

export const obligationSchema = z
  .object({
    regulator: z.string().trim().min(2).max(200),
    jurisdiction: z.string().trim().min(2).max(120),
    obligationType: z.enum(OBLIGATION_TYPES),
    note: nullableText(2000),
    deadlines: z.array(deadlineSchema).max(10).default([]),
  })
  .strict();

const requirementSchema = z
  .object({
    identifier,
    title: nullableText(300),
    description: nullableText(20_000),
    parent: identifier.nullable().optional().default(null),
    category: nullableText(200),
    sourceReference: nullableText(500),
    replaces: z.array(identifier).max(20).optional().default([]),
    obligation: obligationSchema.nullable().optional().default(null),
  })
  .strict();

export const catalogVersionSchema = z
  .object({
    label: z.string().trim().min(1).max(80),
    licenceType: z.enum(LICENCE_TYPES),
    contentScope: z.enum(CONTENT_SCOPES),
    attribution: nullableText(2000),
    sourceName: nullableText(200),
    sourceUrl: nullableText(500),
    sourceVersion: nullableText(120),
    publishedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().default(null),
  })
  .strict();

export const catalogFrameworkSchema = z
  .object({
    key: z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9-]{1,47}$/, "Use 2-48 lower-case letters, digits or hyphens, starting with a letter.")
      .refine((k) => !RESERVED_KEYS.includes(k), "This key is reserved by the library's pages. Choose another."),
    name: z.string().trim().min(2).max(200),
    kind: z.enum(FRAMEWORK_KINDS),
    publisher: nullableText(200),
    description: nullableText(2000),
  })
  .strict();

export const catalogFileSchema = z
  .object({
    format: z.literal(CATALOG_FORMAT),
    formatVersion: z.literal(1),
    framework: catalogFrameworkSchema,
    version: catalogVersionSchema,
    source: z
      .object({ retrievedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), sha256: z.string().regex(/^[0-9a-f]{64}$/), url: z.string().max(500) })
      .strict()
      .optional(),
    requirements: z.array(requirementSchema).min(1).max(MAX_REQUIREMENTS),
  })
  .strict();

export type CatalogFile = z.infer<typeof catalogFileSchema>;
export type CatalogFramework = z.infer<typeof catalogFrameworkSchema>;
export type CatalogVersion = z.infer<typeof catalogVersionSchema>;
export type CatalogRequirement = z.infer<typeof requirementSchema>;
export type CatalogObligation = z.infer<typeof obligationSchema>;

export interface CatalogProblem {
  /** 1-based line of a CSV row, or 0 when the problem is not tied to a row. */
  line: number;
  field: string;
  message: string;
}

export type ParsedRequirements = { ok: true; requirements: CatalogRequirement[] } | { ok: false; problems: CatalogProblem[] };

// ───────────────────────────── Structural rules ─────────────────────────────

/**
 * Problems with a list of requirements regardless of format: duplicate identifiers, a parent that is
 * not listed before its child (which also rules out cycles), and too many rows.
 */
export function structureProblems(requirements: readonly CatalogRequirement[], lineOf: (index: number) => number = () => 0): CatalogProblem[] {
  const problems: CatalogProblem[] = [];
  if (requirements.length === 0) problems.push({ line: 0, field: "requirements", message: "The catalog has no requirements." });
  if (requirements.length > MAX_REQUIREMENTS) problems.push({ line: 0, field: "requirements", message: `A catalog may hold at most ${MAX_REQUIREMENTS} requirements.` });
  const seen = new Set<string>();
  requirements.forEach((r, i) => {
    const key = r.identifier.toUpperCase();
    if (seen.has(key)) problems.push({ line: lineOf(i), field: "identifier", message: `${r.identifier} appears more than once.` });
    if (r.parent && !seen.has(r.parent.toUpperCase())) {
      problems.push({ line: lineOf(i), field: "parent", message: `The parent ${r.parent} of ${r.identifier} must be listed before it.` });
    }
    seen.add(key);
  });
  return problems;
}

// ───────────────────────────── Licence-content rules (section 10) ─────────────────────────────

/**
 * Content whose publisher licenses it. These may only be imported as customer licensed (with an
 * attestation) or as identifiers only. The product ships no titles or text of them; it ships only
 * the ISO/IEC 27001:2022 Annex A identifiers (IDENTIFIER_CATALOG_FILES, ADR-034).
 */
export const LICENSED_CONTENT_PATTERNS: readonly { name: string; pattern: RegExp }[] = [
  { name: "ISO/IEC standards", pattern: /\biso\s*\/?\s*(iec)?\s*\d{4,5}|\biso[-\s]?27\d{3}|\biso[-\s]?31000/i },
  { name: "Shared Assessments SIG", pattern: /\bsig\b|standardized information gathering|shared assessments/i },
  { name: "CSA CAIQ and CCM", pattern: /\bcaiq\b|consensus assessments initiative|\bccm\b|cloud controls matrix/i },
  { name: "COBIT", pattern: /\bcobit\b/i },
  { name: "CIS Controls", pattern: /\bcis\s+controls?\b|\bcis\s+critical security controls\b/i },
  { name: "PCI DSS", pattern: /\bpci\b/i },
  { name: "SOC 2 Trust Services Criteria", pattern: /\bsoc\s*2\b|trust services criteria|\baicpa\b/i },
];

/** The licensed publication a framework's name, key or publisher points at, if any. */
export function licensedContentMatch(framework: Pick<CatalogFramework, "key" | "name" | "publisher">): string | null {
  const haystack = [framework.key.replace(/-/g, " "), framework.name, framework.publisher ?? ""].join(" ");
  return LICENSED_CONTENT_PATTERNS.find((p) => p.pattern.test(haystack))?.name ?? null;
}

/**
 * The licence-content rules for a version and its requirements:
 * - identifiers-only content holds no titles or text, and titles-only content holds no text;
 * - an identifiers-only licence holds identifiers only;
 * - open content needs its attribution;
 * - known licensed publications are never public domain or open.
 */
export function licenceProblems(framework: Pick<CatalogFramework, "key" | "name" | "publisher">, version: Pick<CatalogVersion, "licenceType" | "contentScope" | "attribution">, requirements: readonly Pick<CatalogRequirement, "identifier" | "title" | "description">[]): CatalogProblem[] {
  const problems: CatalogProblem[] = [];
  if (version.licenceType === "IDENTIFIERS_ONLY" && version.contentScope !== "IDENTIFIERS_ONLY") {
    problems.push({ line: 0, field: "contentScope", message: "An identifiers-only licence can hold identifiers only." });
  }
  if (version.licenceType === "OPEN_WITH_ATTRIBUTION" && !version.attribution) {
    problems.push({ line: 0, field: "attribution", message: "Open content needs the attribution its licence asks for." });
  }
  const licensed = licensedContentMatch(framework);
  if (licensed && (version.licenceType === "PUBLIC_DOMAIN" || version.licenceType === "OPEN_WITH_ATTRIBUTION")) {
    problems.push({
      line: 0,
      field: "licenceType",
      message: `${licensed} are licensed by their publisher. Import them as customer licensed, with an attestation, or as identifiers only.`,
    });
  }
  const withTitle = requirements.filter((r) => r.title).length;
  const withText = requirements.filter((r) => r.description).length;
  if (version.contentScope === "IDENTIFIERS_ONLY" && (withTitle || withText)) {
    problems.push({ line: 0, field: "contentScope", message: `Identifiers-only content cannot include titles or text (${withTitle} titles and ${withText} texts found). Remove them or change the content scope.` });
  }
  if (version.contentScope === "TITLES_ONLY" && withText) {
    problems.push({ line: 0, field: "contentScope", message: `Titles-only content cannot include requirement text (${withText} found). Remove it or change the content scope.` });
  }
  return problems;
}

/** Whether the licence means the importer must attest that they hold a licence for the content. */
export function needsAttestation(licenceType: CatalogVersion["licenceType"]): boolean {
  return licenceType === "CUSTOMER_LICENSED";
}

// ───────────────────────────── CSV ─────────────────────────────

export const CSV_COLUMNS = ["identifier", "title", "description", "parent", "category", "source_reference", "replaces"] as const;

export function csvTemplate(): string {
  return `${CSV_COLUMNS.join(",")}\r\nA.1,Example requirement,What the requirement asks for,,Example category,Section 1,\r\nA.1.1,Example sub-requirement,,A.1,Example category,Section 1.1,\r\n`;
}

/** A CSV of requirements, one per row, with the header in `CSV_COLUMNS` (any order; only `identifier` is required). */
export function parseRequirementsCsv(text: string): ParsedRequirements {
  let records;
  try {
    records = parseCsv(text);
  } catch (e) {
    if (e instanceof CsvParseError) return { ok: false, problems: [{ line: e.line, field: "file", message: e.message }] };
    throw e;
  }
  const [header, ...rows] = records;
  if (!header) return { ok: false, problems: [{ line: 0, field: "file", message: "The file is empty." }] };
  const names = header.cells.map((c) => c.trim().toLowerCase());
  const unknown = names.filter((n) => !(CSV_COLUMNS as readonly string[]).includes(n));
  if (unknown.length) return { ok: false, problems: [{ line: header.line, field: "header", message: `Unknown columns: ${unknown.join(", ")}. Use ${CSV_COLUMNS.join(", ")}.` }] };
  if (!names.includes("identifier")) return { ok: false, problems: [{ line: header.line, field: "header", message: "The header needs an identifier column." }] };
  const at = (cells: string[], name: string) => {
    const i = names.indexOf(name);
    return i < 0 ? "" : (cells[i] ?? "").trim();
  };
  const problems: CatalogProblem[] = [];
  const requirements: CatalogRequirement[] = [];
  const lines: number[] = [];
  for (const row of rows) {
    if (row.cells.length > names.length) {
      problems.push({ line: row.line, field: "row", message: `This row has ${row.cells.length} cells; the header has ${names.length}.` });
      continue;
    }
    const parsed = requirementSchema.safeParse({
      identifier: at(row.cells, "identifier"),
      title: at(row.cells, "title"),
      description: at(row.cells, "description"),
      parent: at(row.cells, "parent") || null,
      category: at(row.cells, "category"),
      sourceReference: at(row.cells, "source_reference"),
      replaces: at(row.cells, "replaces")
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean),
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) problems.push({ line: row.line, field: String(issue.path[0] ?? "row"), message: issue.message });
      continue;
    }
    requirements.push(parsed.data);
    lines.push(row.line);
  }
  problems.push(...structureProblems(requirements, (i) => lines[i] ?? 0));
  return problems.length ? { ok: false, problems } : { ok: true, requirements };
}

// ───────────────────────────── CyberRR JSON ─────────────────────────────

export type ParsedCatalog = { ok: true; catalog: CatalogFile } | { ok: false; problems: CatalogProblem[] };

function zodProblems(error: z.ZodError): CatalogProblem[] {
  return error.issues.slice(0, 50).map((i) => ({ line: 0, field: i.path.join(".") || "file", message: i.message }));
}

/** The documented CyberRR catalog JSON (`docs/FRAMEWORK_LIBRARY.md`). */
export function parseCatalogJson(text: string): ParsedCatalog {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, problems: [{ line: 0, field: "file", message: "The file is not valid JSON." }] };
  }
  const parsed = catalogFileSchema.safeParse(json);
  if (!parsed.success) return { ok: false, problems: zodProblems(parsed.error) };
  const problems = structureProblems(parsed.data.requirements);
  return problems.length ? { ok: false, problems } : { ok: true, catalog: parsed.data };
}

// ───────────────────────────── OSCAL ─────────────────────────────

interface OscalProp {
  name: string;
  value: string;
  class?: string;
}
interface OscalPart {
  id?: string;
  name: string;
  prose?: string;
  props?: OscalProp[];
  parts?: OscalPart[];
}
interface OscalParam {
  id: string;
  label?: string;
  select?: { "how-many"?: string; choice?: string[] };
}
interface OscalControl {
  id: string;
  title?: string;
  class?: string;
  props?: OscalProp[];
  params?: OscalParam[];
  parts?: OscalPart[];
  controls?: OscalControl[];
  groups?: OscalControl[];
}

const oscalSchema = z.object({
  catalog: z.object({
    metadata: z.object({ title: z.string(), version: z.string().optional(), published: z.string().optional(), "last-modified": z.string().optional() }).passthrough(),
    groups: z.array(z.unknown()).optional(),
    controls: z.array(z.unknown()).optional(),
  }),
});

export interface OscalSummary {
  title: string;
  version: string | null;
  published: string | null;
  lastModified: string | null;
  withdrawn: number;
}

/** The published label (for example `AC-2(1)`), unless it is a descriptive one such as "GOVERN (GV)", then the id. */
function displayLabel(node: OscalControl): string {
  const plain = node.props?.find((p) => p.name === "label" && !p.class)?.value.trim();
  if (plain && !/\s/.test(plain)) return plain;
  return /^[a-z]/.test(node.id) && node.id.length <= 3 ? node.id.toUpperCase() : node.id;
}

function isWithdrawn(node: OscalControl): boolean {
  return node.props?.some((p) => p.name === "status" && p.value.toLowerCase() === "withdrawn") ?? false;
}

/** Renders `{{ insert: param, id }}` as the published text does: "[Assignment: organization-defined …]" or "[Selection: …]". */
function renderInserts(prose: string, params: ReadonlyMap<string, OscalParam>, depth = 0): string {
  return prose.replace(/\{\{\s*insert:\s*param,\s*([^\s}]+)\s*\}\}/g, (_, id: string) => {
    const p = params.get(id);
    if (!p || depth > 3) return "[Assignment: organization-defined value]";
    if (p.select?.choice?.length) {
      const how = p.select["how-many"] === "one-or-more" ? "Selection (one or more)" : "Selection";
      return `[${how}: ${p.select.choice.map((c) => renderInserts(c, params, depth + 1)).join("; ")}]`;
    }
    return `[Assignment: organization-defined ${p.label ?? "value"}]`;
  });
}

function renderStatement(part: OscalPart, params: ReadonlyMap<string, OscalParam>, depth = 0): string[] {
  const label = part.props?.find((p) => p.name === "label")?.value;
  const own = part.prose ? renderInserts(part.prose.trim(), params) : "";
  const line = [label, own].filter(Boolean).join(" ");
  const lines = line ? [`${"  ".repeat(Math.max(0, depth - 1))}${line}`] : [];
  for (const child of part.parts ?? []) {
    if (child.name === "item" || child.name === "statement") lines.push(...renderStatement(child, params, depth + 1));
  }
  return lines;
}

/**
 * An OSCAL catalog as requirements: each group and control, nested controls (enhancements,
 * subcategories) under their parent. Identifiers are the published labels, text is the rendered
 * statement, and withdrawn controls are left out and counted.
 */
export function parseOscalCatalog(text: string): ({ ok: true; requirements: CatalogRequirement[]; summary: OscalSummary } | { ok: false; problems: CatalogProblem[] }) {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, problems: [{ line: 0, field: "file", message: "The file is not valid JSON." }] };
  }
  const parsed = oscalSchema.safeParse(json);
  if (!parsed.success) return { ok: false, problems: [{ line: 0, field: "file", message: "This is not an OSCAL catalog: it needs catalog.metadata and catalog groups or controls." }] };
  const { metadata } = parsed.data.catalog;
  const requirements: CatalogRequirement[] = [];
  let withdrawn = 0;

  const visit = (node: OscalControl, parent: string | null, category: string | null, inherited: ReadonlyMap<string, OscalParam>) => {
    if (isWithdrawn(node)) {
      withdrawn++;
      return;
    }
    const params = new Map(inherited);
    for (const p of node.params ?? []) params.set(p.id, p);
    const id = displayLabel(node);
    const title = node.title?.trim() && node.title.trim().toUpperCase() !== id.toUpperCase() ? node.title.trim() : null;
    const statement = node.parts?.find((p) => p.name === "statement");
    const overview = node.parts?.find((p) => p.name === "overview");
    const textPart = statement ?? overview;
    const description = textPart ? renderStatement(textPart, params).join("\n").trim() || null : null;
    requirements.push({
      identifier: id,
      title: title ? title.slice(0, 300) : null,
      description: description ? description.slice(0, 20_000) : null,
      parent,
      category,
      sourceReference: null,
      replaces: [],
      obligation: null,
    });
    const nextCategory = category ?? (title ?? id);
    for (const child of [...(node.groups ?? []), ...(node.controls ?? [])]) visit(child, id, nextCategory, params);
  };
  const roots = [...((parsed.data.catalog.groups ?? []) as OscalControl[]), ...((parsed.data.catalog.controls ?? []) as OscalControl[])];
  for (const root of roots) {
    if (!root || typeof root !== "object" || typeof root.id !== "string") {
      return { ok: false, problems: [{ line: 0, field: "file", message: "Every OSCAL group and control needs an id." }] };
    }
    visit(root, null, null, new Map());
  }
  const checked = requirements.map((r) => requirementSchema.safeParse(r));
  const bad = checked.findIndex((c) => !c.success);
  if (bad >= 0) {
    const issue = (checked[bad] as { error: z.ZodError }).error.issues[0];
    return { ok: false, problems: [{ line: 0, field: requirements[bad]?.identifier ?? "requirement", message: issue?.message ?? "Invalid requirement." }] };
  }
  const problems = structureProblems(requirements);
  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    requirements,
    summary: {
      title: metadata.title,
      version: metadata.version ?? null,
      published: metadata.published?.slice(0, 10) ?? null,
      lastModified: metadata["last-modified"]?.slice(0, 10) ?? null,
      withdrawn,
    },
  };
}

// ───────────────────────────── One import, any format ─────────────────────────────

/** What the import form sends besides the file: the framework and version details CSV and OSCAL need. */
export interface ImportDetails {
  format: "OSCAL" | "JSON" | "CSV";
  content: string;
  key?: string;
  name?: string;
  kind?: CatalogFramework["kind"];
  publisher: string | null;
  description: string | null;
  label?: string;
  licenceType?: CatalogVersion["licenceType"];
  contentScope?: CatalogVersion["contentScope"];
  attribution: string | null;
  sourceName: string | null;
  sourceUrl: string | null;
  sourceVersion: string | null;
  publishedOn: string | null;
}

export type NormalizedImport =
  | { ok: true; framework: CatalogFramework; version: CatalogVersion; requirements: CatalogRequirement[]; notes: string[] }
  | { ok: false; problems: CatalogProblem[] };

/**
 * Turns any supported file into one framework, version and requirement list, and applies every
 * content rule: structure, licence content, and obligations only on regulations. The CyberRR JSON
 * format carries its own details; CSV and OSCAL take them from the form (OSCAL fills the version
 * label, source version and publication date from its metadata when the form leaves them blank).
 */
export function normalizeImport(d: ImportDetails): NormalizedImport {
  let framework: unknown;
  let version: unknown;
  let requirements: CatalogRequirement[];
  const notes: string[] = [];
  if (d.format === "JSON") {
    const parsed = parseCatalogJson(d.content);
    if (!parsed.ok) return parsed;
    framework = parsed.catalog.framework;
    version = parsed.catalog.version;
    requirements = parsed.catalog.requirements;
  } else {
    let oscal: OscalSummary | null = null;
    if (d.format === "CSV") {
      const parsed = parseRequirementsCsv(d.content);
      if (!parsed.ok) return parsed;
      requirements = parsed.requirements;
    } else {
      const parsed = parseOscalCatalog(d.content);
      if (!parsed.ok) return parsed;
      requirements = parsed.requirements;
      oscal = parsed.summary;
      if (oscal.withdrawn) notes.push(`${oscal.withdrawn} withdrawn controls are left out.`);
    }
    framework = { key: d.key, name: d.name ?? oscal?.title, kind: d.kind, publisher: d.publisher, description: d.description };
    version = {
      label: d.label ?? oscal?.version ?? undefined,
      licenceType: d.licenceType,
      contentScope: d.contentScope,
      attribution: d.attribution,
      sourceName: d.sourceName,
      sourceUrl: d.sourceUrl,
      sourceVersion: d.sourceVersion ?? oscal?.version ?? null,
      publishedOn: d.publishedOn ?? oscal?.published ?? null,
    };
  }
  const f = catalogFrameworkSchema.safeParse(framework);
  const v = catalogVersionSchema.safeParse(version);
  const problems: CatalogProblem[] = [
    ...(f.success ? [] : f.error.issues.map((i) => ({ line: 0, field: `framework.${i.path.join(".")}`, message: i.message }))),
    ...(v.success ? [] : v.error.issues.map((i) => ({ line: 0, field: `version.${i.path.join(".")}`, message: i.message }))),
  ];
  if (!f.success || !v.success) return { ok: false, problems };
  problems.push(...licenceProblems(f.data, v.data, requirements));
  if (f.data.kind !== "REGULATION" && requirements.some((r) => r.obligation)) {
    problems.push({ line: 0, field: "obligation", message: "Only a regulation's requirements carry obligation details." });
  }
  return problems.length ? { ok: false, problems } : { ok: true, framework: f.data, version: v.data, requirements, notes };
}
