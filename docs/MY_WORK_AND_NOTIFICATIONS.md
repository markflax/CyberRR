# My Work, notifications and the scheduler

Platform phase G6 ([GRC_PLATFORM_PLAN.md](GRC_PLATFORM_PLAN.md), sections 5.7 and 8 "G6");
decisions in ADR-027 of [DECISION_LOG.md](DECISION_LOG.md), which amends ADR-016 and ADR-017.
This document describes what is built. Limitations are in
[KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## My Work

`/workspace` (called My Workspace before G6) is open to everyone signed in. Every list is read live
from the service that owns the records, under the person's own access rules, so it is correct
whether or not the scheduler has run.

| Panel | Shows | Shown to |
| --- | --- | --- |
| Notifications | The five newest unread notifications and the unread count | Everyone |
| My approvals | Risk assessments waiting for my decision and submitted by me; exception approval steps I may decide, with their SLA target; policy approval steps I may decide, including steps escalated to my role and steps I may decide under a delegation; control mapping steps (G10), Statement of Applicability steps (G13), assessment template publication steps (G14) and assessment review and approval steps (G15) I may decide, never for a statement I submitted or edited since its last publication, a template version I submitted or edited, or an assessment I submitted, answered or own | Everyone; the risk sections with `risk.view` |
| Policy acknowledgements | Versions in force I have been asked to acknowledge, with the due date | `policy.view` |
| My risks, My assessments, My treatments | As before G6 (ADR-017) | `risk.view` |
| My exception deadlines | Exceptions I requested, own or assessed that expire within the exception policy's window, expired in the last 30 days, or have a review due within 14 days or overdue | `exception.view` |
| Evidence expiring | Current evidence documents I own, or uploaded without an owner, expiring within 30 days or expired in the last 30 | `evidence.view` |
| Policy reviews due | Documents I own whose version in force is due for review within 30 days or overdue | `policy.view` |
| Approval delegations | Delegations I gave or received (upcoming, in force, or ended or revoked in the last 30 days), and the form to delegate | `policy.approve`, or anyone who has received one |
| My remediation actions | Remediation actions I own that are not finished (overdue first, then by due date), and actions reported complete that I may validate (never one I own or reported) | `finding.view` |
| My findings | Open and in-remediation findings I own, with the number past their target date | `finding.view` |
| Findings to triage | Findings an assessment's rules proposed that I may accept, merge or dismiss (never for an assessment I submitted, answered or own), oldest first (G16) | `finding.triage` |
| My control tests | My draft tests, and tests awaiting a review I may give (never my own or of a control I operate), oldest submission first (G12) | `control.test` or `control.reviewTest` |
| Assessments to answer or review | Assessments assigned or in progress where I am the lead assessor or hold an assignment, with how many of my questions are unanswered; open evidence requests I must provide (all of them for the lead assessor); and assessments in review I am named to review (G15) | `assessment.view` |

Assessment questions and evidence requests are listed in My Work without a reminder (G15, ADR-036). No reminders are
sent for remediation actions, findings, findings to triage or control tests yet (G11, ADR-032; G12, ADR-033); tests
due by plan are shown on the control testing overview. Statement of Applicability entry review
dates have no reminder yet (G13, ADR-034).

## Notifications

The bell in the top bar shows the number of unread notifications and opens `/notifications`. The
inbox lists unread notifications by default, or all of them, 50 per page. Opening a notification
marks it read and goes to the record; "Mark read" and "Mark all read" do the same without leaving.
Marking read and changing preferences are audited. Nobody can see or change another person's
notifications; another person's notification is reported as not found.

Notifications are created only by the scheduled reminders job (below). Each names the record by
identifier and date, for example `Approval waiting: POL-2026-0003 v2` with the text
`Compliance review. Waiting for you.`, never by its title or content.

| Rule | When |
| --- | --- |
| Approvals waiting for my decision | A risk assessment approval, exception step, policy step, control mapping step, Statement of Applicability step, template publication step or assessment review or approval step I may decide is pending (a step escalated past its SLA is reported as overdue instead) |
| Approvals past their target date | An exception, policy or assessment step I may decide, or a policy step escalated to my role, is past its SLA |
| My exceptions expiring | As in My Work, within the exception policy's window |
| My exceptions expired | As in My Work, in the last 30 days |
| Exception reviews due | A periodic review is due within 14 days or overdue |
| Evidence expiring | As in My Work |
| Policy reviews due | As in My Work |
| Policy acknowledgements | I have been asked to acknowledge a version; again when it is due within 7 days or overdue |

Each notification has a dedupe key made of the rule, the subject, the due day and the phase
(waiting, due soon, overdue, expired), unique per recipient. Running the job again over the same
facts creates nothing; a renewed expiry date or a move from due soon to overdue is a new reminder.

**Preferences.** The Preferences tab lists every rule with an "In the platform" box, on by default.
Turning a rule off stops new reminders for it; existing ones stay. Email and Teams columns appear
only when the installation has turned those channels on, and a person can choose them only with
the in-app notification, which they copy.

**Email and Teams (off).** Adapters send a copy of a notification through Microsoft Graph: email
with `sendMail` from a configured mailbox, Teams as an activity feed notification to the person's
Entra object id. Both are off by default and stay off unless `NOTIFY_EMAIL_ENABLED` or
`NOTIFY_TEAMS_ENABLED` is exactly `true` and every setting for that channel is present
(`.env.example`). Turning them on sends data off the machine and needs approval (plan decision
M10). They have not been tested against a live tenant.

## The scheduler

`npm run jobs:run` runs the scheduled jobs once and exits. An external scheduler starts it, for
example every 15 minutes; see [ADMIN_GUIDE.md](ADMIN_GUIDE.md). Options: `--job reminders` and
`--org <slug>` (repeatable). Exit code 0 when every organization's run succeeded, 1 when any
failed, 2 when the command could not run.

- It runs as the runtime database role and refuses a database whose protections are missing.
- Concurrent runs of a job wait for each other (PostgreSQL advisory lock); a run left unfinished
  by a stopped process is closed as failed by the next one.
- It acts as the service identity `scheduler` (actor type System). Each organization's run is a
  `JobRun` with its counts and one audit event, `job.run_completed` or `job.run_failed`.
- It reads each person's work through the services with a read-only context, so it sees what the
  person sees and can change nothing: every audited change and every approval decision refuses
  that context. It never approves, expires or changes a record.

The Scheduled Jobs page (`/admin/jobs`, permission `job.view`: CISO, cyber risk manager, system
administrator) lists the jobs and the organization's recent runs. Jobs cannot be started from the
interface. The audit history can be filtered to system actors.

## Approval delegation

A person who can approve policies can delegate their policy approvals while away, from My Work:
to another active person who can approve policies themselves, for whole days (UTC) starting today
or later, at most 90 days. A delegator has at most one delegation on any day. The delegator or the
delegate can revoke it before it ends.

A delegation is used only when the delegate lacks the role a step needs and the delegator holds
it. It never lends an exemption: neither person may have submitted, written or own the version, or
have decided another step of the same run, directly or through someone else. The policy page and
My Work say when a decision would be taken on someone's behalf; the decision records both people
and the delegation. The database enforces the same rules (ADR-027). Risk assessment and exception
approvals are not delegated.

## Policy acknowledgement

On a policy's Overview tab, a person who manages the document can ask people to acknowledge the
version in force: choose roles (none means everyone), a due date after today and within a year,
and an optional message. Everyone in the audience who can see the policy is asked at that moment;
people added later are not. One request per version is open at a time.

The people asked see it in My Work and acknowledge it with one button; it is recorded once, with
the time, and audited. Managers see progress and who is outstanding; others see only their own
acknowledgement. A manager can close the request with a reason; publishing a new version closes
the old version's open request. Acknowledgements cannot be given after closing, and nothing is
deleted.

## Data

| Table | Holds | Protection |
| --- | --- | --- |
| `Job` | The installed jobs (`reminders`) | Installed by migration; read-only for the runtime role |
| `JobRun` | One run per job and organization: status, times, the as-of time, counts, error | Only a running run can be given an outcome; no delete |
| `Notification` | Recipient, rule, dedupe key, title, text, link, subject, due day, read time | Unique per recipient and dedupe key; only the read time can be set, once; no delete |
| `NotificationDelivery` | Per notification and channel: status, attempts, last attempt, error | Same organization; no delete |
| `UserNotificationPreference` | Per person and rule: in-app, email, Teams | Same organization; no delete |
| `PolicyAcknowledgementCampaign` | Version, audience roles, due day, message, launch and close | Only on a published version; only closing can change it; no delete |
| `PolicyAcknowledgement` | Campaign, person, asked and acknowledged times | Acknowledged once, while the campaign is open; no delete |

`AuditEvent` gains `actorType` and `serviceIdentity`; `ApprovalDecision` gains `onBehalfOfId` and
`delegationId`. Migrations `20261210000000_audit_actor_type`, `20261210000100_jobs_notifications`,
`20261210000200_policy_acknowledgement` and `20261210000300_approval_delegation_use`, each with a
rollback in `prisma/rollback/`.
