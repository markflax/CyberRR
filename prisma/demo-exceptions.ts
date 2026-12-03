/**
 * FICTIONAL DEMONSTRATION EXCEPTIONS for "Meridian Event Technologies".
 *
 * Every request, rating, control and rationale below is invented. Exceptions are created through
 * the exception services, acting as the demo personas, so they obey the same authorization,
 * segregation of duties, scoring and workflow rules as real use. To show active, expiring and
 * expired exceptions, the business dates (requested, effective and expiration dates) are
 * calculated from an injected "now" in the past; audit timestamps are those of the seed run.
 * Lifecycle steps after authorization (renewal, review, suspension, closure, revocation) run as
 * of the seed run itself.
 */
import type { RequestContext } from "@/server/authz/authorize";
import type { Db } from "@/server/db";
import { createEvidence } from "@/server/domains/evidence/service";
import {
  createExceptionDraft,
  decideExceptionStep,
  recordExceptionReview,
  requestExceptionClosure,
  requestExceptionInformation,
  revokeException,
  saveExceptionDraft,
  startExceptionRenewal,
  submitException,
  suspendException,
  validateExceptionClosure,
  withdrawException,
} from "@/server/domains/exception/service";

type State =
  | "draft"
  | "complete_draft"
  | "submitted"
  | "information_required"
  | "concurred"
  | "awaiting_tier"
  | "approved_future"
  | "active"
  | "expired"
  | "rejected"
  | "withdrawn";

/** What happens after an exception is active, in order, as of the seed run. */
type LifecycleStep = "review" | "renew" | "renewal_pending" | "suspend" | "closure_requested" | "closed" | "revoke";

interface DemoException {
  title: string;
  cat: string;
  sub?: string;
  by: string;
  owner: string;
  riskOwner: string;
  bu: string;
  region: string;
  state: State;
  /** Days before today on which the request was made and took effect. */
  startedDaysAgo?: number;
  /** Days after today on which an approved exception takes effect. */
  startsInDays?: number;
  days: number;
  il: number;
  imp: string;
  rl: number;
  ri: number;
  pl: number;
  pi: number;
  tl: number;
  ti: number;
  /** "C7:EP" is in place with design and operating effectiveness; "C6+" is planned. */
  ctl: string;
  /** "KIND=identifier" items separated by "; ". */
  scope: string;
  policy: string;
  req: string;
  actual: string;
  why: string;
  purpose: string;
  denied: string;
  threat: string;
  mitigation: string;
  exit: string;
  risk?: string;
  classification?: "CONFIDENTIAL" | "RESTRICTED" | "INTERNAL";
  privacy?: boolean;
  sox?: boolean;
  obligations?: string;
  dataClass?: string[];
  docs?: string;
  internet?: boolean;
  crown?: boolean;
  emergency?: boolean;
  then?: LifecycleStep[];
}

const EFF = { E: "EFFECTIVE", P: "PARTIALLY_EFFECTIVE", I: "INEFFECTIVE", N: "NOT_TESTED" } as const;
const POSITIVE: string[] = [EFF.E, EFF.P];

export const DEMO_EXCEPTIONS: DemoException[] = [
  {
    title: "Legacy payroll server cannot receive current OS patches until migration", cat: "PATCH_MANAGEMENT", sub: "PATCH_OS",
    by: "priya", owner: "jonas", riskOwner: "jonas", bu: "Finance", region: "United States", state: "active", startedDaysAgo: 40, days: 150, then: ["review"],
    il: 4, imp: "FINANCIAL:4 CONFIDENTIALITY:4", rl: 2, ri: 4, pl: 2, pi: 3, tl: 1, ti: 2, ctl: "C7:EP C12:PP C6+",
    scope: "ASSET=PAY-SRV-01; APPLICATION=Legacy payroll engine", policy: "Vulnerability Management Standard VMS-02",
    req: "Operating system security patches are applied within 30 days of release.",
    actual: "The payroll server runs an operating system release that no longer receives vendor patches.",
    why: "The payroll engine is certified only on this release and the replacement platform goes live next quarter.",
    purpose: "Payroll for 2,400 United States staff runs on this server until the migration completes.",
    denied: "Payroll could not be processed on schedule, breaching employment obligations.",
    threat: "An attacker on the internal network exploits a known operating system vulnerability on the payroll server.",
    mitigation: "The server is isolated on a restricted segment and monitored; only the payroll application can reach it.",
    exit: "Migrate payroll to the new HR platform and decommission the legacy server.",
    sox: true, obligations: "SOX IT general controls over payroll processing.",
  },
  {
    title: "Venue remote access gateways run firmware behind the supported release", cat: "VULNERABILITY",
    by: "priya", owner: "robert", riskOwner: "robert", bu: "IT Infrastructure", region: "United States", state: "active", startedDaysAgo: 20, days: 60,
    il: 4, imp: "OPERATIONAL:4 CONFIDENTIALITY:4", rl: 3, ri: 4, pl: 2, pi: 4, tl: 1, ti: 3, ctl: "C1:EP C12:PP C6+",
    scope: "ASSET=VGW-ATL-01; ASSET=VGW-DEN-02", policy: "Vulnerability Management Standard VMS-02",
    req: "Critical vulnerabilities on internet-facing systems are remediated within 14 days.",
    actual: "Two venue gateways run firmware with a published critical vulnerability.",
    why: "The fixed firmware breaks the venue badge integration until the vendor ships a compatible release.",
    purpose: "Venue staff rely on the gateways to reach scheduling and ticketing systems during events.",
    denied: "Venue teams at two sites would lose remote access during peak event season.",
    threat: "An external attacker exploits the gateway vulnerability to gain a foothold in the corporate network.",
    mitigation: "MFA is enforced on every gateway session and gateway logs feed the monitoring platform.",
    exit: "Upgrade both gateways to the fixed firmware once the vendor's compatible release is available.",
    risk: "Unpatched internet-facing venue remote access gateways", internet: true,
  },
  {
    title: "Show control devices exempt from endpoint agent requirement", cat: "ENDPOINT",
    by: "priya", owner: "nicole", riskOwner: "nicole", bu: "Venue Operations", region: "APAC", state: "active", startedDaysAgo: 75, days: 180, then: ["review", "renew"],
    il: 3, imp: "OPERATIONAL:4 CUSTOMER:3", rl: 2, ri: 4, pl: 2, pi: 3, tl: 1, ti: 3, ctl: "C7:EP",
    scope: "ASSET=Lighting consoles (14); ASSET=Audio DSP controllers (22)", policy: "Endpoint Security Standard ESS-01",
    req: "Every endpoint runs the managed endpoint detection and response agent.",
    actual: "Show control devices run embedded firmware that cannot host the agent.",
    why: "The manufacturers do not support third-party agents on these devices.",
    purpose: "The devices control lighting and audio for live events at APAC venues.",
    denied: "Events at APAC venues could not use their installed show control systems.",
    threat: "Malware reaches an unmanaged show control device and disrupts a live event.",
    mitigation: "Devices sit on an isolated production network with deny-by-default rules.",
    exit: "Replace devices with models that support monitoring at the next scheduled refresh.",
    risk: "Compromise of networked show control devices at venues",
  },
  {
    title: "Finance shared mailbox without MFA for automated invoice intake", cat: "IDENTITY_ACCESS", sub: "IAM_MFA",
    by: "priya", owner: "jonas", riskOwner: "jonas", bu: "Finance", region: "EMEA", state: "active", startedDaysAgo: 50, days: 120, then: ["suspend"],
    il: 3, imp: "FINANCIAL:3 CONFIDENTIALITY:3", rl: 2, ri: 3, pl: 1, pi: 3, tl: 1, ti: 2, ctl: "C5:EP C12:PP",
    scope: "IDENTITY=invoices-emea@ (shared mailbox)", policy: "Identity and Access Standard IAS-03",
    req: "Every account that signs in interactively uses multi-factor authentication.",
    actual: "The invoice intake connector signs in with a password because it does not support modern authentication.",
    why: "The supplier's connector release with modern authentication is not yet certified.",
    purpose: "Supplier invoices for EMEA are captured automatically into the accounts payable workflow.",
    denied: "Invoices would be keyed manually, delaying supplier payments by several days.",
    threat: "A password spray compromises the shared mailbox and is used to send fraudulent payment instructions.",
    mitigation: "Sign-in is restricted to the connector's fixed IP range and mail filtering blocks impersonation.",
    exit: "Move the connector to the certified release that supports modern authentication.",
  },
  {
    title: "Event recordings bucket allows public read for a broadcast partner", cat: "CLOUD",
    by: "marcus", owner: "carla", riskOwner: "carla", bu: "Event Technology", region: "United States", state: "active", startedDaysAgo: 10, days: 45,
    il: 4, imp: "CONFIDENTIALITY:3 REPUTATIONAL:3", rl: 3, ri: 3, pl: 2, pi: 3, tl: 1, ti: 2, ctl: "C11:EP",
    scope: "CLOUD_RESOURCE=s3://meridian-broadcast-drop", policy: "Cloud Security Standard CSS-05",
    req: "Storage buckets are never publicly readable.",
    actual: "One bucket allows public read so a broadcast partner can collect recordings.",
    why: "The partner's ingest tool cannot authenticate to the storage service.",
    purpose: "Recordings of sponsored sessions are delivered to the broadcast partner within an hour.",
    denied: "Sponsored session recordings would miss contractual delivery windows.",
    threat: "Someone discovers the bucket and downloads unreleased recordings.",
    mitigation: "Only finished recordings are placed in the bucket and posture monitoring alerts on any other object.",
    exit: "Deliver recordings through signed links once the partner upgrades its ingest tool.",
    risk: "Misconfigured cloud storage exposes event recordings",
  },
  {
    title: "Crew scheduling export contains personal data sent to a staffing agency", cat: "DATA_PROTECTION",
    by: "aisha", owner: "aisha", riskOwner: "aisha", bu: "Workforce and Logistics", region: "Canada", state: "active", startedDaysAgo: 30, days: 90,
    il: 3, imp: "PRIVACY:4 LEGAL:3", rl: 2, ri: 4, pl: 2, pi: 3, tl: 1, ti: 2, ctl: "C14:EP C9:PP",
    scope: "APPLICATION=Easyjob crew scheduling; VENDOR=NorthCrew Staffing", policy: "Data Protection Standard DPS-01",
    req: "Personal data is shared with third parties only through the approved secure transfer service.",
    actual: "A weekly spreadsheet with crew names and phone numbers is emailed to the staffing agency.",
    why: "The agency is not yet onboarded to the secure transfer service.",
    purpose: "The agency fills crew gaps for Canadian events at short notice.",
    denied: "Crew shortages would go unfilled for events in Toronto and Vancouver.",
    threat: "The spreadsheet is forwarded or intercepted and crew personal data is exposed.",
    mitigation: "DLP restricts the export to the agency's domain and the agency passed security due diligence.",
    exit: "Onboard the agency to the secure transfer service and stop the email export.",
    privacy: true, dataClass: ["CONFIDENTIAL"],
  },
  {
    title: "Oracle ERP emergency access account used outside the PAM vault", cat: "IDENTITY_ACCESS", sub: "IAM_PRIVILEGED",
    by: "priya", owner: "jonas", riskOwner: "jonas", bu: "Finance", region: "United States", state: "active", startedDaysAgo: 15, days: 30,
    il: 4, imp: "FINANCIAL_REPORTING:5 FINANCIAL:4", rl: 4, ri: 5, pl: 3, pi: 4, tl: 1, ti: 3, ctl: "C15:PP C12:PP C2+",
    scope: "IDENTITY=ERP_FIREFIGHTER_01", policy: "Privileged Access Standard PAS-01",
    req: "Privileged credentials are checked out from the vault and rotated after use.",
    actual: "One ERP emergency account is held outside the vault during the period-close upgrade.",
    why: "The vault connector for the upgraded ERP release is not yet available.",
    purpose: "Finance systems staff need emergency access to correct period-close failures.",
    denied: "A failed period close could not be corrected in time, delaying financial reporting.",
    threat: "The emergency account is misused to change financial configuration without detection.",
    mitigation: "Every use is logged, reviewed the next day by the controller, and change management applies.",
    exit: "Bring the account under the vault once the connector for the new ERP release is deployed.",
    classification: "RESTRICTED", sox: true, obligations: "SOX ITGC: privileged access to financial systems.", crown: true,
  },
  {
    title: "Ticket scanner VLAN shares a segment with venue guest Wi-Fi at two venues", cat: "NETWORK",
    by: "priya", owner: "nicole", riskOwner: "nicole", bu: "Venue Operations", region: "EMEA", state: "active", startedDaysAgo: 100, days: 170, then: ["renewal_pending"],
    il: 3, imp: "OPERATIONAL:3 CUSTOMER:3", rl: 2, ri: 3, pl: 1, pi: 3, tl: 1, ti: 2, ctl: "C7:PP C12:PP",
    scope: "LOCATION=Lisbon venue; LOCATION=Munich venue", policy: "Network Security Standard NSS-02",
    req: "Operational technology is separated from guest networks.",
    actual: "Scanner traffic and guest Wi-Fi share a switch segment at two venues.",
    why: "The venue landlords control the switching and have scheduled the rewiring for next season.",
    purpose: "Ticket scanning at the two venues depends on the shared segment.",
    denied: "The two venues could not admit guests electronically.",
    threat: "A guest device attacks the scanners and disrupts entry.",
    mitigation: "Scanner traffic is filtered by the venue firewall and monitored for anomalies.",
    exit: "Move scanners to a dedicated VLAN when the landlords complete the rewiring.",
  },
  {
    title: "Polaris platform keeps TLS 1.1 for legacy broadcast encoders", cat: "SECURITY_STANDARD",
    by: "priya", owner: "carla", riskOwner: "carla", bu: "Event Technology", region: "EMEA", state: "active", startedDaysAgo: 90, days: 100, then: ["closure_requested"],
    il: 2, imp: "CONFIDENTIALITY:3 INTEGRITY:2", rl: 2, ri: 2, pl: 1, pi: 2, tl: 1, ti: 1, ctl: "C11:EP",
    scope: "APPLICATION=Polaris ingest endpoint", policy: "Cryptography Standard CRS-01",
    req: "Services accept TLS 1.2 or later only.",
    actual: "The Polaris ingest endpoint also accepts TLS 1.1.",
    why: "Twelve rented broadcast encoders cannot negotiate TLS 1.2.",
    purpose: "Rented encoders stream live sessions into Polaris at EMEA events.",
    denied: "Events using rented encoders could not be streamed.",
    threat: "A network attacker downgrades and intercepts an encoder stream.",
    mitigation: "TLS 1.1 is accepted only from the encoders' registered addresses.",
    exit: "Replace the rental contract with encoders that support TLS 1.2.",
  },
  {
    title: "Quarterly access review for the booking platform extended by one cycle", cat: "AUDIT_FINDING_EXTENSION",
    by: "priya", owner: "carla", riskOwner: "carla", bu: "Sales and Customer Experience", region: "United States", state: "active", startedDaysAgo: 55, days: 65, then: ["closed"],
    il: 3, imp: "CONFIDENTIALITY:3 REGULATORY:3", rl: 2, ri: 3, pl: 2, pi: 2, tl: 1, ti: 2, ctl: "C1:EP C10:PP",
    scope: "APPLICATION=Booking platform", policy: "Access Review Procedure ARP-01",
    req: "User access to customer-facing platforms is reviewed every quarter.",
    actual: "The quarter's access review was not completed after the platform's role model changed.",
    why: "Roles are being redesigned and a review against the old roles would be repeated within weeks.",
    purpose: "Avoid a duplicate review while the new role model is introduced.",
    denied: "Two access reviews would run back to back, delaying the role redesign.",
    threat: "Leavers or movers keep access to customer booking data longer than they should.",
    mitigation: "Leaver accounts are disabled automatically and MFA is enforced for every user.",
    exit: "Complete the access review against the new role model.",
    obligations: "Internal audit finding IA-2026-07 on access recertification.",
  },
  {
    title: "Single-region deployment for the venue staffing app during re-platforming", cat: "ARCHITECTURE",
    by: "priya", owner: "aisha", riskOwner: "aisha", bu: "Workforce and Logistics", region: "APAC", state: "active", startedDaysAgo: 25, days: 160,
    il: 2, imp: "AVAILABILITY:3 OPERATIONAL:3", rl: 2, ri: 3, pl: 2, pi: 2, tl: 1, ti: 2, ctl: "C3:EP C16:PP",
    scope: "APPLICATION=Venue staffing app", policy: "Resilience Architecture Standard RAS-01",
    req: "Tier 2 applications run in two regions.",
    actual: "The staffing app runs in one region while it is re-platformed.",
    why: "The new platform's multi-region support is delivered in its second release.",
    purpose: "Staff rostering for APAC venues continues during the re-platforming.",
    denied: "The re-platforming would be delayed by two quarters.",
    threat: "A regional cloud outage makes rostering unavailable during events.",
    mitigation: "Tested backups allow restore into another region within a day.",
    exit: "Enable the second region when the platform's multi-region release is deployed.",
    docs: "ARCHITECTURE_DECISION|ADR-STF-014 single-region interim deployment|https://docs.meridian-events.example/adr/stf-014",
  },
  {
    title: "Data residency exception for EMEA support tickets processed in the US", cat: "REGULATORY",
    by: "marcus", owner: "elena", riskOwner: "elena", bu: "Sales and Customer Experience", region: "EMEA", state: "active", startedDaysAgo: 35, days: 80,
    il: 3, imp: "REGULATORY:4 PRIVACY:3 LEGAL:3", rl: 2, ri: 4, pl: 2, pi: 3, tl: 1, ti: 2, ctl: "C14:EP C9:PP",
    scope: "APPLICATION=Customer support desk; VENDOR=HelpCloud Inc.", policy: "Data Residency Policy DRP-01",
    req: "Personal data of EMEA customers is processed in EMEA data centers.",
    actual: "Support tickets from EMEA customers are processed in the vendor's US region.",
    why: "The vendor's EMEA region opens next quarter.",
    purpose: "EMEA customers receive support in the same tool as other regions.",
    denied: "EMEA support would move to email only, missing response time commitments.",
    threat: "Transfer of personal data outside EMEA without an adequate safeguard results in regulatory action.",
    mitigation: "Standard contractual clauses are in place and DLP removes payment data from tickets.",
    exit: "Migrate the EMEA tenant to the vendor's EMEA region when it opens.",
    privacy: true, obligations: "GDPR Chapter V transfer requirements; customer contract data processing terms.",
    docs: "LEGAL_COMPLIANCE_ASSESSMENT|Transfer impact assessment TIA-2026-03|DMS record LEG-4471",
  },
  {
    title: "Marketing site plugin with an unpatched cross-site scripting flaw", cat: "APPLICATION_SECURITY",
    by: "priya", owner: "carla", riskOwner: "carla", bu: "Sales and Customer Experience", region: "United States", state: "active", startedDaysAgo: 80, days: 90, then: ["revoke"],
    il: 3, imp: "REPUTATIONAL:3 CUSTOMER:2", rl: 2, ri: 3, pl: 1, pi: 3, tl: 1, ti: 1, ctl: "C18:PP",
    scope: "APPLICATION=Corporate marketing site", policy: "Secure Development Standard SDS-02",
    req: "Medium severity application vulnerabilities are fixed within 60 days.",
    actual: "A content plugin on the marketing site has an unpatched stored cross-site scripting flaw.",
    why: "The plugin's maintainer has not released a fix and its replacement is being built.",
    purpose: "The marketing team publishes event announcements through the plugin.",
    denied: "Event announcements would stop until the replacement is built.",
    threat: "An attacker plants script in published content and targets site visitors.",
    mitigation: "Only two editors can publish and a web application firewall rule blocks the known payload.",
    exit: "Replace the plugin with the in-house component under development.",
    internet: true,
  },
  {
    title: "Warehouse handheld scanners on an end-of-life mobile OS", cat: "LEGACY_TECHNOLOGY",
    by: "aisha", owner: "aisha", riskOwner: "aisha", bu: "Workforce and Logistics", region: "Canada", state: "active", startedDaysAgo: 160, days: 175,
    il: 3, imp: "OPERATIONAL:3", rl: 2, ri: 3, pl: 2, pi: 2, tl: 1, ti: 1, ctl: "C7:PP C10:PP",
    scope: "ASSET=Warehouse handhelds (85)", policy: "Technology Lifecycle Standard TLS-01",
    req: "Devices run vendor-supported operating systems.",
    actual: "Warehouse handhelds run a mobile OS that left vendor support this year.",
    why: "Replacement devices are budgeted in the next financial year.",
    purpose: "Equipment is checked in and out of the Toronto warehouse with the handhelds.",
    denied: "Equipment tracking would revert to paper for six months.",
    threat: "A compromised handheld is used to reach warehouse systems.",
    mitigation: "Handhelds connect only to the warehouse application through a restricted Wi-Fi network.",
    exit: "Replace the handhelds with supported devices in the next financial year.",
  },
  {
    title: "Supplier portal integration without completed security assessment", cat: "THIRD_PARTY",
    by: "priya", owner: "jonas", riskOwner: "jonas", bu: "Finance", region: "United States", state: "active", startedDaysAgo: 82, days: 90,
    il: 3, imp: "FINANCIAL:3 CONFIDENTIALITY:3", rl: 3, ri: 3, pl: 2, pi: 3, tl: 1, ti: 2, ctl: "C17:EP",
    scope: "VENDOR=PayBridge Ltd.; APPLICATION=Supplier portal", policy: "Third-Party Security Standard TPS-01",
    req: "Suppliers that integrate with finance systems complete a security assessment before go-live.",
    actual: "The PayBridge integration went live before its assessment was completed.",
    why: "A regulatory deadline for e-invoicing required the integration to go live early.",
    purpose: "E-invoicing for US suppliers runs through the PayBridge portal.",
    denied: "The company would miss the e-invoicing deadline.",
    threat: "A weakness at the supplier exposes payment details or allows fraudulent changes.",
    mitigation: "All payment detail changes are verified by call-back through an independent channel.",
    exit: "Complete the supplier security assessment and remediate any findings.",
  },
  {
    title: "Emergency firewall change bypassing change advisory board", cat: "EMERGENCY",
    by: "priya", owner: "robert", riskOwner: "robert", bu: "IT Infrastructure", region: "United States", state: "active", startedDaysAgo: 1, days: 2, emergency: true,
    il: 3, imp: "OPERATIONAL:3", rl: 2, ri: 3, pl: 2, pi: 2, tl: 1, ti: 1, ctl: "C12:PP",
    scope: "ASSET=Core firewall cluster FW-CORE", policy: "Change Management Policy CMP-01",
    req: "Firewall changes are approved by the change advisory board before implementation.",
    actual: "A rule blocking an active scanning campaign was applied before board review.",
    why: "The scanning campaign targeted venue gateways and could not wait for the weekly board.",
    purpose: "Block an active attack against venue gateways immediately.",
    denied: "Venue gateways would remain exposed to the campaign for several days.",
    threat: "The unreviewed rule blocks legitimate traffic or is misconfigured.",
    mitigation: "The change is logged, monitored and will be reviewed at the next board.",
    exit: "Retrospective board review and formal change record within three days.",
  },
  {
    title: "Conference Wi-Fi controller with default administrative certificate", cat: "NETWORK",
    by: "priya", owner: "nicole", riskOwner: "nicole", bu: "Venue Operations", region: "United States", state: "approved_future", startsInDays: 12, days: 120,
    il: 3, imp: "OPERATIONAL:3 CONFIDENTIALITY:2", rl: 2, ri: 3, pl: 1, pi: 3, tl: 1, ti: 2, ctl: "C7:EP",
    scope: "ASSET=WLC-CHI-01", policy: "Network Security Standard NSS-02",
    req: "Network management interfaces use organization-issued certificates.",
    actual: "The new Chicago venue's Wi-Fi controller ships with the vendor default certificate.",
    why: "The certificate authority integration is scheduled after venue handover.",
    purpose: "The Chicago venue opens on schedule with conference Wi-Fi.",
    denied: "The venue opening would be delayed.",
    threat: "An attacker intercepts the controller's management sessions.",
    mitigation: "The management interface is reachable only from the venue operations network.",
    exit: "Install an organization-issued certificate after handover.",
  },
  {
    title: "Analytics vendor receives unmasked attendee emails for a pilot", cat: "DATA_PROTECTION",
    by: "priya", owner: "carla", riskOwner: "carla", bu: "Sales and Customer Experience", region: "EMEA", state: "concurred", days: 60,
    il: 3, imp: "PRIVACY:3 REPUTATIONAL:3", rl: 2, ri: 3, pl: 2, pi: 2, tl: 1, ti: 2, ctl: "C9:PP C14:PP",
    scope: "VENDOR=InsightLoop; APPLICATION=Attendee analytics pilot", policy: "Data Protection Standard DPS-01",
    req: "Personal data shared with vendors for analytics is pseudonymized.",
    actual: "The pilot sends attendee email addresses unmasked.",
    why: "The vendor's matching service needs emails until its hashed matching feature is released.",
    purpose: "Measure attendee engagement across three EMEA events.",
    denied: "The engagement pilot would not run this season.",
    threat: "The vendor mishandles attendee emails or suffers a breach.",
    mitigation: "The vendor passed due diligence and DLP limits the export to pilot attendees.",
    exit: "Switch to hashed matching once the vendor releases it.",
    privacy: true, dataClass: ["CONFIDENTIAL"],
  },
  {
    title: "Database encryption at rest deferred for the logistics data mart", cat: "DATA_PROTECTION",
    by: "priya", owner: "aisha", riskOwner: "aisha", bu: "Workforce and Logistics", region: "United States", state: "awaiting_tier", days: 75,
    il: 4, imp: "CONFIDENTIALITY:4 LEGAL:3", rl: 3, ri: 4, pl: 2, pi: 4, tl: 1, ti: 3, ctl: "C12:PP C3:EP",
    scope: "APPLICATION=Logistics data mart", policy: "Cryptography Standard CRS-01",
    req: "Databases holding confidential data are encrypted at rest.",
    actual: "The logistics data mart is not encrypted at rest.",
    why: "Encryption requires a storage migration scheduled with the data center move.",
    purpose: "Logistics reporting continues until the data center move.",
    denied: "Logistics reporting would stop for the migration period.",
    threat: "Stolen backup media or storage exposes logistics data.",
    mitigation: "Backups are encrypted and storage access is monitored.",
    exit: "Migrate the data mart to encrypted storage during the data center move.",
    dataClass: ["CONFIDENTIAL"],
  },
  {
    title: "Shared administrator account on the venue AV management console", cat: "IDENTITY_ACCESS", sub: "IAM_PRIVILEGED",
    by: "priya", owner: "nicole", riskOwner: "nicole", bu: "Venue Operations", region: "Canada", state: "submitted", days: 90,
    il: 3, imp: "OPERATIONAL:3", rl: 2, ri: 3, pl: 1, pi: 3, tl: 1, ti: 2, ctl: "C12:PP",
    scope: "IDENTITY=avadmin (shared); APPLICATION=AV management console", policy: "Privileged Access Standard PAS-01",
    req: "Administrative accounts are named and individually accountable.",
    actual: "Venue technicians share one administrator account on the AV console.",
    why: "The console supports a single local administrator until its next major release.",
    purpose: "Technicians manage AV equipment across Canadian venues.",
    denied: "AV changes would wait for a single named administrator.",
    threat: "A misused shared account makes unattributable changes to AV equipment.",
    mitigation: "Console sessions are logged with workstation identity and reviewed weekly.",
    exit: "Move to named accounts when the console's next major release is installed.",
  },
  {
    title: "Ransomware recovery test postponed for the Navigator platform", cat: "BUSINESS_CONTINUITY",
    by: "carla", owner: "carla", riskOwner: "carla", bu: "Event Technology", region: "United States", state: "information_required", days: 60,
    il: 3, imp: "OPERATIONAL:4 AVAILABILITY:4", rl: 3, ri: 4, pl: 2, pi: 4, tl: 1, ti: 3, ctl: "C3:EP",
    scope: "APPLICATION=Navigator event scheduling", policy: "Business Continuity Standard BCS-02",
    req: "Recovery of tier 1 platforms is tested every six months.",
    actual: "The scheduled Navigator recovery test was postponed.",
    why: "Peak event season leaves no maintenance window.",
    purpose: "Avoid disrupting event scheduling during peak season.",
    denied: "A recovery test would interrupt scheduling during peak events.",
    threat: "A ransomware attack occurs and recovery takes longer than planned because the procedure is untested.",
    mitigation: "Backups are immutable and the last restore test succeeded five months ago.",
    exit: "Run the recovery test in the first maintenance window after peak season.",
    risk: "Ransomware outage of the Navigator event scheduling platform",
  },
  {
    title: "Developer laptops exempt from USB storage blocking", cat: "ENDPOINT",
    by: "priya", owner: "carla", riskOwner: "carla", bu: "Event Technology", region: "EMEA", state: "draft", days: 120,
    il: 2, imp: "CONFIDENTIALITY:3", rl: 2, ri: 3, pl: 1, pi: 3, tl: 1, ti: 2, ctl: "C14:PP",
    scope: "USER_POPULATION=Event Technology developers (30)", policy: "Endpoint Security Standard ESS-01",
    req: "USB mass storage is blocked on workforce endpoints.",
    actual: "Developers need USB storage to flash show control hardware.",
    why: "The hardware vendor provides firmware only on USB media.",
    purpose: "Developers test show control firmware before events.",
    denied: "Firmware testing would move to a shared lab machine, slowing releases.",
    threat: "Confidential data is copied to removable media and lost.",
    mitigation: "DLP logs file copies to removable media.",
    exit: "Provide a dedicated flashing station and restore USB blocking on laptops.",
  },
  {
    title: "Legacy FTP server for venue signage content", cat: "LEGACY_TECHNOLOGY",
    by: "priya", owner: "nicole", riskOwner: "nicole", bu: "Venue Operations", region: "EMEA", state: "expired", startedDaysAgo: 140, days: 120,
    il: 3, imp: "INTEGRITY:3 REPUTATIONAL:2", rl: 2, ri: 3, pl: 2, pi: 2, tl: 1, ti: 1, ctl: "C7:PP",
    scope: "ASSET=SIGN-FTP-01", policy: "Cryptography Standard CRS-01",
    req: "File transfer uses encrypted protocols.",
    actual: "Venue signage players download content over plain FTP.",
    why: "The signage players do not support SFTP until a firmware update.",
    purpose: "Digital signage at EMEA venues displays event schedules.",
    denied: "Signage would be updated manually at each venue.",
    threat: "Content is altered in transit and offensive material is displayed.",
    mitigation: "The FTP server is reachable only from the signage network.",
    exit: "Update signage firmware and switch to SFTP.",
  },
  {
    title: "Temporary contractor accounts without expiry dates", cat: "IDENTITY_ACCESS",
    by: "priya", owner: "aisha", riskOwner: "aisha", bu: "Workforce and Logistics", region: "APAC", state: "expired", startedDaysAgo: 100, days: 90,
    il: 3, imp: "CONFIDENTIALITY:3", rl: 2, ri: 3, pl: 1, pi: 3, tl: 1, ti: 2, ctl: "C10:PP C1:EP",
    scope: "USER_POPULATION=APAC event contractors (120)", policy: "Identity and Access Standard IAS-03",
    req: "Contractor accounts expire on the contract end date.",
    actual: "APAC contractor accounts were created without expiry dates.",
    why: "The HR feed for APAC contractors was not yet connected to the identity system.",
    purpose: "Contractors work across APAC events during the season.",
    denied: "Contractors would be onboarded manually event by event.",
    threat: "Former contractors keep access after their engagement ends.",
    mitigation: "Quarterly access reviews remove stale accounts and MFA is enforced.",
    exit: "Connect the APAC contractor HR feed and set expiry on every account.",
  },
  {
    title: "Disable logging on the ticketing API to reduce cost", cat: "SECURITY_STANDARD",
    by: "carla", owner: "carla", riskOwner: "carla", bu: "Sales and Customer Experience", region: "United States", state: "rejected", days: 180,
    il: 3, imp: "CONFIDENTIALITY:3 REGULATORY:3", rl: 3, ri: 3, pl: 3, pi: 3, tl: 1, ti: 2, ctl: "C12:NN",
    scope: "APPLICATION=Ticketing API", policy: "Logging and Monitoring Standard LMS-01",
    req: "Security-relevant events on customer-facing APIs are logged and retained for 12 months.",
    actual: "The team proposes to disable request logging on the ticketing API.",
    why: "Logging volume during ticket launches drives significant cost.",
    purpose: "Reduce platform cost during high-volume ticket launches.",
    denied: "Logging cost would continue at the current level.",
    threat: "Fraud or account takeover on the ticketing API goes undetected.",
    mitigation: "None proposed beyond application error logs.",
    exit: "Introduce sampling once the logging platform supports it.",
  },
  {
    title: "Skip penetration test for the minor booking app release", cat: "APPLICATION_SECURITY",
    by: "priya", owner: "carla", riskOwner: "carla", bu: "Sales and Customer Experience", region: "United States", state: "withdrawn", days: 30,
    il: 2, imp: "CONFIDENTIALITY:2", rl: 2, ri: 2, pl: 1, pi: 2, tl: 1, ti: 1, ctl: "C18:PP",
    scope: "APPLICATION=Booking mobile app", policy: "Secure Development Standard SDS-02",
    req: "Customer-facing releases are penetration tested before launch.",
    actual: "A minor release was planned without a penetration test.",
    why: "The release only changes text and images.",
    purpose: "Ship seasonal content on time.",
    denied: "The release would wait two weeks for a test slot.",
    threat: "An unnoticed code change in the release introduces a vulnerability.",
    mitigation: "Pipeline security checks run on every build.",
    exit: "Not applicable once the release is reclassified as content-only.",
  },
];

function must<T>(value: T | undefined | null, what: string): T {
  if (value === undefined || value === null) throw new Error(`Demo exception data is inconsistent: ${what}`);
  return value;
}

const DAY = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

export async function seedDemoExceptions(
  db: Db,
  organizationId: string,
  as: (key: string) => RequestContext,
  refs: { controls: Map<string, string>; units: Map<string, string>; regions: Map<string, string> },
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  const categories = await db.exceptionCategory.findMany({ where: { organizationId } });
  const categoryId = (code: string) => must(categories.find((c) => c.code === code), `unknown exception category "${code}"`).id;
  const byUser = new Map<string, string>();
  const keyOf = (userId: string) => must(byUser.get(userId), `no persona for user ${userId}`);
  for (const key of ["dana", "marcus", "priya", "helen", "carla", "jonas", "aisha", "robert", "elena", "nicole"]) byUser.set(as(key).userId, key);

  for (const x of DEMO_EXCEPTIONS) {
    counts[x.state] = (counts[x.state] ?? 0) + 1;
    const now = new Date(Date.now() - (x.startedDaysAgo ?? 0) * DAY);
    const requester = as(x.by);
    const risk = x.risk ? must(await db.risk.findFirst({ where: { organizationId, title: x.risk }, select: { riskNumber: true } }), `unknown risk "${x.risk}"`) : null;
    const rowVersionOf = async () => must(await db.exception.findUnique({ where: { id: created.id }, select: { rowVersion: true } }), "exception").rowVersion;
    const created = await createExceptionDraft(
      requester,
      { title: x.title, categoryId: categoryId(x.cat), requestSource: risk ? "RISK_ASSESSMENT" : x.emergency ? "INCIDENT" : "BUSINESS_REQUEST", riskNumber: risk?.riskNumber, emergency: x.emergency ?? false },
      now,
    );

    const effective = new Date(now.getTime() + (x.startsInDays ?? 0) * DAY);
    const expiry = new Date(effective.getTime() + x.days * DAY);
    const remediation = new Date(expiry.getTime() - Math.min(14, Math.floor(x.days / 3)) * DAY);
    const impacts = x.imp.split(" ").map((pair) => {
      const [dimension, level] = pair.split(":");
      return { dimension, level: Number(level) };
    });
    const controls = x.ctl.split(" ").map((spec) => {
      const planned = spec.endsWith("+");
      const [key, codes = "NN"] = spec.replace("+", "").split(":") as [string, string?];
      const design = EFF[codes[0] as keyof typeof EFF];
      const operating = EFF[codes[1] as keyof typeof EFF];
      const asserted = [design, operating].some((s) => s === "EFFECTIVE" || s === "PARTIALLY_EFFECTIVE");
      return {
        controlId: must(refs.controls.get(key), `unknown control "${key}"`),
        status: planned ? "PLANNED" : "IN_PLACE",
        designEffectiveness: planned ? "NOT_TESTED" : design,
        operatingEffectiveness: planned ? "NOT_TESTED" : operating,
        evidenceReference: asserted && !planned ? `Control test record for ${key} (demo evidence)` : undefined,
        mitigationRationale: planned ? "Planned compensating control; does not reduce current residual risk." : undefined,
      };
    });
    const content = {
      rowVersion: await rowVersionOf(),
      wizardStep: 7,
      description: `${x.actual} ${x.why}`,
      businessPurpose: x.purpose,
      alternativesConsidered: "Immediate remediation was considered and rejected: it cannot be completed safely before the requested expiration date.",
      impactIfDenied: x.denied,
      classification: x.classification ?? "CONFIDENTIAL",
      policyReference: x.policy,
      requirement: x.req,
      expectedState: `Compliant: ${x.req}`,
      actualState: x.actual,
      deviationReason: x.why,
      obligations: x.obligations,
      exceptionOwnerId: as(x.owner).userId,
      riskOwnerId: as(x.riskOwner).userId,
      businessUnitId: must(refs.units.get(x.bu), `unknown business unit "${x.bu}"`),
      regionId: must(refs.regions.get(x.region), `unknown region "${x.region}"`),
      privacyImpact: x.privacy ?? false,
      soxRelevant: x.sox ?? false,
      internetExposed: x.internet ?? false,
      crownJewel: x.crown ?? false,
      dataClassifications: x.dataClass ?? [],
      scopeItems: x.scope.split("; ").map((item) => {
        const [kind, identifier] = item.split("=") as [string, string];
        return { kind, identifier, excluded: false };
      }),
      threatScenario: x.threat,
      inherentLikelihood: x.il,
      impactRatings: impacts,
      inherentRationale: `Without compensating controls: ${x.threat.charAt(0).toLowerCase()}${x.threat.slice(1)}`,
      residualLikelihood: x.rl,
      residualImpact: x.ri,
      residualRationale: x.mitigation,
      overrideRationale:
        x.rl * x.ri < x.il * Math.max(...impacts.map((i) => i.level)) && !controls.some((c) => c.status === "IN_PLACE" && POSITIVE.includes(c.designEffectiveness) && POSITIVE.includes(c.operatingEffectiveness))
          ? "Residual is rated lower because the exposure is limited to a small, isolated population; no control test is available yet."
          : undefined,
      projectedLikelihood: x.pl,
      projectedImpact: x.pi,
      projectedRationale: "Expected position once the planned compensating controls are in place.",
      targetLikelihood: x.tl,
      targetImpact: x.ti,
      targetRationale: `After the exit strategy is complete: ${x.exit}`,
      confidence: "MEDIUM",
      controls,
      monitoringApproach: "The exception owner and security operations review the compensating controls monthly; alerts are triaged by the SOC.",
      exitStrategy: x.exit,
      remediationTargetDate: iso(remediation),
      requestedEffectiveDate: iso(effective),
      requestedExpirationDate: iso(expiry),
      documents: x.docs
        ? x.docs.split("; ").map((d) => {
            const [kind, title, reference] = d.split("|") as [string, string, string];
            return { kind, title, reference, classification: "CONFIDENTIAL" };
          })
        : [],
    };
    if (x.state === "draft") {
      await saveExceptionDraft(requester, created.id, { rowVersion: content.rowVersion, wizardStep: 3, description: content.description, businessPurpose: x.purpose, policyReference: x.policy, requirement: x.req }, now);
      continue;
    }
    const saved = await saveExceptionDraft(requester, created.id, content, now);
    if (x.state === "complete_draft") continue;

    await submitException(requester, created.id, { rowVersion: saved.rowVersion }, now);
    if (x.state === "submitted") continue;
    if (x.state === "withdrawn") {
      await withdrawException(requester, created.id, { rowVersion: await rowVersionOf(), rationale: "Withdrawn: the release was reclassified as content-only and no longer needs an exception." });
      continue;
    }
    if (x.state === "information_required") {
      await requestExceptionInformation(as(x.by === "marcus" ? "dana" : "marcus"), created.id, {
        rowVersion: await rowVersionOf(),
        question: "Confirm the date of the first maintenance window after peak season and who will run the recovery test.",
      }, now);
      continue;
    }

    const reject = x.state === "rejected";
    await decideSteps(created.id, x.title, x.state === "concurred" ? 1 : x.state === "awaiting_tier" ? 2 : Infinity, reject, now);
    if (x.state !== "active") continue;

    const today = new Date();
    counts.evidence = (counts.evidence ?? 0) + (await seedDemoEvidence(requester, created.id, x.title, counts.active ?? 0));
    for (const step of x.then ?? []) {
      counts[step] = (counts[step] ?? 0) + 1;
      const rowVersion = await rowVersionOf();
      if (step === "review") {
        await recordExceptionReview(as("marcus"), created.id, {
          rowVersion,
          outcome: "CONTINUE",
          notes: "Compensating controls checked against the monitoring evidence; remediation is on track.",
        }, today);
      } else if (step === "renew" || step === "renewal_pending") {
        await startExceptionRenewal(requester, created.id, {
          rowVersion,
          justification: "The replacement has slipped beyond the current expiration date because of supplier lead times.",
          progressSummary: "Replacement hardware is ordered and half of the affected sites are scheduled; compensating controls are unchanged.",
        }, today);
        const current = must(await db.exception.findUnique({ where: { id: created.id }, select: { currentExpirationDate: true } }), "exception");
        const proposed = new Date(must(current.currentExpirationDate, "expiry").getTime() + 90 * DAY);
        const renewal = await saveExceptionDraft(requester, created.id, { rowVersion: await rowVersionOf(), requestedExpirationDate: iso(proposed) }, today);
        await submitException(requester, created.id, { rowVersion: renewal.rowVersion }, today);
        await decideSteps(created.id, x.title, step === "renew" ? Infinity : 1, false, today);
      } else if (step === "suspend") {
        await suspendException(as("marcus"), created.id, { rowVersion, reason: "Monitoring of the compensating control stopped reporting; suspended until it is restored." }, today);
      } else if (step === "closure_requested" || step === "closed") {
        await requestExceptionClosure(as(x.owner), created.id, {
          rowVersion,
          summary: "The deviation has been remediated: the affected systems now meet the standard.",
          evidence: "Change record CHG-DEMO-1042 (demo evidence)",
        }, today);
        if (step === "closed") {
          await validateExceptionClosure(as("marcus"), created.id, {
            rowVersion: await rowVersionOf(),
            decision: "CLOSE",
            note: "Verified the change record and a configuration scan of the affected systems.",
          }, today);
        }
      } else {
        await revokeException(as("dana"), created.id, { rowVersion, reason: "The compensating control was found ineffective in testing; the deviation must be remediated now." }, today);
      }
    }
  }
  return counts;

  /** Adds labelled, fictional demo evidence to an authorized exception: a note and a link, and a small text file on every third. */
  async function seedDemoEvidence(requester: RequestContext, exceptionId: string, title: string, ordinal: number): Promise<number> {
    await createEvidence(requester, { type: "EXCEPTION", id: exceptionId }, {
      role: "MANAGEMENT_DECISION",
      title: "Demo note: decision summary",
      description: "Demo data, not a real record.",
      labels: "demo",
      contentKind: "NOTE",
      body: `# Decision summary (demo)\n\nThis is **fictional demo evidence** for "${title}".\n\n- The deviation was reviewed with the owner.\n- Compensating controls are listed on the Controls tab.`,
    });
    await createEvidence(requester, { type: "EXCEPTION", id: exceptionId }, {
      role: "OPERATIONAL_CONSTRAINTS",
      title: "Demo link: change ticket",
      description: "Demo data, not a real record. The address does not exist.",
      labels: "demo",
      contentKind: "LINK",
      url: "https://tickets.example.invalid/CHG-DEMO",
    });
    if (ordinal % 3 !== 0) return 2;
    await createEvidence(
      requester,
      { type: "EXCEPTION", id: exceptionId },
      { role: "CONTROL_VALIDATION", title: "Demo file: validation log", description: "Demo data, not a real record.", labels: "demo", contentKind: "FILE" },
      { fileName: "validation-log-demo.txt", bytes: Buffer.from("Demo validation log. Fictional content for the demonstration data set.\n", "utf8") },
    );
    return 3;
  }

  /** Decides pending steps with eligible demo approvers until `stopAfter` decisions; a retrospective review is left for a person. */
  async function decideSteps(exceptionId: string, title: string, stopAfter: number, reject: boolean, now: Date) {
    let decided = 0;
    for (;;) {
      const ex = must(await db.exception.findUnique({ where: { id: exceptionId }, select: { rowVersion: true, currentVersionId: true, requesterId: true, submittedById: true, assessment: { select: { assessorId: true } } } }), "exception");
      const pendingSteps = await db.exceptionApprovalStep.findMany({ where: { exceptionVersionId: must(ex.currentVersionId, "version"), status: "PENDING" }, orderBy: [{ sequence: "asc" }, { kind: "asc" }] });
      const step = pendingSteps[0];
      if (!step || decided >= stopAfter || step.kind === "RETROSPECTIVE_REVIEW") break;
      const parties = new Set([ex.requesterId, ex.submittedById, ex.assessment?.assessorId]);
      const candidates = step.namedApproverId
        ? [keyOf(step.namedApproverId)]
        : step.kind === "SECURITY_CONCURRENCE"
          ? ["marcus", "dana"]
          : step.eligibleRoles.includes("RISK_APPROVER")
            ? ["helen", "dana"]
            : ["dana"];
      const approver = must(candidates.find((k) => !parties.has(as(k).userId)), `no eligible demo approver for ${title}`);
      await decideExceptionStep(as(approver), exceptionId, {
        stepId: step.id,
        versionId: step.exceptionVersionId,
        rowVersion: ex.rowVersion,
        decision: reject ? "REJECT" : "APPROVE",
        rationale: reject
          ? "Rejected: disabling security logging on a customer-facing API is not an acceptable trade for cost. Pursue sampling or tiered retention instead."
          : step.kind === "RISK_ACCEPTANCE" || step.kind === "EMERGENCY_APPROVAL"
            ? "I accept the residual risk for the authorized period on the strength of the compensating controls and the exit plan."
            : "The compensating controls are proportionate and the exit plan is credible.",
      }, now);
      decided++;
      if (reject) break;
    }
  }
}
