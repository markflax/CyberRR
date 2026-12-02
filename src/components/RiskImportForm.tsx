"use client";

import Link from "next/link";
import { useState, useTransition, type ChangeEvent } from "react";
import { checkRiskImportAction, importRisksAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";
import type { ImportReport } from "@/server/domains/risk/import";

const MAX_BYTES = 512 * 1024;

interface Props {
  template: string;
}

interface LoadedFile {
  name: string;
  content: string;
}

/**
 * Choose a CSV, see every problem it has, then import only if it is clean. The server repeats
 * every check on import and refuses a file that differs from the one checked.
 */
export function RiskImportForm({ template }: Props) {
  const [pending, startTransition] = useTransition();
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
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
      const result = await checkRiskImportAction(content, chosen.name);
      if (!result.ok) {
        setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
        return;
      }
      setReport(result.data);
    });
  };

  const runImport = () => {
    if (!file || !report) return;
    startTransition(async () => {
      setError(null);
      const result = await importRisksAction(file.content, file.name, report.sha256);
      if (!result.ok) {
        setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
        return;
      }
      setDone(result.data.riskNumbers);
      setReport(null);
      setFile(null);
    });
  };

  if (done) {
    return (
      <div className="space-y-4">
        <Alert tone="success">
          {done.length} {done.length === 1 ? "risk was" : "risks were"} imported as Draft and unassessed. Each needs an owner, then identification and
          assessment before it has a rating.
        </Alert>
        <ul className="panel divide-y divide-line">
          {done.map((n) => (
            <li key={n} className="px-3 py-2">
              <Link className="font-mono text-accent hover:underline" href={`/risks/${n}`}>
                {n}
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <Link className="btn btn-primary" href="/risks">
            Open the register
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
        <input
          key={inputKey}
          id="risk-import-file"
          type="file"
          accept=".csv,text/csv"
          className="input max-w-md"
          onChange={onFile}
          disabled={pending}
        />
        <a className="btn" download="risk-import-template.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`}>
          Download template
        </a>
        {pending && <span className="text-sm text-muted" role="status">Checking…</span>}
      </div>

      {error && <Alert tone="error">{error}</Alert>}

      {report && (
        <div className="space-y-4">
          <p className="text-sm">
            <strong>{report.dataRowCount}</strong> {report.dataRowCount === 1 ? "risk" : "risks"} in <span className="font-mono">{report.fileName}</span>:{" "}
            <strong>{report.readyCount}</strong> ready, <strong>{report.errorCount}</strong> {report.errorCount === 1 ? "problem" : "problems"}. Nothing is
            imported until every row is ready.
          </p>

          {report.previousImport && (
            <Alert tone="warning">
              This exact file was already imported on {report.previousImport.importedOn}. It cannot be imported again. If you have corrected a file, its
              contents will differ and it can be checked and imported.
            </Alert>
          )}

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
                    <th className="px-3 py-1.5 font-medium">Title</th>
                    <th className="px-3 py-1.5 font-medium">Category</th>
                    <th className="px-3 py-1.5 font-medium">Owner</th>
                    <th className="px-3 py-1.5 font-medium">Classification</th>
                    <th className="px-3 py-1.5 font-medium">Risk statement</th>
                  </tr>
                </thead>
                <tbody>
                  {report.preview.map((p) => (
                    <tr key={p.line} className="border-t border-line align-top">
                      <td className="px-3 py-1.5 tabular-nums">{p.line}</td>
                      <td className="px-3 py-1.5">{p.title}</td>
                      <td className="px-3 py-1.5">{p.category}</td>
                      <td className="px-3 py-1.5">{p.owner ?? <span className="text-muted">None</span>}</td>
                      <td className="px-3 py-1.5">{p.classification}</td>
                      <td className="px-3 py-1.5">{p.riskStatement}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <div className="flex items-center gap-3">
            <button
              type="button"
              className="btn btn-primary"
              onClick={runImport}
              disabled={pending || report.errorCount > 0 || report.readyCount === 0 || report.previousImport !== null}
            >
              {pending ? "Importing…" : `Import ${report.readyCount} ${report.readyCount === 1 ? "risk" : "risks"}`}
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
