"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createMonitoringSignalAction, createVendorDependencyAction, verifyMonitoringSignalAction } from "@/app/(app)/actions";
import { Field } from "@/components/ui";

export function CreateMonitoringSignalForm({ vendorNumber }: { vendorNumber?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex max-w-xl flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const result = await createMonitoringSignalAction({
            vendorNumber: vendorNumber ?? String(fd.get("vendorNumber") ?? ""),
            signalType: String(fd.get("signalType")),
            title: String(fd.get("title")),
            description: String(fd.get("description") ?? "") || undefined,
            severity: String(fd.get("severity")),
            confidence: "MEDIUM",
            observedAt: String(fd.get("observedAt")),
          });
          if (!result.ok) setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
          else router.refresh();
        });
      }}
    >
      {error ? <p className="text-critical text-sm">{error}</p> : null}
      {!vendorNumber ? (
        <Field name="Vendor number">
          <input className="input" name="vendorNumber" required />
        </Field>
      ) : null}
      <Field name="Signal type">
        <select className="input" name="signalType" defaultValue="BREACH_REPORT">
          <option value="BREACH_REPORT">Breach report</option>
          <option value="RANSOMWARE_INCIDENT">Ransomware incident</option>
          <option value="RATING_DETERIORATION">Rating deterioration</option>
          <option value="SUBPROCESSOR_CHANGE">Subprocessor change</option>
          <option value="OTHER">Other</option>
        </select>
      </Field>
      <Field name="Title">
        <input className="input" name="title" required />
      </Field>
      <Field name="Description">
        <textarea className="input" name="description" rows={3} />
      </Field>
      <Field name="Severity">
        <select className="input" name="severity" defaultValue="HIGH">
          <option value="LOW">Low</option>
          <option value="MODERATE">Moderate</option>
          <option value="HIGH">High</option>
          <option value="CRITICAL">Critical</option>
        </select>
      </Field>
      <Field name="Observed on (UTC)">
        <input className="input" name="observedAt" type="date" required defaultValue="2026-12-01" />
      </Field>
      <button type="submit" className="btn" disabled={pending}>
        Record signal (unverified)
      </button>
    </form>
  );
}

export function VerifyMonitoringSignalButton({ signalNumber, rowVersion }: { signalNumber: string; rowVersion: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      {error ? <p className="text-critical text-sm">{error}</p> : null}
      <button
        type="button"
        className="btn btn-sm"
        disabled={pending}
        onClick={() => {
          setError(null);
          start(async () => {
            const result = await verifyMonitoringSignalAction({ signalNumber, rowVersion, verificationStatus: "VERIFIED" });
            if (!result.ok) setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
            else router.refresh();
          });
        }}
      >
        Verify
      </button>
    </div>
  );
}

export function CreateVendorDependencyForm({ vendorNumber }: { vendorNumber: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex max-w-xl flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const result = await createVendorDependencyAction({
            vendorNumber,
            kind: String(fd.get("kind")),
            providerName: String(fd.get("providerName")),
            providerVendorNumber: String(fd.get("providerVendorNumber") ?? "") || undefined,
            geography: String(fd.get("geography") ?? "") || undefined,
            hasViableAlternative: fd.get("hasViableAlternative") === "on",
            criticality: String(fd.get("criticality") ?? "") || undefined,
          });
          if (!result.ok) setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
          else router.refresh();
        });
      }}
    >
      {error ? <p className="text-critical text-sm">{error}</p> : null}
      <Field name="Dependency kind">
        <select className="input" name="kind" defaultValue="HOSTING_PROVIDER">
          <option value="SUBPROCESSOR">Subprocessor</option>
          <option value="HOSTING_PROVIDER">Hosting provider</option>
          <option value="SHARED_INFRASTRUCTURE">Shared infrastructure</option>
        </select>
      </Field>
      <Field name="Provider name">
        <input className="input" name="providerName" required />
      </Field>
      <Field name="Provider vendor number (optional)">
        <input className="input" name="providerVendorNumber" />
      </Field>
      <Field name="Geography">
        <input className="input" name="geography" />
      </Field>
      <Field name="Vendor criticality on dependency">
        <select className="input" name="criticality" defaultValue="">
          <option value="">Not recorded</option>
          <option value="CRITICAL">Critical</option>
          <option value="HIGH">High</option>
        </select>
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="hasViableAlternative" defaultChecked />
        Viable alternative exists
      </label>
      <button type="submit" className="btn" disabled={pending}>
        Add dependency
      </button>
    </form>
  );
}