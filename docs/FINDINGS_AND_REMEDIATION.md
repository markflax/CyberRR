# Findings and Remediation

Platform phase G11 (plan sections 5.5 and G11; ADR-032). One register of findings for every
source, remediation actions shared by findings and exception remediation plans, and "propose a
risk" from a finding or an exception.

## Findings

A finding (`Finding`, numbered `FND-YYYY-NNNN`) records what was found, wherever it was found.

| Field | Notes |
|---|---|
| Title, description | required |
| Source | assessment, control test, vendor review, audit, monitoring, recorded by hand; with an optional source reference |
| Kind | finding, or control deficiency (a finding about a control that is missing or not working) |
| Severity | low, moderate, high, critical. Describes the finding; it is **not a risk rating** and feeds no score |
| Root cause, business impact, recommended remediation, evidence reference | optional, shown as "Not recorded" when empty |
| Owner | optional; the person accountable for remediating it. Never defaulted to the CISO |
| Date identified, target remediation date | calendar days in UTC; the target cannot be before the date identified (service and CHECK) |
| Classification, business unit, legal entity, region | visibility and scope, as for risks |

**Lifecycle.** A finding recorded by hand starts Open. Findings generated from an assessment start
**Proposed** until someone with `finding.manage` accepts them to Open, merges them into another
finding (the proposal is dismissed with the merge noted in the reason) or dismisses them with a
reason (status **Dismissed**). Adding the first remediation action moves an open finding to In
Remediation. A person with `finding.manage` closes it with a reason once every action is validated
or cancelled; closing never closes, accepts or rescores a linked risk. A closed finding can be
reopened with a reason and returns to In Remediation if it still has unfinished actions, otherwise
to Open. Dismissed findings are terminal. While closed or dismissed, a finding takes no new actions
or links and its actions cannot change. Findings are never deleted by the application.

**Assessment-generated findings (G16).** When an engagement assessment is submitted or approved, the
server evaluates the frozen template's finding rules against visible answers. Each matched rule
creates or updates one Proposed finding and an `EngagementAssessmentFinding` row citing the rule,
question and answer. Re-evaluation is idempotent per assessment and rule. Propose a risk remains
manual and only after accept to Open.

**Links.** A finding links to risks, controls, exceptions and assets (`FindingLink`, an exclusive
arc with one target column per kind). Linking needs `finding.manage` on the finding and view access
to the target; a target the caller cannot see is reported as not found. On the finding page, links
to records the reader cannot see are counted, never described. A link is removed with a reason,
except the link to a risk proposed from the finding, which is kept (service and trigger).

## Propose a risk

From a finding (or an exception's Related Records tab), **Propose a risk** opens the risk form
prefilled from the source for a person to review and complete:

| Risk field | From a finding | From an exception |
|---|---|---|
| Title, description, classification, business unit, legal entity, region | the finding's | the exception's |
| Threat or condition | left for the person | actual state |
| Risk event | left for the person | left for the person |
| Affected asset or process | names of linked assets | left for the person |
| Business consequence | business impact | impact if denied |
| Vulnerability | left for the person | deviation reason |
| Root cause | root cause | left for the person |
| Risk source | "Finding FND-… (source)" | "Exception EXC-…" |
| Date identified | date identified | today |
| Owner | left for the person | left for the person |

Saving creates the risk through `insertNewRisk`, exactly as a hand-entered risk: **a Draft with no
assessment, no score and no rating** (unassessed is not low). In the same transaction it links the
risk back to its source (a `PROPOSED_RISK` finding link, or an exception risk link with
relationship Proposed) and audits both records (`finding.risk_proposed`,
`risk.proposed_from_finding`, `risk.proposed_from_exception`). Proposing needs `risk.create` and
the right to change the source: `finding.manage` on the finding or `exception.edit` on the
exception. A closed finding, or a closed, rejected, revoked or withdrawn exception, cannot propose.
Nothing is ever proposed automatically. The Proposed relationship cannot be chosen by hand when
linking a risk to an exception, and an exception's Proposed link cannot be removed (the service
refuses it and the page offers no Remove control; unlike the finding link, no trigger protects it).

## Remediation actions

A remediation action (`RemediationAction`, `RMD-YYYY-NNNN`) belongs to exactly one finding or one
exception (CHECK); an exception's actions are its **remediation plan**. Risk treatments remain
`RiskTreatment` and are listed on their risks.

| Status | Meaning |
|---|---|
| Planned | added, not started |
| In progress | the owner started it |
| Reported complete, awaiting validation | the owner (or a manager) reported it done with what was done and evidence |
| Validated | someone else checked the work |
| Cancelled | stopped, with a reason |

| Who | May |
|---|---|
| Owner | start, report completion |
| `remediation.manage` (CISO, cyber risk manager, compliance manager) with access to the parent | add, edit, start, report completion, change the due date and cancel (not on their own action), manage dependencies |
| `remediation.validate` (the same roles) with access to the parent | validate or reject completion, never of an action they own or reported complete |

Segregation of duties is enforced in the pure rules (`remediation/rules.ts`, the same function the
page uses to offer buttons), in the service and by CHECK
`RemediationAction_validation_segregation_of_duties` (the validator is neither the owner nor the
person who reported completion). The trigger allows only the transitions in the table above
(Planned to In progress, Reported complete or Cancelled; In progress to Reported complete or
Cancelled; Reported complete to Validated or back to In progress) and nothing out of Validated or
Cancelled. A rejected claim is withdrawn from the row and kept in the audit history.

**Due dates.** The first due date cannot be in the past and is kept as the **original due date**,
which never changes (trigger). Changing the current due date needs a reason, a date after today and
someone other than the owner; each change is a `RemediationDueDateChange` row (append-only for the
runtime role), and the trigger refuses a current due date that has no matching change row. The
action page shows the slippage against the original date. Overdue means planned or in progress
past the current due date; reported completion is not overdue.

**Dependencies.** "This action depends on that one" (`RemediationDependency`). An action cannot be
reported complete while a prerequisite is neither validated nor cancelled. A dependency that would
form a cycle is refused by the pure check, under an organization advisory lock in the service, and
by the trigger's recursive check. Dependencies are added to planned or in-progress actions only.

**Estimates.** Estimated cost and estimated risk reduction are labelled as estimates everywhere
they appear and are never used in scoring. Validating an action never changes a risk rating; only a
new approved assessment does.

**Visibility.** An action is visible with its parent finding or exception, and always to its owner
(who then sees the action but not a parent they may not see). Any other action is reported as not
found.

## Registers

| Page | Contents |
|---|---|
| `/findings` | every finding the reader may see, with presets (Open findings, Past target date, Mine, Control deficiencies), filters, column chooser, saved views and an audited CSV export (`finding.export`) |
| `/remediation` | every visible remediation action of findings and exceptions, with presets (Unfinished, Overdue, Mine, Awaiting validation), filters, column chooser, saved views and an audited CSV export |
| `/exceptions/remediation` | the same register fixed to exception remediation plans (the Exception Management Remediation Plans tab) |
| `/findings/[FND-…]` | Overview, Relationships (links and Propose a risk), Remediation, History |
| `/remediation/[RMD-…]` | Overview (with the next step), Dependencies, Progress and Validation (due-date history), History |
| My Work | remediation actions I own, completions waiting for me to validate, findings I own |

## Permissions

Six permissions (68 in total): `finding.view` (every internal role), `finding.create` (CISO, cyber
risk manager, compliance manager, security analyst, risk assessor), `finding.manage` (the first
three on any finding; analysts and assessors on findings they own or recorded), `finding.export`
(the first three and internal audit), `remediation.manage` and `remediation.validate` (CISO, cyber
risk manager, compliance manager). External roles hold none.

## Audit

`finding.created`, `finding.updated`, `finding.closed`, `finding.reopened`, `finding.linked`,
`finding.unlinked`, `finding.status_changed`, `finding.remediation_added`, `finding.risk_proposed`,
`finding.exported`; `risk.proposed_from_finding`, `risk.proposed_from_exception`;
`exception.remediation_added`; `remediation.created`, `remediation.updated`, `remediation.started`,
`remediation.completion_reported`, `remediation.validated`, `remediation.completion_rejected`,
`remediation.cancelled`, `remediation.due_date_changed`, `remediation.dependency_added`,
`remediation.dependency_removed`, `remediation.exported`. Each is written in the transaction of
its change.

## Database

Migrations `20261214000000_findings_remediation_enums` (enum types; the `FINDING` and
`REMEDIATION` counters; the exception risk relationship `PROPOSED`; kept on rollback like earlier
enum migrations) and `20261214000100_findings_remediation` (five tables with checks, triggers, a
partial unique index allowing one proposing finding per risk, and revoked privileges). The rollback
`prisma/rollback/20261214000100_findings_remediation.sql` drops the five tables; risks proposed
from findings or exceptions and their exception links stay. See
[DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).

## Not yet built

See [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md): findings are not record registry types (no
global search, comments or shared related-records panels); no Proposed or Dismissed finding status
and no finding-level Pending Validation; no remediation on risks, vendors or audit requests; no
reminders for overdue actions; auditors cannot record findings, and control testers record
deficiencies only through a reviewed failing test.

## Control deficiencies from control testing (G12)

A reviewed control test that fails creates a finding of kind control deficiency with source
control test, linked to the control, and a deficiency detail: the test, the affected framework
requirements and compensating controls as snapshots, whether a retest is required, and the
proposed and final classification (deficiency, significant deficiency, material weakness). The
finding page shows this in a **Control deficiency** panel. Such a finding keeps its kind, source,
reference and control link; it cannot be closed while a required retest has not passed; the
classification is finalized by someone with `control.classifyDeficiency` (CISO, internal auditor) other than the tester, with a
rationale, and never changes afterwards. See [CONTROL_TESTING.md](CONTROL_TESTING.md).
