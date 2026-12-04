import type { DependencyRow } from "@/server/domains/vendor/monitoring/concentration";

/** Accessible SVG dependency sketch with a table fallback nearby (G25). */
export function VendorDependencyGraph({ rows }: { rows: readonly DependencyRow[] }) {
  const nodes = new Map<string, { label: string; x: number; y: number; kind: "vendor" | "provider" }>();
  let y = 40;
  for (const r of rows) {
    if (!nodes.has(r.vendorNumber)) {
      nodes.set(r.vendorNumber, { label: r.vendorName, x: 40, y, kind: "vendor" });
      y += 50;
    }
    const pk = r.providerKey;
    if (!nodes.has(pk)) {
      nodes.set(pk, { label: r.providerLabel, x: 280, y: 40 + nodes.size * 12, kind: "provider" });
    }
  }
  const nodeList = [...nodes.entries()];
  const height = Math.max(120, y + 20);
  return (
    <figure>
      <svg viewBox={`0 0 420 ${height}`} role="img" aria-label="Vendor to fourth-party dependency graph" className="w-full max-w-xl border border-border rounded-md bg-surface">
        {rows.map((r, i) => {
          const from = nodes.get(r.vendorNumber);
          const to = nodes.get(r.providerKey);
          if (!from || !to) return null;
          return <line key={i} x1={from.x + 80} y1={from.y} x2={to.x} y2={to.y} stroke="currentColor" strokeOpacity={0.35} />;
        })}
        {nodeList.map(([key, n]) => (
          <g key={key}>
            <rect x={n.x - 8} y={n.y - 14} width={160} height={28} rx={4} fill={n.kind === "vendor" ? "var(--color-surface-elevated, #f4f4f5)" : "var(--color-accent-muted, #e0e7ff)"} />
            <text x={n.x} y={n.y + 4} fontSize={11} fill="currentColor">
              {n.label.length > 22 ? `${n.label.slice(0, 21)}…` : n.label}
            </text>
          </g>
        ))}
      </svg>
      <figcaption className="text-sm text-muted mt-2">Lines show stated dependencies. Use the table for the full list.</figcaption>
    </figure>
  );
}