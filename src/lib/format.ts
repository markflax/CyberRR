/** Presentation helpers shared by server and client components. No server-only imports. */

const LOWER = new Set(["in", "and", "of", "for"]);
const ACRONYMS = new Set(["ciso", "sox", "mfa", "ai"]);

/** ENUM_VALUE to "Enum value" style label, e.g. TREATMENT_IN_PROGRESS to "Treatment in Progress". */
export function label(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .toLowerCase()
    .split("_")
    .map((w, i) => (ACRONYMS.has(w) ? w.toUpperCase() : i > 0 && LOWER.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

export function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toISOString().slice(0, 10);
}

/** File size for display, for example "2.4 MB". */
export function fmtBytes(bytes: number | null | undefined): string {
  if (bytes == null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A recovery objective in minutes, for example "4 h" or "1 d 2 h". Null is "Not recorded", never zero. */
export function fmtMinutes(minutes: number | null | undefined): string {
  if (minutes == null) return "Not recorded";
  if (minutes === 0) return "0 min";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  return [days && `${days} d`, hours && `${hours} h`, mins && `${mins} min`].filter(Boolean).join(" ");
}

export function fmtDateTime(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export type RatingKey = "LOW" | "MODERATE" | "HIGH" | "CRITICAL";

export const RATING_CLASS: Record<RatingKey | "UNKNOWN", string> = {
  LOW: "bg-low-bg text-low border-low/40",
  MODERATE: "bg-moderate-bg text-moderate border-moderate/40",
  HIGH: "bg-high-bg text-high border-high/40",
  CRITICAL: "bg-critical-bg text-critical border-critical/40",
  UNKNOWN: "bg-unknown-bg text-unknown border-unknown/40",
};

export const APPETITE_LABEL: Record<string, string> = {
  NOT_EVALUATED: "Not evaluated",
  WITHIN_APPETITE: "Within appetite",
  OUTSIDE_APPETITE: "Outside appetite",
  OUTSIDE_TOLERANCE: "Outside tolerance",
};

export const APPETITE_CLASS: Record<string, string> = {
  NOT_EVALUATED: RATING_CLASS.UNKNOWN,
  WITHIN_APPETITE: RATING_CLASS.LOW,
  OUTSIDE_APPETITE: RATING_CLASS.HIGH,
  OUTSIDE_TOLERANCE: RATING_CLASS.CRITICAL,
};

/** Builds a query string from a record, skipping empty values. */
export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "" || v === false) continue;
    sp.set(k, v === true ? "1" : String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}
