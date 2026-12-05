# Vendor respondent portal (G26)

External vendor contacts complete assigned questionnaires through a separate surface when
`VENDOR_PORTAL_ENABLED` is `true` (off by default; decision M8).

## Staff workflow

1. Create a vendor-linked engagement assessment (unchanged from G23).
2. On the assessment **Overview** tab, use **Vendor respondent portal** to invite a contact by email.
3. Copy the one-time accept link and share it securely. Invitation emails are not sent until outbound
   notification approval (M10).
4. Send **follow-up requests** while an invitation is active or after the vendor submits.
5. Review answers on the assessment **Respond** tab. Values saved through the portal are labelled
   **Provided by vendor, not verified**.

## Respondent workflow

1. Open the accept link (`/vendor-portal/accept`), confirm identity and accept.
2. Sign in (development sign-in or Entra) with the invited email.
3. Complete the questionnaire at `/vendor-portal/questionnaire` and submit when follow-ups are answered.
4. Upload supporting files through the portal evidence API (scanned with the E3 pipeline).

## Authorization

- `VENDOR_RESPONDENT` holds only `vendorPortal.view`, `vendorPortal.respond` and `vendorPortal.upload`.
- Domain services enforce a single active invitation per respondent (one vendor, one assessment).
- Internal pages and `/api/v1/**` (except `/api/v1/vendor-portal/**`) refuse external-only sessions.

## Auditing

Mutations write `vendor.portal_*` audit actions. `EngagementAssessmentResponse.responseSource` is
`VENDOR_PORTAL` for vendor-provided answers.