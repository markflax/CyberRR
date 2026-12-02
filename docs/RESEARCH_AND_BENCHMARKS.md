# Enterprise Cyber Risk Intelligence and Governance Platform — Source Research and Market Benchmarks

**Research Date:** 2 December 2026  
**Target Stack:** Next.js, PostgreSQL, Prisma (`/Users/mflax/cyber-risk-platform`)  
**Scope:** Authoritative frameworks, U.S. government/regulatory guidance, and public commercial GRC/CRQ vendor claims used to shape the platform's data model, workflow logic, and reporting outputs.

---

## 1. Method and Limitations

### Method
- Source retrieval was performed on **2 December 2026** using `WebFetch` and `WebSearch`, following DOI redirects (`https://doi.org/...`) to authoritative publication landing pages (`csrc.nist.gov`, `nvlpubs.nist.gov`, `whitehouse.gov`, `sec.gov`, `pcaobus.org`, `iso.org`, `coso.org`, `isaca.org`, `publications.opengroup.org`, `cisecurity.org`, `asvs.owasp.org`) and commercial vendor public product/help pages.
- Every date, revision number, schema field, section identifier, and vendor capability statement in this document is restricted to content directly observed in retrieved sources. Copyrighted standards (`ISO`, `COSO`, `COBIT`, `FAIR/Open FAIR`, `CIS Controls`) are summarized strictly at a high level with citations; no copyrighted standard text is reproduced.
- Commercial benchmark assessments reflect **public vendor marketing and help-center claims only**. **Marketing claims are claims, not verified product capabilities.**

### What Could Not Be Retrieved (or Was Gated/Paywalled)
1. **RiskLens standalone site (`https://www.risklens.com/`):** Failed with **HTTP 500 Internal Server Error** (`page not retrievable`). Current corporate status/ownership was verified separately via SAFE Security's press release (`https://safe.security/resources/press-release/safe-security-acquires-risklens/`), confirming SAFE Security acquired RiskLens on **July 12, 2023**.
2. **CSRC RDR JSON schema alternate URL (`https://csrc.nist.gov/files/pubs/ir/8286/r1/final/docs/risk_detail_schema.json`):** Returned **HTTP 404 Not Found**. The authoritative schema on the NIST IR 8286 Rev. 1 page is `https://csrc.nist.gov/files/pubs/ir/8286/r1/final/docs/risk_detail_record_schema.json`, which was retrieved in full.
3. **Paywalled / login-gated / unparsed standards:**
   - **ISO 31000:2018**, **ISO/IEC 27001:2022 (+ Amd 1:2024)**, and **ISO/IEC 27005:2022:** Public `iso.org` catalog metadata and life-cycle dates retrieved; full clauses and Annex A controls are behind ISO's commercial paywall.
   - **COSO ERM (June 2017):** Guidance overview and full *Executive Summary* PDF retrieved (including all 5 components and 20 principles); full framework text requires purchase.
   - **COBIT 7 / COBIT 2019:** `isaca.org` framework overview and launch FAQ retrieved; full digital platform requires login/subscription and Design/Assessment Guides & Workbook require Premium/paid access.
   - **Open FAIR (`O-RA v2.1`, `O-RT v3.1`):** Open Group publication catalog pages and May 22, 2025 release announcement retrieved; full PDF downloads require Open Group checkout/login.
   - **CIS Critical Security Controls v8.1:** Landing page, release whitepaper, change log, and press release retrieved; full v8.1 PDF/spreadsheet requires registration form submission (public v8 Navigator safeguard pages were retrieved for v8 context).
   - **OWASP ASVS 5.0.0:** Public overview and identifier syntax retrieved; full CSV/PDF requirement chapters were not individually parsed.
   - **SOX Section 404 statutory text:** Not directly fetched; ITGC audit and material-weakness requirements were retrieved via **PCAOB AS 2201**.
   - **OMB Circular A-11:** Prompt's archived link (`https://bidenwhitehouse.archives.gov/wp-content/uploads/2018/06/a11_web_toc.pdf`) returned Transmittal Memorandum #98 (7/25/2024). The active edition TOC (TM #100, 11/6/2026), Section 270, and the *Non-IT Capital Assets* section (containing A-11's risk register definition) were retrieved from `whitehouse.gov`; Capital Programming Guide / Section 300 PDFs were not separately downloaded.

---

## 2. Sources Reviewed

### 2.1 NIST, Federal, and Regulatory Sources

| Source | URL Actually Fetched | Retrieval Status | Publication / Revision Date (Stated on Page) | Latest-Finalized-Version Check |
|---|---|---|---|---|
| **NIST IR 8286 Rev. 1** (*Integrating Cybersecurity and ERM*) | `https://doi.org/10.6028/NIST.IR.8286r1` -> `https://csrc.nist.gov/pubs/ir/8286/r1/final` (+ PDF) | Retrieved (full) | Published **December 2025** (Final `12/18/2025`; Changelog notes Aug 2025 edits) | **Latest finalized** (supersedes Oct 13, 2020 edition) |
| **NIST CSRR JSON Schema** (`risk_register.v2.schema.json`) | `https://csrc.nist.gov/files/pubs/ir/8286/r1/final/docs/risk_register_schema.json` | Retrieved (full) | Companion to IR 8286r1 (Dec 2025) | **Latest finalized** |
| **NIST RDR JSON Schema** (`risk_detail_record.v3.schema.json`) | `https://csrc.nist.gov/files/pubs/ir/8286/r1/final/docs/risk_detail_record_schema.json` | Retrieved (full; `risk_detail_schema.json` was 404) | Companion to IR 8286r1 (Dec 2025) | **Latest finalized** |
| **NIST IR 8286A Rev. 1** (*Identifying and Estimating Cybersecurity Risk for ERM*) | `https://doi.org/10.6028/NIST.IR.8286Ar1` -> `https://csrc.nist.gov/pubs/ir/8286/a/r1/final` (+ PDF) | Retrieved (full) | Published **December 2025** (Final `12/18/2025`; Changelog notes Jul 2025 edits) | **Latest finalized** (supersedes Nov 12, 2021 edition) |
| **NIST IR 8286B** & **NIST IR 8286B-upd1** (*Prioritizing Cybersecurity Risk for ERM*) | `https://doi.org/10.6028/NIST.IR.8286B` (withdrawn); `https://csrc.nist.gov/pubs/ir/8286/b/upd1/final`; `https://nvlpubs.nist.gov/nistpubs/ir/2025/NIST.IR.8286B-upd1.pdf` | Retrieved (full) | Original (Feb 10, 2022) **Withdrawn** `02/26/2025`; **IR 8286B-upd1** published **February 2025 (`02/26/2025`)** | **Latest finalized is IR 8286B-upd1** |
| **NIST IR 8286C Rev. 1** (*Staging Cybersecurity Risks for ERM and Governance Oversight*) | `https://csrc.nist.gov/pubs/ir/8286/c/r1/final` & `https://doi.org/10.6028/NIST.IR.8286Cr1` (+ PDF) | Retrieved (full) | Published **December 2025** (Final `12/18/2025`) | **Latest finalized** (supersedes Mar 6, 2024 edition) |
| **NIST IR 8286D** & **NIST IR 8286D-upd1** (*Using BIA to Inform Risk Prioritization and Response*) | `https://doi.org/10.6028/NIST.IR.8286D` (withdrawn); `https://csrc.nist.gov/pubs/ir/8286/d/upd1/final`; `https://nvlpubs.nist.gov/nistpubs/ir/2025/NIST.IR.8286D-upd1.pdf` | Retrieved (full) | Original (Nov 17, 2022) **Withdrawn** `02/26/2025`; **IR 8286D-upd1** published **February 2025 (`02/26/2025`)** | **Latest finalized is IR 8286D-upd1** |
| **NIST SP 800-221** (*Enterprise Impact of ICT Risk*) & **Rev. 1 IPD** | `https://doi.org/10.6028/NIST.SP.800-221` (`https://csrc.nist.gov/pubs/sp/800/221/final`); `https://csrc.nist.gov/pubs/sp/800/221/r1/ipd` | Retrieved (full final PDF + Rev. 1 IPD page) | Final: **November 2023 (`11/17/2023`)**; **Rev. 1 IPD: October 22, 2026** (comments due Dec 7, 2026) | **Finalized is Nov 2023**; **Rev. 1 in draft** |
| **NIST SP 800-221A** (*ICT Risk Outcomes*) | `https://doi.org/10.6028/NIST.SP.800-221A` (`https://csrc.nist.gov/pubs/sp/800/221/a/final`) | Retrieved (full) | Published **November 2023 (`11/17/2023`)** | **Latest finalized** |
| **NIST IR 8170** (*Approaches for Federal Agencies to Use the CSF*) | `https://doi.org/10.6028/NIST.IR.8170-upd` (`https://csrc.nist.gov/pubs/ir/8170/final`) | Retrieved (full) | Published **March 2020 (`03/19/2020`)**; errata update **`08/17/2021`** | **Latest finalized** (still aligns to CSF v1.1) |
| **NIST CSF 2.0 (CSWP 29)** | `https://doi.org/10.6028/NIST.CSWP.29` (`https://csrc.nist.gov/pubs/cswp/29/the-nist-cybersecurity-framework-csf-20/final`) | Retrieved (full) | Published **February 26, 2024** | **Latest finalized** |
| **NIST SP 800-53 Rev. 5** (+ Release 5.2.0) | `https://doi.org/10.6028/NIST.SP.800-53r5` & `https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final` | Retrieved (full Rev. 5 upd1 PDF + CSRC landing page) | Sept 2020 (upd1 `12/10/2020`); **Release 5.2.0 minor release issued `08/27/2025`** | **Latest finalized is Rev. 5 Release 5.2.0** (adds `SA-15(13)`, `SA-24`, `SI-02(07)`) |
| **NIST SP 800-30 Rev. 1** (*Guide for Conducting Risk Assessments*) | `https://doi.org/10.6028/NIST.SP.800-30r1` (`https://csrc.nist.gov/pubs/sp/800/30/r1/final`) | Retrieved (full) | Published **September 2012 (`09/17/2012`)** | **Latest finalized** |
| **NIST SP 800-39** (*Managing Information Security Risk*) | `https://doi.org/10.6028/NIST.SP.800-39` (`https://csrc.nist.gov/pubs/sp/800/39/final`) | Retrieved (full) | Published **March 2011 (`03/01/2011`)** | **Latest finalized** |
| **NIST SP 800-37 Rev. 2** (*Risk Management Framework*) | `https://doi.org/10.6028/NIST.SP.800-37r2` (`https://csrc.nist.gov/pubs/sp/800/37/r2/final`) | Retrieved (full) | Published **December 2018 (`12/20/2018`)** | **Latest finalized** |
| **NIST SP 800-61 Rev. 3** (*Incident Response — A CSF 2.0 Community Profile*) | `https://doi.org/10.6028/NIST.SP.800-61r3` (`https://csrc.nist.gov/pubs/sp/800/61/r3/final`) | Retrieved (full) | Published **April 2025 (`04/03/2025`)** (approved `2025-03-25`) | **Latest finalized** (supersedes Rev. 2 Aug 2012) |
| **OMB Circular A-11** | `https://bidenwhitehouse.archives.gov/wp-content/uploads/2018/06/a11_web_toc.pdf`; `https://www.whitehouse.gov/wp-content/uploads/2025/08/a11_web_toc.pdf`; `s270.pdf`; `non_it_capital_assets.pdf` | Retrieved (archived TOC, active TOC, Sec. 270, Non-IT Capital Assets) | Archived link: **TM #98 (`7/25/2024`)**; Active edition: **TM #100 (`11/6/2026`)** | **Latest finalized is TM #100 (`11/6/2026`)** |
| **OMB Circular A-123** (+ **M-16-17**) | `https://www.whitehouse.gov/wp-content/uploads/2026/03/OMB-Circular-No.-A-123-2026.pdf`; `https://www.whitehouse.gov/wp-content/uploads/legacy_drupal_files/omb/memoranda/2016/m-16-17.pdf` | Retrieved (full) | **Revised March 10, 2026** (M-16-17: July 15, 2016) | **Latest finalized is March 10, 2026** |
| **SEC Cybersecurity Disclosure Rules** (`33-11216`, `8-K Item 1.05`, `Reg S-K Item 106`) | `https://www.sec.gov/files/rules/final/2023/33-11216.pdf`; SEC compliance guide; `https://xbrl.sec.gov/cyd/2026/cyd-taxonomy-guide-2026-03-16.pdf` | Retrieved (full) | Adopted **July 26, 2023** (eff. Sept 5, 2023); Guide updated Sept 10, 2024; XBRL Guide **Mar 16, 2026** | **Latest finalized in force** (2026 Reg S-K reform comments ongoing, no rescission adopted) |
| **PCAOB AS 2201** (SOX ICFR / ITGC Audit Standard) | `https://pcaobus.org/oversight/standards/auditing-standards/details/AS2201`; `.../details/as-2201--...-(effective-on-12-15-2026)` | Retrieved (full) | Current AS 2201; **amended version effective `12/15/2026`** | **Latest finalized (effective date transitions Dec 15, 2026)** |

### 2.2 Other Frameworks

| Source | URL Actually Fetched | Retrieval Status | Publication / Revision Date (Stated on Page) | Latest-Finalized-Version Check |
|---|---|---|---|---|
| **ISO 31000** (*Risk management — Guidelines*) | `https://www.iso.org/standard/31000` | Metadata retrieved; **full text paywalled** | Edition 2 published **`2018-02-14`** (confirmed `2023-10-05`) | **Latest finalized is ISO 31000:2018** (stage `90.92`, `ISO/DIS 31000` under development) |
| **ISO/IEC 27001** (*ISMS Requirements*) | `https://www.iso.org/standard/27001` | Metadata retrieved; **full text paywalled** | Edition 3 published **`2022-10-25`**; **Amendment 1 (`Amd 1:2024`)** published 2024 | **Latest finalized is ISO/IEC 27001:2022 + Amd 1:2024** |
| **ISO/IEC 27005** (*Information Security Risk Management*) | `https://www.iso.org/standard/80585.html` | Metadata retrieved; **full text paywalled** | Edition 4 published **`2022-10-25`** | **Latest finalized is ISO/IEC 27005:2022** |
| **COSO ERM** (*Integrating with Strategy and Performance*) | `https://www.coso.org/guidance-erm`; `https://www.coso.org/_files/ugd/3059fc_61ea5985b03c4293960642fdce408eaa.pdf` | Overview + Executive Summary PDF retrieved; **full text paywalled** | **June 2017** (with 2018 & 2026 supplemental publications) | **Latest finalized core framework is June 2017** |
| **COBIT (COBIT 2019 -> COBIT 7)** | `https://www.isaca.org/resources/cobit`; `https://www.isaca.org/resources/news-and-trends/isaca-now-blog/2026/how-the-refreshed-framework-continues-to-evolve` | Overview + FAQ retrieved; **platform/workbook gated/paid** | **COBIT 7** announced **October 27, 2026** (FAQ published Nov 19, 2026) | **Latest finalized is COBIT 7** (COBIT 2019 sunsets Dec 31, 2027) |
| **FAIR / Open FAIR** (`O-RA`, `O-RT`) | `https://publications.opengroup.org/standards/open-fair-standards`; `.../c250`; `.../c251`; `https://blog.opengroup.org/2025/05/22/...` | Catalog metadata + release blog retrieved; **PDFs login-gated** | **O-RA v2.1** & **O-RT v3.1** published **22 May 2025** | **Latest finalized is O-RA v2.1 & O-RT v3.1** (updated for CSF 2.0 Govern) |
| **CIS Controls** | `https://www.cisecurity.org/controls/v8-1`; `.../white-papers/cis-critical-security-controls-v8-1`; `.../cis-controls-navigator/v8` | Overview, whitepaper, press release, v8 Navigator retrieved; **v8.1 PDF form-gated** | **CIS Controls v8.1** published **June 24, 2024** (announced June 25, 2024) | **Latest finalized is v8.1** (adds Govern alignment to CSF 2.0) |
| **OWASP ASVS** | `https://asvs.owasp.org/` | Overview retrieved; full requirement chapters not parsed | **ASVS 5.0.0** published **30 May 2025** | **Latest finalized is 5.0.0** |

---

## 3. Applicable Requirements per Source (Product Requirements)

- **NIST IR 8286 Rev. 1:**
  - Model a canonical **Cybersecurity Risk Register (CSRR)** tied to **Risk Detail Records (RDRs)** and rollable into an **Enterprise Risk Register (ERR)** and prioritized **Enterprise Risk Profile (ERP)**.
  - Support negative risks (`Accept`, `Avoid`, `Transfer`, `Mitigate`) and positive opportunity risks (`Realize`, `Share`, `Enhance`, `Accept`) across iterative review cycles.
  - Capture **Financial (`OpEx`/`CapEx`), Reputational, and Mission** impact dimensions on enterprise roll-up and align register categories with Strategic, Operations, Reporting, and Compliance objectives.
  - Track **KRIs/KPIs**, proactive review cadence, and distinct **Risk Owner** vs. **Risk Manager/Action Owner** accountability.
- **NIST IR 8286A Rev. 1:**
  - Require structured scenario descriptions (asset + threat actor/vector/event + vulnerability/predisposing condition + primary/secondary adverse impact).
  - Support multiple estimation techniques—prior event frequencies, **Three-Point Estimation**, **Event Tree Analysis**, **Monte Carlo**, and **Bayesian** updates—without coercing all analyses into opaque ordinal numbers.
  - Persist three distinct risk analysis snapshots in the RDR: before controls (inherent), expected after planned response, and measured after control implementation.
- **NIST IR 8286B-upd1:**
  - Enforce a structured decision workflow ordered against risk appetite and tolerance, eliminating any `"Ignore"` option.
  - Flag unmitigated risks above tolerance lacking formal acceptance as **implicit acceptance**.
  - Support **POA&Ms** linked to CSRR/RDR items, while distinguishing federal agency POA&M workflows from private-enterprise accounting where deferred POA&Ms still represent **accepted residual exposure** in enterprise disclosures (`Sec. 2.3.6`).
- **NIST IR 8286C Rev. 1:**
  - Implement cross-unit **normalization and aggregation** (detecting overlapping scenarios, aligning rating scales, and distinguishing BU priority from enterprise priority) plus **MEA (Monitoring, Evaluation, Adjustment)** feedback back down to system teams.
- **NIST IR 8286D-upd1:**
  - Maintain a separate **BIA Register** integrated with the CSRR that records C/I/A criticality and sensitivity, graceful degradation impacts, interdependencies, RTO/RPO, and **High-Value Asset (HVA)** classifications.
- **NIST SP 800-221 & SP 800-221A (+ Rev. 1 IPD awareness):**
  - Organize governance and management workflows around SP 800-221A's **GOVERN (`GV.*`)** and **MANAGE (`MA.*`)** ICT Risk Outcomes across cyber, privacy, C-SCRM, OT/IoT, and AI domains, preparing extensibility for SP 800-221r1 draft themes (risk culture, risk capacity, workforce metrics, multi-method quantification).
- **NIST IR 8170:**
  - Support mapping organizational **CSF Target Profiles**, risk tolerances, and multi-component reporting workflows (keeping in mind IR 8170 still cites CSF 1.1).
- **NIST CSF 2.0:**
  - Elevate **Govern (`GV`)** (`GV.OC`, `GV.RM`, `GV.RR`, `GV.PO`, `GV.OV`, `GV.SC`) to top-level entities including third-party supply-chain risk (`GV.SC`) and formal exception/change impact tracking (`ID.RA-07`).
- **NIST SP 800-53 Rev. 5 (incl. Release 5.2.0) & SP 800-37 Rev. 2:**
  - Ship an extensible control catalog reflecting Rev. 5 + Release 5.2.0 (`SA-15(13)`, `SA-24`, `SI-02(07)`), common/hybrid/system-specific inheritance, `CA-5` POA&Ms, `CA-6` authorization packages (`Task R-4`, `Appendix F`), `PM-9`/`PM-28` risk framing, `RA-3` assessments, `AC-2`/`AC-6` least-privilege RBAC, and `AU-2`/`AU-9` protected audit logs.
- **NIST SP 800-30 Rev. 1 & SP 800-39:**
  - Implement 3-tier hierarchy (**Organization -> Mission/Business -> Information System**), explicit **Risk Framing** (assumptions, constraints, tolerances, trade-offs), and **Risk Assessment Reports (RAR)** satisfying `Appendix K`.
- **NIST SP 800-61 Rev. 3:**
  - Integrate CSF 2.0 Community Profile incident lifecycle (`Table 2` Preparation/Lessons Learned, `Table 3` `RS.MA`/`RS.MI` & evidence preservation) with automated risk reassessment triggers.
- **OMB Circular A-11 (TM #100) & OMB Circular A-123 (Mar 2026):**
  - Support A-11's core risk log schema, A-123's internal control assessment logs, **deficiency / material weakness tracking**, corrective action plans, positive+negative enterprise risk profiles, and assurance statement exports.
- **SEC Final Rule 33-11216 (`Form 8-K Item 1.05`, `Reg S-K Item 106`):**
  - Provide an **Incident Materiality** workspace tracking discovery date, materiality determination timestamp, **4-business-day Form 8-K timer**, national-security Attorney General delay records, amendment tracking, and annual **Reg S-K Item 106(b)/(c)** risk-governance reporting packets.
- **PCAOB AS 2201 (amended eff. 12/15/2026):**
  - Separate **Design Effectiveness** from **Operating Effectiveness**, enforce the evidence hierarchy (`inquiry` alone insufficient per `.50`), support interim roll-forward windows, and aggregate ITGC control deficiencies into Significant Deficiency / Material Weakness evaluations (`.62`–`.66`).
- **ISO 31000:2018, ISO/IEC 27001:2022 (+ Amd 1:2024), ISO/IEC 27005:2022, COSO ERM (2017), COBIT 7, Open FAIR (`O-RA v2.1`/`O-RT v3.1`), CIS Controls v8.1, OWASP ASVS 5.0.0:**
  - Keep control libraries and scoring adapters framework-agnostic so tenants can import licensed ISO/COBIT/COSO/CIS v8.1 mappings, connect Open FAIR v2.1/v3.1 loss factors to CSF 2.0 Govern, and verify the Next.js/Prisma platform itself against **OWASP ASVS 5.0.0** security controls.

---

## 4. NIST CSRR, ERR, and Risk Detail Record (RDR) Fields

### 4.1 Notional Cybersecurity Risk Register (CSRR) Fields & Official JSON Schema
Sources: **NIST IR 8286 Rev. 1**, Section 3 (`Table 1`, p. 12) and Appendix D (`Table 9`, p. 64); official schema `https://csrc.nist.gov/files/pubs/ir/8286/r1/final/docs/risk_register_schema.json` (`$id`: `https://csrc.nist.gov/csrc/media/schema/olir/risk_register.v2.schema.json`).

| # | IR 8286 Rev. 1 Table 1 / Table 9 Column Name | Official JSON Schema Property (`risk_register.v2`) | JSON Type & Constraints | Schema Description |
|---|---|---|---|---|
| 1 | `ID (Risk Identifier)` | `riskId` | `string` (required) | `"Risk ID"` |
| 2 | `Priority` | *(Omitted in `risk_register.v2.schema.json`)* | *(Ordinal or scale indicator in Table 1 / Table 9)* | *(Not present in JSON schema)* |
| 3 | `Risk Description` | `riskDescription` | `string` (required) | `"Risk Description"` |
| 4 | `Risk Category` | `riskCategory` | `string` (required) | `"Risk Category"` |
| 5 | `Current Assessment — Likelihood` | `riskLikelihood` | `number` (required) | `"Current Assessment: Likelihood (%)"` |
| 6 | `Current Assessment — Impact` | `riskImpact` | `number` (required) | `"Current Assessment: Impact ($)"` |
| 7 | `Current Assessment — Exposure Rating` | `exposureRating` | `number` (required) | `"Current Assessment: Exposure Rating ($)"` |
| 8 | `Risk Response Type` | `riskResponseType` | `array` (required, `minItems: 1`, `uniqueItems: true`, enum: `"Accept"`, `"Avoid"`, `"Transfer"`, `"Mitigate"`, `"Realize"`, `"Share"`, `"Enhance"`) | `"Planned Risk Response"` |
| 9 | `Risk Response Cost` | `riskResponseCost` | `number` (required) | `"Risk Response Cost ($)"` |
| 10 | `Risk Response Description` (Table 9: `Risk Response`) | `riskResponseDescription` | `string` (required) | `"Planned Risk Response Description"` |
| 11 | `Risk Owner` | `riskOwnerPointOfContact` | `string` (required) | `"Risk owner(s) / point(s) of contact"` |
| 12 | `Status` | `status` | `string` (required) | `"Status"` |

### 4.2 Notional Enterprise Risk Register (ERR) Columns
Sources: **NIST IR 8286 Rev. 1**, Section 3.9 (`Table 5`, `Table 6`, pp. 42–43) & Appendix E (`Table 10`, p. 65); **NIST SP 800-221** (`Table 7`).
1. `ID (Risk Identifier)`
2. `Priority`
3. `Risk Description`
4. `Risk Category`
5. `Current Assessment — Financial Impact` (`OpEx` and `CapEx`)
6. `Current Assessment — Reputation Impact`
7. `Current Assessment — Mission Impact`
8. `Current Assessment — Likelihood`
9. `Current Assessment — Exposure Rating`
10. `Risk Response`
11. `Risk Owner`
12. `Status`

### 4.3 Notional Risk Detail Record (RDR) Fields & Official JSON Schema
Sources: **NIST IR 8286A Rev. 1**, Appendix B (`Table 10`, p. 66); official schema `https://csrc.nist.gov/files/pubs/ir/8286/r1/final/docs/risk_detail_record_schema.json` (`$id`: `https://csrc.nist.gov/csrc/media/schema/olir/risk_detail_record.v3.schema.json`).

| # | IR 8286A Rev. 1 Table 10 Field Label | Official JSON Schema Property (`risk_detail_record.v3`) | Type & Required Status |
|---|---|---|---|
| 1 | `Risk ID Number(s)` | `riskIdNumbers` | `string` (required) |
| 2 | `System Affected:` | `systemAffected` | `string` (required) |
| 3 | `Organization or business unit:` | `organizationOrBusinessUnit` | `string` (required) |
| 4 | `Risk Scenario Description` | `riskScenarioDescription` | `string` (required) |
| 5 | `Asset(s) Affected` | `assetsAffected` | `string` (required) |
| 6 | `Threat Source(s) / Actor(s) (with intent? with motivation?)` | `threatSourcesActors` | `string` (required) |
| 7 | `Threat Vector(s)` | `threatVectors` | `string` (required) |
| 8 | `Threat Event(s)` | `threatEvents` | `string` (required) |
| 9 | `Vulnerability / Predisposing Conditions` | `vulnerabilityPredisposingConditions` | `string` (required) |
| 10 | `Primary Adverse Impact (be sure to reconcile impact vs consequences)` | `primaryAdverseImpact` | `string` (required) |
| 11 | `Secondary Adverse Impact(s)` | `secondaryAdverseImpacts` | `string` (required) |
| 12 | `Other scenario details` | `otherScenarioDetails` | `string` (required) |
| 13 | `Risk Category` | `riskCategory` | `string` (required) |
| — | *(Section header: `Current Risk Analysis`)* | *(No property in `properties`, but `"currentRiskAnalysis"` is erroneously in `required`)* | *(CSRC schema bug)* |
| 14 | `Likelihood before controls (%)` | `likelihoodBeforeControls` | `number` (required) |
| 15 | `Impact before controls ($)` | `impactBeforeControls` | `number` (required) |
| 16 | `Exposure Rating before controls ($)` | `exposureRatingBeforeControls` | `number` (required) |
| 17 | `Planned Residual Risk Response` (`Accept`/`Avoid`/`Transfer`/`Mitigate`) | `plannedRiskResponse` | `array` (7-value enum, `minItems: 1`, `uniqueItems: true`; **omitted from `required`**) |
| 18 | `Planned Risk Response Description` | `plannedRiskResponseDescription` | `string` (required) |
| 19 | `Resource Requirements for Planned Risk Response` | `resourceRequirementsForPlannedRisk` | `string` (required) |
| 20 | `Planned Response Cost ($)` | `plannedResponseCost` | `number` (required) |
| 21 | `Likelihood after controls will be (%)` | `likelihoodAfterControlsWillBe` | `number` (required) |
| 22 | `Impact ($)` *(expected post-planned)* | `impactAfterControls` | `number` (required) |
| 23 | `Expected Exposure Rating ($)` | `expectedExposureRating` | `number` (required) |
| 24 | *(Row `Residual Risk Response as Implemented` —)* `Actual Response Cost ($)` | `actualResponseCost` | `number` (required) |
| 25 | `After controls are in place, measured Likelihood is (%)` | `likelihoodAfterControlsAreInPlaceWillBe` | `number` (required) |
| 26 | `Impact ($)` *(measured post-implementation)* | `impactAfterControlsAreInPlace` | `number` (required) |
| 27 | `Final Exposure Rating ($)` | `finalExposureRating` | `number` (required) |
| 28 | `Risk owner / point of contact` | `riskOwnerPointOfContact` | `string` (required) |
| 29 | `Date of risk identification` | `dateOfRiskIdentification` | `string` (required) |
| 30 | `Source of risk information` | `sourceOfRiskInformation` | `string` (required) |
| 31 | `Current status date` | `currentStatusDate` | `string` (required) |
| 32 | `Dependencies` | `dependencies` | `string` (required) |
| 33 | `Follow-up date` | `followUpDate` | `string` (required) |
| 34 | `Comments` | `comments` | `string` (optional — not in `required`) |

---

## 5. Commercial Capability Benchmark Matrix

**Notice:** Entries reflect **marketing and documentation claims on public pages retrieved on 2 December 2026**. **Marketing claims are claims, not verified capabilities.** `"not mentioned on fetched pages"` records only that the retrieved pages did not state that capability explicitly.

| Vendor | Risk ID & Assess | Risk Register Mgmt | Risk Appetite & Tol. | Risk Quant. | Cont. Control Mon. | Workflow Auto. | Issue & Remed. Mgmt | Ent. Risk Aggreg. | Third-Party Risk | Exec. Reporting | Reg. Mapping | Scenario Modeling | Evidence Mgmt | AI-Assisted Risk Mgmt |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **MetricStream** | `claimed on fetched page` | `claimed on fetched page` | `not mentioned on fetched pages` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `not mentioned on fetched pages` | `claimed on fetched page` | `claimed on fetched page` |
| **ServiceNow IRM** | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `not mentioned on fetched pages` | `claimed on fetched page` | `claimed on fetched page` |
| **Archer IRM** | `claimed on fetched page` | `not mentioned on fetched pages` | `not mentioned on fetched pages` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `not mentioned on fetched pages` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` |
| **Riskonnect** | `claimed on fetched page` | `not mentioned on fetched pages` | `not mentioned on fetched pages` | `claimed on fetched page` | `not mentioned on fetched pages` | `claimed on fetched page` | `not mentioned on fetched pages` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` |
| **SAFE Security** | `claimed on fetched page` | `not mentioned on fetched pages` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` |
| **Axio** | `claimed on fetched page` | `not mentioned on fetched pages` | `not mentioned on fetched pages` | `claimed on fetched page` | `not mentioned on fetched pages` | `not mentioned on fetched pages` | `not mentioned on fetched pages` | `not mentioned on fetched pages` | `not mentioned on fetched pages` | `claimed on fetched page` | `not mentioned on fetched pages` | `claimed on fetched page` | `not mentioned on fetched pages` | `not mentioned on fetched pages` |
| **LogicGate** | `claimed on fetched page` | `claimed on fetched page` | `not mentioned on fetched pages` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `not mentioned on fetched pages` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `not mentioned on fetched pages` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` |
| **AuditBoard (Optro)** | `claimed on fetched page` | `claimed on fetched page` | `not mentioned on fetched pages` | `not mentioned on fetched pages` | `claimed on fetched page` | `claimed on fetched page` | `not mentioned on fetched pages` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` |
| **OneTrust** | `claimed on fetched page` | `not mentioned on fetched pages` | `not mentioned on fetched pages` | `not mentioned on fetched pages` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `not mentioned on fetched pages` | `claimed on fetched page` | `claimed on fetched page` | `not mentioned on fetched pages` | `not mentioned on fetched pages` | `not mentioned on fetched pages` | `claimed on fetched page` |
| **CyberSaint** | `claimed on fetched page` | `claimed on fetched page` | `not mentioned on fetched pages` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `not mentioned on fetched pages` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` |
| **IBM OpenPages** | `claimed on fetched page` | `not mentioned on fetched pages` | `not mentioned on fetched pages` | `not mentioned on fetched pages` | `not mentioned on fetched pages` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `claimed on fetched page` | `not mentioned on fetched pages` | `not mentioned on fetched pages` | `claimed on fetched page` |
| **RiskLens** | `page not retrievable` | `page not retrievable` | `page not retrievable` | `page not retrievable` | `page not retrievable` | `page not retrievable` | `page not retrievable` | `page not retrievable` | `page not retrievable` | `page not retrievable` | `page not retrievable` | `page not retrievable` | `page not retrievable` | `page not retrievable` |

### Per-Vendor Notes
- **MetricStream** (`metricstream.com`, `/learn/what-is-cybersecurity-risk-register.html`, `/products/cyber-grc.htm`): Claims unified cyber risk register, FAIR simulation-based CRQ, 800+ pre-packaged controls across NIST/ISO/SOC 2/DORA/HIPAA/GDPR, evidence de-duplication, and Cyber Assistant/Agents. Configurable thresholds are claimed, though formal risk appetite/tolerance workflows and scenario modeling were not explicitly named on the fetched pages.
- **ServiceNow IRM** (`servicenow.com/products/integrated-risk-management.html`, `what-is-grc.html`, `what-is-risk-management.html`, Store `GRC: Advanced Risk` Oct 8, 2026 release, `Classic Risk Setup PDF`): Explicitly documents inherent/mitigating/residual/target assessments, qualitative + loss-expectancy risk appetite thresholds and breach workflows, Risk Events (with Basel/ORX), worst/best/average/sum entity/statement roll-ups, automated control testing, and Otto/GRC Advisor AI.
- **Archer IRM** (`archerirm.com`): Highlights Archer Evolv™ (492 proprietary AI models, 9,300+ regulatory sources), obligation extraction, continuous control mapping, regulatory scenario analysis, quantification, aggregation, and evidence/audit trails. Homepage refers to a central GRC repository and scoring/monitoring issues without explicitly naming "risk register", "risk appetite", or remediation tracking workflows.
- **Riskonnect** (`riskonnect.com`): Spans GRC, RMIS (claims/policies), Business Continuity (BIA), Active Risk Manager (Monte Carlo simulations), and 40+ Agentforce agents. Explicitly claims automated control testing (rather than "continuous control monitoring"), evidence/audit reporting, and regulatory mapping; risk register, risk appetite, and remediation workflows were not named on the fetched homepage.
- **SAFE Security** (`safe.security`, `SAFECRQ_Datasheet_2025.pdf`, `Simplify-FAIR-with-SAFEOne-FAIR-CAM-Factsheet.pdf`, RiskLens acquisition PR): Claims SafeX (100+ AI agents across CTEM and TPRM), automated FAIR-CAM control maturity/effectiveness via 100+ integrations, FAIR-MAM SEC incident materiality, what-if scenario modeling, risk appetite/tolerance alignment, and SEC/NYDFS board reporting. Uses a knowledge graph/scenario model rather than naming a "risk register."
- **Axio** (`axio.com`): Axio360 centers on cyber & OT/ICS risk quantification, cyber insurance tower stress-testing, assessments, AI risk (`Axio AIR`, assessing risks of AI adoption rather than AI-assisted risk automation), and BoD Insights.
- **LogicGate** (`logicgate.com`, Risk Cloud Quantify Help Center articles): No-code graph database connecting assets, controls, and risks; Risk Cloud Quantify runs 50,000-trial Open FAIR Monte Carlo simulations; claims Automated Control Testing, evidence collection, Risk Repository mapping, TPRM, and GRC Agents ("Config Newton"). Issue notifications and a Risk Responses workflow are named without detailing remediation tracking, regulatory mapping, or risk appetite.
- **AuditBoard (rebranded Optro)** (`auditboard.com` redirects/serves **Optro**, `optro.ai/blog/best-risk-management-software`): Renamed March 9, 2026. Claims autonomous testing, evidence-collecting AI agents, full risk registers by type and entity, ERM scenario planning, issues system-of-record, and multi-framework libraries (COSO, NIST CSF, NIST AI RMF, ISO 27001, SOC 2). Risk appetite, CRQ, and remediation tracking were not claimed under Optro's capability bullets on fetched pages.
- **OneTrust** (`onetrust.com`): Main homepage focuses on AI Governance, Privacy, Data Use, Tech Risk & Compliance, and Third-Party Management with AI-assisted assessments, intake-to-monitoring workflows, issue detection, and vendor mitigation. Risk register, appetite, CRQ, ERM aggregation, regulatory mapping, scenario modeling, and evidence management were not claimed on the main homepage (separate resource/glossary listings exist but were outside the core homepage claim set).
- **CyberSaint** (`cybersaint.io`): Claims patented Graph Neural Net engine, CyberStrong Compliance/Risk/Executive Hubs, control-linked risk register, FAIR and NIST 800-30 quantification + ROSI, Continuous Control Monitoring, Agentic Evidence Collection, automated framework crosswalking, remediation tracking, and SEC board reporting. TPRM and formal risk appetite modules were not claimed on the homepage.
- **IBM OpenPages** (`ibm.com/products/openpages`): Modular platform (Operational, IT Governance, TPRM, BCM, Regulatory Compliance, Internal Audit, Model Risk Governance), OpenPages GRC Canvas, watsonx.ai / BYO-AI, and OpenPages MCP Server. Note that "Model Risk Governance" refers to governance of AI/quantitative models rather than cyber scenario modeling.
- **RiskLens** (`risklens.com` -> `HTTP 500`): Standalone website unretrievable. Verified via SAFE Security's July 12, 2023 press release that SAFE Security acquired RiskLens, integrating RiskLens's FAIR quantification methodology and leadership (Nick Sanna, Jack Jones) into SAFE.

---

## 6. Proposed Implementation for `/Users/mflax/cyber-risk-platform`

> **Status of this section.** This is the research pass's proposal for the full product, written before implementation. It is not a description of what exists. Model and table names here differ from the code. The implemented design is in `ARCHITECTURE.md` and `DATABASE_SCHEMA.md`; what was adopted, deferred or rejected is recorded in `DECISION_LOG.md` (ADR-012) and `PRODUCT_BACKLOG.md`.

### 6.1 PostgreSQL / Prisma Data Architecture
1. **Organizational Hierarchy & BIA (`OrgUnit`, `SystemAsset`, `BusinessImpactAnalysis`):**
   - Implement the 3-tier hierarchy (`Enterprise` -> `BusinessUnit` -> `System/Service`) per SP 800-39 and IR 8286Cr1.
   - Store a dedicated **`BusinessImpactAnalysis` (BIA Register)** table (`assetId`, `confidentialityCriticality`, `integrityCriticality`, `availabilityCriticality`, `gracefulDegradationNotes`, `rtoHours`, `rpoHours`, `mtdHours`, `dependenciesJson`, `isHighValueAsset`) feeding impact scoring in the risk register.
2. **Risk Register & Risk Detail Record (`Risk`, `RiskAssessment`, `RiskQuantification`):**
   - `Risk` stores all 11 CSRC CSRR fields + `priority` (`Int`), `isPositiveOpportunity` (`Boolean`), `orgUnitId`, `systemId`, `ownerId`, and `managerId` (separating accountability from day-to-day management per IR 8286r1).
   - `RiskDetailRecord` stores the 34 IR 8286Ar1 Table 10 fields (assets, threat actors/vectors/events, vulnerabilities/predisposing conditions, primary/secondary adverse impacts, dependencies, identification/status/follow-up dates, source, comments) plus SP 800-30r1 Appendix K assessment assumptions/uncertainty metadata.
   - `RiskAssessment` captures immutable phase snapshots (`INHERENT`, `CURRENT`, `PLANNED_RESIDUAL`, `TARGET`) storing both qualitative coordinates (`likelihoodScore`, `impactScore`, `compositeScore`, `bandLabel`) and quantitative figures (`likelihoodPct`, `impactUsd`, `exposureUsd`, `opexImpact`, `capexImpact`, `reputationLevel`, `missionLevel`).
   - **Configurable Qualitative Scale Note:** **The platform's default 5×5 qualitative scale with bands 1–4 Low, 5–11 Moderate, 12–19 High, and 20–25 Critical is a configurable project default and is not a NIST-mandated threshold.** Persist scale definitions in a tenant-configurable `RiskScaleConfig` table so organizations can adjust matrix dimensions, band cutoffs, or operate purely quantitatively per NIST IR 8286r1/8286Ar1.
   - `RiskQuantification` captures Three-Point Estimation (`min/mostLikely/max` frequency and loss) and optional Open FAIR factor attributes (`TEF`, `Vulnerability`, `LEF`, `PLM`, `SLM`, `ALE`) cleanly separated from ordinal 1–5 ratings.
3. **Appetite, Treatment, POA&M & Acceptance (`RiskAppetiteRule`, `RiskResponse`, `PoamItem`, `RiskAcceptance`):**
   - `RiskAppetiteRule` defines board/executive appetite statements, max qualitative band, and max monetary single-loss/aggregate thresholds per `OrgUnit` and `RiskCategory`.
   - `RiskResponse` supports multi-select NIST enums (`ACCEPT`, `AVOID`, `TRANSFER`, `MITIGATE`, `REALIZE`, `SHARE`, `ENHANCE`), `plannedCostUsd`, `actualCostUsd`, `resourcePlan`, and action owner.
   - `PoamItem` tracks remediation milestones, due dates, responsible owners, and `sectorMode` (`FEDERAL` vs. `PRIVATE`).
   - `RiskAcceptance` enforces executive/Authorizing Official sign-off, justification, compensating controls, risk reserve amount, and mandatory `expiresAt` / `reviewDate`.
4. **Controls, Assurance, Evidence & Audit (`Framework`, `FrameworkControl`, `Control`, `ControlTest`, `EvidenceArtifact`, `AuditLog`):**
   - Pre-load open catalogs (`NIST CSF 2.0`, `SP 800-53 Rev. 5 / 5.2.0`, `SP 800-221A`, `OWASP ASVS 5.0.0`) with tenant import adapters for licensed standards (`ISO`, `COSO`, `COBIT`, `CIS`).
   - `ControlTest` separates `designEffectiveness` from `operatingEffectiveness`, captures test method (`INQUIRY`, `OBSERVATION`, `INSPECTION`, `REPERFORMANCE`), interim roll-forward dates, and deficiency severity (`DEFICIENCY`, `SIGNIFICANT_DEFICIENCY`, `MATERIAL_WEAKNESS`) for SOX/A-123 reporting.
   - `EvidenceArtifact` stores file metadata, SHA-256 hash, collector, collection date, and expiration; `AuditLog` records immutable append-only JSON diffs (`actorId`, `role`, `action`, `entityType`, `entityId`, `before`, `after`, `createdAt`).
5. **Incident Materiality & Enterprise Aggregation (`SecurityIncident`, `IncidentMateriality`, `EnterpriseRiskRollup`):**
   - `SecurityIncident` tracks discovery timestamp, linked risks/assets/controls, `IncidentMateriality` assessment (financial/operational/reputational impact, determination timestamp, **auto-calculated 4-business-day SEC Form 8-K Item 1.05 deadline**, Attorney General delay flag, amendment history).
   - `EnterpriseRiskRollup` maps BU risks into ERR records (`Financial OpEx/CapEx`, `Reputation`, `Mission`) with `correlationGroupId` to prevent double-counting shared threats/vendors during enterprise aggregation.

### 6.2 Workflow Rules
- **No `"Ignore"` State & Implicit Acceptance Flagging:** Any risk cannot transition to `CLOSED` without an active `RiskResponse`. Open risks whose `CURRENT` score/exposure breaches `RiskAppetiteRule` without an active `PoamItem` or non-expired `RiskAcceptance` automatically enter `IMPLICIT_ACCEPTANCE_BREACH` escalation.
- **Private-Sector POA&M Disclosure Rule (IR 8286B-upd1 Sec. 2.3.6):** When `tenant.sectorMode = PRIVATE`, risks tied to unfinished POA&Ms continue counting toward active accepted residual exposure in ERR/ERP reporting rather than being suppressed.
- **Segregation of Duties & Evidence Enforcement:** Prisma/API middleware blocks `RiskOwner` or `ControlOwner` from self-approving `RiskAcceptance` or `ControlTest` sign-off; SOX-scoped controls with only `INQUIRY` evidence cannot be marked `OPERATING_EFFECTIVE`.
- **Incident-to-Risk Loop:** Confirming a `SecurityIncident` creates mandatory reassessment tasks on affected `Risk` and `Control` records (`SP 800-61r3`).
- **CSRC Schema Compatibility Layer:** JSON export includes `Priority` cleanly in CSRR exports and handles CSRC's `risk_detail_record.v3.schema.json` defect (requiring `plannedRiskResponse` internally while offering a compatibility toggle for external validators).

### 6.3 Reporting Deliverables
- **CSRR & RDR Dossiers:** Exportable CSRR grid, full 34-field RDR dossier, and `SP 800-30r1 Appendix K` Risk Assessment Report PDF/JSON.
- **ERR & Top-N Enterprise Risk Profile (ERP):** Multi-impact (`Financial OpEx/CapEx`, `Reputation`, `Mission`) portfolio view showing tolerance breaches, positive opportunities, and correlated risk clusters.
- **SEC Reg S-K Item 106 & Form 8-K Item 1.05 Readiness Pack:** Audit-ready timeline of materiality determinations, third-party oversight, and board governance cadence.
- **SOX / OMB A-123 Control Assurance & POA&M Pack:** Control design/operating pass rates, overdue POA&Ms, expiring risk acceptances, and aggregated Material Weakness dashboard.

---

## 7. Identified Limitations

1. **Copyright / Paywall Constraints:** Full control text for ISO 31000, ISO/IEC 27001/27005, COSO ERM, COBIT 7, Open FAIR v2.1/v3.1, and CIS Controls v8.1 cannot be redistributed natively without vendor/publisher licensing.
2. **2025–2026 Regulatory & Standards Churn:**
   - **NIST SP 800-221 Rev. 1** is in Initial Public Draft (comments close **Dec 7, 2026**).
   - **ISO 31000:2018** is under active revision (`ISO/DIS 31000`); **COBIT 7** (Oct 27, 2026) runs alongside **COBIT 2019** through Dec 31, 2027.
   - **SEC Reg S-K Item 106 / Form 8-K Item 1.05** face active 2026 industry reform/rescission petitions; **PCAOB AS 2201** amendments become effective **Dec 15, 2026**.
3. **Upstream NIST JSON Schema Defects:** `risk_register.v2.schema.json` omits `Priority` and numeric range validation (`0..100%`, `>= 0`); `risk_detail_record.v3.schema.json` lists `"currentRiskAnalysis"` in `required` without defining it in `properties` and omits `"plannedRiskResponse"` from `required`.
4. **Vendor Benchmark Epistemology:** Vendor cells represent marketing claims on public URLs, not verified software behavior (`risklens.com` returned `HTTP 500`).
5. **Qualitative Scoring Math Risks:** Ordinal 5×5 matrices (including the configurable `1–4 / 5–11 / 12–19 / 20–25` default) cannot be summed into enterprise financial totals without monetary/impact normalization.

---

## 8. Features Intentionally Excluded or Deferred (with Reason)

| Feature | Status | Rationale |
|---|---|---|
| **Built-in 50,000-trial Monte Carlo & FAIR-CAM telemetry engine** | **Deferred** (Phase 2+) | High calibration and integration complexity for v1; implement structured Three-Point & Open FAIR factor storage plus import APIs for specialized CRQ tools first. |
| **Pre-populated copyrighted framework texts (ISO/COBIT/COSO/CIS v8.1)** | **Excluded** (Bring-Your-Own-License import) | Avoids copyright infringement; ship open NIST/OWASP catalogs natively and support customer CSV/JSON import for licensed standards. |
| **Autonomous AI agents executing risk/control/approval writes** | **Excluded** | Conflicts with human governance accountability (`IR 8286r1`, `SEC Item 106`, `PCAOB AS 2201`); keep AI features strictly read/draft-only with human approval. |
| **100+ turnkey SIEM/EDR/Cloud/CMDB connectors** | **Deferred** | Premature for v1 governance core; expose signed REST/webhook ingestion and manual/CSV evidence attachments initially. |
| **RMIS (insurable claims, policy billing, EHS/patient safety)** | **Excluded** | Out of scope for cyber/ICT risk governance; model cyber insurance solely as a `TRANSFER` risk response reference. |
| **Native SEC Inline XBRL (`CYD`) EDGAR filing engine** | **Excluded** | Organizations file 8-K/10-K via dedicated SEC filing software; export validated timestamps and narrative packets instead. |
