import type { ReactNode } from "react";
import { EmptyState, Panel } from "@/components/ui";

/**
 * A record's related records of one kind. The list holds only records the caller may see; the
 * others are counted and named as restricted, never listed, so a relationship does not disclose a
 * record (ADR-023).
 */
export function RelatedRecordsPanel({
  title,
  actions,
  note,
  count,
  hidden,
  noun,
  empty,
  hiddenTestId,
  children,
  footer,
}: {
  title: string;
  actions?: ReactNode;
  note?: ReactNode;
  /** Number of related records shown. */
  count: number;
  /** Number of related records that exist but that the caller may not see. */
  hidden: number;
  /** Singular noun for the related records, lower case: "risk", "exception". */
  noun: string;
  empty: string;
  hiddenTestId?: string;
  /** The table of visible related records. */
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Panel title={title} actions={actions}>
      {note && <p className="border-b border-line px-3 py-1.5 text-muted">{note}</p>}
      {count === 0 ? <EmptyState title={empty} /> : children}
      {hidden > 0 && (
        <p className="border-t border-line px-3 py-1.5 text-muted" data-testid={hiddenTestId}>
          {hidden} further linked {hidden === 1 ? `${noun} is` : `${noun}s are`} restricted and not shown to you.
        </p>
      )}
      {footer && <div className="border-t border-line">{footer}</div>}
    </Panel>
  );
}
