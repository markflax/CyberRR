# Enterprise Cyber GRC Platform Expansion

Spec as provided by Mark Flax on Dec 2, 2026. Saved verbatim.

## Objective

Expand the existing Cyber Risk Register and Exception Management application into an enterprise-grade, integrated Cyber Governance, Risk and Compliance platform.

Create five additional navigation blades:

1. Automated Risk Assessments
2. Third-Party Risk Management
3. Policy and Control Mapping
4. Compliance Dashboards and Reporting
5. AI and Advanced Analytics

The application must support enterprise cybersecurity governance, IPO readiness, internal and external audits, regulatory compliance, executive reporting and continuous risk management.

## Global Development Requirements

Before implementing any functionality:

- Inspect the existing application architecture, database schema, authentication model, components, navigation, design system and APIs.
- Reuse existing components and functionality wherever possible.
- Preserve all existing Cyber Risk Register and Exception Management functionality.
- Do not replace the existing technology stack unnecessarily.
- Create a phased implementation plan before modifying the application.
- Use database migrations that preserve existing records.
- Do not create disconnected modules or duplicate systems of record.
- Use relational data models and shared services.
- Support production data and clearly labeled demonstration data.
- Do not present simulated integrations or AI-generated information as verified production data.

## Standards and Framework Alignment

Design functionality to support:

- NIST Cybersecurity Framework 2.0
- NIST SP 800-30 Rev. 1
- NIST SP 800-37 Rev. 2
- NIST SP 800-53 Rev. 5
- NIST SP 800-53A
- NIST SP 800-161 Rev. 1
- NIST IR 8286 series
- NIST SP 800-221
- NIST AI Risk Management Framework
- ISO/IEC 27001:2022
- ISO/IEC 27002:2022
- ISO/IEC 27005:2022
- ISO 31000:2018
- ISO/IEC 27036 series
- COBIT 2019
- CIS Controls v8.1
- SOC 2 Trust Services Criteria
- GDPR
- HIPAA Security Rule
- PCI DSS 4.0.1
- SOX IT General Controls
- Applicable SEC cybersecurity disclosure requirements
- Open FAIR risk analysis methodology

Frameworks must be configurable, version-controlled and extensible. Do not hardcode regulatory applicability or represent framework mappings as automatic proof of compliance.

Respect licensing requirements for proprietary standards and framework content.

# Blade 1: Automated Risk Assessments

## Purpose

Provide a centralized assessment engine capable of identifying, evaluating, quantifying and documenting cybersecurity risks across the enterprise.

## Navigation Tabs

- Overview
- All Assessments
- Assessment Templates
- Assessment Campaigns
- Assessment Builder
- Quantitative Analysis
- Scheduled Assessments
- Assessment Findings
- Assessment History
- Configuration

## Assessment Dashboard

Display:

- Total assessments
- Assessments in progress
- Completed assessments
- Overdue assessments
- Critical and high-risk findings
- Assessments awaiting approval
- Upcoming reassessments
- Average assessment completion time
- Assessment coverage by business unit
- Assessment coverage by geography
- Risk exposure identified through assessments
- Assessment trends over time

Every dashboard metric must support drill-down into the underlying records.

## Built-in Assessment Templates

Provide configurable templates for:

- Enterprise cybersecurity risk
- Business application risk
- Cloud security risk
- Infrastructure risk
- Data privacy risk
- AI and machine learning risk
- Third-party risk
- Business continuity and disaster recovery
- Ransomware readiness
- Identity and access management
- Data protection
- Mergers and acquisitions
- Regulatory compliance
- Security architecture review
- New technology deployment
- Vulnerability risk
- Crown jewel assessment
- Project security assessment
- Threat scenario assessment
- Control effectiveness assessment

Allow administrators to create, clone, edit, publish, archive and version templates.

## Assessment Record

Capture:

- Unique assessment ID
- Assessment name and description
- Assessment type
- Business objective
- Assessment scope
- Business unit
- Legal entity
- Geographic region
- Assessment owner
- Business owner
- Technical owner
- Assigned assessor
- Reviewers and approvers
- Associated assets and applications
- Associated business processes
- Data classification
- Crown jewel designation
- Regulatory applicability
- Assessment methodology
- Start date
- Due date
- Completion date
- Next reassessment date
- Assessment status
- Supporting evidence
- Assumptions and limitations
- Executive summary
- Findings and recommendations
- Approval history

## Dynamic Assessment Builder

Create a visual questionnaire builder supporting:

- Yes/no questions
- Multiple choice
- Single selection
- Free text
- Numeric values
- Percentage values
- Date fields
- File attachments
- Evidence requirements
- Conditional branching
- Weighted questions
- Mandatory questions
- Scoring rules
- Control mappings
- Automated follow-up questions
- Automated finding generation
- Question dependencies
- Reusable question libraries
- Template versioning

Support section-level and question-level assignments.

## Qualitative Risk Assessment

Support configurable scoring using:

- Threat likelihood
- Vulnerability exposure
- Threat capability
- Threat intent
- Control effectiveness
- Financial impact
- Operational impact
- Reputational impact
- Legal and regulatory impact
- Customer impact
- Confidentiality impact
- Integrity impact
- Availability impact
- Health and safety impact
- Risk velocity
- Risk persistence
- Risk proximity
- Assessment confidence

Calculate and display:

- Inherent risk
- Current residual risk
- Target residual risk
- Risk appetite threshold
- Risk tolerance threshold
- Risk treatment priority
- Risk trend
- Control effectiveness
- Scoring confidence

Provide configurable 3x3, 4x4 and 5x5 risk matrices.

Use likelihood multiplied by impact as an available baseline methodology, not as a universally mandated formula.

Allow velocity and other factors to influence prioritization through configurable rules.

Store scoring methodology versions and calculation explanations.

## Quantitative Risk Assessment

Provide an optional FAIR-aligned quantitative assessment capability.

Support:

- Threat event frequency
- Loss event frequency
- Vulnerability probability
- Primary loss magnitude
- Secondary loss magnitude
- Minimum, most likely and maximum loss estimates
- Annualized loss exposure
- Single loss expectancy
- Annual rate of occurrence
- Probability distributions
- Monte Carlo simulations
- Confidence intervals
- Expected loss
- Median loss
- P90 and P95 loss exposure
- Loss exceedance curves
- Financial impact scenarios
- Mitigation cost
- Expected risk reduction
- Return on security investment
- Sensitivity analysis

Clearly distinguish estimated values from measured values.

Do not present quantitative results with unsupported precision.

Allow users to compare current and proposed mitigation scenarios.

## Assessment Workflow

Draft → Assigned → In Progress → Submitted → Under Review → Approved → Remediation Required or Closed → Reassessment Due

Support:

- Multi-stage approvals
- Role-based approvals
- Delegated assignments
- Reviewer comments
- Requests for additional evidence
- Automated reminders
- Escalation rules
- Reassessment scheduling
- Complete audit history

## Automated Finding Generation

Allow assessment responses and scoring thresholds to generate findings automatically.

Each finding must support:

- Severity
- Description
- Evidence
- Root cause
- Affected assets
- Related controls
- Business impact
- Recommended remediation
- Assigned owner
- Target remediation date

Allow findings to create or link to:

- Cyber risk records
- Control deficiencies
- Remediation actions
- Policy exceptions
- Third-party risks

Require human review before automatically generated findings become approved enterprise risk records.

# Blade 2: Third-Party Risk Management

## Purpose

Manage the complete third-party cybersecurity risk lifecycle from initial intake through onboarding, continuous monitoring, reassessment and termination.

## Navigation Tabs

- Overview
- Vendor Inventory
- Vendor Intake
- Due Diligence
- Questionnaires
- Vendor Assessments
- Contract Reviews
- Continuous Monitoring
- Fourth-Party Risk
- Findings and Remediation
- Vendor Exceptions
- Offboarding
- Reporting

## Vendor Inventory

Capture:

- Unique vendor ID
- Legal company name
- Trading name
- Parent company
- Vendor website
- Vendor headquarters
- Geographic operating locations
- Services provided
- Vendor category
- Business owner
- Relationship manager
- Procurement owner
- Security owner
- Legal owner
- Business units supported
- Contract value
- Annual spend
- Contract start and end dates
- Renewal date
- Vendor criticality
- Inherent risk rating
- Residual risk rating
- Data classification
- Data processing locations
- Personal information processed
- Privileged access
- Network connectivity
- Production environment access
- Subprocessors
- Business continuity dependencies
- Regulatory applicability
- Assessment status
- Approval status
- Last assessment date
- Next assessment date
- External security rating
- Open findings
- Associated risks
- Associated exceptions
- Vendor lifecycle status

Support parent-child vendor relationships and multiple services per vendor.

## Vendor Tiering

Provide configurable vendor tiers:

- Tier 1: Critical
- Tier 2: High
- Tier 3: Moderate
- Tier 4: Low

Calculate recommended tier using:

- Business criticality
- Data sensitivity
- Volume of data processed
- Privileged access
- Operational dependency
- Financial exposure
- Regulatory exposure
- Geographic risk
- Supply chain concentration
- Availability of alternative providers
- Recovery capabilities

Allow authorized overrides with mandatory justification.

## Vendor Intake

Create an intake workflow that determines:

- What service is being purchased?
- Who owns the business relationship?
- What systems and data will the vendor access?
- Will personal or sensitive information be processed?
- Will the vendor access production environments?
- Will AI be used?
- Will subcontractors process company information?
- Where will information be stored?
- Is the vendor supporting a critical business process?
- What is the impact of a vendor outage?
- Is a security assessment required?
- Is a privacy impact assessment required?
- Is legal review required?

Automatically route vendors to the appropriate review process.

## Due Diligence and Evidence

Support collection and review of:

- SOC 2 Type I and Type II reports
- ISO 27001 certificates
- Penetration testing summaries
- Vulnerability management documentation
- Security policies
- Incident response plans
- Business continuity plans
- Disaster recovery test results
- Cyber insurance certificates
- Data processing agreements
- Privacy policies
- Subprocessor inventories
- Security architecture diagrams
- AI governance documentation
- Regulatory attestations

Track document issue dates, expiration dates, review status, reviewer, scope and identified limitations.

Support evidence expiration notifications.

## Vendor Questionnaires

Provide templates aligned to:

- Shared Assessments SIG
- Cloud Security Alliance CAIQ
- NIST CSF
- ISO 27001
- Privacy and data protection
- AI security
- Business continuity
- Software supply chain security
- Secure development practices

Use licensed or authorized content where required.

Support vendor-facing questionnaire completion, secure document uploads, conditional questions, scoring and follow-up requests.

## Contract Security Review

Create a structured contract review checklist covering:

- Security obligations
- Data ownership
- Data residency
- Data retention
- Data deletion
- Incident notification requirements
- Right to audit
- Vulnerability management
- Encryption
- Access controls
- Subprocessor approval
- Business continuity
- Disaster recovery
- RTO and RPO commitments
- Cyber insurance
- Indemnification
- Liability limitations
- Regulatory cooperation
- AI model training restrictions
- Termination assistance
- Security obligations following termination

Record whether each requirement is present, absent, insufficient, not applicable or pending legal review.

Do not treat automated contract analysis as legal approval.

## Continuous Monitoring

Design integration interfaces for:

- SecurityScorecard
- BitSight
- UpGuard
- Black Kite
- Recorded Future
- Public vulnerability intelligence
- CISA Known Exploited Vulnerabilities
- Security incident notifications
- External attack surface monitoring
- Certificate and domain monitoring

Monitor:

- Security rating deterioration
- Publicly disclosed breaches
- Ransomware incidents
- Critical vulnerability exposure
- Evidence expiration
- Contract expiration
- Overdue remediation
- Changes in ownership
- Material changes in service
- Subprocessor changes

Record source, observation date, confidence and verification status.

Automatically create review tasks when thresholds are exceeded.

## Fourth-Party and Concentration Risk

Track vendor dependencies, subprocessors, cloud hosting providers and shared infrastructure.

Identify:

- Multiple critical vendors relying on the same provider
- Geographic concentration
- Single points of failure
- Common technology dependencies
- Critical services without viable alternatives
- Shared supply chain exposures

Provide an interactive dependency visualization.

## Vendor Lifecycle

Requested → Intake Review → Due Diligence → Security Assessment → Contract Review → Approval → Active → Continuous Monitoring → Reassessment → Renewal or Offboarding → Archived

Require documented risk acceptance for vendors approved with unresolved risks.

## Vendor Offboarding

Track:

- Access revocation
- Account termination
- Data return
- Data deletion certification
- API credential revocation
- Integration removal
- Asset return
- Contract termination
- Final security review
- Remaining contractual obligations

# Blade 3: Policy and Control Mapping

## Purpose

Create a unified control framework that allows the organization to implement a control once and map it to multiple compliance obligations.

## Navigation Tabs

- Overview
- Policy Library
- Control Library
- Framework Library
- Framework Mapping
- Statement of Applicability
- Control Assessments
- Control Testing
- Evidence Library
- Control Deficiencies
- Policy Exceptions
- Compliance Obligations
- Change History

## Unified Control Framework

Create a master control library independent of individual compliance frameworks.

Each control must capture:

- Unique control ID
- Control name
- Control objective
- Control description
- Control domain
- Control category
- Control owner
- Control operator
- Business owner
- Control type
- Preventive, detective or corrective classification
- Manual, automated or hybrid classification
- Key control designation
- SOX relevance
- Implementation status
- Implementation description
- Applicable business units
- Applicable systems
- Applicable geographic regions
- Applicable legal entities
- Control frequency
- Testing frequency
- Last test date
- Next test date
- Design effectiveness
- Operating effectiveness
- Overall effectiveness
- Maturity rating
- Evidence requirements
- Related policies
- Related risks
- Related exceptions
- Related findings
- Related remediation actions
- Framework mappings
- Compensating controls

## Framework Management

Allow administrators to import and manage frameworks containing:

- Framework name
- Framework version
- Publication date
- Effective date
- Requirement identifier
- Requirement title
- Requirement description
- Parent requirement
- Applicability criteria
- Requirement category
- Source reference
- Licensing information
- Superseded requirement references

Support many-to-many mappings between enterprise controls and framework requirements.

Classify mappings as:

- Full coverage
- Partial coverage
- Supporting coverage
- No coverage
- Not applicable
- Pending validation

Require mapping rationale, reviewer and approval date.

## Policy Management

Support:

- Policy
- Standard
- Procedure
- Guideline
- Technical baseline

Capture:

- Document ID
- Document title
- Document owner
- Document classification
- Version
- Effective date
- Review date
- Approval authority
- Applicable audience
- Business units
- Geographic applicability
- Related controls
- Related frameworks
- Related exceptions
- Publication status
- Employee acknowledgment requirements

Provide document versioning, approval workflows, review reminders, acknowledgment tracking and change history.

## ISO 27001 Statement of Applicability

Create a dedicated Statement of Applicability capability.

Capture:

- Control reference
- Control description
- Applicability
- Justification for inclusion
- Justification for exclusion
- Implementation status
- Implementation evidence
- Responsible owner
- Associated risks
- Review date
- Approval status

Support controls beyond ISO Annex A when required by the organization's risk treatment process.

Allow export of a version-controlled Statement of Applicability.

## Control Testing

Support:

- Design effectiveness testing
- Operating effectiveness testing
- Automated control testing
- Manual control testing
- Sample-based testing
- Continuous control monitoring

Capture:

- Test ID
- Test objective
- Test procedure
- Test period
- Population
- Sample size
- Sample selection method
- Expected result
- Actual result
- Test evidence
- Tester
- Independent reviewer
- Test conclusion
- Identified deficiencies
- Retest requirements

Test results:

- Effective
- Partially effective
- Ineffective
- Not tested
- Not applicable

Track design effectiveness separately from operating effectiveness.

## Evidence Management

Create a reusable evidence repository.

Evidence must include:

- Evidence ID
- Evidence name
- Evidence type
- Source system
- Collection method
- Collection timestamp
- Evidence owner
- Reporting period
- Associated controls
- Associated framework requirements
- Associated assessments
- Review status
- Reviewer
- Expiration date
- Data classification
- Retention requirements
- Integrity hash where appropriate

Allow one evidence record to support multiple controls and frameworks.

Maintain evidence lineage and historical versions.

## Control Deficiency Management

Allow failed control tests to generate deficiencies.

Track:

- Severity
- Root cause
- Business impact
- Affected control
- Affected frameworks
- Associated risks
- Compensating controls
- Remediation plan
- Remediation owner
- Target date
- Retest result
- Closure approval

Support SOX-related deficiency classifications, with final classification reserved for authorized management and audit personnel.

# Blade 4: Compliance Dashboards and Reporting

## Purpose

Provide real-time or appropriately timestamped visibility into cybersecurity risk, control effectiveness, regulatory compliance, audit readiness and remediation performance.

## Navigation Tabs

- Executive Overview
- Board Dashboard
- Risk Posture
- Framework Compliance
- Audit Readiness
- Control Effectiveness
- Third-Party Risk
- Exceptions
- Remediation
- Regulatory Obligations
- Report Builder
- Scheduled Reports

## Executive Dashboard

Display:

- Overall cyber risk posture
- Total active risks
- Critical and high residual risks
- Risks exceeding appetite
- Risk exposure trends
- Quantified financial risk exposure
- Critical vendor exposure
- Control effectiveness
- Open control deficiencies
- Active policy exceptions
- Expired exceptions
- Overdue remediation
- Upcoming regulatory deadlines
- Audit readiness indicators
- Significant changes since the previous reporting period

Provide comparisons by month, quarter and year.

## Board Dashboard

Create a simplified board-level view focused on:

- Enterprise cyber risk posture
- Top enterprise cybersecurity risks
- Risks exceeding approved appetite
- Material business exposure
- Financial loss scenarios
- Crown jewel exposure
- Cybersecurity program effectiveness
- Significant third-party dependencies
- Major control deficiencies
- Risk acceptance decisions
- Remediation progress
- Emerging threats
- Management actions
- Decisions requiring board attention

Avoid excessive operational metrics.

Support approved reporting snapshots for historical board records.

## Framework Compliance Dashboard

Display:

- Framework applicability
- Applicable requirements
- Requirements with mapped controls
- Requirements with validated coverage
- Requirements with effective controls
- Requirements with insufficient evidence
- Requirements with deficiencies
- Requirements not assessed
- Requirements not applicable
- Compliance gaps
- Historical trends

Keep control coverage, implementation, testing, evidence completeness and compliance conclusions separate.

Never represent a control mapping percentage as a definitive compliance certification.

## Audit Readiness

Support audit engagements with:

- Audit name
- Audit type
- Audit scope
- Auditor
- Audit owner
- Audit period
- Audit start date
- Audit completion date
- Requested evidence
- Evidence submission status
- Evidence review status
- Open requests
- Audit findings
- Management responses
- Remediation commitments

Support a provided-by-client evidence request tracker.

Provide read-only, scoped auditor access.

## Reporting Visualizations

Implement:

- Interactive risk heat maps
- Risk appetite threshold charts
- Inherent versus residual risk comparisons
- Risk exposure trends
- Control effectiveness trends
- Compliance coverage matrices
- Vendor risk distribution
- Vendor concentration charts
- Exception aging
- Remediation aging
- Assessment completion trends
- Risk velocity indicators
- Financial exposure distributions
- Loss exceedance curves
- Geographic risk distribution
- Business unit risk comparisons

Every visualization must support appropriate drill-down and filtering.

## Global Filters

Support:

- Date range
- Reporting period
- Business unit
- Legal entity
- Geography
- Risk category
- Risk severity
- Risk owner
- Control domain
- Compliance framework
- Vendor tier
- Assessment type
- Remediation status

Maintain consistent filter behavior across dashboards.

## Report Builder

Allow users to create configurable reports using approved data sources.

Support:

- Drag-and-drop report components
- Configurable columns
- Grouping
- Sorting
- Filters
- Saved report templates
- Scheduled report generation
- Distribution lists
- PDF export
- Excel export
- CSV export
- PowerPoint-compatible executive reporting
- Historical reporting snapshots

Apply role-based access and data classification restrictions to exports.

# Blade 5: AI and Advanced Analytics

## Purpose

Create an AI-assisted cyber risk intelligence capability that identifies emerging exposure, analyzes enterprise risk relationships and supports evidence-based decision-making.

AI must augment human judgment rather than independently approve risks, exceptions or compliance conclusions.

## Navigation Tabs

- Intelligence Overview
- AI Risk Analyst
- Emerging Risks
- Predictive Analytics
- Risk Correlation
- Scenario Analysis
- Threat Intelligence
- Remediation Prioritization
- Executive Insights
- AI Recommendations
- AI Governance
- Model Configuration

## AI Risk Analyst

Provide a conversational interface that allows authorized users to ask questions about application data.

Example questions:

- What are our top five enterprise cybersecurity risks?
- Which risks exceed approved risk appetite?
- Which critical vendors have deteriorating security posture?
- Which control deficiencies affect multiple frameworks?
- Which exceptions are creating the greatest exposure?
- Which business units have the highest residual risk?
- What risks are associated with our crown jewels?
- What changed in our risk posture this quarter?
- Which remediation activities provide the greatest estimated risk reduction?
- Prepare an executive summary for the next board meeting.
- Identify potential material cybersecurity exposure requiring management review.

Answers must include:

- Supporting source records
- Relevant evidence
- Record identifiers
- Data timestamps
- Assumptions
- Confidence or uncertainty information
- Recommended next actions

Do not fabricate missing data.

## Emerging Risk Detection

Analyze available information for:

- Increasing residual risk
- Deteriorating control effectiveness
- Increasing vulnerability exposure
- Repeated control failures
- Expiring risk exceptions
- Overdue remediation
- Vendor security deterioration
- Changes in threat activity
- Increasing business dependency
- Geographic concentration
- Emerging regulatory obligations
- Evidence gaps
- Repeated assessment findings

Generate actionable alerts with supporting evidence.

## Predictive Analytics

Support statistical forecasting when sufficient historical data exists.

Potential forecasts include:

- Risk threshold breaches
- Remediation deadline misses
- Exception expiration exposure
- Vendor risk deterioration
- Control failure probability
- Assessment completion delays
- Future financial loss exposure
- Audit readiness trends

Distinguish statistical predictions from rule-based alerts and generative AI recommendations.

Display:

- Forecast period
- Historical data used
- Model version
- Confidence interval where applicable
- Prediction limitations
- Last calculation date
- Validation performance

Do not claim predictive accuracy without appropriate validation.

## Risk Correlation Engine

Identify relationships between:

- Risks
- Threats
- Vulnerabilities
- Assets
- Applications
- Business processes
- Vendors
- Controls
- Policies
- Exceptions
- Regulatory requirements
- Remediation actions
- Security incidents

Provide an interactive relationship graph.

Identify potential:

- Cascading business impacts
- Common control dependencies
- Shared vendor dependencies
- Duplicate risks
- Systemic control failures
- Concentration risk
- Aggregate exposure
- Single points of failure

Avoid double-counting financial exposure across correlated risks.

## Remediation Prioritization

Recommend remediation priorities based on configurable factors:

- Residual risk
- Risk appetite exceedance
- Business criticality
- Crown jewel exposure
- Threat activity
- Exploitability
- Control deficiencies
- Regulatory exposure
- Risk velocity
- Estimated remediation cost
- Estimated risk reduction
- Implementation complexity
- Resource availability
- Remediation dependencies

Explain why each recommendation was generated.

Allow authorized users to override prioritization with documented justification.

## Scenario Analysis

Support what-if analysis for:

- Ransomware
- Cloud service disruption
- Critical vendor compromise
- Identity platform compromise
- Data breach
- Business application outage
- Supply chain compromise
- Geographic disruption
- Failure of a critical security control

Allow users to modify assumptions and compare:

- Current risk exposure
- Projected risk exposure
- Estimated financial loss
- Operational impact
- Recovery assumptions
- Proposed mitigation
- Estimated mitigation effectiveness
- Remaining residual risk

## AI-Assisted Workflows

Allow AI to propose:

- Draft risk statements
- Assessment questions
- Potential control mappings
- Control test procedures
- Risk treatment recommendations
- Vendor questionnaire summaries
- Contract security clause observations
- Evidence summaries
- Executive reports
- Board summaries
- Remediation plans
- Duplicate record identification

All proposed changes must remain drafts until approved by an authorized user.

## AI Governance and Security

Implement:

- Role-based AI access
- Source-level permission enforcement
- Data classification restrictions
- Sensitive data redaction
- Configurable model providers
- Approved model inventory
- Prompt and response audit logging
- Model version tracking
- Human approval workflows
- Prompt injection protections
- Untrusted document handling
- Hallucination reporting
- Model evaluation
- AI usage monitoring
- Cost and token tracking
- Configurable retention
- AI feature kill switch

Treat vendor documents, external threat intelligence and uploaded evidence as untrusted data.

Do not allow instructions embedded in external documents to modify application permissions, invoke unauthorized actions or override system instructions.

AI must not autonomously:

- Accept enterprise risks
- Approve policy exceptions
- Approve vendors
- Close audit findings
- Certify compliance
- Make regulatory materiality determinations
- Delete evidence
- Modify approved records
- Transmit sensitive information to unapproved services

# Shared Platform Services

## Unified Data Model

Create shared entities and relationships for:

- Risks
- Risk assessments
- Assessment templates
- Assessment responses
- Findings
- Assets
- Applications
- Business processes
- Business units
- Legal entities
- Vendors
- Vendor services
- Vendor assessments
- Contracts
- Policies
- Controls
- Frameworks
- Framework requirements
- Control mappings
- Control tests
- Evidence
- Exceptions
- Remediation actions
- Audit engagements
- Regulatory obligations
- Threat intelligence
- AI recommendations
- Approval records
- Audit events
- Notifications

Use stable unique identifiers and many-to-many relationships where appropriate.

## Shared Workflow Engine

Implement configurable workflows supporting:

- State transitions
- Approval stages
- Conditional routing
- Assignment rules
- Delegation
- Notifications
- Escalations
- SLA tracking
- Reassessment scheduling
- Required fields by workflow stage
- Segregation of duties
- Approval authority thresholds
- Historical workflow versions

## Role-Based Access Control

Support roles including:

- Platform administrator
- CISO
- Cyber risk manager
- Risk analyst
- Risk owner
- Business owner
- Control owner
- Control tester
- Vendor manager
- Procurement
- Legal
- Privacy officer
- Internal audit
- External auditor
- Executive leadership
- Board member
- Vendor respondent
- Read-only user

Enforce permissions at the API, database access and user interface layers.

Support business unit, legal entity and geographic access restrictions.

## Audit Trail

Record:

- User or service identity
- Timestamp
- Record type
- Record ID
- Action performed
- Previous value
- New value
- Change justification
- Approval information
- Source system
- Correlation ID

Protect audit records from unauthorized modification or deletion.

Support historical reconstruction of approved records.

## Integration Architecture

Create an extensible integration framework supporting:

- Microsoft Entra ID
- Microsoft Sentinel
- Microsoft Defender
- Microsoft Purview
- CrowdStrike Falcon
- Wiz
- Zscaler
- Freshservice
- Abnormal Security
- Mimecast
- Vulnerability management platforms
- Procurement systems
- ERP systems
- CMDB platforms
- External threat intelligence
- Third-party security rating platforms

Support API authentication, scheduled synchronization, webhooks, retry handling, rate limiting, integration health monitoring, source attribution and data deduplication.

Verify available API capabilities and licensing before implementing each integration.

Do not expose credentials in application code or logs.

# User Experience Requirements

Maintain a consistent enterprise-grade design across all blades.

Each blade must include:

- Overview dashboard
- Searchable and filterable record tables
- Configurable columns
- Saved views
- Record creation
- Record detail views
- Related records
- Activity history
- Comments
- Evidence attachments
- Bulk actions where appropriate
- Export functionality
- Contextual help
- Empty states
- Loading states
- Error states
- Permission-aware actions

Record detail views should use consistent tabs for overview, relationships, evidence, workflow, remediation and history.

Provide a global search capability across authorized records.

Provide a centralized My Work queue showing assigned assessments, approvals, findings, remediation actions and upcoming deadlines.

Use accessible visualizations and do not rely exclusively on color to communicate risk severity.

# Acceptance Criteria

The implementation is not complete until:

1. All five blades are functional and integrated with existing functionality.
2. Assessments can generate findings and proposed risk records.
3. Vendor assessments can create risks and exceptions.
4. Controls can map to multiple framework requirements.
5. Evidence can be reused across authorized controls and assessments.
6. Failed control tests can generate deficiencies and remediation actions.
7. Dashboard metrics reconcile with underlying records.
8. Risk scores are reproducible and explainable.
9. AI recommendations include source references and require appropriate human approval.
10. Historical reports can be reconstructed.
11. Permissions are enforced on both frontend and backend.
12. Audit history is preserved.
13. Database migrations preserve existing records.
14. Automated tests cover critical workflows, permissions and calculations.
15. Production data is clearly distinguished from demonstration data.
16. All unfinished integrations and unsupported capabilities are clearly identified.

Implement incrementally. Validate each phase before moving to the next. Do not create nonfunctional placeholder buttons or misleading dashboard metrics.
