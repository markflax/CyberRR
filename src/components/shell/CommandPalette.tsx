"use client";

import clsx from "clsx";
import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { label as words } from "@/lib/format";
import type { GlobalSearchResult } from "@/server/platform/search/service";

export interface PaletteLink {
  label: string;
  href: string;
}

interface Option {
  key: string;
  href: string;
  primary: string;
  secondary?: string;
  detail?: string;
}

interface Group {
  heading: string;
  options: Option[];
}

const MIN_LENGTH = 2;
const DEBOUNCE_MS = 200;
const MAX_PAGES = 6;

type RecordState = { status: "idle" } | { status: "loading" } | { status: "done"; groups: Group[] } | { status: "error"; message: string };

/**
 * The command palette: opens with Ctrl+K or Cmd+K, or from the header. It lists the pages the
 * person's menu offers and, from two characters, the records global search finds. Results come
 * from the server, which applies each record type's own visibility; this component only shows them.
 * Keyboard: arrows move, Enter opens, Escape closes. The query is sent in a POST body, never in a URL.
 */
export function CommandPalette({ pages }: { pages: PaletteLink[] }) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [records, setRecords] = useState<RecordState>({ status: "idle" });
  const [active, setActive] = useState(0);
  const listId = useId();

  const show = useCallback(() => {
    setOpen(true);
    dialogRef.current?.showModal();
    inputRef.current?.focus();
  }, []);

  const close = useCallback(() => {
    dialogRef.current?.close();
  }, []);

  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (dialogRef.current?.open) close();
        else show();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [show, close]);

  const trimmed = query.trim();
  useEffect(() => {
    if (!open || trimmed.length < MIN_LENGTH) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setRecords({ status: "loading" });
      try {
        const res = await fetch("/api/v1/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ q: trimmed }),
          signal: controller.signal,
        });
        const body: unknown = await res.json();
        if (!res.ok) {
          const message = (body as { error?: { message?: string } }).error?.message;
          setRecords({ status: "error", message: message ?? "Search is not available right now. Try again." });
          return;
        }
        const { groups } = (body as { data: GlobalSearchResult }).data;
        setRecords({
          status: "done",
          groups: groups.map((g) => ({
            heading: g.heading,
            options: g.rows.map((r) => ({ key: `${r.type}:${r.id}`, href: r.href, primary: r.label, secondary: r.title, detail: words(r.classification) })),
          })),
        });
        setActive(0);
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setRecords({ status: "error", message: "Search is not available right now. Try again." });
      }
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, trimmed]);

  const pageGroup = useMemo<Group | null>(() => {
    const needle = trimmed.toLowerCase();
    const matches = (needle === "" ? pages : pages.filter((p) => p.label.toLowerCase().includes(needle))).slice(0, MAX_PAGES);
    return matches.length > 0 ? { heading: "Pages", options: matches.map((p) => ({ key: `page:${p.href}`, href: p.href, primary: p.label })) } : null;
  }, [pages, trimmed]);

  const searching = trimmed.length >= MIN_LENGTH;
  const recordGroups = searching && records.status === "done" ? records.groups : [];
  const groups = [...(pageGroup ? [pageGroup] : []), ...recordGroups];
  const options = groups.flatMap((g) => g.options);
  const current = Math.min(active, Math.max(options.length - 1, 0));
  const optionId = (i: number) => `${listId}-option-${i}`;

  function go(option: Option | undefined) {
    if (!option) return;
    close();
    router.push(option.href);
  }

  function onInputKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive(options.length === 0 ? 0 : (current + 1) % options.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(options.length === 0 ? 0 : (current - 1 + options.length) % options.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(options[current]);
    }
  }

  let status = "Type a page name, or at least two characters to search records.";
  if (searching && records.status === "loading") status = "Searching…";
  else if (searching && records.status === "error") status = records.message;
  else if (searching && records.status === "done") {
    const found = records.groups.reduce((n, g) => n + g.options.length, 0);
    status = found === 0 ? "No records you can see match this search." : `${found} record${found === 1 ? "" : "s"} shown.`;
  }

  const offsets = groups.map((_, gi) => groups.slice(0, gi).reduce((n, g) => n + g.options.length, 0));
  return (
    <>
      <button type="button" className="btn h-7 w-full max-w-sm justify-start text-muted" onClick={show} aria-keyshortcuts="Control+K Meta+K" data-testid="open-search">
        <Search size={14} aria-hidden />
        <span className="flex-1 text-left">Search records and pages…</span>
        <kbd className="rounded border border-line px-1 text-[10px]">Ctrl K</kbd>
      </button>
      <dialog
        ref={dialogRef}
        aria-label="Search"
        className="mx-auto mt-[12vh] w-full max-w-xl rounded border border-line bg-surface p-0 text-fg shadow-lg backdrop:bg-black/40"
        onClose={() => {
          setOpen(false);
          setQuery("");
          setRecords({ status: "idle" });
          setActive(0);
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current) close();
        }}
      >
        <div className="border-b border-line p-2">
          <label htmlFor={`${listId}-input`} className="sr-only">
            Search records and pages
          </label>
          <input
            id={`${listId}-input`}
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={options.length > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={options.length > 0 ? optionId(current) : undefined}
            autoComplete="off"
            spellCheck={false}
            maxLength={200}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onInputKey}
            placeholder="Search by identifier, title or description…"
            className="input h-9 w-full"
          />
        </div>
        <p role="status" aria-live="polite" className="px-3 py-1.5 text-xs text-muted" data-testid="search-status">
          {status}
        </p>
        <div id={listId} role="listbox" aria-label="Results" className="max-h-[60vh] overflow-y-auto pb-2">
          {groups.map((g, gi) => (
            <div key={g.heading} role="group" aria-label={g.heading}>
              <p className="px-3 pt-2 text-[11px] font-semibold uppercase text-muted" aria-hidden>
                {g.heading}
              </p>
              {g.options.map((o, oi) => {
                const i = (offsets[gi] ?? 0) + oi;
                return (
                  <div
                    key={o.key}
                    id={optionId(i)}
                    role="option"
                    aria-selected={i === current}
                    className={clsx("flex cursor-pointer items-baseline gap-2 px-3 py-1.5", i === current ? "bg-surface-2" : "hover:bg-surface-2")}
                    onMouseMove={() => setActive(i)}
                    onClick={() => go(o)}
                  >
                    <span className={clsx(o.secondary ? "font-mono text-xs" : "font-medium")}>{o.primary}</span>
                    {o.secondary && <span className="min-w-0 flex-1 truncate">{o.secondary}</span>}
                    {o.detail && <span className="text-[11px] text-muted">{o.detail}</span>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </dialog>
    </>
  );
}
