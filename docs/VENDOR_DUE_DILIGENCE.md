# Vendor due diligence and assessments (G23)

Third-party due-diligence documents live in the shared evidence library, linked to vendors with roles that match the spec document types (SOC 2, ISO 27001 certificates, and the rest). `EvidenceAttestationDetail` stores issue and expiry dates, scope, limitations and an independent diligence review; expiry on the evidence row is kept in sync when attestation dates are saved, and existing evidence expiry reminders apply.

Vendor questionnaires ship as six original starter templates (NIST CSF alignment, privacy, AI security, continuity, supply chain and secure development). SIG and CAIQ are not included; templates marked `requiresLicenceAttestation` need an audited attestation before publication.

Staff start vendor-linked engagement assessments from published templates and record answers on the vendor's behalf until the vendor respondent portal (G26). Vendor findings use the findings register with source `VENDOR`; proposing a risk from a finding that is linked to a vendor also links the new Draft risk to that vendor. Vendor exceptions are the exception register filtered to requests with a vendor in scope.