# Assessment Findings

Platform phase G16 (plan sections 4.1 and G16; ADR-037). An assessment's template carries finding
rules (authored in G14, see [ASSESSMENT_TEMPLATES.md](ASSESSMENT_TEMPLATES.md)). When the
assessment is submitted or approved, every rule is checked against the submitted answers, and a
rule that matches **proposes** a finding. A person triages each proposed finding: accepts it,
merges it into an existing finding, or dismisses it with a reason. Nothing becomes an issue, and no
risk is created or approved, without a person deciding. Findings, remediation actions and "propose
a risk" are the G11 records described in [FINDINGS_AND_REMEDIATION.md](FINDINGS_AND_REMEDIATION.md).

## When rules are evaluated

| Moment | What happens |
|---|---|
| Submission (`assessment.submitted`), including each resubmission after a return | every finding rule of the template version is checked against the answers in the submitted record version |
| Final approval (`assessment.approved`) | the same check against the approved record version; usually it confirms what the last submission found, because answers cannot change in review |

Each evaluation is audited on the assessment as `assessment.findings_evaluated` with the trigger,
the record version, the rules that matched and how many findings were created, still match, no
longer match or were already final.

**The rule.** A finding rule is a condition on answers in the template's closed grammar (answered,
is, includes, greater than, at least, less than, at most, before, after, combined with all, any and
not). Numeric thresholds are conditions on numeric and percentage answers, for example "Q5 is
less than 90". A rule belongs to a question:

- if that question was **not asked** (its own "asked when" condition, or its section's, was false),
  the rule is **skipped**, even if its condition would otherwise hold, and even if an answer is
  still stored from before the question was hidden;
- answers to questions that were not asked are treated as not answered wherever a condition reads
  them.

The same function (`matchingFindingRules` in `src/lib/template-logic.ts`) runs in the template
preview, in the "findings the answers would raise" list on each submission, and on the server, so
the three cannot disagree.

**One finding per rule per assessment.** A partial unique index (`Finding_one_per_assessment_rule`)
allows one generated finding per assessment and rule key. A resubmission or the approval pass never
creates a second finding for the same rule; it records on the existing one whether the rule still
matches and at which record version it was last evaluated. A rule that first matches on a later
submission proposes its finding then.

**Never withdrawn automatically.** A proposed finding whose rule no longer matches stays proposed,
marked "Rule no longer matched at submission N" (`finding.rule_no_longer_matches`), so a person
decides whether to dismiss it. Dismissed and merged findings are final and are not reopened if the
rule matches again; the evaluation counts them as final.

## What a proposed finding records

| Field | From |
|---|---|
| Title, severity, recommendation | the rule (title clipped to 200 characters) |
| Description | generated: the rule, template and version, the assessment and record version, the question and its prompt, the answer as shown, any other answers the rule read, and the condition in words |
| Source, source reference | Assessment; `ASM-… rule F1` |
| Assessment, rule key, question key | the assessment and the rule's question |
| Citation (`generation`) | a JSON snapshot in format `cyberrr-generated-finding` version 1: assessment number and title, template number, name, version and content hash, the rule (key, condition, severity, title, recommendation), the question (key, prompt, section, whether asked, the answer and how it was shown), other answers read, and the submission (record version, trigger, time) |
| Classification, business unit, legal entity, region | the assessment's |
| Date identified | the day of the evaluation (UTC) |
| Control links | a Related link to each organization control whose code the template maps to the rule's question, with the rationale "The template maps this control to question Qn." |
| Owner, target date | none until triage |

What generated a finding (assessment, rule, question, citation, the version it was generated from)
never changes (trigger). The finding page shows the citation in a panel **Proposed by an
assessment's finding rule**.

## Triage

| Outcome | Needs | Result |
|---|---|---|
| **Accept** | an owner (an active person in the organization, never defaulted), optionally a target date, the kind (finding or control deficiency), the severity (proposed by the rule, changeable) and a note | Open; the finding is then an ordinary G11 finding |
| **Merge** | an open or in-remediation finding the triager can see, and a reason of at least ten characters | Merged into that finding, final; the target's history records `finding.merge_received` and its page lists what was merged into it |
| **Dismiss** | a reason of at least ten characters | Dismissed in triage, final |

Who triages: holders of `finding.triage` (CISO, cyber risk manager, compliance manager), except the
people excluded when the finding was proposed: the submitter, the lead assessor, the active assignees,
everyone who saved an answer or provided requested evidence, and the assessment's owner; at the
approval pass also the people the review run excluded. The excluded people are stored on the
finding (`triageExcludedIds`, widened, never narrowed, by later evaluations while it is proposed)
and a check constraint refuses a triager among them. Each decision names the finding's row
version; a stale decision is refused.

**Before triage** a proposed finding cannot be edited, linked, remediated or closed, and no risk can
be proposed from it (service; triggers `remediation_finding_triaged` and `finding_link_triaged`).
**After acceptance** everything in G11 applies: link risks, controls, exceptions and assets; add
remediation actions; **Propose a risk**, which creates a **Draft, unassessed risk** through the
normal risk form and links it back. Triage never creates, scores or approves a risk; a proposed
risk becomes an approved enterprise risk only through the normal risk workflow. A control
deficiency accepted from an assessment has no control test, so it has no deficiency detail panel
or SOX classification (those come from failing control tests, G12). Exceptions are linked from the
finding, not created from it. Vendor risks wait for G21.

## Pages

| Page | Contents |
|---|---|
| `/assessments/findings` (Assessment Findings, `finding.view`) | the findings register fixed to findings from assessments, with presets Awaiting triage, Accepted and open, Dismissed, Merged and All, filters, an assessment filter (reached from an assessment's Findings tab and shown as a removable chip), column chooser and the audited CSV export of the same rows; a note when proposed findings are waiting for the reader's triage. No saved views |
| `/findings` | every finding, with a new Awaiting triage preset; proposed, dismissed and merged findings are not counted as open or past their target date |
| Assessment, Findings tab | the findings this assessment's rules proposed: rule, question, answer, severity, status, whether the rule still matches, the triage decision and whether a risk was proposed; hidden findings counted |
| Finding page | the citation panel and the triage forms, or why the reader cannot triage |
| My Work | **Findings to triage**: proposed findings the reader may triage, oldest first |

## Permissions

One permission (85 in total): `finding.triage`, any finding, for the CISO, the cyber risk manager
and the compliance manager. Seeing a proposed finding needs `finding.view` and the usual finding
visibility (clearance, scope, named parties).

## Audit

`finding.generated`, `finding.rule_no_longer_matches`, `finding.rule_matches_again`,
`finding.accepted`, `finding.merged`, `finding.merge_received`, `finding.dismissed`, and
`assessment.findings_evaluated`; each in the transaction of its change (generation in the
transaction of the submission or approval).

## Database

Migrations `20261219000000_finding_triage_enums` (adds Proposed, Dismissed and Merged to
`FindingStatus`; kept on rollback like earlier enum migrations) and
`20261219000100_finding_rules_runtime` (generation and triage columns on `Finding`, the partial
unique index, checks `Finding_generation_complete`, `Finding_triage_matches_status` and
`Finding_triager_not_excluded`, the extended `finding_integrity` trigger, and the triggers
`remediation_finding_triaged` and `finding_link_triaged`). The rollback
`prisma/rollback/20261219000100_finding_rules_runtime.sql` restores the G11 trigger and, before
dropping the columns, closes every proposed, dismissed or merged finding with a closure reason
naming the rule or the triage decision, so no finding is lost and none reads as open. See
[DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).

## Not yet built

See [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md): rules on the overall assessment score; creating an
exception or a vendor risk from a finding; saved views on Assessment Findings; reminders for
findings waiting for triage; re-evaluation when a template's rules change (an assessment is always
evaluated against its own template version).
