# Engagement assessments (G15)

Engagement assessments run a **published** assessment template version as a questionnaire-based review. Each record (`ASM-`) freezes the template publication and scoring methodology at creation, stores autosaved responses with optimistic concurrency, and submits an immutable snapshot through the workflow engine for approval.

## Starting an assessment

1. Publish a template (G14).
2. Open **Automated Risk Assessments → All Assessments** and create an assessment from a published template.
3. Set scope and executive summary, assign contributors, and answer mandatory visible questions.
4. Submit for approval. Segregation of duties excludes the submitter and the assessor from approving.

## Registers

- **All Assessments** — every engagement the caller may see.
- **History** — approved and closed assessments.
- **Control Assessments** (blade 3) — preset filter for the security architecture review assessment type.

## Evidence and comments

Evidence attaches through the shared library on the assessment record. Comments use the shared record kit.

## Workflow

The default route is one CISO approval step, ten-day SLA, with required scope and executive summary on submit. Definitions are versioned under **Administration → Workflow Definitions** (record type **Engagement assessment**).

## Campaigns and schedules (G18)

- **Campaigns** (`CMP-`) issue one published template version to selected business units, assets or processes. Launch creates one draft engagement per target; relaunch does not duplicate issuances.
- **Scheduled assessments** (`SCH-`) recur on a calendar frequency. The `assessment_schedules` job (`npm run jobs:run -- --job assessment_schedules`) materializes draft assessments on or after `nextRunOn` and advances the schedule.
- **Reassessment** months may be set on launch or on a schedule. When an assessment is approved, `nextReassessmentOn` is calculated; after that date the job sets status to **Reassessment due**.
- **Overview** registers engagement metrics (finding counts drill down to the findings register). Assessment trend charts stay unavailable until position snapshots (G27).