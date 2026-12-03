/**
 * FICTIONAL DEMONSTRATION DATA.
 *
 * "Meridian Event Technologies" is an invented global hospitality and audiovisual company.
 * Every person, risk, control, rating and rationale below is made up for demonstration.
 * None of it describes a real organization, a real assessment or a real control test.
 * Remove it with `npm run db:remove-demo -- --confirm`.
 */
import type { RoleKey } from "../src/generated/prisma/enums";

export const DEMO_ORG = { name: "Meridian Event Technologies (DEMO)", slug: "demo-meridian" };
const DOMAIN = "meridian-events.example";

export interface DemoPerson {
  key: string;
  name: string;
  title: string;
  roles: RoleKey[];
}

export const PEOPLE: DemoPerson[] = [
  { key: "dana", name: "Dana Whitfield", title: "Chief Information Security Officer", roles: ["CISO"] },
  { key: "marcus", name: "Marcus Oyelaran", title: "Cyber Risk Manager", roles: ["CYBER_RISK_MANAGER"] },
  { key: "priya", name: "Priya Raman", title: "Senior Security Analyst", roles: ["SECURITY_ANALYST"] },
  { key: "tomasz", name: "Tomasz Kowalczyk", title: "Cyber Risk Assessor", roles: ["RISK_ASSESSOR"] },
  { key: "helen", name: "Helen Ashby", title: "Director, Enterprise Risk", roles: ["RISK_APPROVER"] },
  { key: "carla", name: "Carla Mendes", title: "VP Event Technology", roles: ["BUSINESS_RISK_OWNER"] },
  { key: "jonas", name: "Jonas Lindqvist", title: "VP Finance Systems", roles: ["BUSINESS_RISK_OWNER"] },
  { key: "aisha", name: "Aisha Rahman", title: "VP Workforce and Logistics", roles: ["BUSINESS_RISK_OWNER"] },
  { key: "robert", name: "Robert Tanaka", title: "VP IT Infrastructure", roles: ["BUSINESS_RISK_OWNER"] },
  { key: "elena", name: "Elena Fischer", title: "Managing Director, EMEA", roles: ["BUSINESS_RISK_OWNER"] },
  { key: "weiling", name: "Wei Ling Chen", title: "Managing Director, APAC", roles: ["BUSINESS_RISK_OWNER"] },
  { key: "gabriel", name: "Gabriel Tremblay", title: "General Manager, Canada", roles: ["BUSINESS_RISK_OWNER"] },
  { key: "nicole", name: "Nicole Brandt", title: "SVP Venue Operations", roles: ["BUSINESS_RISK_OWNER"] },
  { key: "margaret", name: "Margaret Sullivan", title: "Chief Operating Officer", roles: ["EXECUTIVE"] },
  { key: "sam", name: "Sam Okafor", title: "Identity and Access Lead", roles: ["CONTROL_OWNER"] },
  { key: "lucia", name: "Lucia Ferrari", title: "Infrastructure Security Lead", roles: ["CONTROL_OWNER"] },
  { key: "ben", name: "Ben Hartley", title: "Infrastructure Program Manager", roles: ["TREATMENT_OWNER"] },
  { key: "mei", name: "Mei Sato", title: "Applications Program Manager", roles: ["TREATMENT_OWNER"] },
  { key: "olivia", name: "Olivia Grant", title: "Internal Audit Manager", roles: ["INTERNAL_AUDITOR"] },
  { key: "andre", name: "Andre Dubois", title: "Compliance Manager", roles: ["COMPLIANCE_MANAGER"] },
  { key: "noor", name: "Noor Haddad", title: "IT Controls Tester", roles: ["CONTROL_TESTER"] },
  { key: "sarah", name: "Sarah Levine", title: "Senior Counsel", roles: ["LEGAL_REVIEWER"] },
  { key: "kofi", name: "Kofi Mensah", title: "Finance Controller", roles: ["FINANCE_REVIEWER"] },
  { key: "richard", name: "Richard Hale", title: "Board Risk Committee Member", roles: ["BOARD_VIEWER"] },
  { key: "jamie", name: "Jamie Park", title: "Operations Coordinator", roles: ["READ_ONLY_USER"] },
  { key: "alex", name: "Alex Novak", title: "Platform Administrator", roles: ["SYSTEM_ADMINISTRATOR"] },
];

export const emailOf = (p: DemoPerson, domain: string = DOMAIN) => `${p.name.toLowerCase().replace(/[^a-z]+/g, ".")}@${domain}`;

export const REGIONS = ["United States", "Canada", "EMEA", "APAC"];

export const LEGAL_ENTITIES = [
  { name: "Meridian Event Technologies Inc.", country: "US" },
  { name: "Meridian Event Technologies Canada Ltd.", country: "CA" },
  { name: "Meridian Event Technologies EMEA Ltd.", country: "GB" },
  { name: "Meridian Event Technologies APAC Pte. Ltd.", country: "SG" },
];

export const BUSINESS_UNITS = [
  "Event Technology",
  "Venue Operations",
  "Finance",
  "Workforce and Logistics",
  "IT Infrastructure",
  "Sales and Customer Experience",
];

export interface DemoControl {
  key: string;
  name: string;
  objective: string;
  nature: "PREVENTIVE" | "DETECTIVE" | "CORRECTIVE";
  automation: "MANUAL" | "AUTOMATED" | "HYBRID";
  status?: "PLANNED" | "PARTIALLY_IMPLEMENTED" | "IMPLEMENTED";
  owner?: string;
  /** Library fields added in G9. Some demo controls leave them unset, to show "not recorded". */
  domain?: string;
  controlType?: "ADMINISTRATIVE" | "TECHNICAL" | "PHYSICAL";
  frequency?: string;
  operator?: string;
  /** Fictional evidence reference used when an assessment asserts the control is at least partially effective. */
  evidence: string;
}

export const CONTROLS: DemoControl[] = [
  { key: "C1", name: "Multi-factor authentication for workforce identities", objective: "Prevent account takeover from stolen passwords.", nature: "PREVENTIVE", automation: "AUTOMATED", owner: "sam", domain: "IDENTITY_AND_ACCESS", controlType: "TECHNICAL", frequency: "CONTINUOUS", evidence: "Entra ID conditional access policy export and sign-in sample (demo evidence)" },
  { key: "C2", name: "Privileged access management and credential vaulting", objective: "Limit and record use of administrative credentials.", nature: "PREVENTIVE", automation: "HYBRID", owner: "sam", domain: "IDENTITY_AND_ACCESS", controlType: "TECHNICAL", frequency: "CONTINUOUS", evidence: "Privileged account inventory reconciliation (demo evidence)" },
  { key: "C3", name: "Immutable backups with periodic restore testing", objective: "Recover systems and data after destructive events.", nature: "CORRECTIVE", automation: "AUTOMATED", owner: "lucia", domain: "BUSINESS_CONTINUITY", controlType: "TECHNICAL", frequency: "DAILY", operator: "lucia", evidence: "Backup restore test report, most recent quarter (demo evidence)" },
  { key: "C4", name: "Endpoint detection and response", objective: "Detect and contain malicious activity on endpoints and servers.", nature: "DETECTIVE", automation: "AUTOMATED", owner: "lucia", domain: "ENDPOINT_SECURITY", controlType: "TECHNICAL", frequency: "CONTINUOUS", evidence: "EDR coverage report and detection test results (demo evidence)" },
  { key: "C5", name: "Email filtering and impersonation protection", objective: "Block phishing and spoofed messages before delivery.", nature: "PREVENTIVE", automation: "AUTOMATED", owner: "lucia", domain: "NETWORK_SECURITY", controlType: "TECHNICAL", frequency: "CONTINUOUS", evidence: "Mail gateway policy review and blocked-message sample (demo evidence)" },
  { key: "C6", name: "Vulnerability scanning and patching to agreed timelines", objective: "Remove known vulnerabilities within defined periods.", nature: "PREVENTIVE", automation: "HYBRID", owner: "lucia", domain: "VULNERABILITY_MANAGEMENT", controlType: "TECHNICAL", frequency: "MONTHLY", operator: "lucia", evidence: "Monthly vulnerability ageing report (demo evidence)" },
  { key: "C7", name: "Network segmentation between venue and corporate networks", objective: "Contain compromise of venue or show equipment.", nature: "PREVENTIVE", automation: "MANUAL", owner: "lucia", domain: "NETWORK_SECURITY", controlType: "TECHNICAL", frequency: "EVENT_DRIVEN", evidence: "Firewall rule review and segmentation test (demo evidence)" },
  { key: "C8", name: "Security awareness training and phishing simulation", objective: "Reduce successful social engineering of staff.", nature: "PREVENTIVE", automation: "MANUAL", owner: "marcus", domain: "AWARENESS_AND_TRAINING", controlType: "ADMINISTRATIVE", frequency: "QUARTERLY", evidence: "Training completion and simulation results (demo evidence)" },
  { key: "C9", name: "Third-party security due diligence", objective: "Assess supplier security before and during engagement.", nature: "PREVENTIVE", automation: "MANUAL", owner: "andre", domain: "THIRD_PARTY", controlType: "ADMINISTRATIVE", frequency: "EVENT_DRIVEN", evidence: "Supplier assessment questionnaire and review record (demo evidence)" },
  { key: "C10", name: "Quarterly user access reviews", objective: "Detect and remove access that is no longer required.", nature: "DETECTIVE", automation: "MANUAL", owner: "sam", domain: "IDENTITY_AND_ACCESS", controlType: "ADMINISTRATIVE", frequency: "QUARTERLY", operator: "sam", evidence: "Signed access review for the last quarter (demo evidence)" },
  { key: "C11", name: "Cloud security posture monitoring", objective: "Detect insecure cloud configuration.", nature: "DETECTIVE", automation: "AUTOMATED", owner: "lucia", domain: "CLOUD_SECURITY", controlType: "TECHNICAL", frequency: "CONTINUOUS", evidence: "Posture findings trend and remediation sample (demo evidence)" },
  { key: "C12", name: "Security logging and continuous monitoring", objective: "Detect security events in time to respond.", nature: "DETECTIVE", automation: "HYBRID", owner: "lucia", domain: "LOGGING_AND_MONITORING", controlType: "TECHNICAL", frequency: "CONTINUOUS", evidence: "Log source coverage report and alert handling sample (demo evidence)" },
  { key: "C13", name: "Incident response plan and tabletop exercises", objective: "Respond to incidents consistently and quickly.", nature: "CORRECTIVE", automation: "MANUAL", owner: "marcus", domain: "INCIDENT_RESPONSE", controlType: "ADMINISTRATIVE", frequency: "ANNUALLY", evidence: "Most recent tabletop exercise report (demo evidence)" },
  { key: "C14", name: "Data loss prevention for Microsoft 365", objective: "Prevent unauthorized sharing of sensitive information.", nature: "PREVENTIVE", automation: "AUTOMATED", owner: "lucia", domain: "DATA_PROTECTION", controlType: "TECHNICAL", frequency: "CONTINUOUS", evidence: "DLP policy configuration and incident sample (demo evidence)" },
  { key: "C15", name: "ERP change management and segregation of duties", objective: "Prevent unauthorized or conflicting changes in financial systems.", nature: "PREVENTIVE", automation: "MANUAL", owner: "kofi", domain: "CHANGE_MANAGEMENT", controlType: "ADMINISTRATIVE", frequency: "EVENT_DRIVEN", operator: "jonas", evidence: "Change ticket sample and conflict report (demo evidence)" },
  { key: "C16", name: "Disaster recovery plan and failover testing", objective: "Restore critical services within agreed recovery times.", nature: "CORRECTIVE", automation: "MANUAL", evidence: "Failover test record (demo evidence)" },
  { key: "C17", name: "Payment change call-back verification", objective: "Confirm changes to payment details through an independent channel.", nature: "PREVENTIVE", automation: "MANUAL", owner: "kofi", domain: "GOVERNANCE", controlType: "ADMINISTRATIVE", frequency: "EVENT_DRIVEN", operator: "kofi", evidence: "Sample of verified payment change requests (demo evidence)" },
  { key: "C18", name: "Secure development checks in the build pipeline", objective: "Find security defects and secrets before release.", nature: "PREVENTIVE", automation: "HYBRID", status: "PARTIALLY_IMPLEMENTED", owner: "mei", domain: "SECURE_DEVELOPMENT", controlType: "TECHNICAL", frequency: "EVENT_DRIVEN", evidence: "Pipeline scan results for recent releases (demo evidence)" },
];

export type DemoState = "approved" | "pending" | "returned" | "draft" | "unassessed" | "noowner";

export interface DemoRisk {
  title: string;
  category: string;
  threat: string;
  event: string;
  asset: string;
  consequence: string;
  bu: string;
  region: string;
  owner?: string;
  classification?: "INTERNAL" | "CONFIDENTIAL" | "RESTRICTED";
  state: DemoState;
  /** Days before the seed run that the risk was identified. */
  identifiedDaysAgo: number;
  /** Created by the security analyst rather than the risk manager. */
  byAnalyst?: boolean;
  il?: number;
  /** "DIMENSION:level" pairs. */
  impacts?: string;
  likelihoodWhy?: string;
  /** "C3:EP" = control C3, design Effective, operating Partially effective. E P I N(ot tested) X(insufficient evidence). */
  controls?: string;
  rl?: number;
  ri?: number;
  residualWhy?: string;
  strategy?: "MITIGATE" | "ACCEPT" | "AVOID" | "TRANSFER" | "SHARE";
  strategyWhy?: string;
  action?: string;
  treatmentOwner?: string;
  treatmentDays?: number;
  tl?: number;
  ti?: number;
  /** A later approved reassessment, to demonstrate assessment history. */
  reassess?: { controls: string; rl: number; ri: number; residualWhy: string; tl: number; ti: number };
}

const US = "United States";

export const RISKS: DemoRisk[] = [
  {
    title: "Ransomware outage of the Navigator event scheduling platform", category: "Ransomware",
    threat: "ransomware operators exploiting exposed remote access services", event: "encryption of Navigator and its databases",
    asset: "event scheduling, equipment allocation and crew dispatch in all regions", consequence: "cancelled events, contractual penalties and lost revenue",
    bu: "Event Technology", region: US, owner: "carla", state: "approved", identifiedDaysAgo: 320,
    il: 4, impacts: "OPERATIONAL:5 FINANCIAL:4 CUSTOMER:4", likelihoodWhy: "Internet-facing remote access exists and peer companies in the events sector reported ransomware incidents in the past year.",
    controls: "C3:EP C4:EE C7:PP", rl: 3, ri: 4, residualWhy: "Endpoint detection covers Navigator servers and backups are immutable, which limits impact; segmentation is incomplete, so likelihood falls only one level.",
    strategy: "MITIGATE", strategyWhy: "Residual exposure is above appetite and the remaining gaps are well understood.", action: "Complete venue-to-corporate segmentation and retire legacy remote access gateways.", treatmentOwner: "ben", treatmentDays: 150, tl: 2, ti: 4,
    reassess: { controls: "C3:EE C4:EE C7:EE", rl: 2, ri: 4, residualWhy: "Segmentation is now complete and the last restore test met the recovery objective, so likelihood is reduced a further level.", tl: 2, ti: 4 },
  },
  {
    title: "Compromise of privileged Entra ID administrator accounts", category: "Privileged access",
    threat: "targeted credential theft against administrators", event: "attacker takeover of tenant-wide administrative control",
    asset: "the identity platform and every system that trusts it", consequence: "enterprise-wide outage, data exposure and loss of control over recovery",
    bu: "IT Infrastructure", region: US, owner: "robert", classification: "RESTRICTED", state: "approved", identifiedDaysAgo: 290,
    il: 4, impacts: "CONFIDENTIALITY:5 OPERATIONAL:5 REPUTATIONAL:4", likelihoodWhy: "Administrators are routinely targeted and several standing administrative accounts exist.",
    controls: "C1:EE C2:PP", rl: 3, ri: 5, residualWhy: "MFA is enforced for administrators, but standing privileges remain and vaulting covers only part of the estate, so impact is unchanged.",
    strategy: "MITIGATE", strategyWhy: "The exposure is outside tolerance and cannot be retained.", action: "Move all administrative roles to just-in-time elevation and remove standing global administrator assignments.", treatmentOwner: "sam", treatmentDays: 90, tl: 2, ti: 5,
  },
  {
    title: "Business email compromise diverting supplier payments", category: "Business email compromise",
    threat: "impersonation of suppliers or executives by email", event: "a fraudulent change of payment details and transfer of funds to a criminal account",
    asset: "accounts payable in Oracle ERP", consequence: "direct financial loss and delayed supplier payments",
    bu: "Finance", region: US, owner: "jonas", state: "approved", identifiedDaysAgo: 260,
    il: 4, impacts: "FINANCIAL:4 REPUTATIONAL:3", likelihoodWhy: "Payment diversion attempts are received regularly by the finance team.",
    controls: "C5:EE C17:EP C8:PP", rl: 2, ri: 4, residualWhy: "Impersonation filtering and call-back verification stop most attempts; a successful diversion would still be a major loss.",
    strategy: "MITIGATE", strategyWhy: "A low-cost improvement is available.", action: "Enforce call-back verification in the ERP workflow so a payment change cannot be saved without it.", treatmentOwner: "mei", treatmentDays: 120, tl: 2, ti: 3,
  },
  {
    title: "Unauthorized change to Oracle ERP financial configuration", category: "Financial reporting systems",
    threat: "excessive or misused configuration access", event: "an unauthorized change to posting rules or approval limits",
    asset: "Oracle ERP general ledger and procurement", consequence: "misstated financial reports and audit findings",
    bu: "Finance", region: US, owner: "jonas", state: "approved", identifiedDaysAgo: 240,
    il: 3, impacts: "FINANCIAL_REPORTING:4 REGULATORY:4", likelihoodWhy: "Configuration access is held by a small group, but changes are frequent around period close.",
    controls: "C15:EP C10:EE", rl: 2, ri: 4, residualWhy: "Change tickets and quarterly access reviews make an unnoticed change unlikely.",
    strategy: "ACCEPT", strategyWhy: "Residual exposure is within appetite and further control would slow period close.",
  },
  {
    title: "Oracle ERP unavailable during financial period close", category: "Disaster recovery",
    threat: "infrastructure failure without a tested recovery path", event: "an Oracle ERP outage of more than two days",
    asset: "financial close, payroll interfaces and supplier payments", consequence: "late reporting and missed payment runs",
    bu: "Finance", region: US, owner: "jonas", state: "approved", identifiedDaysAgo: 210,
    il: 3, impacts: "FINANCIAL_REPORTING:4 OPERATIONAL:3", likelihoodWhy: "The platform runs in a single data centre and has had two unplanned outages in two years.",
    controls: "C16:PN", rl: 3, ri: 4, residualWhy: "A recovery plan exists but failover has never been tested, so no reduction is claimed.",
    strategy: "MITIGATE", strategyWhy: "Exposure is above appetite and the plan is unproven.", action: "Run a full ERP failover test and remediate the gaps it finds.", treatmentOwner: "ben", treatmentDays: 180, tl: 2, ti: 3,
  },
  {
    title: "Polaris production platform outage during live events", category: "Business continuity",
    threat: "software or infrastructure failure at peak load", event: "a Polaris outage while events are running",
    asset: "live event production and show files", consequence: "disrupted customer events and reputational damage",
    bu: "Event Technology", region: US, owner: "carla", state: "approved", identifiedDaysAgo: 200,
    il: 3, impacts: "CUSTOMER:5 OPERATIONAL:4 REPUTATIONAL:4", likelihoodWhy: "Peak-season load has caused degraded performance twice.",
    controls: "C16:PP C12:EE", rl: 2, ri: 5, residualWhy: "Monitoring gives early warning and a manual fallback exists, but an outage mid-event remains severe for the customer.",
    strategy: "MITIGATE", strategyWhy: "Customer impact justifies further investment.", action: "Add an offline show-file cache at venues so events can continue without the central platform.", treatmentOwner: "mei", treatmentDays: 210, tl: 2, ti: 4,
  },
  {
    title: "Corruption of Easyjob crew and resource scheduling data", category: "Data protection",
    threat: "faulty integration jobs or unauthorized edits", event: "overwriting of crew and equipment assignments",
    asset: "Easyjob resource planning", consequence: "crews and equipment sent to the wrong venues",
    bu: "Workforce and Logistics", region: "EMEA", owner: "aisha", state: "approved", identifiedDaysAgo: 190,
    il: 3, impacts: "INTEGRITY:4 OPERATIONAL:4", likelihoodWhy: "Integration jobs write to scheduling tables nightly and have failed before.",
    controls: "C3:EE C10:PP", rl: 2, ri: 3, residualWhy: "Point-in-time restore has been proven and edit rights are reviewed quarterly.",
    strategy: "ACCEPT", strategyWhy: "Within appetite; restore capability is adequate.",
  },
  {
    title: "Phishing leading to Microsoft 365 mailbox takeover", category: "Social engineering",
    threat: "credential phishing aimed at staff", event: "attacker access to read and send mail from a staff mailbox",
    asset: "Microsoft 365 mail and files", consequence: "disclosure of customer correspondence and onward fraud",
    bu: "IT Infrastructure", region: US, owner: "robert", state: "approved", identifiedDaysAgo: 180,
    il: 5, impacts: "CONFIDENTIALITY:4 CUSTOMER:3", likelihoodWhy: "Phishing is received daily and at least one credential is entered each quarter in simulations.",
    controls: "C1:EP C5:EE C8:PP", rl: 3, ri: 3, residualWhy: "MFA blocks most stolen passwords and filtering removes the bulk of phishing; token theft remains possible.",
    strategy: "MITIGATE", strategyWhy: "A known gap remains against token theft.", action: "Require phishing-resistant authentication for all staff with access to customer data.", treatmentOwner: "sam", treatmentDays: 160, tl: 2, ti: 3,
    reassess: { controls: "C1:EE C5:EE C8:PP", rl: 2, ri: 3, residualWhy: "Phishing-resistant authentication now covers customer-facing teams, reducing likelihood.", tl: 2, ti: 3 },
  },
  {
    title: "Customer contract and pricing data overshared in SharePoint", category: "Data protection",
    threat: "permissive sharing settings and broad group membership", event: "access to contracts and pricing by people without a business need",
    asset: "customer contract libraries in Microsoft 365", consequence: "loss of customer confidence and weakened commercial position",
    bu: "Sales and Customer Experience", region: US, owner: "margaret", classification: "CONFIDENTIAL", state: "approved", identifiedDaysAgo: 170,
    il: 4, impacts: "CONFIDENTIALITY:4 CUSTOMER:4 LEGAL:3", likelihoodWhy: "A sample review found several libraries shared with all staff.",
    controls: "C14:PP C10:PN", rl: 3, ri: 4, residualWhy: "DLP flags some external sharing; internal oversharing is not yet addressed.",
    strategy: "MITIGATE", strategyWhy: "Above appetite with a clear remediation path.", action: "Apply sensitivity labels to contract libraries and restrict access to account teams.", treatmentOwner: "mei", treatmentDays: 140, tl: 2, ti: 3,
  },
  {
    title: "Misconfigured cloud storage exposes event recordings", category: "Cloud security",
    threat: "storage created outside standard templates", event: "public exposure of customer event recordings",
    asset: "cloud media storage", consequence: "breach of customer confidentiality and reputational harm",
    bu: "IT Infrastructure", region: US, owner: "robert", state: "approved", identifiedDaysAgo: 160,
    il: 4, impacts: "CONFIDENTIALITY:4 REPUTATIONAL:4", likelihoodWhy: "Project teams create storage directly and public access was found once before.",
    controls: "C11:EE", rl: 2, ri: 4, residualWhy: "Posture monitoring alerts on public storage within hours and findings are remediated promptly.",
    strategy: "MITIGATE", strategyWhy: "Prevention is cheap relative to the impact.", action: "Block public access at the cloud organization level, with exceptions by approval only.", treatmentOwner: "ben", treatmentDays: 60, tl: 1, ti: 4,
  },
  {
    title: "Unpatched internet-facing venue remote access gateways", category: "Vulnerability management",
    threat: "exploitation of known vulnerabilities in remote access appliances", event: "an attacker foothold in the corporate network",
    asset: "remote access gateways used by venue teams", consequence: "network intrusion leading to data theft or ransomware",
    bu: "IT Infrastructure", region: US, owner: "robert", state: "approved", identifiedDaysAgo: 150,
    il: 4, impacts: "OPERATIONAL:4 CONFIDENTIALITY:4", likelihoodWhy: "Two gateways are several releases behind and this product class is actively exploited.",
    controls: "C6:PP", rl: 4, ri: 4, residualWhy: "Scanning identifies the gap but patching has missed its timeline repeatedly; no reduction is claimed.",
    strategy: "MITIGATE", strategyWhy: "Outside tolerance; requires immediate action.", action: "Patch or replace the two outdated gateways and place them under the standard patching timeline.", treatmentOwner: "ben", treatmentDays: 45, tl: 2, ti: 4,
  },
  {
    title: "Flat venue networks allow movement from AV equipment to corporate systems", category: "Network security",
    threat: "compromised show equipment on shared venue networks", event: "attacker movement from venue equipment into corporate systems",
    asset: "corporate network and venue production networks", consequence: "wider compromise and event disruption",
    bu: "Venue Operations", region: "EMEA", owner: "nicole", state: "approved", identifiedDaysAgo: 140,
    il: 3, impacts: "OPERATIONAL:4 CONFIDENTIALITY:3", likelihoodWhy: "Older venues share one network for production and office use.",
    controls: "C7:PI", rl: 3, ri: 4, residualWhy: "A segmentation standard exists but testing showed it is not in place at older venues.",
    strategy: "MITIGATE", strategyWhy: "Above appetite; the control is designed but not operating.", action: "Implement the segmentation standard at the twelve older venues.", treatmentOwner: "ben", treatmentDays: 240, tl: 2, ti: 3,
  },
  {
    title: "Compromise of networked show control devices at venues", category: "IoT",
    threat: "default credentials and outdated firmware on show devices", event: "disruption of lighting, audio or video control during an event",
    asset: "networked AV and show control equipment", consequence: "interrupted events and customer complaints",
    bu: "Venue Operations", region: "APAC", owner: "nicole", state: "approved", identifiedDaysAgo: 130,
    il: 3, impacts: "OPERATIONAL:4 CUSTOMER:4 HEALTH_AND_SAFETY:3", likelihoodWhy: "Devices are rarely updated and are reachable from venue networks.",
    controls: "C7:PP", rl: 3, ri: 3, residualWhy: "Where segmentation is in place, devices are isolated, which limits how far disruption spreads.",
    strategy: "MITIGATE", strategyWhy: "Simple hardening is available.", action: "Change default credentials and set a firmware baseline for show control devices.", treatmentOwner: "ben", treatmentDays: 200, tl: 2, ti: 3,
  },
  {
    title: "Manipulation of rigging and stage automation controllers", category: "Operational technology",
    threat: "unauthorized access to stage automation networks", event: "unexpected movement of automated rigging or staging",
    asset: "stage automation and rigging controllers", consequence: "injury to crew or attendees",
    bu: "Venue Operations", region: US, owner: "nicole", classification: "CONFIDENTIAL", state: "approved", identifiedDaysAgo: 120,
    il: 2, impacts: "HEALTH_AND_SAFETY:5 LEGAL:4", likelihoodWhy: "Controllers are normally isolated, but temporary remote support connections are sometimes opened.",
    controls: "C7:PP", rl: 2, ri: 5, residualWhy: "Segmentation is partial and does not change the severity of an incident, so the rating is unchanged.",
    strategy: "MITIGATE", strategyWhy: "Safety impact warrants reducing likelihood further.", action: "Prohibit remote connections to automation controllers during events and require a physical enable key.", treatmentOwner: "ben", treatmentDays: 100, tl: 1, ti: 5,
  },
  {
    title: "Payroll provider breach exposes employee data", category: "Third-party security",
    threat: "compromise of the outsourced payroll provider", event: "disclosure of employee personal and bank data",
    asset: "employee records held by the payroll provider", consequence: "regulatory notification, employee harm and legal claims",
    bu: "Workforce and Logistics", region: US, owner: "aisha", classification: "CONFIDENTIAL", state: "approved", identifiedDaysAgo: 110,
    il: 3, impacts: "CONFIDENTIALITY:4 REGULATORY:4 LEGAL:3", likelihoodWhy: "The provider holds full records for all employees and has not supplied a current assurance report.",
    controls: "C9:PP", rl: 3, ri: 4, residualWhy: "Due diligence was performed at onboarding only; it does not reduce current exposure.",
    strategy: "MITIGATE", strategyWhy: "Above appetite; assurance is out of date.", action: "Obtain a current independent assurance report and minimize the data fields sent to the provider.", treatmentOwner: "mei", treatmentDays: 120, tl: 2, ti: 4,
  },
  {
    title: "Outage at the freight and logistics booking provider", category: "Supply chain security",
    threat: "cyber incident at a critical logistics supplier", event: "inability to book or track equipment shipments",
    asset: "equipment logistics for touring events", consequence: "late equipment delivery to venues",
    bu: "Workforce and Logistics", region: "EMEA", owner: "aisha", state: "approved", identifiedDaysAgo: 100,
    il: 3, impacts: "OPERATIONAL:4 CUSTOMER:3", likelihoodWhy: "One provider handles most bookings and had an extended outage last year.",
    controls: "C9:PP", rl: 2, ri: 4, residualWhy: "The supplier review confirmed a tested continuity plan, and a secondary carrier is contracted.",
    strategy: "ACCEPT", strategyWhy: "Within appetite given the secondary carrier.",
  },
  {
    title: "Departing sales staff take customer lists", category: "Insider threats",
    threat: "staff leaving for competitors", event: "copying of customer and pipeline data before departure",
    asset: "customer relationship data", consequence: "lost business to competitors",
    bu: "Sales and Customer Experience", region: US, owner: "margaret", state: "approved", identifiedDaysAgo: 95,
    il: 3, impacts: "CONFIDENTIALITY:3 CUSTOMER:3 STRATEGIC:3", likelihoodWhy: "Sales turnover is moderate and bulk export is technically possible.",
    controls: "C14:PP C10:EP", rl: 2, ri: 3, residualWhy: "Bulk downloads raise alerts and access is removed promptly on departure.",
    strategy: "ACCEPT", strategyWhy: "Within appetite.",
  },
  {
    title: "Invoice fraud through compromised supplier portal accounts", category: "Fraud",
    threat: "takeover of supplier portal credentials", event: "submission and payment of fraudulent invoices",
    asset: "supplier portal and accounts payable", consequence: "financial loss",
    bu: "Finance", region: "Canada", owner: "jonas", state: "approved", identifiedDaysAgo: 90,
    il: 3, impacts: "FINANCIAL:4", likelihoodWhy: "Supplier accounts use passwords only.",
    controls: "C17:EE", rl: 2, ri: 3, residualWhy: "Call-back verification and three-way matching catch most fraudulent invoices before payment.",
    strategy: "ACCEPT", strategyWhy: "Within appetite.",
  },
  {
    title: "Confidential event briefs entered into public generative AI tools", category: "Artificial intelligence",
    threat: "unsanctioned use of public AI services", event: "disclosure of confidential customer briefs to a third party",
    asset: "customer event briefs and creative concepts", consequence: "breach of confidentiality terms with customers",
    bu: "Sales and Customer Experience", region: US, owner: "margaret", state: "pending", identifiedDaysAgo: 25, byAnalyst: true,
    il: 4, impacts: "CONFIDENTIALITY:3 LEGAL:3", likelihoodWhy: "Web proxy data shows regular use of public AI tools by creative teams.",
    controls: "C14:NN", rl: 4, ri: 3, residualWhy: "DLP has not been tested against AI tools, so no reduction is claimed.",
    strategy: "MITIGATE", strategyWhy: "Above appetite and no tested control exists.", action: "Provide an approved AI service with contractual protections and block unsanctioned tools.", treatmentOwner: "mei", treatmentDays: 90, tl: 2, ti: 3,
  },
  {
    title: "Attendee personal data processed without a lawful basis in EMEA", category: "Privacy",
    threat: "inconsistent consent capture across event registration", event: "use of attendee data beyond its stated purpose",
    asset: "attendee registration data for EMEA events", consequence: "regulatory investigation and fines",
    bu: "Event Technology", region: "EMEA", owner: "elena", classification: "CONFIDENTIAL", state: "approved", identifiedDaysAgo: 85,
    il: 3, impacts: "REGULATORY:5 LEGAL:4 REPUTATIONAL:3", likelihoodWhy: "Registration forms differ by event and some predate the current privacy notice.",
    controls: "C9:PP", rl: 3, ri: 4, residualWhy: "Processor agreements are in place, which limits the scale of any finding, but consent capture is unchanged.",
    strategy: "MITIGATE", strategyWhy: "Above appetite.", action: "Standardize registration forms and consent records for all EMEA events.", treatmentOwner: "mei", treatmentDays: 130, tl: 2, ti: 4,
  },
  {
    title: "APAC data residency requirements not met for registration data", category: "Regulatory compliance",
    threat: "centralized hosting outside the region", event: "storage of regulated personal data outside permitted jurisdictions",
    asset: "event registration data for APAC events", consequence: "regulatory action and restrictions on trading",
    bu: "Event Technology", region: "APAC", owner: "weiling", state: "pending", identifiedDaysAgo: 20,
    il: 3, impacts: "REGULATORY:4 LEGAL:3", likelihoodWhy: "Registration data for all regions is hosted in a single United States region.",
    rl: 3, ri: 4, residualWhy: "No control currently addresses data location.",
    strategy: "MITIGATE", strategyWhy: "Above appetite.", action: "Host APAC registration data in-region and document transfer mechanisms.", treatmentOwner: "mei", treatmentDays: 200, tl: 2, ti: 3,
  },
  {
    title: "Loss of connectivity to the Canadian regional data centre", category: "Business continuity",
    threat: "carrier or facility failure", event: "loss of access to central systems for Canadian offices and warehouses",
    asset: "Canadian operations", consequence: "delayed order processing and dispatch",
    bu: "IT Infrastructure", region: "Canada", owner: "gabriel", state: "approved", identifiedDaysAgo: 80,
    il: 2, impacts: "OPERATIONAL:4", likelihoodWhy: "A single carrier serves the site, though it has been reliable.",
    controls: "C16:EE", rl: 2, ri: 3, residualWhy: "A tested backup link restores service within an hour.",
    strategy: "ACCEPT", strategyWhy: "Within appetite.",
  },
  {
    title: "End-of-support servers hosting Navigator integrations", category: "Technology obsolescence",
    threat: "operating systems that no longer receive security updates", event: "exploitation of an unpatched vulnerability on integration servers",
    asset: "Navigator integration servers", consequence: "loss of integrations between scheduling, finance and logistics",
    bu: "Event Technology", region: US, owner: "carla", state: "approved", identifiedDaysAgo: 75,
    il: 4, impacts: "OPERATIONAL:4 INTEGRITY:3", likelihoodWhy: "Four servers run an operating system that left support last year.",
    controls: "C6:PI", rl: 4, ri: 4, residualWhy: "Scanning reports the vulnerabilities but no patches exist, so the control cannot operate.",
    strategy: "MITIGATE", strategyWhy: "Outside tolerance.", action: "Migrate the four integration servers to a supported platform.", treatmentOwner: "mei", treatmentDays: 110, tl: 2, ti: 3,
  },
  {
    title: "Insufficient security logging for cloud workloads", category: "Incident response",
    threat: "incomplete log collection from cloud services", event: "an intrusion that goes undetected for weeks",
    asset: "cloud-hosted applications and data", consequence: "larger breach and higher recovery cost",
    bu: "IT Infrastructure", region: US, owner: "robert", state: "approved", identifiedDaysAgo: 70,
    il: 3, impacts: "CONFIDENTIALITY:4 OPERATIONAL:3", likelihoodWhy: "Roughly a third of cloud accounts do not forward logs.",
    controls: "C12:PP", rl: 3, ri: 3, residualWhy: "Monitoring covers the most sensitive accounts, limiting the likely size of an undetected breach.",
    strategy: "MITIGATE", strategyWhy: "Coverage gap is straightforward to close.", action: "Onboard all cloud accounts to central logging.", treatmentOwner: "ben", treatmentDays: 90, tl: 2, ti: 3,
  },
  {
    title: "Stolen laptops containing event designs", category: "Endpoint security",
    threat: "theft of laptops during travel and at venues", event: "access to event designs and customer files on a stolen device",
    asset: "staff laptops", consequence: "disclosure of customer material",
    bu: "IT Infrastructure", region: "EMEA", owner: "robert", state: "approved", identifiedDaysAgo: 65,
    il: 3, impacts: "CONFIDENTIALITY:3", likelihoodWhy: "Several laptops are lost or stolen each year.",
    controls: "C4:EE", rl: 2, ri: 2, residualWhy: "Devices are encrypted and can be remotely wiped, confirmed in the endpoint compliance report.",
    strategy: "ACCEPT", strategyWhy: "Within appetite.",
  },
  {
    title: "Malware introduced through client-supplied presentation media", category: "Malware",
    threat: "infected files and removable media from clients and presenters", event: "malware execution on show computers",
    asset: "venue show computers", consequence: "disrupted presentations",
    bu: "Venue Operations", region: US, owner: "nicole", state: "approved", identifiedDaysAgo: 60,
    il: 4, impacts: "OPERATIONAL:3 CUSTOMER:3", likelihoodWhy: "Client media is loaded onto show computers at most events.",
    controls: "C4:EE C8:PP", rl: 3, ri: 3, residualWhy: "Endpoint detection is installed on show computers and has blocked infected media in testing.",
    strategy: "MITIGATE", strategyWhy: "A simple procedural control would reduce exposure further.", action: "Introduce a scanning kiosk for client media at venues.", treatmentOwner: "ben", treatmentDays: 150, tl: 2, ti: 3,
  },
  {
    title: "Excessive standing access in Oracle ERP", category: "Identity and access management",
    threat: "access accumulated through role changes", event: "transactions performed by a user outside their role",
    asset: "Oracle ERP finance and procurement", consequence: "unauthorized transactions and control failures",
    bu: "Finance", region: US, owner: "jonas", state: "approved", identifiedDaysAgo: 55,
    il: 3, impacts: "FINANCIAL_REPORTING:4 FINANCIAL:3", likelihoodWhy: "The last review removed access from a notable share of users.",
    controls: "C10:PP C15:EP", rl: 2, ri: 4, residualWhy: "Quarterly reviews and conflict checks reduce the chance of misuse.",
    strategy: "MITIGATE", strategyWhy: "Role design can be simplified.", action: "Redesign ERP roles around job functions and remove direct responsibility assignments.", treatmentOwner: "mei", treatmentDays: 220, tl: 2, ti: 3,
  },
  {
    title: "Seasonal crew accounts remain active after contracts end", category: "Identity and access management",
    threat: "manual offboarding of freelance and seasonal crew", event: "continued access to scheduling and venue information by former crew",
    asset: "Easyjob and Microsoft 365 accounts for crew", consequence: "unauthorized access to schedules and customer details",
    bu: "Workforce and Logistics", region: US, owner: "aisha", state: "approved", identifiedDaysAgo: 50, byAnalyst: true,
    il: 4, impacts: "CONFIDENTIALITY:3 OPERATIONAL:3", likelihoodWhy: "A sample found active accounts for crew whose contracts had ended.",
    controls: "C10:PI", rl: 4, ri: 3, residualWhy: "Access reviews do not include crew accounts, so the control is not operating for this population.",
    strategy: "MITIGATE", strategyWhy: "Above appetite.", action: "Automate account expiry from contract end dates in Easyjob.", treatmentOwner: "sam", treatmentDays: 100, tl: 2, ti: 3,
  },
  {
    title: "Vulnerabilities in the customer-facing Polaris portal", category: "Application security",
    threat: "exploitable defects in the web portal", event: "attacker access to read or alter customer event data",
    asset: "Polaris customer portal", consequence: "customer data exposure and loss of trust",
    bu: "Event Technology", region: US, owner: "carla", state: "approved", identifiedDaysAgo: 45,
    il: 4, impacts: "CONFIDENTIALITY:4 CUSTOMER:4", likelihoodWhy: "The last penetration test reported high-severity findings.",
    controls: "C6:PP C18:PP", rl: 3, ri: 4, residualWhy: "Most findings were fixed and scans run on each release, though coverage is incomplete.",
    strategy: "MITIGATE", strategyWhy: "Above appetite.", action: "Close the remaining penetration test findings and add authenticated scanning.", treatmentOwner: "mei", treatmentDays: 80, tl: 2, ti: 4,
  },
  {
    title: "Secrets exposed in source code repositories", category: "DevSecOps",
    threat: "credentials committed to source control", event: "use of exposed service credentials to access production systems",
    asset: "build pipeline and production services", consequence: "unauthorized changes to production",
    bu: "Event Technology", region: US, owner: "carla", state: "draft", identifiedDaysAgo: 15,
    il: 3, impacts: "CONFIDENTIALITY:4 INTEGRITY:4", likelihoodWhy: "A scan of older repositories found committed credentials.",
  },
  {
    title: "Acquired regional AV company integrated without security review", category: "Mergers and acquisitions",
    threat: "connecting an acquired network of unknown security standing", event: "spread of an existing compromise into the corporate network",
    asset: "corporate network and the acquired company's systems", consequence: "data exposure and operational disruption",
    bu: "IT Infrastructure", region: "EMEA", owner: "elena", state: "pending", identifiedDaysAgo: 12,
    il: 3, impacts: "CONFIDENTIALITY:4 OPERATIONAL:3", likelihoodWhy: "The acquired company has no dedicated security staff and connection is planned shortly.",
    rl: 3, ri: 4, residualWhy: "No control has yet been applied to the acquired environment.",
    strategy: "MITIGATE", strategyWhy: "Above appetite.", action: "Complete a security assessment before network connection and connect through a restricted zone.", treatmentOwner: "ben", treatmentDays: 60, tl: 2, ti: 4,
  },
  {
    title: "Shortage of security operations staff", category: "Workforce and skills",
    threat: "vacancies and reliance on a few individuals", event: "failure to investigate alerts in time",
    asset: "security monitoring and response", consequence: "slower containment of incidents",
    bu: "IT Infrastructure", region: US, owner: "robert", state: "approved", identifiedDaysAgo: 40,
    il: 4, impacts: "OPERATIONAL:3", likelihoodWhy: "Two of six positions are vacant.",
    rl: 4, ri: 3, residualWhy: "No compensating control is in place.",
    strategy: "MITIGATE", strategyWhy: "Above appetite.", action: "Fill the vacancies and contract after-hours monitoring.", treatmentOwner: "ben", treatmentDays: 180, tl: 3, ti: 3,
  },
  {
    title: "Security policies out of date and not formally approved", category: "Security governance",
    threat: "policies not reviewed since the last reorganization", event: "staff reliance on outdated or conflicting requirements",
    asset: "the security policy framework", consequence: "audit findings and inconsistent practice",
    bu: "IT Infrastructure", region: US, owner: "margaret", state: "approved", identifiedDaysAgo: 38,
    il: 3, impacts: "REGULATORY:3", likelihoodWhy: "Several policies are past their review date.",
    rl: 3, ri: 3, residualWhy: "No control reduces this exposure today.",
    strategy: "MITIGATE", strategyWhy: "Low cost to address.", action: "Review, approve and publish the policy set.", treatmentOwner: "mei", treatmentDays: 90, tl: 2, ti: 2,
  },
  {
    title: "Navigator depends on a single cloud region", category: "Concentration risk",
    threat: "regional cloud service failure", event: "a simultaneous Navigator outage in all regions",
    asset: "Navigator event scheduling", consequence: "scheduling and dispatch halted worldwide",
    bu: "Event Technology", region: US, owner: "carla", state: "approved", identifiedDaysAgo: 35,
    il: 2, impacts: "OPERATIONAL:5 CUSTOMER:4", likelihoodWhy: "Regional outages are infrequent but have occurred.",
    controls: "C16:PN", rl: 2, ri: 5, residualWhy: "A recovery design exists for a second region but has not been tested.",
    strategy: "MITIGATE", strategyWhy: "Above appetite.", action: "Deploy and test a warm standby of Navigator in a second region.", treatmentOwner: "ben", treatmentDays: 270, tl: 2, ti: 3,
  },
  {
    title: "Widespread Microsoft 365 outage halts collaboration", category: "Systemic risk",
    threat: "provider-wide service failure", event: "loss of mail, files and meetings for a working day",
    asset: "Microsoft 365", consequence: "delayed planning and customer communication",
    bu: "IT Infrastructure", region: US, owner: "robert", state: "approved", identifiedDaysAgo: 33,
    il: 2, impacts: "OPERATIONAL:4", likelihoodWhy: "Provider-wide outages are rare.",
    rl: 2, ri: 4, residualWhy: "The organization cannot reduce this exposure directly.",
    strategy: "ACCEPT", strategyWhy: "Within appetite and outside the organization's control.",
  },
  {
    title: "Physical intrusion into venue equipment rooms", category: "Physical security",
    threat: "unescorted access by venue visitors or contractors", event: "tampering with or removal of network equipment",
    asset: "venue equipment rooms", consequence: "local network outage during events",
    bu: "Venue Operations", region: "APAC", owner: "nicole", state: "approved", identifiedDaysAgo: 30,
    il: 3, impacts: "OPERATIONAL:3", likelihoodWhy: "Equipment rooms at partner venues are not always locked.",
    rl: 3, ri: 3, residualWhy: "No tested control applies at partner venues.",
    strategy: "ACCEPT", strategyWhy: "Within appetite; partner venues control their own premises.",
  },
  {
    title: "Denial of service against event registration and streaming", category: "Network security",
    threat: "volumetric attack timed to a high-profile event", event: "an outage of registration and streaming",
    asset: "public event registration and streaming services", consequence: "lost registrations and customer dissatisfaction",
    bu: "Event Technology", region: US, owner: "carla", state: "approved", identifiedDaysAgo: 28,
    il: 3, impacts: "CUSTOMER:4 REPUTATIONAL:3", likelihoodWhy: "High-profile events attract attention and one attack occurred previously.",
    controls: "C12:EE", rl: 2, ri: 3, residualWhy: "Monitoring triggers the provider's mitigation service, which was effective in the last test.",
    strategy: "ACCEPT", strategyWhy: "Within appetite.",
  },
  {
    title: "Synthetic voice used to authorize urgent payments", category: "Emerging technology",
    threat: "voice cloning of senior executives", event: "release of a payment by finance staff on a fraudulent call",
    asset: "treasury payment release", consequence: "financial loss",
    bu: "Finance", region: US, owner: "jonas", state: "approved", identifiedDaysAgo: 26,
    il: 3, impacts: "FINANCIAL:4", likelihoodWhy: "Attempts of this kind have been reported by peers.",
    controls: "C17:EP", rl: 2, ri: 4, residualWhy: "Call-back to a known number defeats the technique when followed.",
    strategy: "MITIGATE", strategyWhy: "Reliance on a manual step can be reduced.", action: "Require dual release in the banking platform for urgent payments.", treatmentOwner: "mei", treatmentDays: 70, tl: 1, ti: 4,
  },
  {
    title: "Wire transfer fraud in the Canadian subsidiary", category: "Fraud",
    threat: "social engineering of local finance staff", event: "an unauthorized transfer",
    asset: "Canadian treasury", consequence: "financial loss",
    bu: "Finance", region: "Canada", owner: "gabriel", state: "approved", identifiedDaysAgo: 24,
    il: 3, impacts: "FINANCIAL:3", likelihoodWhy: "The local team is small and handles requests informally.",
    controls: "C17:PP", rl: 2, ri: 3, residualWhy: "Call-back verification is followed for most requests.",
    strategy: "ACCEPT", strategyWhy: "Within appetite.",
  },
  {
    title: "Card payments taken on venue laptops outside the compliant environment", category: "Regulatory compliance",
    threat: "ad hoc card acceptance at venue box offices", event: "handling of cardholder data on unmanaged systems",
    asset: "venue box office payments", consequence: "card scheme penalties",
    bu: "Venue Operations", region: US, owner: "nicole", state: "approved", identifiedDaysAgo: 22,
    il: 3, impacts: "REGULATORY:4 FINANCIAL:3", likelihoodWhy: "The practice was observed at three venues.",
    rl: 3, ri: 4, residualWhy: "No control applies to this practice.",
    strategy: "AVOID", strategyWhy: "The activity is not needed; a compliant alternative exists.", action: "Stop taking card payments on venue laptops and use the hosted payment page only.", treatmentOwner: "mei", treatmentDays: 50, tl: 1, ti: 4,
  },
  {
    title: "Ransomware business interruption loss exceeds retained capacity", category: "Ransomware",
    threat: "a prolonged ransomware outage", event: "business interruption losses beyond what the company can absorb",
    asset: "group revenue during the outage", consequence: "material financial loss",
    bu: "Finance", region: US, owner: "jonas", state: "approved", identifiedDaysAgo: 21,
    il: 3, impacts: "FINANCIAL:5", likelihoodWhy: "A multi-week outage is plausible given current recovery capability.",
    controls: "C3:EP", rl: 3, ri: 4, residualWhy: "Tested backups shorten the outage, reducing the financial consequence.",
    strategy: "TRANSFER", strategyWhy: "Part of the financial consequence can be insured; the operational exposure remains.", action: "Renew cyber insurance with business interruption cover sized to the modelled outage.", treatmentOwner: "kofi", treatmentDays: 75, tl: 3, ti: 3,
  },
  {
    title: "Compromise of a venue partner network spreads to on-site production", category: "Third-party security",
    threat: "shared network infrastructure at partner venues", event: "spread of malware from the partner network to production equipment",
    asset: "on-site production systems at partner venues", consequence: "event disruption",
    bu: "Venue Operations", region: "EMEA", owner: "nicole", state: "approved", identifiedDaysAgo: 19,
    il: 3, impacts: "OPERATIONAL:4", likelihoodWhy: "Production equipment is often connected to partner networks.",
    controls: "C7:PP", rl: 2, ri: 4, residualWhy: "Production kits include a firewall that isolates them when deployed as designed.",
    strategy: "SHARE", strategyWhy: "Responsibility for network security can be divided contractually with venue partners.", action: "Add network security responsibilities to venue partner agreements.", treatmentOwner: "mei", treatmentDays: 160, tl: 2, ti: 3,
  },
  {
    title: "Local administrator rights widespread in EMEA offices", category: "Privileged access",
    threat: "staff holding local administrator rights on laptops", event: "malware execution with elevated privileges",
    asset: "EMEA staff laptops", consequence: "faster spread of malware",
    bu: "IT Infrastructure", region: "EMEA", owner: "elena", state: "returned", identifiedDaysAgo: 18,
    il: 4, impacts: "OPERATIONAL:3 CONFIDENTIALITY:3", likelihoodWhy: "Most EMEA laptops were built with local administrator rights.",
    controls: "C2:PI", rl: 4, ri: 3, residualWhy: "Privileged access management does not cover local accounts.",
    strategy: "MITIGATE", strategyWhy: "Above appetite.", action: "Remove local administrator rights and provide elevation on request.", treatmentOwner: "sam", treatmentDays: 120, tl: 2, ti: 3,
  },
  {
    title: "Rogue wireless access points at APAC venues", category: "Network security",
    threat: "unauthorized wireless equipment at venues", event: "staff connection to a rogue network",
    asset: "venue wireless networks", consequence: "interception of credentials",
    bu: "Venue Operations", region: "APAC", owner: "weiling", state: "draft", identifiedDaysAgo: 10,
    il: 3, impacts: "CONFIDENTIALITY:3", likelihoodWhy: "Venue wireless environments are crowded and unmanaged.",
  },
  {
    title: "Polaris backups have never been restored in a test", category: "Disaster recovery",
    threat: "untested backup and restore procedures", event: "failure to restore Polaris after data loss",
    asset: "Polaris show files and configuration", consequence: "loss of production data for upcoming events",
    bu: "Event Technology", region: US, owner: "carla", state: "pending", identifiedDaysAgo: 8,
    il: 3, impacts: "OPERATIONAL:5 CUSTOMER:4", likelihoodWhy: "Backups run nightly, but no restore has been attempted.",
    controls: "C3:PN", rl: 3, ri: 5, residualWhy: "Backup operation is untested for Polaris, so no reduction is claimed.",
    strategy: "MITIGATE", strategyWhy: "Outside tolerance.", action: "Perform and document a full Polaris restore test.", treatmentOwner: "ben", treatmentDays: 40, tl: 2, ti: 4,
  },
  {
    title: "Crew personal data in Easyjob visible to all planners", category: "Privacy",
    threat: "broad default permissions in Easyjob", event: "viewing of crew personal details by planners without need",
    asset: "crew personal data in Easyjob", consequence: "privacy complaints",
    bu: "Workforce and Logistics", region: "EMEA", owner: "aisha", state: "approved", identifiedDaysAgo: 48,
    il: 2, impacts: "REGULATORY:3 LEGAL:3", likelihoodWhy: "Permissions were tightened last year; a few legacy roles remain.",
    controls: "C10:EE", rl: 1, ri: 3, residualWhy: "The latest access review confirmed legacy roles were removed.",
    strategy: "ACCEPT", strategyWhy: "Within appetite.",
  },
  {
    title: "Leaked cloud access keys used for unauthorized compute", category: "Cloud security",
    threat: "long-lived access keys on developer machines", event: "theft of keys and their use to run workloads",
    asset: "cloud accounts", consequence: "unplanned cost and service disruption",
    bu: "IT Infrastructure", region: US, owner: "robert", state: "approved", identifiedDaysAgo: 42,
    il: 3, impacts: "FINANCIAL:3 OPERATIONAL:2", likelihoodWhy: "Long-lived keys are still used by some teams.",
    controls: "C11:EE", rl: 2, ri: 2, residualWhy: "Posture monitoring flags unusual usage and budget alerts cap the cost.",
    strategy: "ACCEPT", strategyWhy: "Within appetite.",
  },
  {
    title: "Incident response not exercised for a multi-region event", category: "Incident response",
    threat: "an incident affecting several regions at once", event: "a slow and uncoordinated response",
    asset: "incident response capability", consequence: "longer outage and inconsistent customer communication",
    bu: "IT Infrastructure", region: US, owner: "robert", state: "approved", identifiedDaysAgo: 36,
    il: 3, impacts: "OPERATIONAL:4 REPUTATIONAL:4", likelihoodWhy: "Exercises to date have covered single-site scenarios only.",
    controls: "C13:PP", rl: 3, ri: 3, residualWhy: "The plan and single-site exercises give a working baseline that limits impact.",
    strategy: "MITIGATE", strategyWhy: "A multi-region exercise is inexpensive.", action: "Run a multi-region tabletop exercise with regional managing directors.", treatmentOwner: "ben", treatmentDays: 85, tl: 2, ti: 3,
  },
  {
    title: "Help desk persuaded to reset credentials for an impostor", category: "Social engineering",
    threat: "callers impersonating staff at venues", event: "a help desk reset of a password or MFA method for an attacker",
    asset: "staff accounts", consequence: "account takeover and data exposure",
    bu: "IT Infrastructure", region: US, owner: "robert", state: "approved", identifiedDaysAgo: 32,
    il: 4, impacts: "CONFIDENTIALITY:4", likelihoodWhy: "Reset requests by phone are common and caller verification is informal.",
    controls: "C8:PP C1:EP", rl: 3, ri: 4, residualWhy: "Help desk staff are trained and MFA re-registration raises an alert, which lowers likelihood.",
    strategy: "MITIGATE", strategyWhy: "Above appetite.", action: "Require manager confirmation or verified ID for credential and MFA resets.", treatmentOwner: "sam", treatmentDays: 55, tl: 2, ti: 4,
  },
  {
    title: "Segregation of duties conflicts in Oracle ERP procurement", category: "Financial reporting systems",
    threat: "users able to both create suppliers and approve payments", event: "creation and payment of a fraudulent supplier",
    asset: "Oracle ERP procurement to payment", consequence: "financial loss and a control deficiency in financial reporting",
    bu: "Finance", region: US, owner: "jonas", state: "approved", identifiedDaysAgo: 29,
    il: 3, impacts: "FINANCIAL_REPORTING:5 FINANCIAL:4", likelihoodWhy: "The conflict report lists users holding both duties.",
    controls: "C15:PP", rl: 2, ri: 5, residualWhy: "Conflicts are reviewed monthly and compensating payment reviews are performed.",
    strategy: "MITIGATE", strategyWhy: "Above appetite.", action: "Remove conflicting responsibilities and automate conflict checks at access request.", treatmentOwner: "mei", treatmentDays: 95, tl: 1, ti: 5,
  },
  {
    title: "Unsupported mobile devices used by freelance crew", category: "Endpoint security",
    threat: "personal devices without current security updates", event: "exposure of schedule and venue data from a crew device",
    asset: "crew mobile access to Easyjob", consequence: "disclosure of schedules and venue details",
    bu: "Workforce and Logistics", region: "Canada", owner: "aisha", state: "unassessed", identifiedDaysAgo: 6,
  },
  {
    title: "Compromised firmware from an LED wall supplier", category: "Supply chain security",
    threat: "tampered firmware updates from an equipment supplier", event: "installation of malicious firmware on display equipment",
    asset: "LED wall processors", consequence: "equipment failure during events",
    bu: "Venue Operations", region: "APAC", owner: "nicole", state: "unassessed", identifiedDaysAgo: 5, byAnalyst: true,
  },
  {
    title: "Building management systems at the central warehouse reachable from the office network", category: "IoT",
    threat: "building systems connected to the office network", event: "interference with heating, access or fire systems",
    asset: "central equipment warehouse", consequence: "damage to stored equipment",
    bu: "Workforce and Logistics", region: US, state: "noowner", identifiedDaysAgo: 4,
  },
  {
    title: "AI-generated code merged into Navigator integrations without review", category: "Artificial intelligence",
    threat: "use of code assistants without review standards", event: "release of insecure code to production",
    asset: "Navigator integrations", consequence: "exploitable defects in production",
    bu: "Event Technology", region: US, state: "noowner", identifiedDaysAgo: 2, byAnalyst: true,
  },
];
