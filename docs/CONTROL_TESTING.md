# Control Testing and Deficiencies

Platform phase G12 (plan sections 4.3, 5.6 and G12; exception rule E4; ADR-033). Test plans,
control tests with an independent review, append-only results, and the control deficiencies that
failed tests create.

## Test plans

A control has at most one active test plan (`ControlTestPlan`). It records:

| Field | Notes |
|---|---|
| Frequency | daily, weekly, monthly, quarterly, semi-annually or annually. Continuous and event-driven controls are tested outside a plan |
| Procedure | required, 10 to 4000 characters |
| Population, sampling method, sample size | optional |
| Tests design, tests operation | at least one |
| First due on | the first test's due date |
| Planned tester | optional; never the control's operator |

Plans are kept by `control.planTests`. Editing and retiring (with a reason) are audited on the
control (`control.test_plan_created`, `control.test_plan_updated`, `control.test_plan_retired`).
Plans are never deleted.

**Due dates.** The next test is due one frequency interval after the end of the period of the
newest reviewed test under the plan, or on the first due date before there is one. Months clamp
at month ends (31 January plus one month is 28 or 29 February), in UTC. A test is overdue after its
due day and due soon within 30 days. A test recorded outside a plan does not move the schedule. No
reminders are sent.

## Control tests

A test (`ControlTest`, numbered `TST-YYYY-NNNN`) is recorded by someone with `control.test` who
does not operate the control. It records the period tested, the procedure performed, population
and sample (size, selection, exceptions found), the expected and actual results, separate design
and operating conclusions, and the working papers reference. When a conclusion is not effective it
also records the deficiency's severity, root cause and impact, and may propose a classification.
A test recorded while the control has an active plan is attached to it.

| Status | Who | Next |
|---|---|---|
| Draft | the tester edits it | Submit for review, or cancel with a reason (the tester or a planner) |
| Pending review | nobody edits it | the reviewer returns it to Draft with a reason, or concludes it |
| Reviewed | frozen | none |
| Cancelled | frozen | none |

Before submission the actual result, the working papers and a conclusion on at least one aspect
are required, exceptions cannot exceed the sample size, and a failing test must document severity,
root cause and impact. The wizard-style checklist on the Review tab and the server use the same
function (`submissionIssues` in `controltest/rules.ts`); check constraints enforce the same.

## Independent review

The reviewer holds `control.reviewTest` and is neither the tester nor the control's operator. This
is checked by the service, by check constraints and by the `control_test_integrity` trigger.
Concluding a review writes one `ControlTestResult` (design, operating and overall results, the
roll-up rule version, the period end, tester, reviewer and the deficiency finding). Results are
append-only for the runtime role.

**Roll-up.** The overall result is a project default rule (`effectiveness-rollup-v1`): the worse of
the design and operating results, and Not tested when either side is not tested. It is shown
labelled as the project rule next to the two separate results, never as a single compliance figure.
A control never tested is counted as not tested.

## Control deficiencies

A test **fails** when either conclusion is Ineffective or Partially effective. Concluding a failing
test requires the reviewer to name the remediation owner and due date and creates, in the same
transaction:

- a finding of kind control deficiency, source control test, reference the test number, with the
  test's severity, root cause and impact, owned by the control owner (or the remediation owner
  when the control has none), classification Internal, linked to the control;
- its deficiency detail: affected framework requirements (snapshot of the control's approved
  mappings on active framework versions), compensating controls (snapshot from the library),
  retest requirement (on unless the reviewer unticks it) and the tester's proposed classification;
- a remediation action owned by the named person;
- the exception flags below.

The deficiency keeps its kind, source, test reference and control link (service and triggers). The
snapshots never change.

**Classification (decision M3).** Anyone with `control.test` may propose deficiency, significant
deficiency or material weakness while the classification is not final. Internal audit and the CISO
(`control.classifyDeficiency`) finalize it with a rationale; the tester who found it cannot. A final
classification never changes.

**Retest.** While a required retest is pending, the finding cannot be closed even when every action
is validated. The next reviewed test of the control that passes (every tested aspect Effective)
satisfies it (`finding.retest_satisfied`).

## Exceptions and risks (E4)

When a failing review concerns a control that is a **required** compensating control on an
exception that is not closed, rejected, revoked or withdrawn, the exception's control row records
the failed test and when, and every risk linked to the exception that is not already flagged is
flagged for reassessment with the reason. Both are audited (`exception.control_test_failed`,
`exception.reassessment_flagged`, `risk.reassessment_flagged`). The exception's Controls tab shows
the failure. A later passing test does not clear the flag.

## Risk assessments

Step 7 of the risk wizard shows each linked control's newest reviewed test beside the assessor's
assertion. For drafts started after G12, an assertion of Effective that contradicts a newer
Ineffective conclusion blocks submission unless the assessor explains why it stands (at least ten
characters, stored on the assessed control). Drafts started earlier, and approved assessments, are
not checked or recalculated.

## Pages

| Page | Path | Permission |
|---|---|---|
| Controls overview | `/controls/overview` | `control.view` |
| Control testing register | `/controls/tests` | `control.view` |
| Record a test | `/controls/tests/new` | `control.test` |
| Test | `/controls/tests/TST-…` (Overview, Review, History) | `control.view` |
| Control deficiencies register | `/controls/deficiencies` | `finding.view` |
| Control Testing and Deficiencies tabs | `/controls/CTL-…?tab=testing` | `control.view`, `finding.view` |
| Test plan | `/controls/CTL-…/plan` | `control.planTests` |

The registers have presets and saved views (`controltests`, `deficiencies`) and CSV exports
(`/api/v1/controls/tests/export` with `control.export`, `/api/v1/controls/deficiencies/export`
with `finding.export`), audited as `control_test.exported` and `finding.deficiencies_exported`.
My Work lists the caller's draft tests and the tests they may review.

## Permissions

| Permission | Roles |
|---|---|
| `control.planTests` | CISO, cyber risk manager, compliance manager, internal auditor |
| `control.test` | CISO, cyber risk manager, compliance manager, internal auditor, control tester |
| `control.reviewTest` | CISO, cyber risk manager, compliance manager, internal auditor |
| `control.classifyDeficiency` | CISO, internal auditor |

Tests are visible to everyone with `control.view`. A deficiency finding follows the finding rules
(organization, clearance, scope); a test whose finding the caller cannot see says so without
showing it.

## Audit

`control_test.created`, `.updated`, `.submitted`, `.returned`, `.cancelled`, `.reviewed`,
`.exported` on the test; `control.tested` and the plan events on the control; `finding.created`,
`finding.linked`, `finding.deficiency_recorded`, `finding.classification_proposed`,
`finding.classification_finalized`, `finding.retest_satisfied` on the finding; the remediation
action's `remediation.created`; the exception and risk flags above.

## Database

Migrations `20261215000000_control_testing_enums` (kept on rollback) and
`20261215000100_control_testing` (rollback in `prisma/rollback/`). Protections: check constraints
on every table, the partial unique index `ControlTestPlan_one_active_per_control`, the triggers
`control_test_plan_integrity`, `control_test_integrity`, `control_test_result_integrity`,
`control_deficiency_integrity`, `exception_control_failed_test`, `finding_deficiency_kept` and
`finding_link_deficiency_control`, and revoked privileges (results append-only; plans, tests and
deficiency details never deleted). All are listed in `src/server/db-protections.ts` and checked at
start-up.

## Not yet built

Reminders for due and overdue tests; attaching evidence library items to a test (the working
papers are a reference); sampling helpers; reopening a reviewed test; clearing an exception flag
when a retest passes; testing by external auditors (G30). See `KNOWN_LIMITATIONS.md` and
`PRODUCT_BACKLOG.md`.
