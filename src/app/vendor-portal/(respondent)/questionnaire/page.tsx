import type { Metadata } from "next";
import { VendorPortalQuestionnaire } from "@/components/VendorPortalForms";
import { Alert, PageHeader } from "@/components/ui";
import { getContext } from "@/server/auth/session";
import { getVendorPortalHome, getVendorPortalQuestionnaire } from "@/server/domains/vendor/portal/service";

export const metadata: Metadata = { title: "Questionnaire" };

export default async function VendorPortalQuestionnairePage() {
  const ctx = await getContext();
  const [home, questionnaire] = await Promise.all([getVendorPortalHome(ctx), getVendorPortalQuestionnaire(ctx)]);

  return (
    <>
      <PageHeader title="Questionnaire" description={`${home.assessment.assessmentNumber} · ${home.vendor.legalName}`} />
      <Alert tone="info">
        Responses are labelled <strong>provided by vendor, not verified</strong>. The organization may ask follow-up questions before accepting your submission.
      </Alert>
      <VendorPortalQuestionnaire
        sections={questionnaire.sections}
        invitationRowVersion={home.invitation.rowVersion}
        submitted={home.invitation.status === "SUBMITTED"}
      />
    </>
  );
}