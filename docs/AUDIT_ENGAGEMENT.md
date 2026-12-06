# Audit readiness and external auditor access (G30)

Audit engagements track provided-by-client (PBC) requests, audit-sourced findings and management
responses. External auditors use a separate portal when `AUDITOR_ACCESS_ENABLED` is `true` (off by
default; decision M8).

## Staff workflow

1. Create an engagement at `/audits/new` (`audit.engagement.manage`).
2. Add PBC requests on the engagement detail page.
3. Link existing evidence documents to each request (`fulfill`); submission status moves from not
   started to in progress when evidence is linked.
4. Issue a time-boxed `AuditorAccessGrant` on the engagement (`audit.engagement.grant`). Copy the
   accept URL manually; invitation email is not sent until outbound notification approval (M10).
5. Review the **Audit readiness** dashboard at `/reporting/audits` for open, overdue and in-review
   requests and audit finding posture.

## External auditor workflow

1. Open the accept link (`/auditor-portal/accept?grant=…&token=…`), confirm identity and accept.
2. Sign in (development sign-in or Entra) with the invited email.
3. View the engagement home and requests at `/auditor-portal`. Evidence shown is limited to
   documents linked to requests on the granted engagement (plus scoped records when configured).

## Authorization

- `audit.engagement.view` — read engagements, requests and the readiness dashboard. Granted to CISO,
  cyber risk manager, internal auditor, compliance manager, business risk owner, control owner,
  treatment owner, executive and system administrator (view only). Other internal roles do not see
  the Audit Readiness reporting tab or `/audits`; server routes and APIs refuse the permission.
- `audit.engagement.manage` — create and update engagements, requests, findings and management responses
  (CISO, cyber risk manager, internal auditor, compliance manager).
- `audit.engagement.grant` — issue and revoke external auditor grants (same manage roles).
- `EXTERNAL_AUDITOR` holds only `auditorPortal.view`; portal APIs live under `/api/v1/auditor-portal/**`.
- Internal `/api/v1/**` routes refuse sessions whose roles are entirely external (vendor or auditor).

## Auditing

Staff mutations emit `audit_engagement.*` actions. Auditor reads emit `auditor.read` with the record
viewed.