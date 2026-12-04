# Assessment records, responses and workflow

Platform phase G15 (plan sections 4.1 and G15; ADR-036). Blade 1 (Automated Risk Assessments)
runs the questionnaires published in G14 ([ASSESSMENT_TEMPLATES.md](ASSESSMENT_TEMPLATES.md)): an
assessment of a scope, answered by named people against one published template version, reviewed
and approved through the workflow engine, and kept so that what was approved can be read again
exactly as it was submitted.

An assessment (`ASM-YYYY-NNNN`) is not a risk assessment. A risk assessment scores one risk's
inherent, residual or target position ([RISK_METHODOLOGY.md](RISK_METHODOLOGY.md)) and is
unchanged. Since G16, submitting or approving an assessment proposes findings from its
template's finding rules, for a person to triage ([ASSESSMENT_FINDINGS.md](ASSESSMENT_FINDINGS.md)).
Assessments do not yet feed the risk register's scoring (G17).

## The record

| Group | Fields |
|---|---|
| Identity | number, title, template version (fixed at set-up), scoring model version (fixed at set-up), status |
| Scope | scope statement, business unit, legal entity, region, assets, business processes, data classification (also the record's confidentiality), crown jewel in scope, frameworks that apply (from those recorded as applicable in G10) |
| People | business owner, lead assessor, reviewers, creator, the people assignments name |
| Dates | start, due, reassessment (calendar days in UTC) |
| Content | assumptions, executive summary |
| Outcome | approved record version and SHA-256, approver and time, score and score rule, remediation note, closure, cancellation with reason, the assessment it reassesses |

The owner is one named business person, as on risks; the CISO is not a default owner. Reviewers
need a role holding `assessment.approve`. The lead assessor and anyone assigned cannot be named as
reviewers, and a reviewer cannot be assigned. The owner may be named but never decides a step
(see Review and approval).

## Lifecycle

| Move | From | To | Who |
|---|---|---|---|
| Launch | Draft | Assigned | `assessment.manage`; needs a lead assessor |
| First answer saved | Assigned | In progress | automatic |
| Submit for review | In progress | Submitted | the lead assessor or a manager, when the submission rules pass |
| Start review | Submitted | Under review | an eligible reviewer, or the first decision |
| Return, or request more evidence | Submitted, Under review | In progress | the reviewer deciding the current step |
| Withdraw | Submitted, Under review | In progress | the lead assessor or a manager, with a reason |
| Final approval | Under review | Approved | the last approval step |
| Remediation required | Approved | Remediation required | `assessment.manage`, with what is to be done |
| Close | Approved, Remediation required | Closed | `assessment.manage` |
| Cancel | Draft, Assigned, In progress | Cancelled | `assessment.manage`, with a reason |

The table is `LIFECYCLE` in `src/lib/assessment-records.ts`; a database trigger allows the same
moves. **Reassessment due** is shown, not stored: a closed assessment whose reassessment date has
come. **Start reassessment** (`assessment.manage`) creates one new draft from a closed assessment:
the scope, people, inventory and still-applicable frameworks are copied onto the template's
current published version and the active scoring model version. Answers are not copied. Only one
reassessment of an assessment may exist at a time (a cancelled one does not count).

## Assignments and delegation

The lead assessor or a manager assigns a section or a single question to a person who holds
`assessment.respond`. A question assignment wins over its section's; anything unassigned falls to
the lead assessor. Only that person saves the answer. An assignee may delegate their own
assignment to someone else; the lead assessor or a manager may delegate or revoke any. Each
reassignment keeps the old assignment as delegated or revoked, with who did it, when and why.
There is at most one active assignment per section and per question.

## Answers

The Questionnaire tab shows only the questions the template's conditions ask, with their
guidance. Each answer saves itself about 0.7 seconds after it changes and shows "Saving…",
"Saved" or the problem. Each answer has its own row version: if someone else saved the same
answer first, the save is refused, nothing is overwritten and the page asks for a reload. A note
can be kept with each answer. Clearing an answer stores an empty answer; answers are never
deleted. Answers are accepted only while the assessment is Assigned or In progress, and only from
the person the question falls to.

Attachment and evidence questions are answered by choosing documents linked on the Evidence tab.

## Submission rules

One function, `submissionIssues` in `src/lib/assessment-records.ts`, lists what stops
submission; the questionnaire shows it and the server refuses submission with the same issues:

- a required question that is asked (including one a condition makes required) has no answer
- an answer the template does not accept (wrong type, unknown option, out of range)
- an attachment answer names a document that is no longer linked
- an evidence request is still open
- a field the active workflow definition requires on submission is empty (by default the
  executive summary)

The server also refuses submission when a step of the run would have no eligible person left
after segregation of duties, naming the step and the roles it needs.

## Evidence and evidence requests

Documents are uploaded or linked from the evidence library on the Evidence tab, as evidence for
an answer, requested evidence or a supporting document, while the assessment is Draft, Assigned
or In progress. After submission the assessment keeps the documents it was submitted with.

An evidence request says what is needed, and optionally names a question and a due date. The lead
assessor or a manager can raise one while the assessment is open; a reviewer raises them with
**Request more evidence**. The person who answers the question, or the lead assessor, marks it
provided with a response and optionally a linked document (a request without a question is
provided by the lead assessor); the lead assessor or a manager can
cancel it with a reason. My Work lists open requests for the people who must provide them.

## Review and approval

Submission writes a record version of the whole assessment (set-up, template and scoring model
versions, every question with whether it was asked, its answer, the option labels shown, note,
answerer and score, the evaluation with its inputs and rule, the findings the answers would
raise, linked documents and evidence requests) with its SHA-256, and starts a run on the active
assessment definition (ADR-026). The default definition:

| Stage | Step | Who decides |
|---|---|---|
| Review | Assessment review | cyber risk manager or compliance manager |
| Approval | Assessment approval | risk approver or CISO, when no crown jewel is in scope |
| Approval | Crown jewel approval | CISO, when a crown jewel is in scope |

The submitter, every author (the lead assessor, active assignees, and everyone who saved an answer
or provided requested evidence) and the owner are excluded from every step. Each decision names
the submission it was shown and its hash; a decision on an older submission is refused. Decisions
are **Approve**, **Return** (back to the people answering, with a rationale) and **Request more
evidence** (a return with one to ten evidence requests; the assessment cannot be resubmitted until
each is provided or cancelled). Steps appear on Approvals, in My Work and in the in-app reminders.

Final approval stores the approved record version, its hash, the approver, the time, and the
score and rule read from that record version. None of them changes afterwards: a new template
version, a scoring change or a later edit does not recalculate an approved assessment. The score
is the template's weighted average (`weighted-average-v1`), shown with its inputs; a missing
score is shown as "Not scored", never as zero. It is not a risk rating.

## Registers and pages

| Page | Who | What |
|---|---|---|
| `/assessments/all` | `assessment.view` | All Assessments: presets Open, Mine, Submitted, Under review, Past due date, Reassessment due; filters; column chooser; saved views; CSV export (`assessment.export`) |
| `/assessments/new` | `assessment.manage` | set up an assessment on a published template |
| `/assessments/ASM-…` | `assessment.view` and record access | Overview, Questionnaire, Assignments, Evidence, Review and approval, Submissions, Findings (since G16, with `finding.view`), History and comments |
| `/assessments/ASM-…/submissions/N` | as above | one submission read-only: its answers, evaluation, documents, requests, decisions and hash |
| `/assessments/history` | `assessment.view` | Assessment History: every submission and how its run ended |
| `/controls/assessments` | `assessment.view` | Control Assessments: All Assessments preset to control effectiveness assessments |

Comments (including reviewer comments) are on History and comments, from anyone who may answer,
review or manage the assessment. Assessments are found by global search and by number.

## Permissions

| Permission | Roles | Allows |
|---|---|---|
| `assessment.view` | every role that holds `risk.view` | open the registers; each assessment is then checked for clearance, scope and named-party access |
| `assessment.manage` | CISO, cyber risk manager, compliance manager (any); risk assessor (assessments they are named on) | set up, edit, assign, delegate, revoke, launch, withdraw, close, record remediation, cancel, reassess |
| `assessment.respond` | the managers above, risk assessor, security analyst, business risk owner, control owner, treatment owner, legal reviewer, finance reviewer, control tester, vendor manager, procurement, privacy officer (always party-scoped) | answer the questions that fall to them, delegate their assignments, provide requested evidence |
| `assessment.approve` | CISO, cyber risk manager, compliance manager, risk approver | decide review and approval steps |
| `assessment.export` | CISO, cyber risk manager, compliance manager, internal auditor | export the register |

External auditors and vendor respondents hold none. Named parties of an assessment are its owner,
lead assessor, creator, reviewers and everyone ever assigned. An assessment of another
organization, or one the caller may not see, is reported as not found.

## Audit

Every mutation writes an audit event in the same transaction (record type `Assessment`):
`assessment.created`, `…updated`, `…launched`, `…assigned`, `…delegated`,
`…assignment_revoked`, `…answer_saved`, `…summary_updated`, `…evidence_requested`,
`…evidence_provided`, `…evidence_request_cancelled`, `…submitted`, `…review_started`,
`…step_approved`, `…step_returned`, `…more_evidence_requested`, `…returned`, `…approved`,
`…withdrawn`, `…remediation_required`, `…closed`, `…cancelled`, `…reassessment_started`. The
export writes `assessment.exported` (record type `AssessmentRegister`) with the filters and row
count. Evidence links and comments are audited by their own domains.

## Database

Migrations `20261218000000_assessment_enums` (kept on rollback) and `20261218000100_assessments`,
with rollback SQL in `prisma/rollback/20261218000100_assessments.sql`. Protections, checked at
start-up by `db-protections`:

- checks on text lengths, launch, approval fields and outcome fields
- triggers: the lifecycle and frozen fields of an assessment (an approved score never changes);
  reviewers, assets, processes and frameworks of the same organization; assignments to sections
  and questions of the assessment's template version; answers only while Assigned or In progress;
  evidence requests on questions of the template version; a workflow run on an assessment uses the
  assessment record type
- partial unique indexes: one active assignment per section and per question, one run in progress
  per assessment, one reassessment per assessment
- `RecordVersion`, `WorkflowInstance`, `Comment` and `EvidenceLink` take a fifth subject
  (`assessmentId`) in their exactly-one-subject checks
- the runtime role has no DELETE or TRUNCATE on assessments, assignments, answers and evidence
  requests, and no TRUNCATE on the reviewer, asset, process and framework links

## Not yet built

Links to risks and the risk scoring model (G17; risks are proposed from accepted findings since
G16), the Blade 1 overview, campaigns and schedules (G18),
assignment to a role or group, email or Teams notifications (`NOTIFY_EMAIL_ENABLED` and
`NOTIFY_TEAMS_ENABLED` stay off), importing answers, and third-party questionnaires (G23). See
`KNOWN_LIMITATIONS.md`.
