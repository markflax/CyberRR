import type { ControlScopeType } from "@/generated/prisma/enums";
import { NOT_RECORDED, type DesignationValue } from "./schemas";

/**
 * Pure rules of the control library (G9), unit tested without a database.
 */

/** The stored designation for a form value: yes, no, or null for not recorded. */
export function designationFromValue(value: DesignationValue): boolean | null {
  return value === "YES" ? true : value === "NO" ? false : null;
}

export function designationValue(stored: boolean | null): DesignationValue {
  return stored === true ? "YES" : stored === false ? "NO" : NOT_RECORDED;
}

/** The applicability column that names the target of each scope type. */
export const SCOPE_TARGET_FIELD = {
  BUSINESS_UNIT: "businessUnitId",
  LEGAL_ENTITY: "legalEntityId",
  REGION: "regionId",
  ASSET: "assetId",
} as const satisfies Record<ControlScopeType, string>;

export type Selection = { id: string; rowVersion: number };

/**
 * Register selections of the form `id:rowVersion`. The same control selected twice is refused, so
 * a bulk action never applies two different row versions of one control.
 */
export function parseSelections(values: readonly string[]): { selections: Selection[]; duplicate: boolean } {
  const selections = values.map((v) => {
    const at = v.lastIndexOf(":");
    return { id: v.slice(0, at), rowVersion: Number(v.slice(at + 1)) };
  });
  const duplicate = new Set(selections.map((s) => s.id)).size !== selections.length;
  return { selections, duplicate };
}

/**
 * Why a compensation cannot be recorded, or null. A control does not compensate for itself, a pair
 * is recorded once, and two controls do not compensate for each other: that would make each the
 * fallback for the other and neither a real one. A retired control compensates for nothing.
 */
export function compensationBlocker(input: {
  controlId: string;
  compensatingControlId: string;
  alreadyRecorded: boolean;
  reciprocal: boolean;
  compensatingRetired: boolean;
}): string | null {
  if (input.controlId === input.compensatingControlId) return "A control cannot compensate for itself.";
  if (input.alreadyRecorded) return "That control is already recorded as compensating for this one.";
  if (input.reciprocal) return "This control already compensates for that one. Two controls cannot compensate for each other.";
  if (input.compensatingRetired) return "A retired control cannot compensate for another control.";
  return null;
}

/** Why an owner reassignment cannot be applied, or null. */
export function reassignmentBlocker(input: { selected: number; found: number; duplicate: boolean; ownerActive: boolean }): string | null {
  if (input.duplicate) return "A control was selected twice. Reload the register and select the controls again.";
  if (!input.ownerActive) return "Choose an active person in this organization as the new owner.";
  if (input.found !== input.selected) return "Some selected controls were not found. Reload the register and select them again.";
  return null;
}
