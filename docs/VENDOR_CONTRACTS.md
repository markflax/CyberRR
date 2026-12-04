# Vendor contract reviews and offboarding (G24)

Blade 2: Third-Party Risk Management.

## Contract security review

- **Record:** `VendorContract` with permanent identifier `CTR-YYYY-NNNN`, linked to one vendor.
- **Checklist:** twenty-one requirements from the platform specification, each with status Present, Absent,
  Insufficient, Not applicable or Pending legal review.
- **Wording:** the checklist supports security and privacy review; it is **not** legal approval of the
  contract. Legal sign-off is recorded separately by a person with the Legal Reviewer role.
- **Dates:** contract end and renewal dates are optional; the nearer relevant date drives expiry (derived
  when read) and `contract.expiring` reminders for relationship, procurement, legal, security and business
  owners named on the vendor.
- **Onboarding:** a vendor in `CONTRACT_REVIEW` cannot advance until a contract exists, every checklist item
  is reviewed, and legal sign-off is recorded.

## Offboarding

- **Start:** vendor managers move an active (or monitoring) vendor to `OFFBOARDING` and create one checklist.
- **Steps:** access revocation through remaining contractual obligations (ten items); each has a named owner.
- **Evidence:** optional link to an evidence library document on completion.
- **Validation:** someone other than the person who reported completion validates each step (service and
  database). When every step is validated the vendor becomes `ARCHIVED`.

Authorization: `vendor.view` and `vendor.manage` as elsewhere in the inventory; legal sign-off requires
`LEGAL_REVIEWER`.