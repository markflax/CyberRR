import { Classification, EvidenceCollectionMethod, EvidenceType } from "@/generated/prisma/enums";
import { label } from "@/lib/format";
import type { CatalogOptions } from "@/components/EvidenceForms";
import { classificationAtLeast } from "@/server/domains/evidence/rules";

/** The catalog option lists for evidence forms, from the enums and the organization's active people. */
export function catalogOptions(people: { id: string; name: string }[]): CatalogOptions {
  return {
    types: Object.values(EvidenceType).map((value) => ({ value, label: label(value) })),
    methods: Object.values(EvidenceCollectionMethod).map((value) => ({ value, label: label(value) })),
    people: people.map((p) => ({ value: p.id, label: p.name })),
  };
}

/** Classifications a document on a record may have: the record's own or higher. */
export function classificationsFrom(floor: Classification) {
  return Object.values(Classification)
    .filter((c) => classificationAtLeast(c, floor))
    .map((value) => ({ value, label: label(value) }));
}

export const roleOptions = (roles: readonly string[]) => roles.map((value) => ({ value, label: label(value) }));
