import type { VendorOffboardingItemStatus } from "@/generated/prisma/enums";

export function offboardingItemBlocker(
  action: "COMPLETE" | "VALIDATE",
  facts: { status: VendorOffboardingItemStatus; isAssignee: boolean; isCompleter: boolean; canManage: boolean; canValidate: boolean },
): string | null {
  switch (action) {
    case "COMPLETE":
      if (facts.status !== "NOT_STARTED") return "This step was already reported complete.";
      if (!facts.isAssignee && !facts.canManage) return "Only the assigned owner or a vendor manager can report completion.";
      return null;
    case "VALIDATE":
      if (facts.status !== "COMPLETED_SELF_REPORTED") return "Only a reported completion can be validated.";
      if (!facts.canValidate) return "Validating offboarding steps requires vendor management authority.";
      if (facts.isCompleter) return "Segregation of duties: you reported this step complete.";
      if (facts.isAssignee) return "Segregation of duties: the assigned owner cannot validate their own work.";
      return null;
  }
}

export function offboardingFullyValidated(items: readonly { status: VendorOffboardingItemStatus }[]): boolean {
  return items.length > 0 && items.every((i) => i.status === "VALIDATED");
}