import type { VendorContractClauseRequirement, VendorContractClauseStatus } from "@/generated/prisma/enums";
import { VENDOR_CONTRACT_REQUIREMENTS } from "./requirements";

export type ContractExpiry = "VALID" | "EXPIRING_SOON" | "EXPIRED" | "NOT_RECORDED";

const MS_DAY = 86_400_000;

/** Nearest relevant calendar day for reminders: the earlier of end and renewal when both exist. */
export function contractReminderDate(contractEndDate: Date | null, renewalDate: Date | null): Date | null {
  if (!contractEndDate && !renewalDate) return null;
  if (contractEndDate && renewalDate) return contractEndDate <= renewalDate ? contractEndDate : renewalDate;
  return contractEndDate ?? renewalDate;
}

/** Expiry derived when read (UTC calendar days). Valid through the recorded day. */
export function contractExpiryState(contractEndDate: Date | null, renewalDate: Date | null, today: Date, windowDays = 30): ContractExpiry {
  const due = contractReminderDate(contractEndDate, renewalDate);
  if (!due) return "NOT_RECORDED";
  const t = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const d = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
  if (d < t) return "EXPIRED";
  if (d - t <= windowDays * MS_DAY) return "EXPIRING_SOON";
  return "VALID";
}

export interface ClauseReviewRow {
  requirement: VendorContractClauseRequirement;
  status: VendorContractClauseStatus | null;
}

/** Every requirement has been reviewed by someone (status recorded). */
export function securityChecklistComplete(clauses: readonly ClauseReviewRow[]): boolean {
  if (clauses.length !== VENDOR_CONTRACT_REQUIREMENTS.length) return false;
  return clauses.every((c) => c.status != null);
}

/** Ready to leave CONTRACT_REVIEW: checklist complete and legal sign-off recorded. */
export function contractReviewGateMet(
  clauses: readonly ClauseReviewRow[],
  legalSignOffAt: Date | null,
): { ok: true } | { ok: false; reason: string } {
  if (!securityChecklistComplete(clauses)) {
    return { ok: false, reason: "Complete every contract security checklist item before advancing." };
  }
  if (!legalSignOffAt) {
    return { ok: false, reason: "Record legal sign-off on the contract before advancing. The checklist is not legal approval." };
  }
  return { ok: true };
}

/** Only legal reviewers may record legal sign-off (service layer; role checked separately). */
export function legalClauseStatuses(): readonly VendorContractClauseStatus[] {
  return ["PRESENT", "ABSENT", "INSUFFICIENT", "NOT_APPLICABLE", "PENDING_LEGAL"] as const;
}