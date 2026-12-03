import type { InventoryStatus, VerificationStatus } from "@/generated/prisma/enums";

/**
 * Inventory rules with no database access, so they can be unit tested. The services and the
 * screens use these same functions.
 */

export type InventoryKind = "asset" | "business process";

/** Why a record cannot be linked to, or null. Existing links to a record that is later retired stay. */
export function linkTargetBlocker(kind: InventoryKind, target: { status: InventoryStatus }): string | null {
  if (target.status === "RETIRED") return `This ${kind} is retired. Reactivate it before linking it, or choose another.`;
  return null;
}

/** Linking changes what a risk is about, so it follows the risk edit rule: not on a closed or archived risk. */
export function riskLinkBlocker(risk: { isArchived: boolean; lifecycleStatus: string }): string | null {
  if (risk.isArchived || risk.lifecycleStatus === "CLOSED") return "Closed or archived risks cannot be changed.";
  return null;
}

export function editBlocker(kind: InventoryKind, record: { status: InventoryStatus }): string | null {
  if (record.status === "RETIRED") return `This ${kind} is retired. Reactivate it before changing it.`;
  return null;
}

export function retireBlocker(kind: InventoryKind, record: { status: InventoryStatus }): string | null {
  if (record.status === "RETIRED") return `This ${kind} is already retired.`;
  return null;
}

export function reactivateBlocker(kind: InventoryKind, record: { status: InventoryStatus }): string | null {
  if (record.status !== "RETIRED") return `This ${kind} is not retired.`;
  return null;
}

/**
 * Whether a verification status may be stored. Simulated values exist only in demonstration
 * organizations (also enforced by a database trigger). AI drafts are never stored as records.
 */
export function verificationBlocker(status: VerificationStatus | null, organization: { isDemo: boolean }): string | null {
  if (status === "SIMULATED" && !organization.isDemo) return "Simulated records are allowed only in demonstration organizations.";
  if (status === "AI_DRAFT") return "An AI draft is not a record. A person has to enter or confirm it first.";
  return null;
}

/** Plain-language provenance line for a record, or null when it was entered in the application. */
export function provenanceSummary(p: {
  sourceSystem: string | null;
  sourceRecordId: string | null;
  verificationStatus: VerificationStatus | null;
}): string | null {
  if (!p.sourceSystem) return null;
  const source = p.sourceSystem === "csv-import" ? "CSV import" : p.sourceSystem;
  const status = p.verificationStatus ? ` (${p.verificationStatus.toLowerCase().replace("_", " ")})` : "";
  return `${source}${p.sourceRecordId ? `, source record ${p.sourceRecordId}` : ""}${status}`;
}
