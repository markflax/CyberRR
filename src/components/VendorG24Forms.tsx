"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { VendorContractClauseRequirement, VendorContractClauseStatus, VendorOffboardingItemKind } from "@/generated/prisma/enums";
import { contractClauseLabel, contractClauseStatusLabel, CONTRACT_DISCLAIMER } from "@/lib/vendor-contract";
import { offboardingItemLabel } from "@/lib/vendor-offboarding";
import {
  completeOffboardingItemAction,
  recordContractLegalSignOffAction,
  reviewContractClauseAction,
  validateOffboardingItemAction,
} from "@/app/(app)/actions";
import { Alert, Field } from "@/components/ui";

const CLAUSE_STATUSES: VendorContractClauseStatus[] = ["PRESENT", "ABSENT", "INSUFFICIENT", "NOT_APPLICABLE", "PENDING_LEGAL"];

export function ContractClauseForm(props: {
  contractNumber: string;
  requirement: VendorContractClauseRequirement;
  rowVersion: number;
  currentStatus: VendorContractClauseStatus | null;
  canManage: boolean;
  canLegal: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [status, setStatus] = useState<VendorContractClauseStatus>(props.currentStatus ?? "PRESENT");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const disabled = !props.canManage && !props.canLegal;
  return (
    <form
      className="flex flex-col gap-2 border-b border-border py-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const result = await reviewContractClauseAction(props.contractNumber, {
            requirement: props.requirement,
            status,
            notes: notes || undefined,
            rowVersion: props.rowVersion,
          });
          if (!result.ok) setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
          else router.refresh();
        });
      }}
    >
      <div className="font-medium">{contractClauseLabel(props.requirement)}</div>
      <Field name="Status">
        <select className="input" value={status} disabled={disabled || pending} onChange={(e) => setStatus(e.target.value as VendorContractClauseStatus)}>
          {CLAUSE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {contractClauseStatusLabel(s)}
            </option>
          ))}
        </select>
      </Field>
      <Field name="Notes">
        <textarea className="input min-h-16" value={notes} disabled={disabled || pending} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {props.currentStatus && <p className="text-xs text-muted">Current: {contractClauseStatusLabel(props.currentStatus)}</p>}
      {error && <Alert tone="error">{error}</Alert>}
      {!disabled && (
        <button type="submit" className="btn" disabled={pending}>
          Save clause review
        </button>
      )}
    </form>
  );
}

export function LegalSignOffForm(props: { contractNumber: string; rowVersion: number; canLegal: boolean; signed: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (props.signed || !props.canLegal) return null;
  return (
    <form
      className="mt-4 flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const result = await recordContractLegalSignOffAction(props.contractNumber, { notes: notes || undefined, rowVersion: props.rowVersion });
          if (!result.ok) setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
          else router.refresh();
        });
      }}
    >
      <Alert tone="info">{CONTRACT_DISCLAIMER}</Alert>
      <Field name="Legal sign-off notes">
        <textarea className="input min-h-16" value={notes} disabled={pending} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {error && <Alert tone="error">{error}</Alert>}
      <button type="submit" className="btn" disabled={pending}>
        Record legal sign-off
      </button>
    </form>
  );
}

export function OffboardingItemForms(props: {
  vendorNumber: string;
  kind: VendorOffboardingItemKind;
  rowVersion: number;
  status: string;
  isAssignee: boolean;
  canManage: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const complete = (formData: FormData) => {
    setError(null);
    start(async () => {
      const result = await completeOffboardingItemAction(props.vendorNumber, {
        kind: props.kind,
        rowVersion: props.rowVersion,
        completionNotes: String(formData.get("completionNotes") ?? ""),
        evidenceNumber: String(formData.get("evidenceNumber") ?? "") || undefined,
      });
      if (!result.ok) setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
      else router.refresh();
    });
  };
  const validate = (formData: FormData) => {
    setError(null);
    start(async () => {
      const result = await validateOffboardingItemAction(props.vendorNumber, {
        kind: props.kind,
        rowVersion: props.rowVersion,
        validationNotes: String(formData.get("validationNotes") ?? ""),
      });
      if (!result.ok) setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
      else router.refresh();
    });
  };
  return (
    <div className="border-b border-border py-3">
      <div className="font-medium">{offboardingItemLabel(props.kind)}</div>
      <p className="text-xs text-muted">Status: {props.status.replaceAll("_", " ")}</p>
      {error && <Alert tone="error">{error}</Alert>}
      {props.status === "NOT_STARTED" && (props.isAssignee || props.canManage) && (
        <form action={complete} className="mt-2 flex flex-col gap-2">
          <Field name="Completion notes">
            <textarea name="completionNotes" className="input min-h-16" required minLength={3} disabled={pending} />
          </Field>
          <Field name="Evidence number (optional)">
            <input name="evidenceNumber" className="input" disabled={pending} placeholder="EVD-2026-0001" />
          </Field>
          <button type="submit" className="btn" disabled={pending}>
            Report complete
          </button>
        </form>
      )}
      {props.status === "COMPLETED_SELF_REPORTED" && props.canManage && !props.isAssignee && (
        <form action={validate} className="mt-2 flex flex-col gap-2">
          <Field name="Validation notes">
            <textarea name="validationNotes" className="input min-h-16" required minLength={3} disabled={pending} />
          </Field>
          <button type="submit" className="btn" disabled={pending}>
            Validate step
          </button>
        </form>
      )}
    </div>
  );
}