import { z } from "zod";
import { RoleKey } from "@/generated/prisma/enums";
import type { RoleKey as RoleKeyType } from "@/generated/prisma/enums";
import { roleLabel } from "@/lib/roles";

/**
 * Workflow definitions (ADR-026). A definition is data: stages run in order, the steps of a stage
 * run in parallel, a step may carry a routing condition, and its approvers are roles or a role
 * taken from a fact of the record. The lifecycle of the record itself stays in code; a definition
 * only decides who must approve, in which order, within which SLA, with which fields required and
 * which parties excluded. Everything here is pure so it can be unit tested.
 */

/** People a record type can name, so a definition can exclude them from approving. */
export const WORKFLOW_PARTIES = ["SUBMITTER", "AUTHOR", "OWNER", "ASSESSOR"] as const;
export type WorkflowParty = (typeof WORKFLOW_PARTIES)[number];

export type FactValue = string | boolean | null;
export type Facts = Record<string, FactValue>;

export type Condition =
  | { fact: string; in: string[] }
  | { fact: string; notIn: string[] }
  | { fact: string; equals: boolean }
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition };

const keySchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{1,39}$/, "Use 2-40 lower-case letters, digits or underscores, starting with a letter.");

/** A fact or field name as the record type declares it, for example `approvalAuthority`. */
const factSchema = z
  .string()
  .regex(/^[a-z][A-Za-z0-9]{1,39}$/, "Use the name of a fact this record type provides, for example approvalAuthority.");
const labelSchema = z.string().trim().min(3).max(120);
const roleSchema = z.enum(RoleKey);

export const conditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.union([
    z.object({ fact: factSchema, in: z.array(z.string().min(1).max(60)).min(1).max(30) }).strict(),
    z.object({ fact: factSchema, notIn: z.array(z.string().min(1).max(60)).min(1).max(30) }).strict(),
    z.object({ fact: factSchema, equals: z.boolean() }).strict(),
    z.object({ all: z.array(conditionSchema).min(1).max(10) }).strict(),
    z.object({ any: z.array(conditionSchema).min(1).max(10) }).strict(),
    z.object({ not: conditionSchema }).strict(),
  ]),
);

const approversSchema = z.union([
  z.object({ roles: z.array(roleSchema).min(1).max(10) }).strict(),
  z.object({ roleFromFact: factSchema }).strict(),
]);

const stepSchema = z
  .object({ key: keySchema, label: labelSchema, approvers: approversSchema, when: conditionSchema.optional() })
  .strict();

const stageSchema = z
  .object({
    key: keySchema,
    label: labelSchema,
    slaDays: z.number().int().min(1).max(365).nullable(),
    escalateTo: z.array(roleSchema).max(5),
    steps: z.array(stepSchema).min(1).max(10),
  })
  .strict();

export const workflowDefinitionSchema = z
  .object({
    stages: z.array(stageSchema).min(1).max(6),
    requiredFields: z.record(z.string().regex(/^[A-Z][A-Z_]{1,39}$/), z.array(z.string().min(1).max(60)).max(30)),
    segregation: z.object({ exclude: z.array(z.enum(WORKFLOW_PARTIES)).min(1).max(WORKFLOW_PARTIES.length) }).strict(),
  })
  .strict();

export type WorkflowDefinition = z.infer<typeof workflowDefinitionSchema>;
export type WorkflowStage = WorkflowDefinition["stages"][number];
export type WorkflowStep = WorkflowStage["steps"][number];

/** What a record type exposes to definitions. Each workflow record type supplies one, in code. */
export interface RecordTypeDescriptor {
  label: string;
  /** Facts routing may test: a closed list of values, or a boolean. */
  facts: Record<string, { label: string; values: readonly string[] } | { label: string; boolean: true }>;
  /** Facts whose value is a role, usable as `roleFromFact`. */
  roleFacts: readonly string[];
  /** Parties the record type can name. */
  parties: readonly WorkflowParty[];
  /** Roles allowed to approve this record type; every approver and escalation role must be one. */
  approverRoles: readonly RoleKeyType[];
  /** States whose entry can require fields, with the fields that may be required. */
  states: Record<string, { label: string; fields: readonly string[] }>;
}

const MAX_CONDITION_DEPTH = 4;

function conditionProblems(cond: Condition, d: RecordTypeDescriptor, where: string, depth = 1): string[] {
  if (depth > MAX_CONDITION_DEPTH) return [`${where}: conditions may be nested at most ${MAX_CONDITION_DEPTH} deep.`];
  if ("all" in cond) return cond.all.flatMap((c) => conditionProblems(c, d, where, depth + 1));
  if ("any" in cond) return cond.any.flatMap((c) => conditionProblems(c, d, where, depth + 1));
  if ("not" in cond) return conditionProblems(cond.not, d, where, depth + 1);
  const fact = d.facts[cond.fact];
  if (!fact) return [`${where}: "${cond.fact}" is not a fact of a ${d.label.toLowerCase()}.`];
  if ("equals" in cond) {
    return "boolean" in fact ? [] : [`${where}: "${cond.fact}" is not a yes/no fact; use "in" or "notIn".`];
  }
  if ("boolean" in fact) return [`${where}: "${cond.fact}" is a yes/no fact; use "equals".`];
  const values = "in" in cond ? cond.in : cond.notIn;
  const unknown = values.filter((v) => !fact.values.includes(v));
  return unknown.length ? [`${where}: ${unknown.map((v) => `"${v}"`).join(", ")} is not a value of "${cond.fact}".`] : [];
}

/**
 * Problems a schema cannot see: references to facts, roles, fields and parties the record type
 * does not have, duplicate keys, and rules every definition must keep. Empty means valid.
 */
export function definitionProblems(def: WorkflowDefinition, d: RecordTypeDescriptor): string[] {
  const problems: string[] = [];
  const stageKeys = new Set<string>();
  const stepKeys = new Set<string>();
  let unconditional = 0;
  def.stages.forEach((stage, i) => {
    const where = `Stage ${i + 1} (${stage.key})`;
    if (stageKeys.has(stage.key)) problems.push(`${where}: the stage key is used twice.`);
    stageKeys.add(stage.key);
    for (const role of stage.escalateTo) {
      if (!d.approverRoles.includes(role)) problems.push(`${where}: ${role} cannot be an escalation target.`);
    }
    for (const step of stage.steps) {
      const at = `${where}, step ${step.key}`;
      if (stepKeys.has(step.key)) problems.push(`${at}: the step key is used twice.`);
      stepKeys.add(step.key);
      if ("roles" in step.approvers) {
        for (const role of step.approvers.roles) {
          if (!d.approverRoles.includes(role)) problems.push(`${at}: ${role} may not approve a ${d.label.toLowerCase()}.`);
        }
      } else if (!d.roleFacts.includes(step.approvers.roleFromFact)) {
        problems.push(`${at}: "${step.approvers.roleFromFact}" is not a fact that names a role.`);
      }
      if (step.when) problems.push(...conditionProblems(step.when, d, at));
      else unconditional += 1;
    }
  });
  if (unconditional === 0) problems.push("At least one step must apply to every submission (a step without a condition).");
  for (const [state, fields] of Object.entries(def.requiredFields)) {
    const known = d.states[state];
    if (!known) {
      problems.push(`Required fields: "${state}" is not a state of a ${d.label.toLowerCase()}.`);
      continue;
    }
    for (const f of fields) {
      if (!known.fields.includes(f)) problems.push(`Required fields for ${state}: "${f}" is not a field that can be required.`);
    }
  }
  if (!def.segregation.exclude.includes("SUBMITTER")) {
    problems.push("Segregation of duties: the submitter must always be excluded from approving.");
  }
  for (const p of def.segregation.exclude) {
    if (!d.parties.includes(p)) problems.push(`Segregation of duties: a ${d.label.toLowerCase()} has no ${p.toLowerCase()}.`);
  }
  return problems;
}

/** Parse untrusted JSON into a definition and check it against the record type. */
export function parseDefinition(
  raw: unknown,
  d: RecordTypeDescriptor,
): { ok: true; definition: WorkflowDefinition } | { ok: false; problems: string[] } {
  const parsed = workflowDefinitionSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      problems: parsed.error.issues.map((i) => `${i.path.length ? i.path.join(".") : "definition"}: ${i.message}`),
    };
  }
  const problems = definitionProblems(parsed.data, d);
  return problems.length ? { ok: false, problems } : { ok: true, definition: parsed.data };
}

export function evaluateCondition(cond: Condition, facts: Facts): boolean {
  if ("all" in cond) return cond.all.every((c) => evaluateCondition(c, facts));
  if ("any" in cond) return cond.any.some((c) => evaluateCondition(c, facts));
  if ("not" in cond) return !evaluateCondition(cond.not, facts);
  const value = facts[cond.fact] ?? null;
  if ("equals" in cond) return value === cond.equals;
  if ("in" in cond) return typeof value === "string" && cond.in.includes(value);
  return !(typeof value === "string" && cond.notIn.includes(value));
}

export interface RoutedStep {
  key: string;
  label: string;
  eligibleRoles: RoleKeyType[];
}

export interface RoutedStage {
  index: number;
  key: string;
  label: string;
  slaDays: number | null;
  escalateTo: RoleKeyType[];
  steps: RoutedStep[];
}

/**
 * The approval route for a submission: the steps whose conditions hold, grouped by stage, with
 * stages that end up empty dropped. A route with no step, or a role fact without a valid role,
 * is a problem: a submission never goes unapproved.
 */
export function route(
  def: WorkflowDefinition,
  d: RecordTypeDescriptor,
  facts: Facts,
): { ok: true; stages: RoutedStage[] } | { ok: false; problems: string[] } {
  const problems: string[] = [];
  const stages: RoutedStage[] = [];
  for (const stage of def.stages) {
    const steps: RoutedStep[] = [];
    for (const step of stage.steps) {
      if (step.when && !evaluateCondition(step.when, facts)) continue;
      if ("roles" in step.approvers) {
        steps.push({ key: step.key, label: step.label, eligibleRoles: [...step.approvers.roles] });
        continue;
      }
      const value = facts[step.approvers.roleFromFact];
      const role = typeof value === "string" ? d.approverRoles.find((r) => r === value) : undefined;
      if (!role) {
        const label = d.facts[step.approvers.roleFromFact]?.label ?? step.approvers.roleFromFact;
        problems.push(`${step.label}: ${label} does not name a role that may approve.`);
        continue;
      }
      steps.push({ key: step.key, label: step.label, eligibleRoles: [role] });
    }
    if (steps.length) {
      stages.push({
        index: stages.length,
        key: stage.key,
        label: stage.label,
        slaDays: stage.slaDays,
        escalateTo: [...stage.escalateTo],
        steps,
      });
    }
  }
  if (problems.length) return { ok: false, problems };
  if (!stages.length) return { ok: false, problems: ["The workflow definition routes this submission to no approver."] };
  return { ok: true, stages };
}

/** Fields the definition requires on entering `state` that are not present. */
export function missingRequiredFields(def: WorkflowDefinition, state: string, present: Record<string, boolean>): string[] {
  return (def.requiredFields[state] ?? []).filter((f) => !present[f]);
}

/** The people who may not decide any step of a run. The submitter is always one of them. */
export function excludedParties(
  def: WorkflowDefinition,
  parties: Partial<Record<WorkflowParty, string | readonly string[] | null>>,
): string[] {
  const ids = new Set<string>();
  for (const p of new Set<WorkflowParty>(["SUBMITTER", ...def.segregation.exclude])) {
    const v = parties[p];
    if (typeof v === "string") ids.add(v);
    else if (v) v.forEach((id) => ids.add(id));
  }
  return [...ids].sort();
}

export interface StepForDecision {
  status: string;
  eligibleRoles: readonly RoleKeyType[];
}

/**
 * Why `actor` may not decide `step`, or null when they may. Shared by the decision form and the
 * service so the screen never offers what the server refuses.
 */
export function stepBlocker(
  actor: { userId: string; roles: readonly RoleKeyType[] },
  step: StepForDecision,
  run: { status: string; excludedPartyIds: readonly string[]; deciderIds: readonly string[] },
): string | null {
  if (run.status !== "IN_PROGRESS") return "This approval is no longer in progress.";
  if (step.status !== "PENDING") return "This step is not awaiting a decision.";
  if (run.excludedPartyIds.includes(actor.userId)) {
    return "You submitted, wrote or own this record, so you cannot approve it.";
  }
  if (run.deciderIds.includes(actor.userId)) return "You have already decided another step of this approval.";
  if (!step.eligibleRoles.some((r) => actor.roles.includes(r))) {
    return `This step needs ${step.eligibleRoles.map(roleLabel).join(" or ")}.`;
  }
  return null;
}

/** An approval delegation in force for the actor, with what the delegator holds now. */
export interface DelegatedAuthority {
  delegationId: string;
  delegatorId: string;
  delegatorName: string;
  delegatorRoles: readonly RoleKeyType[];
}

export interface StepAuthority {
  blocker: string | null;
  /** The delegation the actor would decide under, or null when they decide on their own authority. */
  onBehalfOf: DelegatedAuthority | null;
}

/**
 * Whether `actor` may decide `step` on their own authority or, lacking the role, under one of their
 * delegations (ADR-027). A delegation lends the delegator's role, never their exemption: the actor
 * and the delegator must both be free of the run's excluded parties, and neither may have decided
 * another step of it, directly or through someone else. `run.deciderIds` lists every person whose
 * authority has been used in the run, deciders and delegators alike.
 */
export function stepAuthority(
  actor: { userId: string; roles: readonly RoleKeyType[] },
  step: StepForDecision,
  run: { status: string; excludedPartyIds: readonly string[]; deciderIds: readonly string[] },
  delegations: readonly DelegatedAuthority[],
): StepAuthority {
  const own = stepBlocker(actor, step, run);
  const holdsRole = step.eligibleRoles.some((r) => actor.roles.includes(r));
  if (!own || holdsRole || delegations.length === 0) return { blocker: own, onBehalfOf: null };
  if (stepBlocker({ userId: actor.userId, roles: step.eligibleRoles }, step, run)) return { blocker: own, onBehalfOf: null };
  const usable = delegations.filter((d) => d.delegatorRoles.some((r) => step.eligibleRoles.includes(r)));
  if (usable.length === 0) return { blocker: own, onBehalfOf: null };
  const free = usable.find((d) => !run.excludedPartyIds.includes(d.delegatorId) && !run.deciderIds.includes(d.delegatorId));
  if (free) return { blocker: null, onBehalfOf: free };
  const first = usable[0];
  if (first && run.excludedPartyIds.includes(first.delegatorId)) {
    return { blocker: `${first.delegatorName} submitted, wrote or owns this record, so their delegation cannot be used for it.`, onBehalfOf: null };
  }
  return { blocker: `${first?.delegatorName ?? "The delegator"} has already decided another step of this approval.`, onBehalfOf: null };
}

/** SLA due time of a step activated at `activatedAt`, or null without an SLA. Calendar days in UTC. */
export function slaDueAt(activatedAt: Date, slaDays: number | null): Date | null {
  if (slaDays === null) return null;
  return new Date(activatedAt.getTime() + slaDays * 86_400_000);
}
