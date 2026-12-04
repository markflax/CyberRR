# User Guide

What you can see and do depends on your role. If an action described here is missing from your
screen, your role does not include it.

## Signing in

Use your organization's Microsoft sign-in. In a development environment the sign-in page instead
lists demo personas to choose from.

## Search and the command palette

Press **Ctrl+K** (Cmd+K on a Mac) anywhere, or choose **Search records and pages…** in the
header, to open the command palette.

- With nothing typed it lists pages from your menu; typing filters them by name.
- From two characters it also finds risks, exceptions, policies, controls, evidence documents,
  assets and business processes by identifier (for example `CYB-2026-0001`, or just `2026-0001`),
  title or name, or words in their description. Each word you type must start a word in the
  record, so `ransom` finds "ransomware". Up to five records of each type are shown, best match
  first.
- Use the **Up** and **Down** arrow keys to choose a result and **Enter** to open it, or click it.
  **Escape** closes the palette.
- You only ever see records you could open from their register. Nothing tells you about records
  you cannot see, so "No records you can see match this search" does not mean none exist.
- Searches are not recorded in the audit history. Each register still has its own search box and
  filters for longer lists.

See [GLOBAL_SEARCH.md](GLOBAL_SEARCH.md) for exactly what is searched.

## Executive Dashboard

Shows the current position of the register. Each tile is a count of risks.

- Select a tile to open the register filtered to exactly the risks behind the number.
- Each tile explains its definition, how it is calculated, its source, the period it covers and
  when it was last updated.
- Three heat maps show inherent, residual and target positions. Select a cell to list its risks.
- Metrics that have no data source yet are listed as unavailable with the reason. They are not
  shown as zero.
- "No approved assessment" counts risks whose exposure is unknown. They are not low risks.
- The filter bar narrows every figure to a business unit, legal entity, geography, risk category,
  severity (residual rating) or owner. Select **Apply filters**; the tiles, heat maps and the
  category table change, and selecting any of them opens the register with the same filters. A
  tile that cannot use a filter says so (for example "Critical residual" with severity High), and
  the bar lists filters no figure on the page can use. **Clear** removes them. A filtered
  dashboard is a link you can bookmark or share; the person opening it sees only what they may.
- The warning about risks hidden by your access counts the whole register, whatever filters you
  apply.

## Exception Overview

Under **Risk Management → Exception Management → Exception Overview**, for anyone who can view
exceptions. Every figure counts only the exceptions you may see, works out status from today's
date, and opens the register showing exactly those exceptions.

- **Authorization position**: active (valid today), requests awaiting a decision, renewals
  awaiting a decision, expired and not resolved, expiring in 30 days, periodic review overdue.
- **Exposure of active exceptions**: critical and high residual, outside appetite and outside
  tolerance, emergency, crown jewel scope, SOX relevant, and exceptions whose linked risk needs
  reassessment.
- **Rates and timing**: closed on time, renewed at least once, renewed more than once, average age
  and average approval turnaround. A rate shows its numerator and denominator, and each opens its
  own list; a rate with nothing to count shows "—", not 0%. An average shows how many exceptions
  it covers.
- **Charts**: by status, requests by month, active exceptions by business unit and residual
  rating, by age, by residual likelihood and impact, by geography and by category. Select a bar,
  point, segment or marker to open its exceptions, or **Show as a table** for the numbers.
- **Filters**: as on the executive dashboard, plus a period or dates. The date range applies to
  the closure rate (closure date), the approval turnaround (approval date) and the request trend
  (request date); every other figure is today's position and says the date range is not applied.
  Risk category does not apply to exceptions, which have their own categories.
- Figures that cannot be calculated yet (compensating control failures, remediation completion,
  validity on a past date, a breakdown by policy) are listed as unavailable, not as zero.

## Cyber Risk Register

Search, filter, sort and page through risks. The address bar holds the current view, so a link
can be shared. **Export CSV** downloads the current filter (if your role allows) and is recorded
in audit history.

**Columns** (above the table) chooses which columns to show; the risk ID is always shown. Tick
the columns you want and choose **Show columns**, or **Default columns** to go back. The choice
stays in the address while you sort, filter and page, and is saved with a view. Hiding a column
does not filter anything, and the CSV export always has every column. The exception register has
the same control.

### Saved views

Above the filters, **Your saved views** lists the views you have saved. Set the filters, sort
order and columns you want, type a name, and choose **Save view**. Choosing a saved view later
restores them, and the register shows what matches now. Views are yours alone; nobody else can
see, use or delete them, and you can keep up to 25 on each register. Names must be unique to you on
that register, ignoring capitals. The Exception Register has its own saved views, kept apart from
the risk register's; the preset exception lists (My Exceptions, Expiring, Overdue) do not offer
them. To remove a view, choose its **×** and confirm. To change one, save the new
filters under a new name and delete the old one. A view never widens what you can see: the
register applies your own access every time. Saving and deleting a view are recorded in audit
history, including the filters and any search text.

## My Work

**My Work** (`/workspace`, called My Workspace before; open to everyone) lists your own work, each
list read live from the module that owns it:

- **Notifications**: your five newest unread notifications. The bell in the top bar shows how many
  are unread and opens the full inbox.
- **My approvals**: risk assessments you may decide now (never one you assessed, submitted or own
  the risk of, and only at the authority your role carries) and ones you submitted; exception
  approval steps you may decide, with their target date; and policy approval steps you may decide,
  including steps escalated to your role and steps you may decide on someone's behalf under a
  delegation. Decide them on the **Approvals** page or the record's page.
- **Policy acknowledgements**: policies in force you have been asked to read, with the due date.
  Press **I have read and acknowledge it**; it is recorded once.
- **My risks**: open risks where you are the accountable owner, executive sponsor or risk
  manager, with how you are named. A risk with no approved assessment is shown as unassessed,
  not low, and is counted separately. A risk outside appetite is counted even if its strategy is
  Accept.
- **My assessments**: drafts you are working on, assessments you submitted that await a
  decision, and assessments that were returned for rework.
- **My treatments**: treatments you own that are not finished, marked overdue or due soon, and
  completed treatments waiting for you to validate (never your own, or ones you reported).
- **My remediation actions**: remediation actions you own that are not finished (overdue first),
  and actions reported complete that you may validate (never one you own or reported).
- **My findings**: open findings you own, with how many are past their target date.
- **Findings to triage**: findings an assessment proposed that you may accept, merge or dismiss
  (shown to the CISO, cyber risk managers and compliance managers).
- **My exception deadlines**: exceptions you requested, own or assessed that expire soon, have
  expired in the last 30 days, or have a review due.
- **Evidence expiring**: evidence documents you own expiring within 30 days or recently expired.
- **Policy reviews due**: policy documents you own due for review within 30 days or overdue.
- **Approval delegations**: if you approve policies, you can delegate your policy approvals while
  you are away, to someone who can approve policies themselves, for up to 90 days. Either of you
  can revoke it. Neither of you can decide a version you submitted, wrote or own. Risk and
  exception approvals are not delegated.

The risk, assessment and treatment lists appear to roles that can see the register. Each list shows
up to 25 items (deadlines up to 100) and always gives the full count. Work on a record you are not
cleared to see is not shown.

## Notifications

The **Notifications** page has your inbox and your preferences. Notifications are reminders created
by the platform's scheduled job, so they can arrive some minutes after the event; My Work is always
current. Each names the record by its identifier and a date, not its content. Opening one marks it
read. On **Preferences** you can turn each kind of reminder off. Email and Teams are not enabled on
this installation unless your administrator has turned them on.

## Creating a risk

**New risk** asks for a title, category, date identified and the four parts of the risk statement:

| Field | Example |
|---|---|
| Threat or condition | a ransomware group exploiting an unpatched remote access gateway |
| Risk event (a noun phrase) | encryption of the booking platform and its databases |
| Affected asset or process | event booking and scheduling |
| Business consequence | inability to deliver events and loss of revenue |

The platform assembles these into one sentence. The risk is saved as a Draft with a permanent
identifier such as `CYB-2026-0042`.

## Assigning an owner

A risk needs an accountable business owner before it can leave Draft. The owner is a named
person in the business, chosen deliberately; there is no default. After an owner is assigned,
**Move to Identified** makes the risk active.

## Assessing a risk

**Start assessment** opens a 13-step wizard. Your work is saved as a draft as you go and you can
leave and return.

In outline: confirm the scenario and context; rate inherent likelihood and impact (per impact
dimension) with rationale; select the controls that address the risk and rate each one's design
and operating effectiveness, naming the evidence (choose a document held in the Evidence Library
for that control, or type a reference); rate residual likelihood and impact with
rationale; see the comparison with appetite; choose a treatment strategy and, unless accepting,
the action, owner, due date and target risk; state your confidence, overall rationale and next
assessment date; review and submit.

Things the wizard will insist on:

- Residual risk is your judgment of exposure with controls as they actually operate. It is not
  calculated from inherent risk.
- Residual cannot be higher than inherent.
- To rate residual lower than inherent, at least one control must be effective or partially
  effective in both design and operation, with evidence named. Otherwise you must record why.
- Dates for treatment and next assessment must be in the future.

The final step lists anything still missing and which step fixes it.

## Appetite

After residual risk is rated, the platform compares it with the approved appetite and
tolerance and shows one of: within appetite, outside appetite, outside tolerance, or not
evaluated. Choosing to accept a risk does not change this result, and accepted risks continue to
appear in breach counts.

## Approvals

Submitted assessments appear under **Approvals**. An approver can approve, or return the
assessment with a reason.

- You cannot approve an assessment you performed or submitted, or one for a risk you own.
- A Critical residual rating, or a position outside tolerance, needs the CISO.
- If you cannot decide a request, the page says why.

On approval the risk shows its new position, the previous approved assessment is kept as
history, and a treatment record is created unless the strategy is Accept.

Policy approval steps waiting for you are listed under **Policy approvals** on the same page.
Each links to the policy, where you read the version and decide it.

Control mapping steps waiting for you are listed under **Control mapping approvals**. Each links to
the mapping, where you decide it on the **Approval** tab.

Statement of Applicability steps waiting for you are listed under **Statement of Applicability
approvals**. Each links to the statement's **Approval** tab.

Assessment review and approval steps waiting for you are listed under **Assessment reviews and
approvals**. Each links to the assessment's **Review and approval** tab.

## Risk detail

Tabs: Overview, Assessment, Controls, Treatment, Approvals, Assets and Processes, Exceptions and
Activity. **Assets and Processes** lists the inventory records the risk affects that you can see,
and how many more are linked but not visible to you. If you may edit the risk and it is not closed
or archived, choose an asset or process under **Link an asset** or **Link a business process**
and **Link**, or remove a link with the cross beside it. You can link only records you can see,
and not retired ones. The free-text "affected asset or process" in the risk statement is kept as
written. Activity is
the audit history for that risk, with comments in the same timeline. If your role allows (the
CISO, Cyber Risk Managers and Risk Approvers on any risk you can see; risk analysts, business
risk owners and risk assessors on risks they are named on), **Comments** lets you add a note.
Comments are part of the record: they cannot be edited or removed; to correct one, add another. Exceptions lists the policy exceptions linked to the risk that
you can see, and how many more are linked but not visible to you; **Request exception** starts
an exception request linked to the risk.

## Exception Management

Under **Risk Management → Exception Management**. An exception is an approved, time-limited
deviation from a security policy or standard. Full description:
[EXCEPTION_MANAGEMENT.md](EXCEPTION_MANAGEMENT.md).

**Requesting.** Choose **Create Exception** (or **Request exception** on a risk), give a title
and category, then complete the seven steps. **Save and continue** saves each step; you can leave
and come back with **Continue editing** on the exception. The last step lists anything still
missing and links to the step that fixes it. The risk assessment step is completed by the cyber
risk team or a risk assessor if your role cannot assess.

**What you assess.** Inherent risk (no compensating controls), current residual risk (with the
controls in place today), projected residual (once planned controls are in place) and target
(after remediation). Each is rated separately. Current residual can be lower than inherent only
if a compensating control is in place and effective or partially effective, with evidence, or
you write an override rationale. The longest period you can request depends on current residual:
365 days for Low, 180 for Moderate, 90 for High, 30 for Critical.

**Approval.** After you submit, a Cyber Risk Manager or the CISO gives security concurrence, then
the accountable risk owner accepts the risk. A High residual also needs a Risk Approver or the
CISO, and a Critical residual or one outside tolerance needs the CISO. Nobody can approve an
exception they requested, submitted or assessed, and nobody can decide two steps. Approvers can
ask you for information; you edit and resubmit, and if you changed anything that matters,
approval starts again. An approver can shorten the period or add conditions, not extend it.

**Validity.** An approved exception is **Active** from its effective date and **Expired** the day
after its expiration date, and the **Valid** badge says whether it authorizes the deviation
today. Accepting an exception does not change its appetite status and does not change any linked
risk.

**After approval.** The requester or exception owner can **Request renewal** before the exception
expires: you explain why more time is needed and the progress made, update the request in the
wizard and submit it; it is approved like the original (by the CISO from the third renewal) and
the current authorization stays in force meanwhile. **Record review** records a periodic review
(a Cyber Risk Manager, the CISO, or an analyst, business risk owner or control owner who is a
party to the exception). **Request closure** says the deviation
has been remediated, with evidence; a Cyber Risk Manager or the CISO who did not request it
validates the closure or returns it. A Cyber Risk Manager or the CISO can **Suspend** and
**Reinstate** an exception (its expiry does not move), and the CISO alone can **Revoke** it. An
**emergency exception** (tick the box when creating it) is approved by the CISO alone for at most
72 hours and then reviewed retrospectively; it cannot be renewed. The **Renewals and Reviews**
tab shows the authorization periods, renewals and reviews.

**Related Records** lists the linked risks you can see and says how many more are linked but
not visible to you. **Activity** is the exception's audit history with its comments.

**Lists.** Exception Register (search, filters, columns, saved views, CSV export), My Exceptions, My Approvals (steps
waiting for you; the menu shows how many), Expiring Exceptions (next 30 days), Overdue Exceptions
(expired, or with a review overdue), Renewal Requests, Risk Acceptance Records, and Audit History
for oversight roles. A risk whose linked exception carries more risk than the risk's own
assessment shows a **Reassessment required** banner until it is reassessed. The Governance
**Approvals** page links to My Approvals when exception steps are waiting for you.

## Working a treatment

On the Treatment tab of a risk, each treatment shows its status, owner, original and current due
date, and any due date changes with their reasons. The buttons shown are the ones you are
allowed to use.

| Action | Who | What it needs |
|---|---|---|
| Start work | the treatment owner, or someone who can edit the risk | nothing |
| Report complete | the same | what was done, and an evidence reference |
| Validate completion, or reject it | CISO, Cyber Risk Manager or Risk Approver, but not the treatment owner and not whoever reported completion | what was checked, or why it is not accepted |
| Change due date | someone who can edit the risk, but not the treatment owner | a future date and a reason; the original date is kept |
| Cancel treatment | the same | a reason |

"Reported complete" is the owner's own statement and is shown as awaiting validation until
someone else validates it. When all of a risk's treatments are reported complete the risk moves
to Validation; when none are open or awaiting validation it moves to Monitoring.

Finishing a treatment does not change the risk rating or its appetite status. Those change only
when a new assessment is approved, so a risk that was outside appetite stays in the breach
counts until it is reassessed.

## Findings

**Findings** (`/findings`, under Risk Management) lists findings from assessments, control tests,
vendors, audits, monitoring and manual review, with presets (Open, Past target date, Mine, Control
deficiencies), filters, saved views and CSV export. **New finding** records one: a title, source,
severity, description and, optionally, root cause, business impact, recommendation, owner and
target date. Severity is how serious the finding is; it is **not a risk rating** and is never used
in a score.

On a finding's page:

- **Relationships** links risks, controls, exceptions and assets by their number or code. You need
  to be able to see the record you link. Links to records you cannot see are counted, not shown.
- **Propose a risk** opens the risk form prefilled from the finding. Check and complete it, then
  save: the risk is created as a **Draft with no assessment**, shown as unassessed, and linked to
  the finding as "Risk proposed from this finding". That link cannot be removed. The same link
  is on an exception's Related Records tab ("propose a risk from EXC-…").
- **Remediation** lists the finding's actions. **Close finding** needs every action validated or
  cancelled and a reason; **Reopen** needs a reason. Closing a finding never changes a risk.

### Findings proposed by an assessment

When an assessment is submitted or approved, its template's finding rules are checked against the
answers. Each rule that matches proposes one finding, shown as **Proposed, awaiting triage**, with a
panel citing the rule, the question and the answer. Resubmitting never adds a second finding for
the same rule; if the rule no longer matches, the finding says so. **Automated Risk Assessments →
Assessment Findings** lists findings from assessments (presets: Awaiting triage, Accepted and open,
Dismissed, Merged, All), the assessment's **Findings** tab lists the ones it proposed, and My Work
lists the ones waiting for you.

The CISO, a cyber risk manager or a compliance manager triages a proposed finding, unless they
submitted, answered or own the assessment:

- **Accept finding**: choose the owner, and optionally a target date, the kind (finding or control
  deficiency), the severity and a note. It becomes an Open finding you can link, remediate and
  propose a risk from. The proposed risk is a Draft with no assessment, as above.
- **Merge into an existing finding**: give the number of an open finding you can see and why it is
  the same issue.
- **Dismiss**: say why it is not a finding.

Merged and dismissed findings are final. Until a proposed finding is accepted it cannot be edited,
linked or remediated. Details are in [ASSESSMENT_FINDINGS.md](ASSESSMENT_FINDINGS.md).

## Remediation actions

**Remediation Actions** (`/remediation`) lists the actions of every finding and exception you can
see, and actions you own, with presets (Unfinished, Overdue, Mine, Awaiting validation). Under
Exception Management, **Remediation Plans** shows the actions of exceptions only. An exception's
own Remediation tab has its remediation plan.

| Action | Who | What it needs |
|---|---|---|
| Start work | the action owner, or a CISO, Cyber Risk Manager or Compliance Manager | nothing |
| Report complete | the same | what was done, and an evidence reference; every action it depends on validated or cancelled |
| Validate completion, or reject it | CISO, Cyber Risk Manager or Compliance Manager, but not the action owner and not whoever reported completion | what you checked, or why it is not accepted |
| Change due date | CISO, Cyber Risk Manager or Compliance Manager, not the owner | a future date and a reason; the original date is kept |
| Cancel | the same | a reason |
| Add a dependency | the same | the action number it depends on; a dependency that would form a loop is refused |

Estimated cost and estimated risk reduction are labelled as estimates and never change a score.
Validating an action does not change a risk's rating; only an approved assessment does.

## Closing and reopening a risk

Close a risk only when the exposure no longer exists, for example because the system was
retired. An accepted risk still exists and stays open. The CISO can close a risk that is in
Monitoring with no unfinished treatments, giving a reason; the CISO cannot close a risk they
own. A closed risk is kept with its history, cannot be edited or assessed, and is left out of
the register and of every open-risk count. To see closed risks, filter the register by
lifecycle state Closed or use the "Closed risks" dashboard metric.

The CISO or a Cyber Risk Manager can reopen a closed risk with a reason. It returns to
Assessment, counts as open exposure again straight away, and shows its last approved rating
until a new assessment is approved.

## Importing risks from CSV

Cyber Risk Managers and the CISO can import a batch of risks from the register with
**Import CSV**. Download the template first; it has one example row that imports cleanly.

1. Choose a `.csv` file of at most 500 risks. The page checks it straight away and lists every
   problem with its line and column. Nothing is saved at this stage.
2. Fix the problems in your spreadsheet, save as CSV, and choose the file again.
3. When the check reports no problems, **Import** creates every risk, or none if anything went
   wrong.

Each imported risk is a Draft with no assessment, so it shows Unassessed until it is assessed.
An owner is optional; if you give one by email it must be an active Business Risk Owner,
Executive or CISO. Names for categories, business units, regions and legal entities must match
exactly; the page lists them. The same file cannot be imported twice, so correct a file rather
than re-importing it. Imports are recorded in Audit History with the file name and the risk
numbers created.

## Asset Inventory and Business Processes

Under **Organization Context**. Every internal role can open them; you see the records within
your clearance and access scope, plus those you are named on.

**Asset Inventory** lists applications, systems, infrastructure, cloud resources, data stores and
endpoint groups. Filter by kind, data classification, status, owner, business unit or region, or
choose **Show crown jewels only**. Saved views, the column chooser and **Export CSV** work as on
the risk register. **New asset** (CISO, Cyber Risk Managers and Platform Administrators; risk
analysts and business risk owners can edit records they own or created) asks for a name and a
kind; everything else is optional:

- **Crown jewel**: the asset is among the organization's most important.
- **Data it holds or processes**: the classification of the data. Leave it blank if nobody has
  established it; it is then shown as "Not recorded", never as low.
- **Record confidentiality**: who may see this inventory record (Internal by default).
- **Business owner**, **Technical owner**, **Business unit**, **Legal entity**, **Region**.

An asset's page shows its summary and, under **Relationships**, the risks it is linked to, the
business processes that depend on it and the exceptions whose scope names it, each with a count of
linked records you cannot see. **History** shows changes and comments. To take an asset out of use
choose **Retire asset** and say why; a retired asset keeps its links but cannot be edited or newly
linked until it is reactivated. Assets are never deleted.

**Business Processes** works the same way and adds a stated **Business criticality** and stated
**Recovery time objective** and **Recovery point objective** in minutes. They are what the
business has stated, not measured or tested values. On a process's **Relationships** tab, link the
assets it depends on.

### Importing assets from CSV

Cyber Risk Managers, the CISO and Platform Administrators can import assets from the asset
register with **Import CSV**, in the same way as risks: download the template, choose a `.csv` file
of at most 500 assets, fix every problem listed with its line and column, then **Import** creates
every asset or none. Columns: `name` and `kind` (required), `description`, `crown_jewel` (yes or
no), `data_classification`, `classification`, `business_owner_email`, `technical_owner_email`,
`business_unit`, `legal_entity`, `region`, `source_record_id`, `observed_at` (YYYY-MM-DD) and
`confidence`. Imported assets are marked as coming from a CSV import and as unverified. The same
file cannot be imported twice, and a `source_record_id` already imported is refused, so an import
adds assets and never changes existing ones. If your access is limited to some business units,
every row must name one of them.

### Exceptions

An exception's scope item may name an inventory asset you can see, next to its text identifier.

## Organization Structure

Under **Administration**, for Platform Administrators with access to the whole organization. Add
and rename legal entities, regions and business units, and place a business unit in a legal entity
and a region. Every change needs a reason and appears in Audit History. Names must be unique,
ignoring capitals. Entries cannot be deleted, because risks, exceptions, assets and access
assignments refer to them. Placing a business unit in a region changes what people limited to that
region can see, from their next page load.

## Policy and Control Mapping

The sidebar group **Policy and Control Mapping** holds the policy, control, framework and evidence
work. Its tabs are Policy Library, Control Library, Framework Library, Framework Mapping, Evidence
Library, Policy Exceptions (exceptions that name a library policy they deviate from), Compliance
Obligations and Change History (the audit history of controls, policies, evidence, frameworks,
mappings, obligations and statements of applicability, for roles that can read audit history),
Overview, Statement of Applicability (G13), Control Testing and Control Deficiencies (G12). The
Control Assessments tab appears when it is built.

## Control Library

**Policy and Control Mapping → Control Library** lists every control in the organization, with
search, filters (domain, control type, nature, automation, implementation, frequency, key
control, SOX relevant, owner, and where it applies), column chooser, saved views and export (CISO,
Cyber Risk Manager, Internal Auditor, Compliance Manager). A value that was never entered shows
as "Not recorded", and you can filter for it. See [CONTROL_LIBRARY.md](CONTROL_LIBRARY.md) for
the full rules.

- **Adding and editing.** The CISO, a Cyber Risk Manager or a Control Owner can add a control
  (**New control**) and edit any control: domain, category, type, nature, automation,
  implementation, owner, operator, business owner, operating and testing frequency, maturity, how
  it is implemented and the evidence expected. Fields you leave empty are saved as not recorded.
  If someone else changed the control while you were editing, your save is refused; reload and
  reapply.
- **Key control and SOX relevance.** Only the CISO, a Cyber Risk Manager or a Compliance Manager
  can set these, with **Change designation** on the control's Overview tab and a reason.
- **Where it applies.** On the Relationships tab, add the business units, legal entities,
  geographies or assets the control applies to. No entries means this is not recorded, not that
  it applies everywhere.
- **Compensating controls.** On the Relationships tab, record another control that is relied on
  where this one is weak, with the reason. Two controls cannot compensate for each other. This
  does not change any assessment.
- **Policies, risks and exceptions.** The Relationships tab also lists the policies the control
  implements (linked from the policy), the risks that rely on it (from their assessments) and the
  exceptions that name it. Records you may not see are counted, not named.
- **Reassigning owners.** On the register, select controls with the checkboxes, open **Reassign
  owner of selected controls**, choose the new owner and give a reason. Either all selected
  controls change or none do: if someone changed one of them since the page loaded, reload and
  select again.
- **Evidence.** The Evidence tab says whether current design and operating evidence is held
  (present, not scanned, expired, rejected in review, or missing); this is not a conclusion that
  the control works. If you manage controls you can add a document there or link one already in
  the library.

## Evidence Library

**Policy and Control Mapping → Evidence Library** lists the evidence documents you may see: those you
uploaded or own, and those supporting a record you can see, within your clearance. Each document
has an `EVD-` number, its catalog (type, source system, collection method, when collected, owner,
reporting period, valid until; anything not recorded says so), its review state and its expiry.
Filter by type, review, expiry, the kind of record it supports, owner and status, save views, and
export (CISO, Cyber Risk Manager, Compliance Manager, Internal Auditor).

A document's page shows its catalog, versions and downloads, reviews, the records it supports
that you can see (and how many others exist, without naming them), and its history.

- **Reuse.** One document can support several records. Link it from a record's evidence tab
  ("Link existing evidence") or from the document's **Supported records** tab, choosing what it
  is for on that record. A document classified below the record is refused: add a version at
  the record's classification first. Links are not removed.
- **Review.** A Cyber Risk Manager, the CISO, a Compliance Manager, a Risk Assessor or a Control
  Tester who did not upload the latest version can accept or reject it; a rejection needs a
  reason. Reviews are kept and cannot be changed. A new version starts unreviewed.
- **Expiry.** A document is expired from the day after its valid-until date and "expiring" within
  30 days of it. Expired and rejected documents do not count towards required evidence.
- **Closed records.** Once a document supports a closed exception or a submitted assessment, it
  takes no new versions. Add a new document instead.

## Policy Library

**Policy and Control Mapping → Policy Library** lists the policies, standards, procedures, guidelines and
technical baselines you may see: those you own or created, and those within your clearance.
Filter by type, state (in force, not yet in force, in review, review overdue), classification and
owner, save views, and export (CISO, Cyber Risk Manager, Compliance Manager, Internal Auditor).
See [POLICY_LIBRARY.md](POLICY_LIBRARY.md) for the full rules.

- **Writing.** The CISO, a Cyber Risk Manager or a Compliance Manager can create a document; a
  Security Analyst, Business Risk Owner or Control Owner can manage documents they own or created.
  **New policy document** asks for the title, type, owner (a named business person) and
  confidentiality, and creates an empty first draft. On the **Versions and approval** tab, write
  the text, choose the effective and next review dates, the approval authority, the audience and,
  if it applies only to some, the business units and geography. The tab lists what is still
  missing before you can submit.
- **Approval.** **Submit for approval** sends the version to a compliance review, then to the
  approval authority you chose, and also to the CISO for a document of type Policy whose authority
  is someone else. The submitter, the authors and the owner cannot approve it. An approver reads
  the version on the same tab, chooses Approve or Return for changes, writes a rationale and
  confirms which record version they reviewed. Changing a version in review ends its approval:
  it goes back to draft and must be submitted again.
- **Publishing.** When every step has approved, someone who can manage the document publishes
  it. It is then in force, and the previous version is superseded. To revise it, **Start a new
  version**; a summary of changes is required.
- **Relationships and evidence.** Link the controls that implement a document on its
  **Relationships** tab, where the exceptions that deviate from it are also listed. Attach
  supporting documents on the **Evidence** tab until the version is approved.
- **Exceptions.** In step 2 of an exception request, **Policy Library document** names the
  published version the exception deviates from.
- **Acknowledgement.** On a document's **Overview** tab, someone who can manage it can ask people
  to acknowledge the version in force: choose roles (none means everyone who can see it), a due
  date and an optional message. The people asked see it in My Work. The panel shows progress, and
  to managers who has not acknowledged yet. Close a request with a reason; publishing a new
  version closes it.
- **Delegation.** A step you may decide on someone's behalf says so before you decide; the
  decision records both of you.

## Framework Library

**Policy and Control Mapping → Framework Library** lists the frameworks, regulations and
contractual requirement sets in the library, with the active version, versions awaiting
activation and whether each applies to the organization. Details are in
[FRAMEWORK_LIBRARY.md](FRAMEWORK_LIBRARY.md).

- **Adding a framework.** People who can import (System Administrator, CISO, Compliance Manager)
  add a shipped public catalog with **Add** (NIST CSF 2.0, NIST SP 800-53 Rev. 5, GDPR, HIPAA
  Security Rule, SEC cybersecurity disclosure), or choose **Import a framework** for a JSON, CSV or
  OSCAL file. **Check file** shows any problems, or a preview with what changed from the active
  version. ISO, SIG, CAIQ and other licensed content is never shipped: import it yourself as
  customer licensed, which asks you to attest that your organization holds a licence, or as
  identifiers only.
- **Activating a version.** A new version waits until someone who manages the library (CISO, Cyber
  Risk Manager, Compliance Manager), other than the person who imported it, activates or rejects
  it on the framework's **Versions** tab. Activating supersedes the previous version.
- **Applicability.** On the **Applicability** tab, record whether the framework applies, with a
  justification and scope. A framework applies only once this is recorded.
- **Requirements.** The **Requirements** tab lists the requirements with search. Open one to read
  it, see what it replaced or what replaced it, and see the controls mapped to it.
- **Export.** People with export rights download a version's requirements as CSV. For
  customer-licensed versions the text is left out unless you choose to include it.

## Framework Mapping

**Mapping is not evidence of compliance.** A mapping records how far a control is designed to
cover a requirement; evidence and testing show whether it works.

- **Mapping a control.** On a requirement's page, **Map a control**: choose the control, the
  coverage (full, partial, supporting, none, not applicable, or pending validation) and write why.
  **Save draft mapping** opens the mapping. Control owners, Compliance Managers, Cyber Risk
  Managers and the CISO can map.
- **Approval.** **Submit for approval** needs a judged coverage and a rationale of at least 10
  characters. A Compliance Manager, Cyber Risk Manager or the CISO who did not write or submit the
  mapping and does not own the control decides it on the mapping's **Approval** tab, from the
  **Approvals** page or from My Work: choose Approve or Return for changes, write a rationale and
  confirm. If no such person exists, submission is refused and says why.
- **Changing a mapping.** **Revise** returns an approved mapping to draft (its approval ends);
  **Withdraw to draft** takes back one in review; **Retire mapping** ends it. Each needs a reason.
  A mapping on a superseded version stays readable and can only be retired: map the control to the
  current version.
- **Matrix.** **Framework Mapping** shows controls against frameworks, with the strongest approved
  coverage in each cell and open drafts and reviews beside it, and below it the register of
  mappings with filters and CSV export. A control's **Relationships** tab lists its mappings.

## Compliance Obligations

**Policy and Control Mapping → Compliance Obligations** lists what regulations require of the
organization: regulator, jurisdiction, type, owner and deadlines (for example, notifying a
supervisory authority within 72 hours of becoming aware of a personal data breach). Counts at the
top show overdue deadlines, deadlines due within 30 days and recurring deadlines with no due date.
On a regulation requirement's page, people who manage the library add or edit the obligation, add
deadlines, set the next due date of a recurring or fixed deadline, and retire a deadline. Due dates
are never guessed: a recurring deadline is "not scheduled" until someone sets its date.

## Statement of Applicability

**A Statement of Applicability records your organization's decisions. It is not evidence of
certification.**

**Policy and Control Mapping → Statement of Applicability** lists the statements. Details are in
[STATEMENT_OF_APPLICABILITY.md](STATEMENT_OF_APPLICABILITY.md).

- **Before you start.** A statement is built from an active ISO/IEC 27001 framework version. The
  platform ships the 2022 Annex A identifiers without titles or text: an administrator adds them in
  the Framework Library and someone else activates them. If your organization holds an ISO licence,
  import your own catalog as customer licensed instead, so the titles and text are available.
- **Creating a statement.** The CISO, a Cyber Risk Manager or a Compliance Manager chooses the
  version, a title and the scope of the management system. Every Annex A control starts as **Not
  decided**, which is shown and counted as undecided, never as excluded.
- **Deciding an entry.** Open an entry from the **Entries** tab. Choose **Applicable** (with a
  justification for inclusion, the implementation status and the responsible owner) or **Not
  applicable** (with a justification for exclusion), add the review date and a description, then
  **Save entry**. Link the risks the control treats and the evidence of implementation; an entry
  recorded as implemented needs evidence. The controls mapped to the requirement in Framework
  Mapping are listed.
- **Organization controls.** **Add an organization control** adds a control from the Control
  Library that goes beyond Annex A. It can be removed again with a reason; Annex A entries cannot.
- **Licensed text.** Titles, text and the descriptions you enter for Annex A entries go into
  published versions and exports only after someone with import rights attests that your
  organization holds a licence. The attestation is recorded and cannot be withdrawn.
- **Submitting.** The checklist shows what is missing. **Submit for approval** sends the statement
  to the CISO (by default); nothing can change while it is in review, and you can withdraw it with
  a reason. You cannot approve a statement you submitted or edited since it was last published.
- **Approving.** The approver reads the statement and its checklist, chooses **Approve and
  publish** or **Return for changes**, writes a rationale and confirms. Approval publishes the next
  version.
- **Published versions.** The **Published versions** tab lists every version; each version's page
  shows what changed from the one before. Published versions never change.
- **Export and print.** People with export rights (CISO, Cyber Risk Manager, Compliance Manager,
  internal audit) download a version as CSV or open its printable page. Risks and evidence you
  cannot see are counted, not named. Every export and print is recorded in the audit history.

## Assessment templates

**Automated Risk Assessments → Assessment Templates** lists the questionnaires assessments use.
Details are in
[ASSESSMENT_TEMPLATES.md](ASSESSMENT_TEMPLATES.md).

- **Start a template.** People who manage templates (CISO, Cyber Risk Manager, Compliance
  Manager) create one from scratch or add one of the 18 **starter templates**. A starter is
  labelled "Starter template, review before use" until a version of it is published: read and
  adapt it before relying on it.
- **Build it.** **Automated Risk Assessments → Assessment Builder** opens drafts. Add sections and
  questions (yes or no, single or multiple choice, free text, number, percentage, date, file
  attachment, evidence requirement), mark questions mandatory, give them a weight, and open
  **Edit Q…** on a question to set when it is asked or required, add a follow-up, set scoring,
  add finding rules or map controls. **Up** and **Down** move sections and questions and work
  from the keyboard. If someone else saved a change first, reload and try again.
- **Preview.** **Preview** on a version answers the questions in your browser: it shows which
  questions are asked, which required ones are missing, the score and the inputs behind it
  ("not scored" when nothing scored is answered), and the findings the answers would raise.
  Nothing you enter is saved.
- **Publish.** **Submit for publication** lists what still needs attention. A CISO or cyber risk
  manager who did not submit or edit the version approves it on **Approvals**; it then never
  changes. To change a published template, **Start a new version**. **Clone** copies a published
  version into a new template, and both show the link.
- **Archive.** Archiving is permanent; an archived template can still be read and cloned.
- **Question library.** Reusable questions, copied into templates. Changing or retiring a library
  question does not change templates that already use it.

## Assessments

**Automated Risk Assessments → All Assessments** lists the assessments you can see, with presets
for open ones, your own, those submitted or under review, those past their due date and those due
for reassessment. **Assessment History** lists every submission and how it ended, and **Policy and
Control Mapping → Control Assessments** shows the control effectiveness assessments. Details are in
[ASSESSMENTS.md](ASSESSMENTS.md).

- **Set up.** People who manage assessments choose **New assessment**, pick a published template,
  and describe the scope, owner, lead assessor and reviewers, and optionally the business unit,
  legal entity, region, assets, processes, frameworks and dates. The template version and the
  scoring model version are fixed from then on.
- **Assign and launch.** On **Assignments**, give a section or a single question to someone; what
  is not assigned is answered by the lead assessor. **Launch** opens it for answers. Anyone
  assigned can hand their part on with **Delegate**.
- **Answer.** **Questionnaire** shows the questions that fall to you. Answers save themselves a
  moment after you change them ("Saved"). If someone else saved the same answer first, reload the
  page. Attachment questions take documents linked on the **Evidence** tab.
- **Evidence requests.** The lead assessor, a manager or a reviewer can ask for evidence on a
  question; the person who answers it responds and marks it provided. My Work lists the ones
  waiting for you.
- **Submit.** The lead assessor writes the executive summary and submits when the checklist says
  "Nothing stops submission." Answers, people and evidence are then frozen; withdraw it to
  change them.
- **Review and approve.** Reviewers decide on **Review and approval**: approve, return with a
  reason, or **Request more evidence**, which sends it back with the requests. Nobody decides an
  assessment they answered, submitted or own. When the last step approves, the assessment and its
  score are kept as they were submitted; **Submissions** shows every submission read-only.
- **Afterwards.** Record that remediation is required, close it with a reassessment date, and
  **Start reassessment** when it is due. The score is the template's questionnaire score, not a
  risk rating; "Not scored" means nothing scored was answered.

## Position Snapshots

Open **Position Snapshots** (CISO and cyber risk manager). Enter a unique label and choose
**Capture snapshot** to record the dashboard figures and every non-archived risk as they are now.
A snapshot cannot be edited or deleted, and it is not recalculated when the register or the
methodology later changes. Capture is refused if any risk is hidden from you.

Open a snapshot to see the figures and risks as recorded. To compare, choose an earlier snapshot
and a later one, or the current register, and choose **Compare**. The comparison shows each
figure side by side with the difference, risks added to or no longer in the register, and fields
that changed. A risk that has newly received a rating is shown as newly assessed, not as a change
in exposure, and a risk that is no longer assessed is not counted as low. If the dashboard
figures were computed with different definitions, they are shown side by side but not subtracted.
The current register is read when you compare and is not recorded.

## Audit History

Available to oversight roles. Lists who did what and when, with previous and new values and any
rationale. Entries cannot be edited or removed through the application.

## Risk Methodology

Shows the scales, rating bands, methodology version and appetite thresholds in force, with their
history.

Cyber Risk Managers and the CISO can propose a change: new labels or definitions for the levels,
new rating thresholds, or a new appetite statement for the enterprise or one category. Nothing
changes until the CISO approves it. For an appetite change, **Preview impact (simulated)** lists the
open risks you can see that would move to a different appetite status. The preview changes nothing,
and it does not count risks you cannot see.

## Users and Permissions

System Administrators add people, change their roles and access scope and deactivate accounts here. See the
[Administrator Guide](ADMIN_GUIDE.md).

## Not available yet

Importing risks or assets from Excel or JSON, updating existing risks or assets by import,
importing business processes, deleting organization structure entries, shared saved views (views are personal), email and Teams notifications (built, not enabled), adding a
treatment outside an assessment, formal risk acceptance with expiry outside exceptions, and
reports. For evidence: removing a link, and a report of stored files no document uses. For policies: retiring a document and bulk approval. Delegation of risk and exception approvals. For exceptions: reports. For findings: dismissing a finding that was not
proposed by an assessment, comments, global search, and remediation reminders. For the Statement of
Applicability: frameworks other than ISO/IEC 27001, carrying decisions to a new framework version,
and review-date reminders. For assessment templates: rules on the overall score, conditions on
whole sections, and importing or exporting templates. For assessments: creating exceptions or vendor risks from their
findings, linking scores to the risk model, campaigns and schedules, assignment to a group, and importing or exporting answers. See
[KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).

## Control testing

**Policy and Control Mapping → Control Testing** lists control tests. The CISO, a cyber risk
manager, a compliance manager or internal audit sets a control's **test plan** from the control's
Testing tab (frequency,
procedure, population, sampling, design and/or operation, first due date, planned tester). A
control tester records a test (**Record test**, or from the plan), concludes design and operation
(Effective, Partially effective, Ineffective, Not tested) and submits it. Someone else with the
review right (internal audit, compliance) reviews it: a passing test is concluded, a failing test
records a **control deficiency** finding with a remediation action, or the test is returned to
the tester. The person who operates a control cannot test or review it, and the tester cannot
review their own test.

**Control Deficiencies** lists the deficiency findings; the finding page shows the deficiency
panel where the classification is proposed and finalized. **Overview** shows tests due, overdue
and awaiting review, separate design and operation results (untested controls are counted as not
tested, never as effective) and open deficiencies. **My Work** shows **My control tests**. Details
are in [CONTROL_TESTING.md](CONTROL_TESTING.md).
