"use client";

import { useMemo, useState } from "react";
import { useFormState } from "react-dom";
import { ReportColumnOrder } from "@/components/ReportColumnOrder";
import { saveReportTemplateAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

interface DatasetOption {
  key: string;
  label: string;
  columns: readonly { key: string; label: string }[];
  defaultColumns: readonly string[];
}

interface Props {
  datasets: DatasetOption[];
}

export function ReportBuilderForm({ datasets }: Props) {
  const [datasetKey, setDatasetKey] = useState(datasets[0]?.key ?? "");
  const dataset = useMemo(() => datasets.find((d) => d.key === datasetKey), [datasets, datasetKey]);
  const [columns, setColumns] = useState<string[]>(() => [...(dataset?.defaultColumns ?? [])]);
  const [state, action] = useFormState(saveReportTemplateAction, null);

  const onDatasetChange = (key: string) => {
    setDatasetKey(key);
    const next = datasets.find((d) => d.key === key);
    setColumns([...(next?.defaultColumns ?? [])]);
  };

  if (datasets.length === 0) {
    return <Alert tone="info">No report datasets are available with your current permissions.</Alert>;
  }

  const definition = JSON.stringify({ columns, filters: {}, sort: [] });

  return (
    <form action={action} className="space-y-3">
      {state?.message && <Alert tone="error">{state.message}</Alert>}
      <div>
        <label className="label" htmlFor="report-name">
          Template name
        </label>
        <input id="report-name" name="name" className="input w-full max-w-md" required maxLength={200} />
      </div>
      <div>
        <label className="label" htmlFor="report-dataset">
          Data source
        </label>
        <select
          id="report-dataset"
          name="datasetKey"
          className="input w-full max-w-md"
          value={datasetKey}
          onChange={(e) => onDatasetChange(e.target.value)}
        >
          {datasets.map((d) => (
            <option key={d.key} value={d.key}>
              {d.label}
            </option>
          ))}
        </select>
      </div>
      {dataset && (
        <>
          <input type="hidden" name="definition" value={definition} readOnly />
          <ReportColumnOrder key={datasetKey} available={[...dataset.columns]} initial={columns} name="_columns" onChange={setColumns} />
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary">
          Save template
        </button>
      </div>
    </form>
  );
}