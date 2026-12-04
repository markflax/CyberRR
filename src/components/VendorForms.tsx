"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition, type ChangeEvent } from "react";
import type { FormState } from "@/app/(app)/actions";
import {
  confirmVendorTierAction,
  overrideVendorTierAction,
  setVendorRetiredAction,
  updateVendorTierFactorsAction,
} from "@/app/(app)/actions";
import { Alert } from "@/components/ui";
import {
  TIER_FACTOR_FIELDS,
  TIER_FACTOR_OPTIONS,
  VENDOR_CATEGORY_OPTIONS,
  VENDOR_CLASSIFICATION_OPTIONS,
  VENDOR_TIER_OPTIONS,
} from "@/lib/vendors";
import { useFields, FormFrame, Section, type Values } from "@/components/InventoryForms";
import type { NamedOption } from "@/lib/inventory";

export interface VendorFormOptions {
  businessUnits: NamedOption[];
  people: NamedOption[];
  parentVendors: { id: string; vendorNumber: string; legalName: string }[];
}

function CheckboxGroup({ name, legend, options, selected, hint }: { name: string; legend: string; options: NamedOption[]; selected: string[]; hint: string }) {
  return (
    <fieldset className="md:col-span-3">
      <legend className="label">{legend}</legend>
      <div className="mt-1 flex flex-wrap gap-3">
        {options.map((o) => (
          <label key={o.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name={name} value={o.id} defaultChecked={selected.includes(o.id)} />
            {o.name}
          </label>
        ))}
      </div>
      <p className="hint">{hint}</p>
    </fieldset>
  );
}

export interface VendorFormValues extends Values {
  legalName: string;
  tradingName: string;
  parentVendorId: string;
  website: string;
  headquarters: string;
  category: string;
  classification: string;
  contractSummary: string;
  processesPersonalInfo: boolean;
  privilegedAccess: boolean;
  networkConnectivity: boolean;
  productionAccess: boolean;
  usesSubprocessors: boolean;
  businessOwnerId: string;
  relationshipManagerId: string;
  procurementOwnerId: string;
  securityOwnerId: string;
  legalOwnerId: string;
}

export function VendorForm({
  action,
  initial,
  selectedBusinessUnits,
  rowVersion,
  options,
  mode,
  cancelHref,
  scopeHint,
  submitLabel,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  initial: VendorFormValues;
  selectedBusinessUnits: string[];
  rowVersion?: number;
  options: VendorFormOptions;
  mode: "create" | "edit";
  cancelHref: string;
  scopeHint?: string;
  submitLabel?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const f = useFields(initial, state);
  const parents: NamedOption[] = options.parentVendors.map((p) => ({ id: p.id, name: `${p.vendorNumber} · ${p.legalName}` }));
  return (
    <FormFrame state={state} rowVersion={rowVersion} pending={pending} submitLabel={submitLabel ?? (mode === "create" ? "Create vendor" : "Save changes")} cancelHref={cancelHref} formAction={formAction}>
      <Section title="Vendor">
        <div className="md:col-span-2">{f.text("legalName", "Legal name", { required: true })}</div>
        {f.text("tradingName", "Trading name")}
        {f.select("parentVendorId", "Parent vendor", parents, { empty: "None" })}
        <div className="md:col-span-3">{f.text("contractSummary", "Contract summary", { rows: 3 })}</div>
        {f.text("website", "Website")}
        {f.text("headquarters", "Headquarters")}
        {f.select("category", "Category", VENDOR_CATEGORY_OPTIONS, { empty: "Not recorded" })}
        {f.select("classification", "Record confidentiality", VENDOR_CLASSIFICATION_OPTIONS, { required: true })}
      </Section>
      <Section title="Data and access">
        {f.checkbox("processesPersonalInfo", "Processes personal information", "Stated by the organization, not inferred from the tiering factors.")}
        {f.checkbox("privilegedAccess", "Privileged access to our systems", "Administrative or elevated access to production or corporate systems.")}
        {f.checkbox("networkConnectivity", "Network connectivity", "A network path between the vendor and our environment.")}
        {f.checkbox("productionAccess", "Production access", "Access to production systems or data.")}
        {f.checkbox("usesSubprocessors", "Uses subprocessors", "The vendor relies on further third parties for the service.")}
      </Section>
      <Section title="Ownership and scope">
        {f.select("businessOwnerId", "Business owner", options.people, { empty: "Not assigned" })}
        {f.select("relationshipManagerId", "Relationship manager", options.people, { empty: "Not assigned" })}
        {f.select("procurementOwnerId", "Procurement owner", options.people, { empty: "Not assigned" })}
        {f.select("securityOwnerId", "Security owner", options.people, { empty: "Not assigned" })}
        {f.select("legalOwnerId", "Legal owner", options.people, { empty: "Not assigned" })}
        <CheckboxGroup
          name="businessUnitIds"
          legend="Business units"
          options={options.businessUnits}
          selected={selectedBusinessUnits}
          hint={scopeHint ?? "Choose every business unit this vendor supports. Scope limits which units a restricted user may select."}
        />
      </Section>
    </FormFrame>
  );
}

type TierValues = Record<(typeof TIER_FACTOR_FIELDS)[number]["key"], string>;

export function TierFactorsForm({
  vendorId,
  rowVersion,
  initial,
  cancelHref,
}: {
  vendorId: string;
  rowVersion: number;
  initial: TierValues;
  cancelHref: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [values, setValues] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const set = (key: string) => (e: ChangeEvent<HTMLSelectElement>) => setValues((prev) => ({ ...prev, [key]: e.target.value }));

  return (
    <form
      className="panel space-y-3 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setError(null);
          const result = await updateVendorTierFactorsAction(vendorId, { rowVersion, ...values });
          if (!result.ok) {
            setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
            return;
          }
          router.refresh();
        });
      }}
    >
      <p className="text-sm text-muted">Record every factor. Not recorded contributes no points and keeps the recommendation conservative until the set is complete.</p>
      <div className="grid gap-3 md:grid-cols-2">
        {TIER_FACTOR_FIELDS.map(({ key, label: labelText }) => (
          <div key={key}>
            <label className="label" htmlFor={key}>
              {labelText}
            </label>
            <select id={key} className="input" value={values[key]} onChange={set(key)}>
              {TIER_FACTOR_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Save factors and recalculate"}
        </button>
        <Link href={cancelHref} className="btn">
          Cancel
        </Link>
      </div>
    </form>
  );
}

export function ConfirmTierForm({ vendorId, rowVersion, recommendedLabel }: { vendorId: string; rowVersion: number; recommendedLabel: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      aria-label="Confirm recommended tier"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setError(null);
          const result = await confirmVendorTierAction(vendorId, rowVersion);
          if (!result.ok) {
            setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
            return;
          }
          router.refresh();
        });
      }}
    >
      <p className="w-full text-sm">
        Accept the recommended tier <strong>{recommendedLabel}</strong> as the confirmed tier for this vendor.
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Confirming…" : "Confirm recommended tier"}
      </button>
    </form>
  );
}

export function OverrideTierForm({ vendorId, rowVersion, currentRecommended }: { vendorId: string; rowVersion: number; currentRecommended: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [overrideTier, setOverrideTier] = useState("");
  const [justification, setJustification] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="panel mt-3 space-y-2 p-3"
      aria-label="Override recommended tier"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setError(null);
          const result = await overrideVendorTierAction(vendorId, { rowVersion, overrideTier, justification });
          if (!result.ok) {
            setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
            return;
          }
          router.refresh();
        });
      }}
    >
      <p className="text-sm text-muted">The recommendation is {currentRecommended}. Overriding requires a written justification and is audited.</p>
      <label className="label" htmlFor="override-tier">
        Override tier
      </label>
      <select id="override-tier" className="input" value={overrideTier} onChange={(e) => setOverrideTier(e.target.value)} required>
        <option value="">Choose…</option>
        {VENDOR_TIER_OPTIONS.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
      <label className="label" htmlFor="override-justification">
        Justification <span className="text-critical">*</span>
      </label>
      <textarea id="override-justification" className="input" rows={3} value={justification} onChange={(e) => setJustification(e.target.value)} required />
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn" disabled={pending || !overrideTier}>
        {pending ? "Saving…" : "Override tier"}
      </button>
    </form>
  );
}

export function VendorRetireForm({ id, rowVersion, retired }: { id: string; rowVersion: number; retired: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [rationale, setRationale] = useState("");
  const [error, setError] = useState<string | null>(null);
  const verb = retired ? "Reactivate" : "Retire";

  if (!open) {
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        {verb} vendor
      </button>
    );
  }
  return (
    <form
      className="mt-2 grid gap-2 md:max-w-xl"
      aria-label={`${verb} vendor`}
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setError(null);
          const result = await setVendorRetiredAction(id, !retired, { rationale, rowVersion });
          if (!result.ok) {
            setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
            return;
          }
          setOpen(false);
          setRationale("");
          router.refresh();
        });
      }}
    >
      <label className="label" htmlFor="vendor-retire-rationale">
        Why {retired ? "the vendor is back in use" : "the vendor is being retired"} <span className="text-critical">*</span>
      </label>
      <textarea id="vendor-retire-rationale" className="input" rows={2} value={rationale} onChange={(e) => setRationale(e.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : verb}
        </button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}