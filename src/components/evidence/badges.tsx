import { fmtDate } from "@/lib/format";

const BADGE = "rounded border px-1 text-xs";

/** Review outcome of the latest version. A document whose latest version has no review says so; it is never shown as accepted. */
export function ReviewBadge({ status, version }: { status: "ACCEPTED" | "REJECTED" | null; version: number | null }) {
  if (status === "ACCEPTED") return <span className={`${BADGE} border-low/40 bg-low-bg text-low`}>Accepted (v{version})</span>;
  if (status === "REJECTED") return <span className={`${BADGE} border-critical/40 bg-critical-bg text-critical`}>Rejected (v{version})</span>;
  return <span className={`${BADGE} border-line text-muted`}>Not reviewed</span>;
}

/** Expiry derived from the valid-until date when the page is read. */
export function ExpiryBadge({ state, expiresOn }: { state: "NO_EXPIRY" | "VALID" | "EXPIRING_SOON" | "EXPIRED"; expiresOn: Date | null }) {
  if (state === "NO_EXPIRY") return null;
  if (state === "EXPIRED") return <span className={`${BADGE} border-critical/40 bg-critical-bg text-critical`}>Expired {fmtDate(expiresOn)}</span>;
  if (state === "EXPIRING_SOON") return <span className={`${BADGE} border-moderate/40 bg-moderate-bg text-moderate`}>Expires {fmtDate(expiresOn)}</span>;
  return <span className={`${BADGE} border-line text-muted`}>Valid until {fmtDate(expiresOn)}</span>;
}

export const ROLE_STATE_LABEL: Record<string, string> = {
  PRESENT: "Present",
  UNSCANNED: "Present, file not scanned",
  REFERENCE_ONLY: "Reference only, no content held",
  EXPIRED: "Expired; add a current document",
  REJECTED: "Rejected in review; add a new version",
  MISSING: "Missing",
};
