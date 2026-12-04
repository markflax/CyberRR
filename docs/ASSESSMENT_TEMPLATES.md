# Assessment templates (G14)

Assessment templates are configurable questionnaires used to run assessments in Blade 1 (G15). Each template has a working copy in the database, optional conditional rules and scoring, and **published versions** that are immutable after approval.

## Permissions (80 total)

| Permission | Who | What |
|---|---|---|
| `template.view` | Every internal role except external personas | Read templates and published versions |
| `template.manage` | CISO, cyber risk manager, security analyst, risk assessor, compliance manager, privacy officer | Create, clone, edit, archive and submit templates; use the builder |
| `template.approve` | CISO, compliance manager | Decide approval steps (never the submitter or an author since the last publication) |
| `template.export` | CISO, cyber risk manager, compliance manager, internal auditor | Export a published version or the working draft as CSV |

## Workflow

Submissions use the workflow engine (`ASSESSMENT_TEMPLATE`). The default definition is one CISO approval step, excluding the submitter and authors. Approval creates `TemplatePublication` version *n*+1 bound to the approved `RecordVersion` and its SHA-256. The template returns to draft for further edits.

## Starter templates

Eighteen original starter templates ship with each organization (`isStarter = true`), labelled *Starter template: review before use*. They are not copied from licensed industry questionnaires.

## Builder

The builder is form-based: sections and questions, conditional visibility and follow-up rules, scoring rules, finding rules (evaluated in G16) and control mappings. Preview uses the same pure rule functions as the server (`rules.ts`).

## Limitations

- Assessments themselves are not built yet (G15).
- Finding rules are evaluated when an engagement assessment is submitted and when it is approved (G16).
- Campaigns and schedules are delivered in G18; see [ENGAGEMENT_ASSESSMENTS.md](ENGAGEMENT_ASSESSMENTS.md).