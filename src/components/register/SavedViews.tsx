"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { createSavedViewAction, deleteSavedViewAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

export interface SavedViewItem {
  id: string;
  name: string;
  /** Where the view leads. Null when the stored filters no longer pass the register's validation. */
  href: string | null;
  active: boolean;
}

/**
 * The caller's own saved views of one register and a form to save the filters, sort order and
 * columns now in the address. Everything is checked again on the server: the register, the name,
 * the filters, the columns, the limit and ownership.
 */
export function SavedViews({
  module,
  views,
  currentQuery,
  currentColumns,
  canSave,
}: {
  module: string;
  views: SavedViewItem[];
  currentQuery: Record<string, string>;
  currentColumns: string[];
  canSave: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<{ message: string; issues: string[] } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const onSave = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const name = String(new FormData(form).get("viewName") ?? "");
    startTransition(async () => {
      setProblem(null);
      setDone(null);
      const result = await createSavedViewAction({ module, name, query: currentQuery, columns: currentColumns });
      if (!result.ok) {
        setProblem({ message: result.message, issues: result.issues.map((i) => i.message) });
        return;
      }
      form.reset();
      setDone(`Saved "${result.data.name}".`);
      router.refresh();
    });
  };

  const onDelete = (id: string, name: string) => {
    startTransition(async () => {
      setProblem(null);
      setDone(null);
      const result = await deleteSavedViewAction(id);
      setConfirming(null);
      if (!result.ok) {
        setProblem({ message: result.message, issues: [] });
        return;
      }
      setDone(`Deleted "${name}".`);
      router.refresh();
    });
  };

  return (
    <section className="panel mb-3" aria-label="Saved views">
      <div className="panel-title">Your saved views</div>
      <div className="space-y-2 px-3 py-3">
        {problem && (
          <Alert tone="error">
            <p>{problem.message}</p>
            {problem.issues.length > 0 && (
              <ul className="mt-1 list-disc pl-5">
                {problem.issues.map((m, i) => (
                  <li key={`${m}-${i}`}>{m}</li>
                ))}
              </ul>
            )}
          </Alert>
        )}
        {done && <Alert tone="success">{done}</Alert>}

        {views.length === 0 ? (
          <p className="text-muted" data-testid="no-saved-views">
            You have no saved views. Set the filters below, then save them under a name. Only you can see your views.
          </p>
        ) : (
          <ul className="flex flex-wrap gap-2" data-testid="saved-views">
            {views.map((view) => (
              <li key={view.id} data-saved-view={view.name} className="flex items-center gap-1">
                {view.href ? (
                  <Link href={view.href} aria-current={view.active ? "page" : undefined} className={`btn h-7 ${view.active ? "border-accent text-accent" : ""}`}>
                    {view.name}
                  </Link>
                ) : (
                  <span className="btn h-7 opacity-60" title="Its filters are no longer valid. Delete it and save it again.">
                    {view.name} (not usable)
                  </span>
                )}
                {confirming === view.id ? (
                  <>
                    <button type="button" className="btn h-7 border-critical text-critical" disabled={pending} onClick={() => onDelete(view.id, view.name)}>
                      Confirm delete
                    </button>
                    <button type="button" className="btn h-7" disabled={pending} onClick={() => setConfirming(null)}>
                      Keep
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn h-7" aria-label={`Delete saved view ${view.name}`} disabled={pending} onClick={() => setConfirming(view.id)}>
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {canSave && (
          <form onSubmit={onSave} className="flex flex-wrap items-end gap-2" aria-label="Save the current filters as a view">
            <div>
              <label htmlFor="saved-view-name" className="label">
                Save the current filters and sort order as
              </label>
              <input id="saved-view-name" name="viewName" className="input w-72" required minLength={2} maxLength={80} placeholder="For example: Outside appetite, no treatment" />
            </div>
            <button type="submit" className="btn" disabled={pending}>
              {pending ? "Saving…" : "Save view"}
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
