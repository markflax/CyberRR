"use client";

import clsx from "clsx";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { HeatStage } from "@/server/domains/dashboard/metrics";
import { qs } from "@/lib/format";

const STAGES: { key: HeatStage; label: string }[] = [
  { key: "inherent", label: "Inherent" },
  { key: "residual", label: "Residual" },
  { key: "target", label: "Target" },
];

export function HeatMapStageToggle({ stage }: { stage: HeatStage }) {
  const searchParams = useSearchParams();
  const base = Object.fromEntries(searchParams.entries());

  return (
    <div className="flex gap-1" role="group" aria-label="Heat map risk stage">
      {STAGES.map((s) => {
        const active = s.key === stage;
        const href = `/dashboard${qs({ ...base, stage: s.key === "residual" ? undefined : s.key })}`;
        return (
          <Link
            key={s.key}
            href={href}
            aria-current={active ? "true" : undefined}
            className={clsx("btn h-7 px-2 text-xs", active && "btn-primary")}
          >
            {s.label}
          </Link>
        );
      })}
    </div>
  );
}