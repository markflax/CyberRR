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
