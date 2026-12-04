# Quantitative analysis (G19)

Optional FAIR-aligned loss modelling on **Automated Risk Assessments → Quantitative Analysis**. It does
not change qualitative risk ratings on the register.

## What you can do

- Create an analysis (optional link to a risk by `CYB-` number).
- Edit **current state** inputs: threat event frequency, vulnerability, primary loss and secondary
  loss, each as min / most likely / max with PERT, triangular or lognormal distributions.
- Mark each input **estimated** or **measured** and note the source.
- Add **proposed mitigation** scenarios with annual control cost.
- **Run Monte Carlo** (default 10,000 iterations, max 50,000) with a stored seed and engine
  version so results are reproducible.
- Read ALE, SLE, ARO, mean, median, P90, P95, a 90% interval, loss exceedance points and tornado
  sensitivity (deterministic swing).
- **Submit** and have an independent approver **approve** or **return**; approved analyses are
  read-only (service and database).
- Compare scenarios on the **mitigation comparison** table, including ROSI when cost is provided.

## Permissions

| Permission | Purpose |
|---|---|
| `quant.view` | Open the register and analyses you may see |
| `quant.manage` | Create, edit, simulate and submit |
| `quant.approve` | Approve or return a submission (not the creator or submitter) |
| `quant.export` | Reserved for a later export action |

## Currency and precision

Amounts use the organization **base currency** (`Organization.baseCurrency`). Stored and displayed
values are rounded to a few significant figures; ranges and intervals are shown where applicable.