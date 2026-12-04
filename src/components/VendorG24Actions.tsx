"use client";

import { useRouter } from "next/navigation";
import { useTransition, useState } from "react";
import { createVendorContractAction, startVendorOffboardingAction } from "@/app/(app)/actions";
import { Alert } from "@/components/ui";

export function CreateVendorContractButton(props: { vendorNumber: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mt-2">
      {error && <Alert tone="error">{error}</Alert>}
      <button
        type="button"
        className="btn"
        disabled={pending}
        onClick={() => {
          setError(null);
          start(async () => {
            const result = await createVendorContractAction({ vendorNumber: props.vendorNumber });
            if (!result.ok) setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
            else if (result.data.contractNumber) router.push(`/vendors/contracts/${result.data.contractNumber}`);
          });
        }}
      >
        Start contract security review
      </button>
    </div>
  );
}

export function StartOffboardingButton(props: { vendorNumber: string; rowVersion: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mt-2">
      {error && <Alert tone="error">{error}</Alert>}
      <button
        type="button"
        className="btn"
        disabled={pending}
        onClick={() => {
          setError(null);
          start(async () => {
            const result = await startVendorOffboardingAction(props.vendorNumber, props.rowVersion);
            if (!result.ok) setError([result.message, ...result.issues.map((i) => i.message)].join(" "));
            else router.push(`/vendors/offboarding/${props.vendorNumber}`);
          });
        }}
      >
        Start offboarding
      </button>
    </div>
  );
}