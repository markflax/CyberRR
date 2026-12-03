"use client";

import Link from "next/link";
import { useState, useTransition, type ChangeEvent } from "react";
import { checkAssetImportAction, importAssetsAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";
import { label } from "@/lib/format";
import type { AssetImportReport } from "@/server/domains/inventory/import";

const MAX_BYTES = 512 * 1024;

/**
 * Choose a CSV of assets, see every problem it has, then import only if it is clean. The server
 * repeats every check on import and refuses a file that differs from the one checked.
 */
export function AssetImportForm({ template }: { template: string }) {
  const [pending, startTransition] = useTransition();
  const [file, setFile] = useState<{ name: string; content: string } | null>(null);
  const [report, setReport] = useState<AssetImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string[] | null>(null);
  const [inputKey, setInputKey] = useState(0);

  const reset = () => {
    setFile(null);
    setReport(null);
    setError(null);
    setDone(null);
    setInputKey((k) => k + 1);
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    setReport(null);
    setError(null);
    setDone(null);
    if (!chosen) {
      setFile(null);
      return;
    }
    if (chosen.size > MAX_BYTES) {
      setFile(null);
      setError(`The file is larger than ${MAX_BYTES / 1024} KB. Split it into smaller files.`);
      return;
    }
    const content = await chosen.text();
    setFile({ name: chosen.name, content });
    startTransition(async () => {
      const result = await checkAssetImportAction(content, chosen.name);
      if (!result.ok) setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
      else setReport(result.data);
    });
  };

  const runImport = () => {
    if (!file || !report) return;
    startTransition(async () => {
      setError(null);
      const result = await importAssetsAction(file.content, file.name, report.sha256);
      if (!result.ok) {
        setError([result.message, ...result.issues.map((i) => `${i.path}: ${i.message}`)].join(" "));
        return;
      }
      setDone(result.data.assetNumbers);
      setReport(null);
      setFile(null);
    });
  };

  if (done) {
    return (
      <div className="space-y-4">
        <Alert tone="success">
          {done.length} {done.length === 1 ? "asset was" : "assets were"} imported. Each is marked as a CSV import that has not been verified.
        </Alert>
        <ul className="panel divide-y divide-line">
          {done.map((n) => (
            <li key={n} className="px-3 py-2">
              <Link className="font-mono text-accent hover:underline" href={`/inventory/assets/${n}`}>
                {n}
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <Link className="btn btn-primary" href="/inventory/assets">
            Open the inventory
          </Link>
          <button type="button" className="btn" onClick={reset}>
            Import another file
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="sr-only" htmlFor="asset-import-file">
          CSV file of assets
        </label>
        <input key={inputKey} id="asset-import-file" type="file" accept=".csv,text/csv" className="input max-w-md" onChange={onFile} disabled={pending} />
        <a className="btn" download="asset-import-template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`}>
          Download template
        </a>
        {pending && (
          <span className="text-sm text-muted" role="status">
            Checking…
          </span>
        )}
      </div>

      {error && <Alert tone="error">{error}</Alert>}

      {report && (
        <div className="space-y-4">
          <p className="text-sm">
            <strong>{report.dataRowCount}</strong> {report.dataRowCount === 1 ? "asset" : "assets"} in <span className="font-mono">{report.fileName}</span>: <strong>{report.readyCount}</strong> ready,{" "}
            <strong>{report.errorCount}</strong> {report.errorCount === 1 ? "problem" : "problems"}. Nothing is imported until every row is ready.
          </p>

          {report.previousImport && <Alert tone="warning">This exact file was already imported on {report.previousImport.importedOn}. It cannot be imported again.</Alert>}

          {report.errorCount > 0 && (
            <section aria-labelledby="import-problems" className="panel overflow-x-auto">
              <h2 id="import-problems" className="px-3 py-2 text-sm font-semibold">
                Problems to fix
              </h2>
              <table className="w-full text-sm">
                <thead className="text-left text-muted">
                  <tr>
                    <th className="px-3 py-1.5 font-medium">Line</th>
                    <th className="px-3 py-1.5 font-medium">Column</th>
                    <th className="px-3 py-1.5 font-medium">Problem</th>
                  </tr>
                </thead>
                <tbody>
                  {report.errors.map((e, i) => (
                    <tr key={`${e.line}-${e.column}-${i}`} className="border-t border-line">
                      <td className="px-3 py-1.5 tabular-nums">{e.line}</td>
                      <td className="px-3 py-1.5 font-mono">{e.column}</td>
                      <td className="px-3 py-1.5">{e.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {report.errorsTruncated && <p className="px-3 py-2 text-muted">Showing the first {report.errors.length} of {report.errorCount} problems.</p>}
            </section>
          )}

          {report.preview.length > 0 && (
            <section aria-labelledby="import-preview" className="panel overflow-x-auto">
              <h2 id="import-preview" className="px-3 py-2 text-sm font-semibold">
                Ready to import
                {report.preview.length < report.readyCount && <span className="font-normal text-muted"> (first {report.preview.length})</span>}
              </h2>
              <table className="w-full text-sm">
                <thead className="text-left text-muted">
                  <tr>
                    <th className="px-3 py-1.5 font-medium">Line</th>
                    <th className="px-3 py-1.5 font-medium">Name</th>
                    <th className="px-3 py-1.5 font-medium">Kind</th>
                    <th className="px-3 py-1.5 font-medium">Crown jewel</th>
                    <th className="px-3 py-1.5 font-medium">Confidentiality</th>
                    <th className="px-3 py-1.5 font-medium">Source record</th>
                  </tr>
                </thead>
                <tbody>
                  {report.preview.map((p) => (
                    <tr key={p.line} className="border-t border-line align-top">
                      <td className="px-3 py-1.5 tabular-nums">{p.line}</td>
                      <td className="px-3 py-1.5">{p.name}</td>
                      <td className="px-3 py-1.5">{label(p.kind)}</td>
                      <td className="px-3 py-1.5">{p.crownJewel ? "Yes" : "No"}</td>
                      <td className="px-3 py-1.5">{label(p.classification)}</td>
                      <td className="px-3 py-1.5 font-mono">{p.sourceRecordId ?? <span className="text-muted">None</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <div className="flex items-center gap-3">
            <button type="button" className="btn btn-primary" onClick={runImport} disabled={pending || report.errorCount > 0 || report.readyCount === 0 || report.previousImport !== null}>
              {pending ? "Importing…" : `Import ${report.readyCount} ${report.readyCount === 1 ? "asset" : "assets"}`}
            </button>
            <button type="button" className="btn" onClick={reset} disabled={pending}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
