import clsx from "clsx";
import type { ReactNode } from "react";
import { APPETITE_CLASS, APPETITE_LABEL, RATING_CLASS, label, type RatingKey } from "@/lib/format";

export function Badge({ className, children, title }: { className?: string; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={clsx("inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap", className)}>
      {children}
    </span>
  );
}

/** Rating with score. An absent rating renders as "Unassessed", never as a low rating. */
export function RatingBadge({ rating, score }: { rating: RatingKey | null | undefined; score?: number | null }) {
  if (!rating) return <Badge className={RATING_CLASS.UNKNOWN}>Unassessed</Badge>;
  return (
    <Badge className={RATING_CLASS[rating]}>
      {label(rating)}
      {score != null && <span className="ml-1 font-mono font-normal">{score}</span>}
    </Badge>
  );
}

export function AppetiteBadge({ status }: { status: string }) {
  return <Badge className={APPETITE_CLASS[status] ?? RATING_CLASS.UNKNOWN}>{APPETITE_LABEL[status] ?? label(status)}</Badge>;
}

export function StatusBadge({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="text-muted">—</span>;
  return <Badge className="border-line bg-surface-2 text-fg">{label(value)}</Badge>;
}

export function CrownJewelBadge() {
  return (
    <Badge className="border-accent/40 bg-surface-2 text-accent" title="Its compromise or disruption would cause severe harm to the business">
      Crown jewel
    </Badge>
  );
}

const EXCEPTION_STATUS_CLASS: Record<string, string> = {
  ACTIVE: RATING_CLASS.LOW,
  SUBMITTED: RATING_CLASS.MODERATE,
  UNDER_REVIEW: RATING_CLASS.MODERATE,
  INFORMATION_REQUIRED: RATING_CLASS.MODERATE,
  PENDING_APPROVAL: RATING_CLASS.MODERATE,
  RENEWAL_PENDING: RATING_CLASS.MODERATE,
  EXPIRED: RATING_CLASS.CRITICAL,
  REVOKED: RATING_CLASS.CRITICAL,
  SUSPENDED: RATING_CLASS.HIGH,
};

/** Status of an exception as of today. APPROVED means approved but not yet in effect. */
export function ExceptionStatusBadge({ status }: { status: string }) {
  return (
    <Badge className={EXCEPTION_STATUS_CLASS[status] ?? "border-line bg-surface-2 text-fg"}>
      {status === "APPROVED" ? "Approved, not yet effective" : label(status)}
    </Badge>
  );
}

/** Whether the exception authorizes the deviation today. Derived from status and dates, never stored. */
export function ValidityBadge({ valid }: { valid: boolean }) {
  return valid ? <Badge className={RATING_CLASS.LOW}>Valid</Badge> : <Badge className="border-line bg-surface-2 text-muted">Not valid</Badge>;
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-lg font-semibold leading-tight">{title}</h1>
        {description && <p className="mt-0.5 max-w-3xl text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx("panel", className)}>
      {title && (
        <div className="panel-title flex items-center justify-between gap-2">
          <span>{title}</span>
          {actions && <span className="normal-case tracking-normal">{actions}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="px-4 py-8 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-md text-muted">{children}</div>}
    </div>
  );
}

export function Alert({ tone = "info", children }: { tone?: "info" | "warning" | "error" | "success"; children: ReactNode }) {
  const tones = {
    info: "border-line bg-surface-2 text-fg",
    warning: "border-moderate/40 bg-moderate-bg text-moderate",
    error: "border-critical/40 bg-critical-bg text-critical",
    success: "border-low/40 bg-low-bg text-low",
  };
  return (
    <div role={tone === "error" ? "alert" : "status"} className={clsx("rounded border px-3 py-2", tones[tone])}>
      {children}
    </div>
  );
}

/** Definition list row used throughout record pages. */
export function Field({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[11rem_1fr] gap-2 border-b border-line px-3 py-1.5 last:border-b-0">
      <dt className="text-muted">{name}</dt>
      <dd className="min-w-0 break-words">{children ?? <span className="text-muted">—</span>}</dd>
    </div>
  );
}

export function Prose({ children }: { children: string | null | undefined }) {
  if (!children) return <span className="text-muted">Not recorded</span>;
  return <span className="whitespace-pre-wrap">{children}</span>;
}

const EFFECTIVENESS_BADGE: Record<string, string> = {
  EFFECTIVE: RATING_CLASS.LOW,
  PARTIALLY_EFFECTIVE: RATING_CLASS.MODERATE,
  INEFFECTIVE: RATING_CLASS.CRITICAL,
};

/** A tested effectiveness result. A missing result renders as "Not tested", never as effective. */
export function EffectivenessBadge({ value }: { value: string | null | undefined }) {
  if (!value || value === "NOT_TESTED") return <Badge className={RATING_CLASS.UNKNOWN}>Not tested</Badge>;
  return <Badge className={EFFECTIVENESS_BADGE[value] ?? "border-line bg-surface-2 text-fg"}>{label(value)}</Badge>;
}
