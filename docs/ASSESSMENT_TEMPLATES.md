# Assessment templates and builder

Platform phase G14 (plan sections 4.1 and G14; ADR-035). The questionnaires that Blade 1
(Automated Risk Assessments) runs: templates with numbered versions, built in a form-based
builder, previewed in the browser with the server's own evaluator, and published by approval.
A published version never changes, so an assessment started against it (G15) is always read
against the questions, conditions and scoring that were approved.

Assessments are answered against templates since G15, and finding rules propose findings when an
assessment is submitted or approved since G16 ([ASSESSMENT_FINDINGS.md](ASSESSMENT_FINDINGS.md)).
Assessment scores are linked to the risk scoring model in G17.

## Templates and versions

| Record | Notes |
|---|---|
| Template (`TPL-YYYY-NNNN`) | name, assessment type, description, status (active or archived), the starter it came from, the version it was cloned from |
| Version (1, 2, 3…) | draft, in review, published or superseded; introduction; what the version changes; the record version and SHA-256 it was approved under |
| Section (S1, S2…) | title, description, order |
| Question (Q1, Q2…) | type, prompt, guidance, options, mandatory, weight, order, the question it follows up, the library item it came from |
| Condition | when a question is asked (`SHOW_WHEN`) and when it is required (`REQUIRE_WHEN`) |
| Scoring rule | yes/no, choice or band scoring for one question |
| Finding rule (F1, F2…) | condition on a question's answer, severity, title, recommendation |
| Control mapping | the organization controls a question asks about |
| Library question | category, type, prompt, guidance, options, scoring; retired with a reason |

Question types: yes or no, single choice, multiple choice, free text, number, percentage, date,
file attachment, evidence requirement. Choice questions need from 2 to 50 options, entered one per
line as `value | label`.

Lifecycle:

- **Draft.** The only state in which content changes. Every builder edit is a small separate
  action that checks the version's row version, so a stale form is refused rather than
  overwriting someone else's change.
- **In review.** Submitted for publication; nothing changes. Withdrawing it, or the approver
  returning it, takes it back to draft.
- **Published.** Approved. Its rows are its content and are immutable: the service refuses edits
  with a message saying what to do, and triggers on every content table refuse them in the
  database. One version per template is published at a time.
- **Superseded.** A later version was published. Still readable, previewable and clonable.

**New version.** Copies the latest published version into a draft with the same keys, rules,
control mappings and library links. Only one draft or version in review exists per template.
Submitting content identical to the published version is refused.

**Clone.** Copies a published or superseded version into a new template, which records the source
version; the source template lists its clones.

**Archive.** Needs a reason, is permanent, and is refused while a version is in review. An archived
template's versions stay readable and clonable; it takes no new version or edit.

## Conditions and follow-ups

A condition is a tree of **all of**, **any of** and **not** over clauses of the form "question,
comparison, value", at most four levels deep and twenty clauses. The comparisons offered depend on
the question type: is, is not, includes, does not include, greater than, at least, less than, at
most, before, after, answered, not answered.

- A comparison on an unanswered question is false; only "not answered" is true for it.
- A hidden question's answer does not count, so a question that depends on it is hidden too.
- A condition that refers to its own question, to an unknown question or option, or that would
  close a cycle is refused when it is set. A version with a cycle cannot be submitted.
- A condition may refer to a question in any section; the evaluator orders questions by their
  dependencies, not by position.

A **follow-up** is a question created under another one, with a condition on it from the start
(asked when the answer is "No" for a yes/no question, otherwise when it is answered). The
condition can be changed but not removed. A question that another question's condition,
follow-up or finding rule refers to cannot be removed until that reference is changed.

The evaluator (`src/lib/template-logic.ts`) is pure and imports nothing from the server. The
builder preview runs it in the browser and the server runs the same function when it checks a
version before publication.

## Scoring

Rule `weighted-average-v1`:

- each scored question gives a score from 0 to 100: a value for yes and one for no, a value per
  option (several choices are added and capped at 100), or bands of numbers
- the template score is the weighted average of the scored questions that are asked and
  answered, to one decimal, and lists its inputs
- when no scored question is answered the score is **not scored** (null), never zero

The template score is not a risk rating and does not use the risk scoring model.

## Finding rules and control mappings

A finding rule says which answers to a question indicate a finding, with its severity, title and
recommendation. Rules are authored and shown in the preview ("Findings these answers would
raise"). Since G16 a submitted or approved assessment proposes one finding per matching rule,
for a person to triage; a rule on a question that was not asked is skipped, in the preview as on
the server.

A question can be mapped to up to twenty organization controls. Seeing or changing the mappings
needs `control.view`; others see only how many controls are mapped.

## Starter templates

Eighteen starters ship in code (`src/server/domains/assessmenttemplate/starters.ts`), one per
assessment type except third-party risk (G23, with the vendor questionnaires) and threat
scenario (G35):

Enterprise cybersecurity risk, business application risk, cloud security risk, infrastructure
risk, data privacy risk, AI and machine learning risk, business continuity and disaster
recovery, ransomware readiness, identity and access management, data protection, mergers and
acquisitions, regulatory compliance, security architecture review, new technology deployment,
vulnerability risk, crown jewel, project security, control effectiveness.

Each is original writing with conditional and scored questions. None reproduces a licensed
questionnaire or a standard's text. Adding one creates a draft template labelled **"Starter
template, review before use"** until one of its versions is published. A unit test checks that
every starter is ready to publish and names no licensed questionnaire.

## Question library

Questions kept for reuse, with their options and scoring. Adding one to a draft copies it and
links the copy to the item; editing or retiring the item changes no template. Retired items are
listed but not offered to the builder. A builder question can be saved to the library.

## Approval

Submission checks the version first (the same checklist the builder shows): an introduction and
a summary of what the version changes, at least one section and no empty section, at least two
options on every choice question, valid conditions, follow-ups, scoring and finding rules, no
cycle, and content different from the published version. The workflow engine then
binds the run to a record version and its SHA-256 (ADR-026).

The default definition has one step for a CISO or cyber risk
manager holding `template.approve`. The approver may not be the submitter or an author of the
version: its creator and everyone with an audited content edit of that version. Approval
publishes the version and supersedes the previous one in the same transaction. Steps appear on
Approvals, in My Work and in the in-app reminders.

A published version's page recomputes the SHA-256 of its rows and shows whether it still matches
the approved hash.

## Pages

| Page | Who | What |
|---|---|---|
| `/assessments/templates` | `template.view` | templates with their published and open versions; create (with `template.manage`); the starter catalog |
| `/assessments/templates/TPL-…` | `template.view` | Overview (details, new version, clone, clones, archive), Versions, Approval (runs and decisions), History |
| `/assessments/templates/TPL-…/versions/N` | `template.view` | the version read-only: every condition, scoring rule, finding rule and mapping described in words; integrity check; clone |
| `/assessments/templates/TPL-…/versions/N/preview` | `template.view` | answer the questions in the browser and see which are asked, which are required and missing, the score with its inputs and the findings the answers would raise; nothing is stored |
| `/assessments/builder` | `template.manage` | drafts and versions in review |
| `/assessments/builder/{versionId}` | `template.manage` | the builder, the submission checklist, submit and withdraw |
| `/assessments/builder/library` | `template.manage` | the question library |

The builder is a form. Each section and question has **Up** and **Down** buttons named after what
they move ("Move Q3 up"), so the order can be changed from the keyboard; there is no drag and
drop. Each question opens in a disclosure with its own forms for the question, conditions,
scoring, finding rules, control mappings, follow-ups, saving to the library and removal.

## Permissions

| Permission | Roles | Allows |
|---|---|---|
| `template.view` | every internal role | read templates, versions, the preview and the history |
| `template.manage` | CISO, cyber risk manager, compliance manager | create, add starters, clone, build drafts, submit, withdraw, archive, maintain the question library |
| `template.approve` | CISO, cyber risk manager | decide publication steps |

External auditors and vendor respondents hold none. Every read and write is scoped to the
caller's organization; a template or version of another organization is reported as not found.

## Audit

Every mutation writes an audit event in the same transaction (record type `AssessmentTemplate`,
or `QuestionLibraryItem` for the library): `template.created`, `template.starter_added`,
`template.cloned`, `template.updated`, `template.archived`, `template.version_started`,
`template.version_updated`, `template.section_added`, `…_updated`, `…_moved`, `…_removed`,
`template.question_added`, `…_updated`, `…_moved`, `…_removed`, `template.condition_set`,
`template.scoring_set`, `template.finding_rule_added`, `…_removed`, `template.control_mapped`,
`…_unmapped`, `template.submitted`, `template.withdrawn`, `template.step_approved`,
`template.step_returned`, `template.published`, `template.library_item_created`, `…_updated`,
`…_retired`. Content events carry the version's id, which is how the authors of a version are
found.

## Database

Migrations `20261217000000_assessment_template_enums` and `20261217000100_assessment_templates`,
with rollback SQL in `prisma/rollback/20261217000100_assessment_templates.sql`. Protections, checked at start-up by `db-protections`:

- a trigger on every content table refuses changes unless the version is a draft of an active
  template in the same organization, and checks that mapped controls and library items belong to
  that organization
- a trigger on versions allows only the transitions above and sets publication fields once
- partial unique indexes: one open (draft or in review) and one published version per template;
  one workflow run in progress per version
- the runtime role has no DELETE or TRUNCATE on templates, versions and library questions, and no
  TRUNCATE on the content tables (deleting draft content is allowed; the trigger refuses it for
  anything else)
- `RecordVersion` and `WorkflowInstance` take a fourth subject (`templateVersionId`) in their
  exactly-one-subject checks

## Not yet built

Rules on the overall score, linking scores to the risk model
(G17), campaigns and schedules (G18), branching to whole sections, guidance by role,
translation, importing and exporting templates, saved views for templates, and third-party
questionnaires (G23). See `KNOWN_LIMITATIONS.md`.
