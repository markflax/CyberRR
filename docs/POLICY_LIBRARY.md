# Policy Library and approval workflows

Platform phase G5 ([GRC_PLATFORM_PLAN.md](GRC_PLATFORM_PLAN.md), sections 5.3 and 8 "G5");
decisions in ADR-026 of [DECISION_LOG.md](DECISION_LOG.md), which amends ADR-010. This document
describes what is built. Limitations are in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## What it is for

The Policy Library holds the organization's governed documents (policies, standards, procedures,
guidelines and technical baselines) with their versions. Each version is written as a draft,
approved by people other than its authors and owner, and published into force. The approval
routing comes from a workflow definition that governance can change by proposal and approval,
without a release. The Policy Library is the first record type routed by that engine; later
phases add others.

## Documents and versions

| Record | Holds | Identifier |
| --- | --- | --- |
| Policy document | Title, type, owner (a named business person), confidentiality | `POL-YYYY-NNNN` |
| Policy version | Text (Markdown), summary of changes, effective date, next review date, approval authority, audience, business units, geography | Version 1, 2, … within the document |

A version moves through these statuses:

| Status | Meaning | Content editable |
| --- | --- | --- |
| Draft | Being written | Yes |
| In review | Submitted; an approval run is in progress | Yes, but saving a change is a material change (below) |
| Approved | Every routed step approved; waiting to be published | No |
| Published | In force | No |
| Superseded | Replaced by a later published version | No |

A document has at most one open version (draft, in review or approved) and at most one published
version; both are unique indexes. Publishing an approved version supersedes the previous published
one in the same transaction. To revise a document in force, start a new version: it copies the
published version's content into a new draft, and it needs a summary of changes before it can be
submitted. Withdrawing a version in review or approved needs a reason and returns it to draft.

The document's own fields (title, type, owner, confidentiality) can be edited while no version is
in review or approved, because approval covers them.

## Submission rules

What a version needs before it can be submitted is one pure function,
`submissionProblems` in `src/server/domains/policy/rules.ts`, shown on the Versions tab and
enforced by the service:

- the fields the active workflow definition requires for submission (by default the text,
  effective date, next review date, approval authority and audience);
- an effective date that is not in the past (UTC calendar day), and a review date after it;
- a summary of changes on any version after the first;
- an approval authority that is one of the roles allowed to approve policies.

## Approval routing

The default definition, given to every organization:

| Stage | Step | Who decides | Applies when |
| --- | --- | --- | --- |
| 1. Compliance review | Compliance review | Compliance Manager or Cyber Risk Manager | Always |
| 2. Approval | Approval by the approval authority | The role chosen as the version's approval authority | Always |
| 2. Approval | CISO approval | CISO | The document is a Policy and its approval authority is not the CISO |

Stages run in order; the steps of a stage run in parallel. Each stage has a 10-day SLA and
escalates to the CISO. The approval authority can be the CISO, Cyber Risk Manager, Compliance
Manager, Risk Approver or Executive.

**Segregation of duties.** The submitter, the version's authors (the person who created the
version and its last editor) and the document owner cannot decide any step of the run. One person
decides at most one step of a run. This is enforced in the service, in the engine and by the
database (a CHECK constraint and a trigger on `ApprovalDecision`). A submission is refused when a
routed step has no active, non-excluded person holding an eligible role, and the message names the
step.

**What a decision binds to.** Submitting stores the version's material content (text, summary,
dates, authority, audience, business units and geography) as an immutable record version with its
SHA-256, together with the document's number, title, type, confidentiality and
owner. Each step and each decision names that record version and hash. The
decision form shows the record version and the start of the fingerprint, and the decider confirms
they reviewed it. If the content changed since the page was loaded, the decision is refused as
stale. A decision needs a rationale of at least 10 characters.

**Material change.** Saving a change to a version in review ends the run, invalidates its open
steps and returns the version to draft; it must be submitted again, which creates a new record
version and a new run. Saving without a material change is reported as "nothing changed". Adding
evidence does not change the content, so it does not invalidate decisions.

**Return.** An approver can return the version for changes instead of approving. The run ends and
the version goes back to draft.

**Escalation.** A step past its SLA is shown as overdue with its escalation roles, on the policy
page and on the approvals page of people holding those roles, who also receive an in-app reminder
when the scheduled job runs (G6, [MY_WORK_AND_NOTIFICATIONS.md](MY_WORK_AND_NOTIFICATIONS.md)).

**Delegation (G6).** A step can be decided under an approval delegation by someone who lacks the
step's role, on behalf of a delegator who holds it; neither may be an excluded party or an earlier
decider of the run. The step shows "on behalf of" before the decision and in the run afterwards.

**Acknowledgement (G6).** The Overview tab lets someone who manages the document ask people to
acknowledge the version in force; see [MY_WORK_AND_NOTIFICATIONS.md](MY_WORK_AND_NOTIFICATIONS.md).

## Workflow definitions (Administration > Workflow Definitions)

`/admin/workflows` lists, per record type, the definition in force, any pending proposal and the
history, with each version's change summary, proposer, decider, SHA-256 and the number of runs
routed with it.

- **Propose** (`workflow.manage`: CISO, Cyber Risk Manager, Compliance Manager): paste the JSON
  definition and a change summary. It is validated against the schema and against the record type:
  only known facts, roles allowed to approve the record type, known required fields, unique stage
  and step keys, at least one step without a condition, and the submitter always excluded. Only
  one proposal can be pending per record type.
- **Approve or reject** (`workflow.approve`: CISO), with a rationale. The decider is never the
  proposer (service and CHECK constraint). Approval makes the proposal the version in force and
  supersedes the previous one. Runs already in progress keep the definition version and steps they
  were routed with.

Conditions test the facts a policy version exposes: document type, classification, approval
authority, and whether it is the document's first version. Approvers are roles, or the role named
by the approval authority (`roleFromFact`). Named individual approvers and numeric thresholds are
not supported (ADR-026).

## Relationships

- **Controls** (Relationships tab): a document's managers link library controls that implement it.
  Links are audited and can be removed.
- **Exceptions:** an exception can name the published policy version it deviates from, in step 2
  of the exception wizard ("Policy Library document"). Only published versions of the same
  organization can be chosen (service and trigger). If the document later publishes a new version,
  the exception keeps the version it named and the page says it is no longer in force. The
  exception's existing free-text policy reference stays.
- **Evidence** (Evidence tab): supporting documents, consultation records, approval records and
  other supporting evidence attach to the open version (or the published one when none is open)
  through the [Evidence Library](EVIDENCE_LIBRARY.md). Evidence can be added while the version is a
  draft or in review and is frozen once it is approved. Up to 50 documents per version.

## Visibility and permissions

| Permission | Roles | Scope |
| --- | --- | --- |
| `policy.view` | Every internal role | Documents the person owns or created, or whose classification they are cleared for |
| `policy.manage` | CISO, Cyber Risk Manager, Compliance Manager | Any document |
| `policy.manage` | Security Analyst, Business Risk Owner, Control Owner | Documents they own or created |
| `policy.approve` | CISO, Cyber Risk Manager, Compliance Manager, Risk Approver, Executive | Steps naming one of their roles, never on their own document |
| `policy.export` | CISO, Cyber Risk Manager, Compliance Manager, Internal Auditor | The register's filter |
| `workflow.manage` | CISO, Cyber Risk Manager, Compliance Manager | Proposals |
| `workflow.approve` | CISO | Decisions on proposals |

Policies are organization-wide. Business unit, legal entity and region scope (G1) do not narrow
them: a version's business units and geography describe where it applies, not who may read it. A
document the reader may not see is reported as not found.

## Register, page and export

- `/policies`: the Policy Library register with search (number and title), filters (type, state:
  in force, not yet in force, in review, review overdue; classification; owner), column chooser,
  saved views and CSV export. A review date that has passed is shown as overdue; a missing review
  date is not.
- `/policies/<POL-…>`: tabs Overview (the version in force), Relationships, Evidence, Versions and
  approval (the open version, its submission issues, actions, the draft editor, every approval run
  with its steps and decisions, and all versions) and History.
- The approvals page (`/approvals`) lists the policy steps waiting for the signed-in person,
  linking to the policy page where the decision is made. There is no bulk approval.
- `GET /api/v1/policies/export`: CSV of the register under the same filter, audited as
  `policy.exported`. The policy text is not exported.

## Audit

Every mutation writes an audit event in its transaction: on the document (record type
`PolicyDocument`) `policy.created`, `policy.updated`, `policy.draft_saved`,
`policy.material_change`, `policy.version_started`, `policy.submitted`, `policy.step_approved`,
`policy.step_returned`, `policy.approved`, `policy.withdrawn`, `policy.published`,
`policy.control_linked`, `policy.control_unlinked`; evidence events on the version (record type
`PolicyVersion`); `policy.exported` (record type `PolicyLibrary`); and definition proposals and
decisions (record type `WorkflowDefinitionVersion`). The document's History tab shows its events
and its versions' events.

## Database

Migrations `20261209000000_policy_enums`, `20261209000100_workflow_engine` and
`20261209000200_policy_library`, with rollback SQL in `prisma/rollback/`. Details in
[DATABASE_SCHEMA.md](DATABASE_SCHEMA.md). The runtime role cannot update or delete record versions
or decisions, and cannot delete runs, steps, definitions, delegations, documents or versions.
Triggers allow only the lifecycle transitions above, keep approved content unchanged, and check
organization consistency on every link.

## Demo data

The demo seed adds four documents, written by the Cyber Risk Manager with compliance review by the
Compliance Manager: an Information Security Policy (owner the Chief Operating Officer, authority
CISO, in force), an Access Control Standard (owner the Identity and Access Lead, authority Risk
Approver, in force, implemented by three controls), a Vulnerability Management Standard (in review,
waiting for the CISO as approval authority) and an Acceptable Use Guideline (draft). All demo
content is labelled as demonstration data.
