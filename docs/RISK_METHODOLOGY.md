# Risk Methodology

This describes the methodology as implemented. The code is in
`src/server/domains/{scoring,appetite,assessment,workflow}` and `src/server/authz`.

The scales and thresholds below are **configurable project defaults**. They are not thresholds
mandated by NIST or any other framework.

## 1. Risk statement

Every risk is recorded in four parts and rendered as one sentence:

> Due to **[threat or condition]**, there is a risk that **[event]** may occur, affecting
> **[asset or process]**, resulting in **[business consequence]**.

The event is written as a noun phrase, for example "encryption of Navigator and its databases".

## 2. Scales

**Likelihood**

| Value | Label | Definition |
|---|---|---|
| 1 | Rare | Not expected to occur; may happen only in exceptional circumstances |
| 2 | Unlikely | Could occur at some time, but is not expected in the planning period |
| 3 | Possible | Might occur at some time in the planning period |
| 4 | Likely | Will probably occur in the planning period |
| 5 | Almost Certain | Expected to occur, possibly more than once, in the planning period |

**Impact**

| Value | Label | Definition |
|---|---|---|
| 1 | Negligible | No measurable effect on objectives, services, customers or obligations |
| 2 | Minor | Limited, short-lived effect absorbed within normal operations |
| 3 | Moderate | Noticeable disruption or loss requiring management attention |
| 4 | Major | Serious disruption or loss affecting a business objective or critical service |
| 5 | Severe | Enterprise-threatening disruption or loss with lasting consequences |

Impact is rated per dimension (the `ImpactDimension` list in the schema, for example
operational, financial, regulatory). **Overall impact is the highest rated dimension.**
Dimensions left unrated are treated as not applicable.

## 3. Score and rating

`score = likelihood × impact`

| Score | Rating |
|---|---|
| 1–4 | Low |
| 5–11 | Moderate |
| 12–19 | High |
| 20–25 | Critical |

Every score carries a generated explanation naming the inputs, the band and the methodology
version.

## 4. Three assessed positions

| Position | Meaning |
|---|---|
| Inherent | exposure before considering controls |
| Residual | exposure now, given the controls as they actually operate |
| Target | expected exposure after the planned treatment |

Each is assessed by a person and scored with the same rule. **Residual is never calculated from
inherent** by percentage or formula. The engine has no such function.

## 5. Controls

Each control linked in an assessment is rated separately for design effectiveness and operating
effectiveness, with an evidence reference.

- A control asserted as effective or partially effective must name its supporting evidence.
- A control counts as reducing risk only if both design and operation are at least partially
  effective.

Phase 1 stores an evidence *reference* (text). There is no evidence repository, and no control
testing; effectiveness is the assessor's recorded judgment.

## 6. Submission rules

An assessment cannot be submitted until all of these hold. The wizard shows the same checks the
server enforces (`assessment/rules.ts`).

- Scenario described (20 characters or more).
- Inherent likelihood selected with rationale; at least one impact dimension rated, with rationale.
- Evidence named for every control asserted effective.
- Residual likelihood and impact selected, with rationale.
- Residual does not exceed inherent.
- If residual is below inherent, at least one risk-reducing control exists, or an override
  rationale is given.
- Treatment strategy selected, with rationale.
- For any strategy other than Accept: action described, treatment owner assigned, future target
  date set, target likelihood and impact estimated with their basis, target not above residual.
- Confidence stated; overall rationale (20 characters or more); future next assessment date.

## 7. Appetite and tolerance

An appetite statement holds two maximum residual scores. Defaults: appetite 9, tolerance 14. A
statement for the risk's category takes precedence over the enterprise-wide statement.

| Residual score | Status |
|---|---|
| not assessed, or no statement applies | Not evaluated |
| ≤ appetite | Within appetite |
| > appetite and ≤ tolerance | Outside appetite |
| > tolerance | Outside tolerance |

Choosing Accept as the treatment strategy does not change the status. Accepted risks remain in
all breach counts. "Not evaluated" is never presented as low risk.

## 8. Approval

| Condition | Who may approve |
|---|---|
| Residual rating Critical, or outside tolerance | CISO |
| Otherwise | Risk Approver or CISO |

Segregation of duties: the approver may not be the assessor, the submitter, or the accountable
owner of the risk. The first two are also enforced by database constraints. An approver can
approve or return the assessment with a reason; a returned assessment goes back to the assessor.

On approval, the previous approved assessment is marked superseded and kept, the new position is
copied to the risk, and the risk moves forward in its lifecycle.

## 9. Lifecycle

Draft → Identified → (Triage) → Assessment → (Review, Treatment Planning) → Approval →
Treatment In Progress or Monitoring → Validation → Monitoring → Closed.

A risk needs an accountable owner to leave Draft. Reassessment is possible from any active
post-approval state, and a closed risk can be reopened into Assessment. The workflow is defined
in code as version `default-v2` and that version is recorded in audit events. Version 2 added
Treatment In Progress → Monitoring, for a risk whose treatments were all cancelled; events
written under version 1 keep that label. Triage, Review and Treatment Planning are defined but
have no screens driving them yet.

**Treatment and the lifecycle.** While any treatment is planned or in progress the risk is in
Treatment In Progress. When the remaining treatments are all reported complete it moves to
Validation, and when none are open or awaiting validation it moves to Monitoring. A rejected
completion returns it to Treatment In Progress. Completion is self-reported and must be
validated by someone with review authority who is neither the treatment owner nor the person
who reported it. None of this changes the rating or the appetite status: residual risk is what
the last approved assessment says, so a breach remains a breach until a reassessment is
approved.

**Closing.** Closing means the exposure no longer exists; it is not a way to accept risk. Only
the CISO can close, only from Monitoring with no unfinished treatments, with a reason, and not
for a risk they own. The position at closure is written to the audit event. Closed risks are
kept and are excluded from every open-risk count, heat map and default register view by one
shared rule; the dashboard shows their number separately. Reopening (CISO or Cyber Risk
Manager, with a reason) returns the risk to Assessment and to the open counts immediately, with
its last approved position until reassessed.

## 10. Versioning

Each assessment records the `ScoringModelVersion` it was scored under. Approved assessments are
immutable. Changing the methodology means creating a new version; existing assessments keep
their original scores and are not recalculated. A new version is proposed by the Cyber Risk
Manager or CISO and takes effect only when a different person (the CISO) approves it; the
methodology page shows the proposal, and the version in force is superseded, not edited (ADR-015).
A scoring change cannot alter the number of levels or the top score.

## 11. What this methodology does not do yet

Quantitative estimation (probability and monetary loss), formal acceptance records with expiry
for risks (exceptions have them, section 12), control testing, aggregation across correlated risks, and key risk indicators. The research in
[RESEARCH_AND_BENCHMARKS.md](RESEARCH_AND_BENCHMARKS.md) notes that the NIST IR 8286 series
registers are quantitative; this qualitative model is a starting point, not a claim of
conformance. See [FRAMEWORK_TRACEABILITY.md](FRAMEWORK_TRACEABILITY.md).

## 12. Exceptions

A policy exception is assessed with the same scales, rule, bands and scoring model version as a
risk. The version is stored with the exception's assessment. See
[EXCEPTION_MANAGEMENT.md](EXCEPTION_MANAGEMENT.md).

| Position | Meaning |
|---|---|
| Inherent | the deviation with no compensating controls |
| Current residual | with the compensating controls in place today |
| Projected residual | an estimate once planned compensating controls are in place |
| Target | an estimate after remediation ends the exception |

- Each position is assessed by a person and scored with the same rule. None is calculated from
  another.
- Current residual may not exceed inherent. Projected residual and target may not exceed current
  residual.
- Current residual below inherent requires at least one compensating control that is in place
  and asserted effective or partially effective in both design and operation, with an evidence
  reference, or a written override rationale. Planned controls never lower current residual.
- A control asserted effective or partially effective must name its evidence. A planned control
  cannot be asserted effective.
- Impact includes a Privacy dimension (shared with risk assessments). An exception flagged as
  having privacy implications must rate it.
- Appetite status is evaluated on current residual against the statement for the category's
  linked risk category, or the enterprise statement, and stored at submission. Approval and
  acceptance do not change it.

**Maximum authorization by current residual rating** (project defaults in exception policies v1
and v2,
not requirements of NIST or any framework; a category may set a shorter limit):

| Current residual | Maximum period |
|---|---|
| Low | 365 days |
| Moderate | 180 days |
| High | 90 days |
| Critical | 30 days |

An emergency exception (policy v2) is approved by the CISO alone for at most 72 hours, counted
as the effective day plus two days, and is then reviewed retrospectively by a Cyber Risk Manager
or the CISO who did not approve it; a rejected review revokes it. A renewal is assessed and
scored like a new submission, under the same maximum periods, and needs the CISO from the third
renewal. Neither changes any linked risk's scores; where an exception's current residual is
higher than a linked risk's, or outside appetite, the risk is flagged for reassessment.

**Approval** (exception policy v1): security concurrence by a Cyber Risk Manager or the CISO,
then acceptance by the named accountable risk owner, with in parallel a Risk Approver or the
CISO for a High current residual, and the CISO for Critical or outside tolerance. The
requester, submitter and assessor decide no step, and one person decides at most one step per
version.

An accepted exception does not change any linked risk's approved position.
