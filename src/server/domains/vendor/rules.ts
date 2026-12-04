import type { VendorLifecycleStatus } from "@/generated/prisma/enums";

export function editBlocker(status: VendorLifecycleStatus, retiredAt: Date | null): string | null {
  if (retiredAt) return "Reactivate this vendor before making changes.";
  if (status === "ARCHIVED") return "Archived vendors cannot be changed.";
  return null;
}

export function linkTargetBlocker(kind: string, lifecycleStatus: VendorLifecycleStatus, retiredAt: Date | null): string | null {
  if (retiredAt || lifecycleStatus === "ARCHIVED") return `This ${kind} is not active and cannot be linked.`;
  return null;
}

export function vendorEvidenceFrozen(retiredAt: Date | null, lifecycleStatus: VendorLifecycleStatus): boolean {
  return !!retiredAt || lifecycleStatus === "ARCHIVED";
}