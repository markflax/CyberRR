import { z } from "zod";
import { canonicalColumns, type RegisterColumn } from "@/lib/register";
import { CONTROL_COLUMNS, CONTROL_SORT_FIELDS, controlFilterSchema } from "@/server/domains/control/schemas";
import { DEFICIENCY_COLUMNS, DEFICIENCY_SORT_FIELDS, deficiencyFilterSchema, TEST_COLUMNS, TEST_SORT_FIELDS, testFilterSchema } from "@/server/domains/controltest/schemas";
import { EVIDENCE_COLUMNS, EVIDENCE_SORT_FIELDS, evidenceFilterSchema } from "@/server/domains/evidence/schemas";
import { FINDING_COLUMNS, FINDING_SORT_FIELDS, findingFilterSchema, REMEDIATION_COLUMNS, REMEDIATION_SORT_FIELDS, remediationFilterSchema } from "@/server/domains/finding/schemas";
import { EXCEPTION_COLUMNS, EXCEPTION_SORT_FIELDS, exceptionFilterSchema } from "@/server/domains/exception/schemas";
import { POLICY_COLUMNS, POLICY_SORT_FIELDS, policyFilterSchema } from "@/server/domains/policy/schemas";
import { ASSET_COLUMNS, ASSET_SORT_FIELDS, assetFilterSchema, PROCESS_COLUMNS, PROCESS_SORT_FIELDS, processFilterSchema } from "@/server/domains/inventory/schemas";
import { VENDOR_COLUMNS, VENDOR_SORT_FIELDS, vendorFilterSchema } from "@/server/domains/vendor/schemas";
import { ENGAGEMENT_COLUMNS, ENGAGEMENT_SORT_FIELDS, engagementFilterSchema } from "@/server/domains/engagement/schemas";
import { RISK_COLUMNS, riskFilterSchema, SORT_FIELDS } from "@/server/domains/risk/schemas";
import { text } from "@/server/validation";

/**
 * Saved register views. Pure rules, so they are unit tested without a database.
 *
 * A view belongs to one register (its module) and stores that register's filters and sort order
 * as URL parameter strings, plus an optional column selection. It stores no identifiers of records
 * and no access: applying a view runs the register query again under the caller's own
 * authorization. Each module validates its views with its own register's filter schema.
 */

export const MAX_SAVED_VIEWS_PER_USER = 25;

export const viewNameSchema = text(2, 80);

const blank = (v: unknown) => (v === "" || v == null ? undefined : v);

interface ModuleRules {
  /** Everything the register accepts except paging. Unknown keys, including page and pageSize, are dropped. */
  shape: z.ZodObject;
  defaultSort: string;
  defaultDir: "asc" | "desc";
  columns: readonly RegisterColumn[];
  /** Where the register is. Applying a view opens this path with the view's parameters. */
  path: string;
}

const sortAndDir = <S extends readonly [string, ...string[]]>(fields: S) => ({
  sort: z.preprocess(blank, z.enum(fields).optional()),
  dir: z.preprocess(blank, z.enum(["asc", "desc"]).optional()),
});

const MODULES = {
  risks: { shape: riskFilterSchema.extend(sortAndDir(SORT_FIELDS)), defaultSort: "residualScore", defaultDir: "desc", columns: RISK_COLUMNS, path: "/risks" },
  exceptions: {
    shape: exceptionFilterSchema.extend(sortAndDir(EXCEPTION_SORT_FIELDS)),
    defaultSort: "exceptionNumber",
    defaultDir: "desc",
    columns: EXCEPTION_COLUMNS,
    path: "/exceptions/register",
  },
  assets: {
    shape: assetFilterSchema.extend(sortAndDir(ASSET_SORT_FIELDS)),
    defaultSort: "assetNumber",
    defaultDir: "asc",
    columns: ASSET_COLUMNS,
    path: "/inventory/assets",
  },
  processes: {
    shape: processFilterSchema.extend(sortAndDir(PROCESS_SORT_FIELDS)),
    defaultSort: "processNumber",
    defaultDir: "asc",
    columns: PROCESS_COLUMNS,
    path: "/inventory/processes",
  },
  evidence: {
    shape: evidenceFilterSchema.extend(sortAndDir(EVIDENCE_SORT_FIELDS)),
    defaultSort: "evidenceNumber",
    defaultDir: "desc",
    columns: EVIDENCE_COLUMNS,
    path: "/evidence",
  },
  policies: {
    shape: policyFilterSchema.extend(sortAndDir(POLICY_SORT_FIELDS)),
    defaultSort: "policyNumber",
    defaultDir: "asc",
    columns: POLICY_COLUMNS,
    path: "/policies",
  },
  controls: {
    shape: controlFilterSchema.extend(sortAndDir(CONTROL_SORT_FIELDS)),
    defaultSort: "controlCode",
    defaultDir: "asc",
    columns: CONTROL_COLUMNS,
    path: "/controls",
  },
  findings: {
    shape: findingFilterSchema.extend(sortAndDir(FINDING_SORT_FIELDS)),
    defaultSort: "findingNumber",
    defaultDir: "desc",
    columns: FINDING_COLUMNS,
    path: "/findings",
  },
  remediation: {
    shape: remediationFilterSchema.extend(sortAndDir(REMEDIATION_SORT_FIELDS)),
    defaultSort: "currentDueDate",
    defaultDir: "asc",
    columns: REMEDIATION_COLUMNS,
    path: "/remediation",
  },
  controltests: {
    shape: testFilterSchema.extend(sortAndDir(TEST_SORT_FIELDS)),
    defaultSort: "testNumber",
    defaultDir: "desc",
    columns: TEST_COLUMNS,
    path: "/controls/tests",
  },
  deficiencies: {
    shape: deficiencyFilterSchema.extend(sortAndDir(DEFICIENCY_SORT_FIELDS)),
    defaultSort: "findingNumber",
    defaultDir: "desc",
    columns: DEFICIENCY_COLUMNS,
    path: "/controls/deficiencies",
  },
  engagements: {
    shape: engagementFilterSchema.extend(sortAndDir(ENGAGEMENT_SORT_FIELDS)),
    defaultSort: "assessmentNumber",
    defaultDir: "desc",
    columns: ENGAGEMENT_COLUMNS,
    path: "/assessments/all",
  },
  vendors: {
    shape: vendorFilterSchema.extend(sortAndDir(VENDOR_SORT_FIELDS)),
    defaultSort: "vendorNumber",
    defaultDir: "asc",
    columns: VENDOR_COLUMNS,
    path: "/vendors/inventory",
  },
} as const satisfies Record<string, ModuleRules>;

export type ViewModule = keyof typeof MODULES;
export const VIEW_MODULES = Object.keys(MODULES) as [ViewModule, ...ViewModule[]];
export const viewModuleSchema = z.enum(VIEW_MODULES);

export function isViewModule(value: unknown): value is ViewModule {
  return viewModuleSchema.safeParse(value).success;
}

export const viewPath = (module: ViewModule) => MODULES[module].path;
export const viewColumns = (module: ViewModule): readonly RegisterColumn[] => MODULES[module].columns;

export type ViewQuery = Record<string, string>;

/**
 * Canonical URL-parameter form of a register query: only keys that carry a value, flags as "1",
 * the register's default sort left out, keys in alphabetical order. Two queries that show the
 * same register therefore compare equal.
 */
function canonical(rules: ModuleRules, parsed: Record<string, unknown>): ViewQuery {
  const out: ViewQuery = {};
  for (const key of Object.keys(parsed).sort()) {
    const value = parsed[key];
    if (value === undefined || value === null || value === false) continue;
    const text = value === true ? "1" : String(value);
    if (key === "sort" && text === rules.defaultSort) continue;
    if (key === "dir" && text === rules.defaultDir) continue;
    out[key] = text;
  }
  return out;
}

/** Validates a register query for a module and returns its canonical form. A missing query is the unfiltered register. */
export function viewQuerySchemaFor(module: ViewModule) {
  const rules: ModuleRules = MODULES[module];
  return z.preprocess((v) => v ?? {}, rules.shape.transform((parsed) => canonical(rules, parsed as Record<string, unknown>)));
}

/** The risk register's query schema. */
export const viewQuerySchema = viewQuerySchemaFor("risks");

/** Validates a column selection for a module and returns its canonical form (empty for the default columns). */
export function viewColumnsSchemaFor(module: ViewModule) {
  const columns = viewColumns(module);
  return z.preprocess(
    (v) => v ?? [],
    z
      .array(z.string().max(40))
      .max(40)
      .transform((keys, ctx) => {
        const result = canonicalColumns(columns, keys);
        if (result === null) {
          ctx.addIssue({ code: "custom", message: "One of the chosen columns is not a column of this register." });
          return z.NEVER;
        }
        return result;
      }),
  );
}

const createViewInput = z.object({
  module: z.preprocess(blank, viewModuleSchema.default("risks")),
  name: viewNameSchema,
  query: z.unknown().optional(),
  columns: z.unknown().optional(),
});

export interface CreateViewInput {
  module: ViewModule;
  name: string;
  query: ViewQuery;
  columns: string[];
}

/** A new view: its register, a name, the register's canonical query and column selection. Unknown keys are dropped. */
export const createViewSchema = createViewInput.transform((input, ctx): CreateViewInput => {
  const query = viewQuerySchemaFor(input.module).safeParse(input.query);
  const columns = viewColumnsSchemaFor(input.module).safeParse(input.columns);
  for (const [field, result] of [["query", query], ["columns", columns]] as const) {
    if (!result.success) for (const issue of result.error.issues) ctx.addIssue({ code: "custom", path: [field, ...issue.path], message: issue.message });
  }
  if (!query.success || !columns.success) return z.NEVER;
  return { module: input.module, name: input.name, query: query.data as ViewQuery, columns: columns.data };
});

export const viewIdSchema = z.string().min(1).max(64);

export function sameQuery(a: ViewQuery, b: ViewQuery): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

export function sameColumns(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((k, i) => k === b[i]);
}

/** Canonical form of the query in the address bar, or null when it is not a valid register query. */
export function currentViewQuery(params: Record<string, string>, module: ViewModule = "risks"): ViewQuery | null {
  const result = viewQuerySchemaFor(module).safeParse(params);
  return result.success ? (result.data as ViewQuery) : null;
}
