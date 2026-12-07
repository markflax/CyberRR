import { describe, expect, it } from "vitest";
import { RoleKey } from "@/generated/prisma/enums";
import { FINDING_PRESETS, REMEDIATION_PRESETS } from "@/lib/findings";
import { NAVIGATION, type NavItem } from "@/lib/navigation";
import { can, canOnFinding, canViewFinding, canViewRemediation, findingVisibilityWhere, type RequestContext } from "@/server/authz/authorize";
import { PERMISSIONS } from "@/server/authz/permissions";
import {
  findingCloseBlocker,
  findingTransitionAllowed,
  identifiedOnBlocker,
  riskPrefillFromException,
  riskPrefillFromFinding,
  statusAfterActionAdded,
  statusOnReopen,
  targetDateBlocker,
} from "@/server/domains/finding/rules";
import { findingFilterSchema, remediationFilterSchema } from "@/server/domains/finding/schemas";
import {
  allowedRemediationActions,
  dependencyBlocker,
  dueDateChangeBlocker,
  initialDueDateBlocker,
  isRemediationOverdue,
  nextRemediationStatus,
  remediationActionBlocker,
  remediationTransitionAllowed,
  REMEDIATION_TRANSITIONS,
  slippageDays,
  wouldCreateCycle,
  type RemediationActionFacts,
} from "@/server/domains/remediation/rules";
import { remediationProgressSchema } from "@/server/domains/remediation/schemas";
import { riskLinkSchema } from "@/server/domains/exception/schemas";

const ALL_ROLES = Object.values(RoleKey);
const ctx = (roles: RoleKey[], userId = "me"): RequestContext => ({ userId, organizationId: "org", roles, scope: null, name: "U", email: "u@example.test", correlationId: "c" });
const holders = (p: (typeof PERMISSIONS)[number]) => ALL_ROLES.filter((r) => can(ctx([r]), p)).sort();
const d = (s: string) => new Date(`${s}T00:00:00Z`);

const facts = (overrides: Partial<RemediationActionFacts> = {}): RemediationActionFacts => ({
  status: "PLANNED",
  parentLocked: false,
  isOwner: false,
  isCompleter: false,
  canManage: false,
  canValidate: false,
  unsettledPrerequisites: [],
  ...overrides,
});

describe("findings permissions", () => {
  it("adds six permissions, 68 in total then and 80 since G12, G13 and G14 added four permissions each", () => {
    expect(PERMISSIONS.filter((p) => p.startsWith("finding.") || p.startsWith("remediation."))).toEqual([
      "finding.view",
      "finding.create",
      "finding.manage",
      "finding.export",
      "remediation.manage",
      "remediation.validate",
    ]);
    expect(PERMISSIONS).toHaveLength(109);
  });

  it("gives management and validation to the remediation leads only", () => {
    expect(holders("remediation.manage")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER"]);
    expect(holders("remediation.validate")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER"]);
    expect(holders("finding.create")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER", "RISK_ASSESSOR", "SECURITY_ANALYST"]);
    expect(holders("finding.export")).toEqual(["CISO", "COMPLIANCE_MANAGER", "CYBER_RISK_MANAGER", "INTERNAL_AUDITOR"]);
  });

  it("gives no external role any findings permission", () => {
    for (const role of ["EXTERNAL_AUDITOR", "VENDOR_RESPONDENT"] as RoleKey[]) {
      for (const p of PERMISSIONS.filter((x) => x.startsWith("finding.") || x.startsWith("remediation."))) expect(can(ctx([role]), p), `${role} ${p}`).toBe(false);
    }
  });

  it("limits analysts and assessors to managing findings they own or recorded, and never across organizations", () => {
    const finding = { organizationId: "org", classification: "INTERNAL" as const, businessUnitId: null, legalEntityId: null, regionId: null, ownerId: "other", createdById: "other" };
    for (const role of ["SECURITY_ANALYST", "RISK_ASSESSOR"] as RoleKey[]) {
      expect(canViewFinding(ctx([role]), finding), role).toBe(true);
      expect(canOnFinding(ctx([role]), "finding.manage", finding), role).toBe(false);
      expect(canOnFinding(ctx([role], "other"), "finding.manage", finding), role).toBe(true);
      expect(canOnFinding(ctx([role]), "finding.manage", { ...finding, createdById: "me" }), role).toBe(true);
    }
    expect(canOnFinding(ctx(["CYBER_RISK_MANAGER"]), "finding.manage", finding)).toBe(true);
    expect(canViewFinding(ctx(["CISO"]), { ...finding, organizationId: "elsewhere" })).toBe(false);
  });

  it("hides restricted findings from roles without the clearance, and the owner still sees their own", () => {
    const restricted = { organizationId: "org", classification: "RESTRICTED" as const, businessUnitId: null, legalEntityId: null, regionId: null, ownerId: "other", createdById: "other" };
    expect(canViewFinding(ctx(["READ_ONLY_USER"]), restricted)).toBe(false);
    expect(canViewFinding(ctx(["READ_ONLY_USER"], "other"), restricted)).toBe(true);
    expect(JSON.stringify(findingVisibilityWhere(ctx(["READ_ONLY_USER"])))).toContain("org");
  });

  it("shows a remediation action with its parent, or to its owner", () => {
    const action = { organizationId: "org", ownerId: "owner" };
    expect(canViewRemediation(ctx(["READ_ONLY_USER"]), action, true)).toBe(true);
    expect(canViewRemediation(ctx(["READ_ONLY_USER"]), action, false)).toBe(false);
    expect(canViewRemediation(ctx(["CONTROL_OWNER"], "owner"), action, false)).toBe(true);
    expect(canViewRemediation(ctx(["CONTROL_OWNER"], "owner"), { ...action, organizationId: "elsewhere" }, false)).toBe(false);
  });
});

describe("remediation status transitions", () => {
  it("allows only the documented transitions, and nothing out of a settled status", () => {
    expect(remediationTransitionAllowed("PLANNED", "IN_PROGRESS")).toBe(true);
    expect(remediationTransitionAllowed("IN_PROGRESS", "COMPLETED_SELF_REPORTED")).toBe(true);
    expect(remediationTransitionAllowed("COMPLETED_SELF_REPORTED", "VALIDATED")).toBe(true);
    expect(remediationTransitionAllowed("COMPLETED_SELF_REPORTED", "IN_PROGRESS")).toBe(true);
    expect(remediationTransitionAllowed("PLANNED", "VALIDATED")).toBe(false);
    expect(remediationTransitionAllowed("IN_PROGRESS", "VALIDATED")).toBe(false);
    expect(remediationTransitionAllowed("COMPLETED_SELF_REPORTED", "CANCELLED")).toBe(false);
    expect(REMEDIATION_TRANSITIONS.VALIDATED).toEqual([]);
    expect(REMEDIATION_TRANSITIONS.CANCELLED).toEqual([]);
  });

  it("maps every progress action to a status the transition table allows", () => {
    for (const [action, from] of [["START", "PLANNED"], ["COMPLETE", "IN_PROGRESS"], ["COMPLETE", "PLANNED"], ["VALIDATE", "COMPLETED_SELF_REPORTED"], ["REJECT_COMPLETION", "COMPLETED_SELF_REPORTED"], ["CANCEL", "IN_PROGRESS"]] as const) {
      expect(remediationTransitionAllowed(from, nextRemediationStatus(action, from)), `${action} from ${from}`).toBe(true);
    }
    expect(nextRemediationStatus("CHANGE_DUE_DATE", "IN_PROGRESS")).toBe("IN_PROGRESS");
  });

  it("lets the owner start and report completion, but never validate, cancel or move the deadline", () => {
    const owner = facts({ isOwner: true });
    expect(allowedRemediationActions(owner)).toEqual(["START", "COMPLETE"]);
    expect(remediationActionBlocker("CHANGE_DUE_DATE", facts({ isOwner: true, canManage: true }))).toMatch(/Segregation of duties/);
    expect(remediationActionBlocker("CANCEL", facts({ isOwner: true, canManage: true }))).toMatch(/Segregation of duties/);
    expect(remediationActionBlocker("VALIDATE", facts({ status: "COMPLETED_SELF_REPORTED", isOwner: true, canValidate: true }))).toMatch(/cannot validate their own work/);
  });

  it("refuses validation by the person who reported completion", () => {
    expect(remediationActionBlocker("VALIDATE", facts({ status: "COMPLETED_SELF_REPORTED", isCompleter: true, canValidate: true }))).toMatch(/you reported this action complete/);
    expect(remediationActionBlocker("REJECT_COMPLETION", facts({ status: "COMPLETED_SELF_REPORTED", isCompleter: true, canValidate: true }))).toMatch(/Segregation of duties/);
    expect(remediationActionBlocker("VALIDATE", facts({ status: "COMPLETED_SELF_REPORTED", canValidate: true }))).toBeNull();
    expect(remediationActionBlocker("VALIDATE", facts({ status: "COMPLETED_SELF_REPORTED" }))).toMatch(/validation authority/);
  });

  it("offers a validator validate and reject only once completion is reported", () => {
    expect(allowedRemediationActions(facts({ status: "IN_PROGRESS", canValidate: true }))).toEqual([]);
    expect(allowedRemediationActions(facts({ status: "COMPLETED_SELF_REPORTED", canValidate: true }))).toEqual(["VALIDATE", "REJECT_COMPLETION"]);
  });

  it("blocks completion while a prerequisite is unsettled, naming it", () => {
    expect(remediationActionBlocker("COMPLETE", facts({ isOwner: true, unsettledPrerequisites: ["RMD-2026-0001"] }))).toMatch(/RMD-2026-0001/);
    expect(remediationActionBlocker("START", facts({ isOwner: true, unsettledPrerequisites: ["RMD-2026-0001"] }))).toBeNull();
  });

  it("freezes every action of a closed finding", () => {
    expect(allowedRemediationActions(facts({ parentLocked: true, isOwner: true, canManage: true, canValidate: true }))).toEqual([]);
  });

  it("offers nothing to someone who is neither owner nor manager", () => {
    expect(allowedRemediationActions(facts())).toEqual([]);
  });

  it("requires a rationale for validation, rejection, cancellation and due-date changes", () => {
    expect(remediationProgressSchema.safeParse({ action: "VALIDATE", rowVersion: 2 }).success).toBe(false);
    expect(remediationProgressSchema.safeParse({ action: "CANCEL", rowVersion: 2, rationale: "short" }).success).toBe(false);
    expect(remediationProgressSchema.safeParse({ action: "CHANGE_DUE_DATE", rowVersion: 2, newDueDate: "2026-12-31" }).success).toBe(false);
    expect(remediationProgressSchema.safeParse({ action: "COMPLETE", rowVersion: 2, summary: "Done.", evidence: "x" }).success).toBe(false);
    expect(remediationProgressSchema.safeParse({ action: "START", rowVersion: 2 }).success).toBe(true);
  });
});

describe("remediation due dates", () => {
  const today = d("2026-06-15");

  it("refuses a first due date in the past and accepts today", () => {
    expect(initialDueDateBlocker(d("2026-06-14"), today)).toMatch(/past/);
    expect(initialDueDateBlocker(today, today)).toBeNull();
  });

  it("refuses a change to the same date or to a date not after today", () => {
    expect(dueDateChangeBlocker(d("2026-07-01"), d("2026-07-01"), today)).toMatch(/same/);
    expect(dueDateChangeBlocker(today, d("2026-07-01"), today)).toMatch(/future/);
    expect(dueDateChangeBlocker(d("2026-06-16"), d("2026-07-01"), today)).toBeNull();
    expect(dueDateChangeBlocker(d("2026-08-01"), d("2026-07-01"), today)).toBeNull();
  });

  it("counts only planned and in-progress work past its current due date as overdue", () => {
    expect(isRemediationOverdue("IN_PROGRESS", d("2026-06-14"), today)).toBe(true);
    expect(isRemediationOverdue("PLANNED", today, today)).toBe(false);
    expect(isRemediationOverdue("COMPLETED_SELF_REPORTED", d("2026-01-01"), today)).toBe(false);
    expect(isRemediationOverdue("VALIDATED", d("2026-01-01"), today)).toBe(false);
  });

  it("measures slippage against the original due date", () => {
    expect(slippageDays(d("2026-07-01"), d("2026-07-15"))).toBe(14);
    expect(slippageDays(d("2026-07-15"), d("2026-07-01"))).toBe(-14);
    expect(slippageDays(d("2026-07-01"), d("2026-07-01"))).toBe(0);
  });
});

describe("remediation dependencies", () => {
  const edges = [
    { actionId: "b", dependsOnId: "a" },
    { actionId: "c", dependsOnId: "b" },
  ];

  it("detects self-dependency, direct and indirect cycles", () => {
    expect(wouldCreateCycle([], "a", "a")).toBe(true);
    expect(wouldCreateCycle(edges, "a", "b")).toBe(true);
    expect(wouldCreateCycle(edges, "a", "c")).toBe(true);
    expect(wouldCreateCycle(edges, "c", "a")).toBe(false);
    expect(wouldCreateCycle(edges, "d", "c")).toBe(false);
  });

  it("terminates on graphs that already share prerequisites", () => {
    const diamond = [
      { actionId: "b", dependsOnId: "a" },
      { actionId: "c", dependsOnId: "a" },
      { actionId: "d", dependsOnId: "b" },
      { actionId: "d", dependsOnId: "c" },
    ];
    expect(wouldCreateCycle(diamond, "a", "d")).toBe(true);
    expect(wouldCreateCycle(diamond, "e", "d")).toBe(false);
  });

  it("explains every refusal", () => {
    const planned = (id: string) => ({ id, status: "PLANNED" as const });
    expect(dependencyBlocker(edges, planned("a"), planned("a"))).toMatch(/itself/);
    expect(dependencyBlocker(edges, planned("a"), planned("c"))).toMatch(/cycle/);
    expect(dependencyBlocker(edges, planned("c"), planned("b"))).toMatch(/already exists/);
    expect(dependencyBlocker(edges, { id: "x", status: "VALIDATED" }, planned("a"))).toMatch(/planned or in-progress/);
    expect(dependencyBlocker(edges, { id: "x", status: "COMPLETED_SELF_REPORTED" }, planned("a"))).toMatch(/planned or in-progress/);
    expect(dependencyBlocker(edges, planned("x"), { id: "y", status: "CANCELLED" })).toMatch(/cancelled/);
    expect(dependencyBlocker(edges, planned("x"), { id: "a", status: "VALIDATED" })).toBeNull();
  });
});

describe("finding lifecycle", () => {
  it("moves to In Remediation when an action is added, and refuses actions on a closed finding", () => {
    expect(statusAfterActionAdded("OPEN")).toEqual({ status: "IN_REMEDIATION" });
    expect(statusAfterActionAdded("IN_REMEDIATION")).toEqual({ status: "IN_REMEDIATION" });
    expect(statusAfterActionAdded("CLOSED")).toHaveProperty("blocker");
  });

  it("closes only when every action is validated or cancelled", () => {
    expect(findingCloseBlocker("OPEN", [])).toBeNull();
    expect(findingCloseBlocker("IN_REMEDIATION", ["VALIDATED", "CANCELLED"])).toBeNull();
    expect(findingCloseBlocker("IN_REMEDIATION", ["VALIDATED", "COMPLETED_SELF_REPORTED"])).toMatch(/1 remediation action is not yet validated/);
    expect(findingCloseBlocker("IN_REMEDIATION", ["PLANNED", "IN_PROGRESS"])).toMatch(/2 remediation actions are/);
    expect(findingCloseBlocker("CLOSED", [])).toMatch(/already closed/);
  });

  it("reopens to In Remediation only when work is unfinished", () => {
    expect(statusOnReopen(["VALIDATED"])).toBe("OPEN");
    expect(statusOnReopen([])).toBe("OPEN");
    expect(statusOnReopen(["VALIDATED", "PLANNED"])).toBe("IN_REMEDIATION");
  });

  it("allows only its documented transitions", () => {
    expect(findingTransitionAllowed("OPEN", "IN_REMEDIATION")).toBe(true);
    expect(findingTransitionAllowed("CLOSED", "OPEN")).toBe(true);
    expect(findingTransitionAllowed("OPEN", "OPEN")).toBe(false);
    expect(findingTransitionAllowed("PROPOSED", "OPEN")).toBe(true);
    expect(findingTransitionAllowed("PROPOSED", "DISMISSED")).toBe(true);
    expect(statusAfterActionAdded("PROPOSED")).toEqual({ blocker: "Accept the proposed finding before adding remediation actions." });
    expect(FINDING_PRESETS[0]?.name).toBe("Proposed (assessment)");
  });

  it("checks identification and target dates as calendar days", () => {
    expect(identifiedOnBlocker(d("2026-06-16"), d("2026-06-15"))).toMatch(/future/);
    expect(identifiedOnBlocker(d("2026-06-15"), d("2026-06-15"))).toBeNull();
    expect(targetDateBlocker(d("2026-06-01"), d("2026-06-15"))).toMatch(/before/);
    expect(targetDateBlocker(null, d("2026-06-15"))).toBeNull();
  });
});

describe("propose a risk", () => {
  const finding = {
    findingNumber: "FND-2026-0001",
    title: "Admin console allows password-only sign-in",
    description: "The console is outside the conditional access policy.",
    sourceLabel: "audit",
    rootCause: "Onboarded before the policy was extended.",
    businessImpact: "Inventory could be altered.",
    classification: "CONFIDENTIAL",
    identifiedOn: d("2026-06-01"),
    businessUnitId: "bu",
    legalEntityId: null,
    regionId: null,
    affectedAssets: ["Ticketing platform", "Admin console"],
  };

  it("prefills from a finding and leaves the risk scenario and owner for the person", () => {
    const p = riskPrefillFromFinding(finding);
    expect(p.title).toBe(finding.title);
    expect(p.riskSource).toBe("Finding FND-2026-0001 (audit)");
    expect(p.affectedAssetOrProcess).toBe("Ticketing platform, Admin console");
    expect(p.businessConsequence).toBe("Inventory could be altered.");
    expect(p.classification).toBe("CONFIDENTIAL");
    expect(p.dateIdentified).toBe("2026-06-01");
    expect(p.threatOrCondition).toBe("");
    expect(p.riskEvent).toBe("");
    expect(p.ownerId).toBe("");
  });

  it("prefills from an exception's deviation and impact", () => {
    const p = riskPrefillFromException({
      exceptionNumber: "EXC-2026-0001",
      title: "Legacy system without EDR",
      description: null,
      actualState: "EDR agent cannot be installed.",
      deviationReason: "Vendor support ended.",
      impactIfDenied: "Venue operations stop.",
      classification: "INTERNAL",
      businessUnitId: null,
      legalEntityId: null,
      regionId: null,
      today: d("2026-06-15"),
    });
    expect(p.riskSource).toBe("Exception EXC-2026-0001");
    expect(p.threatOrCondition).toBe("EDR agent cannot be installed.");
    expect(p.vulnerability).toBe("Vendor support ended.");
    expect(p.businessConsequence).toBe("Venue operations stop.");
    expect(p.description).toBe("");
    expect(p.dateIdentified).toBe("2026-06-15");
  });

  it("truncates long text to the risk form's limits", () => {
    expect(riskPrefillFromFinding({ ...finding, title: "x".repeat(300), businessImpact: "y".repeat(900) }).title).toHaveLength(200);
    expect(riskPrefillFromFinding({ ...finding, businessImpact: "y".repeat(900) }).businessConsequence).toHaveLength(500);
  });

  it("does not let a person set the Proposed relationship on an exception risk link by hand", () => {
    const link = { riskNumber: "RSK-2026-0001", rationale: "The exception affects this risk." };
    expect(riskLinkSchema.safeParse({ ...link, relationship: "PROPOSED" }).success).toBe(false);
    expect(riskLinkSchema.safeParse({ ...link, relationship: "AFFECTS" }).success).toBe(true);
  });
});

describe("findings and remediation registers", () => {
  it("defines presets that the filter schemas accept", () => {
    for (const p of FINDING_PRESETS) expect(findingFilterSchema.safeParse(p.query).success, p.name).toBe(true);
    for (const p of REMEDIATION_PRESETS) expect(remediationFilterSchema.safeParse(p.query).success, p.name).toBe(true);
    expect(FINDING_PRESETS.map((p) => p.name)).toContain("Control deficiencies");
    expect(REMEDIATION_PRESETS.map((p) => p.name)).toContain("Awaiting validation");
  });

  it("enables Findings, Remediation Actions and the exception Remediation Plans tab behind finding.view", () => {
    const flat = (items: NavItem[]): NavItem[] => items.flatMap((i) => [i, ...flat(i.children ?? [])]);
    const all = flat(NAVIGATION.flatMap((g) => g.items));
    for (const href of ["/findings", "/remediation", "/exceptions/remediation"]) {
      const item = all.find((i) => i.href === href);
      expect(item?.enabled, href).toBe(true);
      expect(item?.permission, href).toBe("finding.view");
    }
  });
});
