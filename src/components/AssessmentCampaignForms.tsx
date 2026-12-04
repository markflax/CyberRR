"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createCampaignDraftAction, createScheduleAction, launchCampaignAction } from "@/app/(app)/actions";
import { Field, Panel } from "@/components/ui";

type TemplateOpt = { id: string; templateNumber: string; name: string; publications: { id: string; version: number }[] };
type TargetOpts = {
  units: { id: string; name: string }[];
  assets: { id: string; assetNumber: string; name: string }[];
  processes: { id: string; processNumber: string; name: string }[];
};

export function CreateCampaignForm({ templates }: { templates: TemplateOpt[] }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [message, setMessage] = useState<string | null>(null);
  if (templates.length === 0) return null;
  return (
    <Panel title="Start a campaign draft">
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const fd = new FormData();
          fd.set("title", title);
          fd.set("templateId", templateId);
          const r = await createCampaignDraftAction(null, fd);
          if (!r.ok) {
            setMessage(r.message);
            return;
          }
          router.push(`/assessments/campaigns?draft=${r.data.id}`);
          router.refresh();
        }}
      >
        <Field name="Title">
          <input className="input w-full" value={title} onChange={(ev) => setTitle(ev.target.value)} required minLength={3} />
        </Field>
        <Field name="Template">
          <select className="input w-full" value={templateId} onChange={(ev) => setTemplateId(ev.target.value)}>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.templateNumber} — {t.name}
              </option>
            ))}
          </select>
        </Field>
        {message ? <p className="text-danger">{message}</p> : null}
        <button className="btn btn-primary" type="submit">
          Save draft
        </button>
      </form>
    </Panel>
  );
}

export function LaunchCampaignForm({
  campaignId,
  rowVersion,
  template,
  targets,
}: {
  campaignId: string;
  rowVersion: number;
  template: TemplateOpt | undefined;
  targets: TargetOpts;
}) {
  const router = useRouter();
  const [publicationId, setPublicationId] = useState(template?.publications[0]?.id ?? "");
  const [dueOn, setDueOn] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const targetRows = selected.map((id) => ({ targetKind: "BUSINESS_UNIT" as const, targetId: id }));
        const r = await launchCampaignAction(campaignId, {
          rowVersion,
          targets: targetRows,
          templatePublicationId: publicationId,
          assessmentDueOn: dueOn,
        });
        if (!r.ok) setMessage(r.message);
        else router.refresh();
      }}
    >
      <Field name="Published version">
        <select className="input w-full" value={publicationId} onChange={(ev) => setPublicationId(ev.target.value)}>
          {(template?.publications ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              Version {p.version}
            </option>
          ))}
        </select>
      </Field>
      <Field name="Assessment due date">
        <input className="input w-full" type="date" value={dueOn} onChange={(ev) => setDueOn(ev.target.value)} required />
      </Field>
      <fieldset className="stack">
        <legend>Business units</legend>
        {targets.units.map((u) => (
          <label key={u.id} className="flex gap-2">
            <input
              type="checkbox"
              checked={selected.includes(u.id)}
              onChange={(ev) => setSelected((prev) => (ev.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id)))}
            />
            {u.name}
          </label>
        ))}
      </fieldset>
      {message ? <p className="text-danger">{message}</p> : null}
      <button className="btn btn-primary" type="submit">
        Launch campaign
      </button>
    </form>
  );
}

export function CreateScheduleForm({ templates, targets }: { templates: TemplateOpt[]; targets: TargetOpts }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "");
  const [frequency, setFrequency] = useState("QUARTERLY");
  const [firstRunOn, setFirstRunOn] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <Panel title="Create schedule">
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await createScheduleAction({
            title,
            templateId,
            frequency,
            firstRunOn,
            targets: selected.map((id) => ({ targetKind: "BUSINESS_UNIT", targetId: id })),
          });
          if (!r.ok) setMessage(r.message);
          else router.refresh();
        }}
      >
        <Field name="Title">
          <input className="input w-full" value={title} onChange={(ev) => setTitle(ev.target.value)} required minLength={3} />
        </Field>
        <Field name="Template">
          <select className="input w-full" value={templateId} onChange={(ev) => setTemplateId(ev.target.value)}>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.templateNumber}
              </option>
            ))}
          </select>
        </Field>
        <Field name="Frequency">
          <select className="input w-full" value={frequency} onChange={(ev) => setFrequency(ev.target.value)}>
            {["MONTHLY", "QUARTERLY", "SEMI_ANNUALLY", "ANNUALLY"].map((f) => (
              <option key={f} value={f}>
                {f.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </Field>
        <Field name="First run">
          <input className="input w-full" type="date" value={firstRunOn} onChange={(ev) => setFirstRunOn(ev.target.value)} required />
        </Field>
        <fieldset className="stack">
          <legend>Business units</legend>
          {targets.units.map((u) => (
            <label key={u.id} className="flex gap-2">
              <input
                type="checkbox"
                checked={selected.includes(u.id)}
                onChange={(ev) => setSelected((prev) => (ev.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id)))}
              />
              {u.name}
            </label>
          ))}
        </fieldset>
        {message ? <p className="text-danger">{message}</p> : null}
        <button className="btn btn-primary" type="submit">
          Create schedule
        </button>
      </form>
    </Panel>
  );
}