import type { VendorCriticality } from "@/generated/prisma/enums";

export type ConcentrationFlagKind =
  | "SHARED_CRITICAL_PROVIDER"
  | "GEOGRAPHIC_CONCENTRATION"
  | "SINGLE_POINT_OF_FAILURE"
  | "NO_VIABLE_ALTERNATIVE"
  | "SHARED_SUPPLY_CHAIN";

export interface DependencyRow {
  vendorNumber: string;
  vendorName: string;
  vendorCriticality: VendorCriticality | null;
  providerKey: string;
  providerLabel: string;
  geography: string | null;
  hasViableAlternative: boolean;
  kind: string;
}

export interface ConcentrationFlag {
  kind: ConcentrationFlagKind;
  message: string;
  providerKey: string;
  providerLabel: string;
  vendorNumbers: string[];
}

const isCritical = (c: VendorCriticality | null) => c === "CRITICAL" || c === "HIGH";

function groupBy<T>(rows: readonly T[], keyFn: (r: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = keyFn(r);
    const list = m.get(k) ?? [];
    list.push(r);
    m.set(k, list);
  }
  return m;
}

/** Pure concentration analysis over dependency rows (G25). */
export function analyzeConcentration(dependencies: readonly DependencyRow[]): ConcentrationFlag[] {
  const flags: ConcentrationFlag[] = [];
  const byProvider = groupBy(dependencies, (d) => d.providerKey);

  for (const [providerKey, deps] of byProvider) {
    const criticalDeps = deps.filter((d) => isCritical(d.vendorCriticality));
    if (criticalDeps.length >= 2) {
      flags.push({
        kind: "SHARED_CRITICAL_PROVIDER",
        message: `${criticalDeps.length} critical vendors depend on the same provider.`,
        providerKey,
        providerLabel: deps[0]?.providerLabel ?? providerKey,
        vendorNumbers: criticalDeps.map((d) => d.vendorNumber),
      });
    }
    const noAlt = deps.filter((d) => !d.hasViableAlternative);
    if (noAlt.length >= 2) {
      flags.push({
        kind: "NO_VIABLE_ALTERNATIVE",
        message: `${noAlt.length} vendors list no viable alternative for this provider.`,
        providerKey,
        providerLabel: deps[0]?.providerLabel ?? providerKey,
        vendorNumbers: noAlt.map((d) => d.vendorNumber),
      });
    }
    if (deps.length >= 3) {
      flags.push({
        kind: "SHARED_SUPPLY_CHAIN",
        message: `${deps.length} vendors share exposure to the same fourth-party provider.`,
        providerKey,
        providerLabel: deps[0]?.providerLabel ?? providerKey,
        vendorNumbers: deps.map((d) => d.vendorNumber),
      });
    }
  }

  const byGeo = groupBy(
    dependencies.filter((d) => d.geography && d.geography.trim().length > 0),
    (d) => d.geography!.trim().toLowerCase(),
  );
  for (const [geo, deps] of byGeo) {
    const critical = deps.filter((d) => isCritical(d.vendorCriticality));
    if (critical.length >= 3) {
      flags.push({
        kind: "GEOGRAPHIC_CONCENTRATION",
        message: `${critical.length} critical vendor dependencies are concentrated in ${geo}.`,
        providerKey: `geo:${geo}`,
        providerLabel: geo,
        vendorNumbers: critical.map((d) => d.vendorNumber),
      });
    }
  }

  for (const d of dependencies) {
    if (isCritical(d.vendorCriticality) && !d.hasViableAlternative) {
      flags.push({
        kind: "SINGLE_POINT_OF_FAILURE",
        message: `${d.vendorName} (${d.vendorNumber}) has no viable alternative for ${d.providerLabel}.`,
        providerKey: d.providerKey,
        providerLabel: d.providerLabel,
        vendorNumbers: [d.vendorNumber],
      });
    }
  }

  return flags;
}