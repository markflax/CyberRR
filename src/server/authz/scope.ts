/**
 * Organizational scope: business unit, legal entity and region access (platform phase G1).
 *
 * A user with no scope assignment is organization-wide. A user with one or more assignments
 * sees, through any role, only records inside those assignments. Records the user is a named
 * party on stay visible (see authorize.ts), so that being made an owner is never a way to lose
 * a record. Pure functions only: the database lookups are in domains/user/scope.ts.
 */

/** What a user is limited to. Assigned legal entities and regions are expanded to the business units under them. */
export interface UserScope {
  businessUnitIds: readonly string[];
  legalEntityIds: readonly string[];
  regionIds: readonly string[];
}

/** The organizational columns of a risk or exception. All three are optional on the record. */
export interface ScopeDimensions {
  businessUnitId: string | null;
  legalEntityId: string | null;
  regionId: string | null;
}

export const SCOPE_SELECT = { businessUnitId: true, legalEntityId: true, regionId: true } as const;

export interface AssignedScope {
  businessUnitIds: readonly string[];
  legalEntityIds: readonly string[];
  regionIds: readonly string[];
}

export interface BusinessUnitRow {
  id: string;
  legalEntityId: string | null;
  regionId: string | null;
}

/**
 * Builds the scope from what an administrator assigned, or null when nothing is assigned.
 * An assigned legal entity or region also covers every business unit that belongs to it, so a
 * record that names only its business unit is still reached.
 */
export function expandScope(assigned: AssignedScope, businessUnits: readonly BusinessUnitRow[]): UserScope | null {
  const { businessUnitIds, legalEntityIds, regionIds } = assigned;
  if (businessUnitIds.length === 0 && legalEntityIds.length === 0 && regionIds.length === 0) return null;
  const units = new Set(businessUnitIds);
  for (const bu of businessUnits) {
    if ((bu.legalEntityId && legalEntityIds.includes(bu.legalEntityId)) || (bu.regionId && regionIds.includes(bu.regionId))) units.add(bu.id);
  }
  return { businessUnitIds: [...units].sort(), legalEntityIds: [...legalEntityIds].sort(), regionIds: [...regionIds].sort() };
}

/** True when the record lies inside the scope. A null scope is organization-wide. A record that names no unit, entity or region is outside any scope. */
export function recordInScope(scope: UserScope | null, record: ScopeDimensions): boolean {
  if (scope === null) return true;
  return (
    (record.businessUnitId !== null && scope.businessUnitIds.includes(record.businessUnitId)) ||
    (record.legalEntityId !== null && scope.legalEntityIds.includes(record.legalEntityId)) ||
    (record.regionId !== null && scope.regionIds.includes(record.regionId))
  );
}

/** The database filter equivalent of recordInScope, for lists, counts, aggregates and exports. */
export function scopeWhere(scope: UserScope): { OR: Array<{ businessUnitId: { in: string[] } } | { legalEntityId: { in: string[] } } | { regionId: { in: string[] } }> } {
  const any: Array<{ businessUnitId: { in: string[] } } | { legalEntityId: { in: string[] } } | { regionId: { in: string[] } }> = [];
  if (scope.businessUnitIds.length > 0) any.push({ businessUnitId: { in: [...scope.businessUnitIds] } });
  if (scope.legalEntityIds.length > 0) any.push({ legalEntityId: { in: [...scope.legalEntityIds] } });
  if (scope.regionIds.length > 0) any.push({ regionId: { in: [...scope.regionIds] } });
  return { OR: any };
}

/** Filter on `BusinessUnit` rows (primary key `id`) for joins such as vendor business units. */
export function businessUnitScopeWhere(scope: UserScope): {
  OR: Array<{ id: { in: string[] } } | { legalEntityId: { in: string[] } } | { regionId: { in: string[] } }>;
} {
  const any: Array<{ id: { in: string[] } } | { legalEntityId: { in: string[] } } | { regionId: { in: string[] } }> = [];
  if (scope.businessUnitIds.length > 0) any.push({ id: { in: [...scope.businessUnitIds] } });
  if (scope.legalEntityIds.length > 0) any.push({ legalEntityId: { in: [...scope.legalEntityIds] } });
  if (scope.regionIds.length > 0) any.push({ regionId: { in: [...scope.regionIds] } });
  return { OR: any };
}

/**
 * Why a write is refused because it places a record outside the caller's scope, or null.
 * Without this a limited user could create a record they could not then see.
 */
export function scopeWriteBlocker(scope: UserScope | null, record: ScopeDimensions): string | null {
  if (recordInScope(scope, record)) return null;
  return "Your access is limited to certain business units, legal entities or regions. Choose a business unit, legal entity or region inside your access.";
}
