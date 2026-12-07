"use client";

import { useState } from "react";

interface Props {
  templateId: string;
}

export function ReportExportButton({ templateId }: Props) {
  const [busy, setBusy] = useState(false);

  async function download(format: "csv" | "xlsx") {
    setBusy(true);
    try {
      const res = await fetch("/api/v1/reporting/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId, format }),
      });
      if (!res.ok) throw new Error("Export failed.");
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] ?? `report.${format}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex gap-1">
      <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void download("csv")}>
        CSV
      </button>
      <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void download("xlsx")}>
        Excel
      </button>
    </span>
  );
}