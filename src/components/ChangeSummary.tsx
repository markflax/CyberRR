/** Collapsible field-by-field view of an audit event's previous and new values. */
export function ChangeSummary({ previous, next }: { previous: unknown; next: unknown }) {
  const after = (next ?? {}) as Record<string, unknown>;
  const before = (previous ?? {}) as Record<string, unknown>;
  const keys = Object.keys(after);
  if (keys.length === 0) return <span className="text-muted">—</span>;
  const show = (v: unknown) => (v === null || v === undefined ? "empty" : typeof v === "object" ? JSON.stringify(v) : String(v));
  return (
    <details>
      <summary className="cursor-pointer">{keys.length} field{keys.length === 1 ? "" : "s"}: {keys.slice(0, 3).join(", ")}{keys.length > 3 ? "…" : ""}</summary>
      <ul className="mt-1 space-y-0.5 text-xs">
        {keys.map((k) => (
          <li key={k} className="break-all">
            <span className="font-mono">{k}</span>: {k in before && <><span className="text-muted line-through">{show(before[k])}</span> → </>}
            {show(after[k])}
          </li>
        ))}
      </ul>
    </details>
  );
}
