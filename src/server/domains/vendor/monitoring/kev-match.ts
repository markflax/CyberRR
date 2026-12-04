/** Case-insensitive substring match used for KEV vendor/project mapping (G25). */
export function matchesProductPattern(value: string | null | undefined, pattern: string): boolean {
  if (!value || !pattern.trim()) return false;
  return value.toLowerCase().includes(pattern.trim().toLowerCase());
}

export interface ProductMappingRow {
  vendorId: string;
  vendorProjectPattern: string;
  productPattern: string | null;
}

export interface KevRow {
  id: string;
  cveId: string;
  vendorProject: string | null;
  product: string | null;
}

export function matchKevToVendors(mappings: readonly ProductMappingRow[], indicators: readonly KevRow[]): { vendorId: string; indicator: KevRow }[] {
  const out: { vendorId: string; indicator: KevRow }[] = [];
  for (const indicator of indicators) {
    for (const mapping of mappings) {
      if (!matchesProductPattern(indicator.vendorProject, mapping.vendorProjectPattern)) continue;
      if (mapping.productPattern && !matchesProductPattern(indicator.product, mapping.productPattern)) continue;
      out.push({ vendorId: mapping.vendorId, indicator });
    }
  }
  return out;
}