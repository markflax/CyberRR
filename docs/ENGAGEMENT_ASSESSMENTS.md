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