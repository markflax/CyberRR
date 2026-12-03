import type { AssessmentType, FindingSeverity } from "@/generated/prisma/enums";
import type { ChoiceOption, Clause, Condition, QuestionTypeValue, ScoringConfig } from "@/lib/template-logic";
import type { DraftVersion } from "./rules";

/**
 * The starter templates shipped with the platform (G14, ADR-035). Each is original writing for this
 * product, not a copy or paraphrase of any licensed questionnaire, and is labelled "starter
 * template, review before use" until the organization publishes its own version. Adding one copies
 * it into a new template as a version 1 draft; nothing here changes an organization's templates.
 *
 * Third-party and threat scenario assessments have no starter: vendor questionnaires arrive with
 * Blade 2 (G23) and scenarios with the quantitative engine (G35).
 */

export interface StarterFinding {
  key: string;
  condition: Condition;
  severity: FindingSeverity;
  title: string;
  recommendation: string;
}

export interface StarterQuestion {
  key: string;
  type: QuestionTypeValue;
  prompt: string;
  helpText?: string;
  mandatory: boolean;
  weight: number;
  options?: ChoiceOption[];
  minValue?: number;
  maxValue?: number;
  evidenceDescription?: string;
  followUpOf?: string;
  showWhen?: Condition;
  requireWhen?: Condition;
  scoring?: ScoringConfig;
  findings?: StarterFinding[];
}

export interface StarterSection {
  key: string;
  title: string;
  description?: string;
  questions: StarterQuestion[];
}

export interface StarterTemplate {
  key: (typeof STARTER_KEYS)[number];
  name: string;
  assessmentType: AssessmentType;
  description: string;
  introduction: string;
  sections: StarterSection[];
}

export const STARTER_KEYS = [
  "enterprise-cybersecurity",
  "business-application",
  "cloud-security",
  "infrastructure",
  "data-privacy",
  "ai-ml",
  "business-continuity",
  "ransomware-readiness",
  "identity-access",
  "data-protection",
  "mergers-acquisitions",
  "regulatory-compliance",
  "security-architecture",
  "new-technology",
  "vulnerability",
  "crown-jewel",
  "project-security",
  "control-effectiveness",
] as const;
export type StarterKey = (typeof STARTER_KEYS)[number];

// ───────────────────────────── Authoring helpers ─────────────────────────────

type Extra = Partial<Omit<StarterQuestion, "key" | "type" | "prompt">>;
const opts = (list: readonly (readonly [string, string, number?])[]): ChoiceOption[] => list.map(([value, label]) => ({ value, label }));
const scores = (list: readonly (readonly [string, string, number?])[]): ScoringConfig | undefined => {
  const scored = list.filter((o) => o[2] !== undefined);
  return scored.length ? { kind: "choice", scores: Object.fromEntries(scored.map(([v, , s]) => [v, s!])) } : undefined;
};

const yn = (key: string, prompt: string, extra: Extra = {}): StarterQuestion => ({ key, type: "YES_NO", prompt, mandatory: true, weight: 1, scoring: { kind: "yesNo", yes: 100, no: 0 }, ...extra });
const choice = (key: string, prompt: string, list: readonly (readonly [string, string, number?])[], extra: Extra = {}): StarterQuestion => ({
  key,
  type: "SINGLE_CHOICE",
  prompt,
  mandatory: true,
  weight: 1,
  options: opts(list),
  scoring: scores(list),
  ...extra,
});
const multi = (key: string, prompt: string, list: readonly (readonly [string, string, number?])[], extra: Extra = {}): StarterQuestion => ({
  key,
  type: "MULTIPLE_CHOICE",
  prompt,
  mandatory: false,
  weight: 1,
  options: opts(list),
  scoring: scores(list),
  ...extra,
});
const text = (key: string, prompt: string, extra: Extra = {}): StarterQuestion => ({ key, type: "FREE_TEXT", prompt, mandatory: false, weight: 0, ...extra });
const pct = (key: string, prompt: string, bands: readonly (readonly [number, number, number])[], extra: Extra = {}): StarterQuestion => ({
  key,
  type: "PERCENTAGE",
  prompt,
  mandatory: true,
  weight: 1,
  minValue: 0,
  maxValue: 100,
  scoring: { kind: "bands", bands: bands.map(([min, max, score]) => ({ min, max, score })) },
  ...extra,
});
const num = (key: string, prompt: string, extra: Extra = {}): StarterQuestion => ({ key, type: "NUMERIC", prompt, mandatory: true, weight: 1, minValue: 0, ...extra });
const date = (key: string, prompt: string, extra: Extra = {}): StarterQuestion => ({ key, type: "DATE", prompt, mandatory: false, weight: 0, ...extra });
const evidence = (key: string, prompt: string, evidenceDescription: string, extra: Extra = {}): StarterQuestion => ({ key, type: "EVIDENCE_REQUIREMENT", prompt, mandatory: false, weight: 0, evidenceDescription, ...extra });
const file = (key: string, prompt: string, extra: Extra = {}): StarterQuestion => ({ key, type: "FILE_ATTACHMENT", prompt, mandatory: false, weight: 0, ...extra });

const isNo = (question: string): Clause => ({ question, op: "is", value: false });
const isYes = (question: string): Clause => ({ question, op: "is", value: true });
const is = (question: string, value: string): Clause => ({ question, op: "is", value });
const gt = (question: string, value: number): Clause => ({ question, op: "gt", value });

/** A follow-up asked when its question is answered "No" (or meets the given condition). */
const followUp = (key: string, parent: string, prompt: string, when: Condition = isNo(parent)): StarterQuestion =>
  text(key, prompt, { followUpOf: parent, showWhen: when, mandatory: true });

const finding = (key: string, condition: Condition, severity: FindingSeverity, title: string, recommendation: string): StarterFinding => ({ key, condition, severity, title, recommendation });

const MATURITY = [
  ["none", "Not in place", 0],
  ["partial", "Partly in place", 50],
  ["full", "In place and working", 100],
] as const;
const FREQUENCY = [
  ["never", "Never or not known", 0],
  ["adhoc", "Occasionally, when prompted", 30],
  ["annual", "At least yearly", 70],
  ["quarterly", "At least quarterly", 100],
] as const;
const COVERAGE = [
  [0, 49, 0],
  [50, 79, 50],
  [80, 94, 80],
  [95, 100, 100],
] as const;

// ───────────────────────────── Starters ─────────────────────────────

export const STARTER_TEMPLATES: readonly StarterTemplate[] = [
  {
    key: "enterprise-cybersecurity",
    name: "Enterprise cybersecurity risk assessment",
    assessmentType: "ENTERPRISE_CYBERSECURITY",
    description: "A broad look at how the organization governs, protects, detects and responds across its estate.",
    introduction: "Answer for the organization as a whole. Where an answer differs by business unit, give the weakest position and explain it.",
    sections: [
      {
        key: "S1",
        title: "Governance",
        questions: [
          yn("Q1", "Is there a named executive accountable for cyber risk who reports to the board at least yearly?", { weight: 2 }),
          followUp("Q2", "Q1", "Who currently answers for cyber risk at board level, and how often is it discussed?"),
          choice("Q3", "How mature is the organization's security policy set?", MATURITY),
          evidence("Q4", "Provide the most recent board or committee paper on cyber risk.", "Minutes or a paper presented in the last twelve months."),
        ],
      },
      {
        key: "S2",
        title: "Protection and detection",
        questions: [
          pct("Q5", "What share of endpoints report to central security monitoring?", COVERAGE, { weight: 2 }),
          yn("Q6", "Are security events reviewed every day, including weekends?"),
          followUp("Q7", "Q6", "When are events reviewed, and what happens to alerts raised outside those times?"),
          choice("Q8", "How often is the incident response plan exercised?", FREQUENCY, {
            findings: [finding("F1", { any: [is("Q8", "never"), is("Q8", "adhoc")] }, "HIGH", "Incident response plan not exercised regularly", "Run a tabletop exercise at least yearly and track the actions it raises.")],
          }),
          date("Q9", "When was the plan last exercised?", { showWhen: { not: is("Q8", "never") } }),
        ],
      },
    ],
  },
  {
    key: "business-application",
    name: "Business application risk assessment",
    assessmentType: "BUSINESS_APPLICATION",
    description: "For one application: what it holds, who uses it, how access and changes are controlled, and how it is supported.",
    introduction: "Answer for a single application. The business owner and the technical owner should complete it together.",
    sections: [
      {
        key: "S1",
        title: "The application and its data",
        questions: [
          text("Q1", "Describe what the application does and who relies on it.", { mandatory: true }),
          choice("Q2", "What is the most sensitive data it stores or processes?", [
            ["public", "Public information only"],
            ["internal", "Internal information"],
            ["confidential", "Confidential or personal data"],
            ["restricted", "Restricted, regulated or payment data"],
          ]),
          yn("Q3", "Is the application hosted by a supplier?", { scoring: undefined, weight: 0 }),
          text("Q4", "Name the supplier and the contract that covers security.", { followUpOf: "Q3", showWhen: isYes("Q3"), mandatory: true }),
        ],
      },
      {
        key: "S2",
        title: "Access and change",
        questions: [
          yn("Q5", "Do users sign in through the organization's single sign-on?", { weight: 2 }),
          yn("Q6", "Is multi-factor authentication required for administrators?", {
            weight: 2,
            findings: [finding("F1", isNo("Q6"), "HIGH", "Administrators can sign in without a second factor", "Require multi-factor authentication for every administrative account.")],
          }),
          choice("Q7", "How often are user access rights reviewed?", FREQUENCY, {
            requireWhen: { any: [is("Q2", "confidential"), is("Q2", "restricted")] },
            mandatory: false,
          }),
          yn("Q8", "Are changes tested and approved before they reach production?"),
          followUp("Q9", "Q8", "Describe how changes reach production today."),
        ],
      },
    ],
  },
  {
    key: "cloud-security",
    name: "Cloud security risk assessment",
    assessmentType: "CLOUD_SECURITY",
    description: "How cloud accounts, workloads and data are configured, monitored and recovered.",
    introduction: "Answer for the cloud accounts or subscriptions in scope. List them in the first answer.",
    sections: [
      {
        key: "S1",
        title: "Accounts and configuration",
        questions: [
          text("Q1", "Which cloud accounts, subscriptions or projects are in scope?", { mandatory: true }),
          yn("Q2", "Is the root or owner account protected by a hardware key or equivalent and kept out of daily use?", { weight: 2 }),
          pct("Q3", "What share of resources are created through reviewed infrastructure code?", COVERAGE),
          yn("Q4", "Is configuration checked continuously against a written baseline?"),
          followUp("Q5", "Q4", "How are misconfigurations found today?"),
        ],
      },
      {
        key: "S2",
        title: "Data and recovery",
        questions: [
          yn("Q6", "Is any storage bucket or database reachable from the internet without authentication?", {
            scoring: { kind: "yesNo", yes: 0, no: 100 },
            weight: 3,
            findings: [finding("F1", isYes("Q6"), "CRITICAL", "Cloud data reachable without authentication", "Remove public access, review what was exposed and add a preventive policy.")],
          }),
          text("Q7", "List the resources and why they are public.", { followUpOf: "Q6", showWhen: isYes("Q6"), mandatory: true }),
          yn("Q8", "Are backups kept in a separate account that production administrators cannot delete?"),
          date("Q9", "When was a restore from those backups last tested?", { showWhen: isYes("Q8") }),
        ],
      },
    ],
  },
  {
    key: "infrastructure",
    name: "Infrastructure risk assessment",
    assessmentType: "INFRASTRUCTURE",
    description: "Servers, networks and the platforms they run on: inventory, hardening, patching and segmentation.",
    introduction: "Answer for the infrastructure in scope, on premises or hosted. Name the sites or environments in the first answer.",
    sections: [
      {
        key: "S1",
        title: "Inventory and hardening",
        questions: [
          text("Q1", "Which sites, data centres or environments are in scope?", { mandatory: true }),
          pct("Q2", "What share of servers are in the asset inventory with a named owner?", COVERAGE, { weight: 2 }),
          choice("Q3", "How are servers hardened when they are built?", [
            ["none", "No standard build", 0],
            ["manual", "A written standard applied by hand", 50],
            ["automated", "An automated, versioned build", 100],
          ]),
          num("Q4", "How many servers run an operating system its vendor no longer supports?", {
            scoring: { kind: "bands", bands: [{ min: 0, max: 0, score: 100 }, { min: 1, max: 5, score: 50 }, { min: 6, max: 1e9, score: 0 }] },
            findings: [finding("F1", gt("Q4", 0), "HIGH", "Unsupported operating systems in use", "Plan the upgrade or isolation of each unsupported server and record an exception until then.")],
          }),
          followUp("Q5", "Q4", "List them and the plan for each.", gt("Q4", 0)),
        ],
      },
      {
        key: "S2",
        title: "Network",
        questions: [
          yn("Q6", "Are user networks separated from server and management networks?", { weight: 2 }),
          yn("Q7", "Is remote administration possible only through a controlled access point?"),
          followUp("Q8", "Q7", "How do administrators reach servers remotely today?"),
          file("Q9", "Attach the current network diagram, if one exists."),
        ],
      },
    ],
  },
  {
    key: "data-privacy",
    name: "Data privacy risk assessment",
    assessmentType: "DATA_PRIVACY",
    description: "How personal data is collected, used, shared and kept, and how people's rights are met.",
    introduction: "Answer for one processing activity or system that handles personal data. Involve the privacy lead.",
    sections: [
      {
        key: "S1",
        title: "Collection and purpose",
        questions: [
          text("Q1", "Describe the processing activity and its purpose.", { mandatory: true }),
          multi("Q2", "Which kinds of personal data are processed?", [
            ["contact", "Contact details"],
            ["financial", "Financial details"],
            ["health", "Health information"],
            ["biometric", "Biometric data"],
            ["children", "Data about children"],
            ["location", "Location data"],
          ], { mandatory: true }),
          yn("Q3", "Is the lawful basis for each purpose recorded?", { weight: 2 }),
          yn("Q4", "Has a privacy impact assessment been completed?", {
            requireWhen: { any: [{ question: "Q2", op: "includes", value: "health" }, { question: "Q2", op: "includes", value: "biometric" }, { question: "Q2", op: "includes", value: "children" }] },
            mandatory: false,
            findings: [
              finding(
                "F1",
                { all: [isNo("Q4"), { any: [{ question: "Q2", op: "includes", value: "health" }, { question: "Q2", op: "includes", value: "biometric" }, { question: "Q2", op: "includes", value: "children" }] }] },
                "HIGH",
                "Sensitive personal data processed without an impact assessment",
                "Complete a privacy impact assessment before the processing continues or expands.",
              ),
            ],
          }),
        ],
      },
      {
        key: "S2",
        title: "Sharing, retention and rights",
        questions: [
          yn("Q5", "Is personal data shared with other organizations?", { scoring: undefined, weight: 0 }),
          text("Q6", "Who receives it, and under what agreement?", { followUpOf: "Q5", showWhen: isYes("Q5"), mandatory: true }),
          yn("Q7", "Is there a retention period, and is data deleted when it ends?"),
          choice("Q8", "How quickly can a request to access or erase data be met?", [
            ["unknown", "Not known", 0],
            ["slow", "More than a month", 30],
            ["month", "Within a month", 100],
          ]),
        ],
      },
    ],
  },
  {
    key: "ai-ml",
    name: "AI and machine learning risk assessment",
    assessmentType: "AI_ML",
    description: "For one AI or machine learning use: its purpose, data, oversight, testing and the ways it could cause harm.",
    introduction: "Answer for one model or AI-enabled feature, whether built in house or bought. Include the people accountable for its outcomes.",
    sections: [
      {
        key: "S1",
        title: "Purpose and data",
        questions: [
          text("Q1", "What decision or task does the system support, and who is affected by its output?", { mandatory: true }),
          choice("Q2", "How is the model sourced?", [
            ["internal", "Built and trained in house"],
            ["finetuned", "A supplier model adapted with our data"],
            ["service", "A supplier service used as provided"],
          ]),
          yn("Q3", "Is personal or confidential data used to train, tune or prompt it?", { scoring: undefined, weight: 0 }),
          text("Q4", "Which data, and what stops it being exposed in outputs?", { followUpOf: "Q3", showWhen: isYes("Q3"), mandatory: true }),
        ],
      },
      {
        key: "S2",
        title: "Oversight and testing",
        questions: [
          choice("Q5", "How much does a person review the system's output before it takes effect?", [
            ["none", "Output takes effect without review", 0],
            ["sample", "A sample is reviewed", 50],
            ["all", "Every output is reviewed", 100],
          ], {
            weight: 2,
            findings: [finding("F1", is("Q5", "none"), "MODERATE", "AI output takes effect without human review", "Add review for decisions that affect people, or record why it is not needed.")],
          }),
          yn("Q6", "Has the system been tested for harmful, biased or manipulated output before release?", { weight: 2 }),
          followUp("Q7", "Q6", "What testing is planned, and when?"),
          yn("Q8", "Can the system be switched off quickly without stopping the business process?"),
        ],
      },
    ],
  },
  {
    key: "business-continuity",
    name: "Business continuity and disaster recovery assessment",
    assessmentType: "BUSINESS_CONTINUITY",
    description: "Whether a service can be recovered within the time the business needs, and how that is known.",
    introduction: "Answer for one business service and the systems it depends on.",
    sections: [
      {
        key: "S1",
        title: "Recovery objectives",
        questions: [
          text("Q1", "Which business service is assessed, and which systems does it depend on?", { mandatory: true }),
          num("Q2", "How many hours can the service be unavailable before harm becomes serious?", { helpText: "The recovery time objective agreed with the business owner.", weight: 0 }),
          num("Q3", "How many hours does recovery take in practice, from the last test?", { weight: 0 }),
          yn("Q4", "Did the last test recover the service within its objective?", {
            weight: 3,
            findings: [finding("F1", isNo("Q4"), "HIGH", "Service cannot be recovered within its objective", "Agree a recovery plan that meets the objective, or agree a revised objective with the business owner.")],
          }),
          followUp("Q5", "Q4", "What prevented it, and what is the plan?"),
        ],
      },
      {
        key: "S2",
        title: "Plans and tests",
        questions: [
          yn("Q6", "Is there a written recovery plan that names who does what?"),
          choice("Q7", "How often is recovery tested?", FREQUENCY, { weight: 2 }),
          date("Q8", "When was recovery last tested?", { showWhen: { not: is("Q7", "never") }, mandatory: true }),
          evidence("Q9", "Provide the report of the last recovery test.", "The test report, with the times achieved and any actions raised.", { showWhen: { not: is("Q7", "never") } }),
        ],
      },
    ],
  },
  {
    key: "ransomware-readiness",
    name: "Ransomware readiness assessment",
    assessmentType: "RANSOMWARE_READINESS",
    description: "How well the organization could prevent, contain and recover from an attack that encrypts or steals its data.",
    introduction: "Answer for the whole organization. Assume an attacker has gained an ordinary user's account.",
    sections: [
      {
        key: "S1",
        title: "Prevention and containment",
        questions: [
          pct("Q1", "What share of internet-facing services require multi-factor authentication?", COVERAGE, { weight: 2 }),
          yn("Q2", "Are administrative accounts separate from the accounts used for email and browsing?", { weight: 2 }),
          yn("Q3", "Can an endpoint be isolated from the network remotely within an hour?"),
          followUp("Q4", "Q3", "How would an infected endpoint be contained today?"),
        ],
      },
      {
        key: "S2",
        title: "Recovery",
        questions: [
          yn("Q5", "Is at least one copy of critical backups offline or immutable?", {
            weight: 3,
            findings: [finding("F1", isNo("Q5"), "CRITICAL", "No offline or immutable backup copy", "Keep at least one copy of critical backups that an attacker with administrator rights cannot change or delete.")],
          }),
          yn("Q6", "Has a full restore of a critical system from those backups been tested in the last year?", { weight: 2 }),
          yn("Q7", "Has the organization decided in advance who decides on a ransom demand and how?"),
          text("Q8", "Note anything else that would slow recovery, such as missing build documentation."),
        ],
      },
    ],
  },
  {
    key: "identity-access",
    name: "Identity and access management assessment",
    assessmentType: "IDENTITY_ACCESS",
    description: "How identities are created, granted access, reviewed and removed, and how privileged access is controlled.",
    introduction: "Answer for the identity systems in scope, including directories, single sign-on and privileged access tools.",
    sections: [
      {
        key: "S1",
        title: "Joiners, movers and leavers",
        questions: [
          yn("Q1", "Is access created from an approved request linked to the person's role?"),
          choice("Q2", "How quickly is access removed when someone leaves?", [
            ["unknown", "Not known", 0],
            ["week", "Within a week", 30],
            ["day", "Within a working day", 70],
            ["same", "On the day they leave", 100],
          ], { weight: 2 }),
          choice("Q3", "How often do managers review their team's access?", FREQUENCY),
          followUp("Q4", "Q3", "How are inappropriate access rights found today?", { any: [is("Q3", "never"), is("Q3", "adhoc")] }),
        ],
      },
      {
        key: "S2",
        title: "Privileged access",
        questions: [
          num("Q5", "How many people hold standing domain or tenant administrator rights?", {
            weight: 2,
            scoring: { kind: "bands", bands: [{ min: 0, max: 5, score: 100 }, { min: 6, max: 15, score: 50 }, { min: 16, max: 1e9, score: 0 }] },
          }),
          yn("Q6", "Is privileged access granted only for the time needed and recorded?"),
          yn("Q7", "Do service accounts have named owners and passwords or keys that are rotated?", {
            findings: [finding("F1", isNo("Q7"), "MODERATE", "Service accounts without owners or rotation", "Assign an owner to each service account and rotate its credentials on a schedule.")],
          }),
          evidence("Q8", "Provide the most recent privileged access review.", "The list reviewed, the reviewer and the changes made."),
        ],
      },
    ],
  },
  {
    key: "data-protection",
    name: "Data protection assessment",
    assessmentType: "DATA_PROTECTION",
    description: "How information is classified, encrypted, kept from leaving and disposed of.",
    introduction: "Answer for the information assets in scope. Name the main stores of sensitive information in the first answer.",
    sections: [
      {
        key: "S1",
        title: "Classification",
        questions: [
          text("Q1", "Where is the most sensitive information held?", { mandatory: true }),
          choice("Q2", "How is information labelled by sensitivity?", MATURITY),
          yn("Q3", "Do staff know how to handle each classification level?"),
        ],
      },
      {
        key: "S2",
        title: "Encryption and leakage",
        questions: [
          yn("Q4", "Is sensitive information encrypted at rest?", { weight: 2 }),
          yn("Q5", "Is it encrypted whenever it crosses a network?", { weight: 2 }),
          followUp("Q6", "Q5", "Which flows are not encrypted, and why?"),
          yn("Q7", "Are uploads to personal storage and email of sensitive information detected or blocked?", {
            findings: [finding("F1", isNo("Q7"), "MODERATE", "Data leaving through personal channels is not detected", "Add monitoring or blocking for sensitive information sent to personal storage or email.")],
          }),
          yn("Q8", "Are disks and devices wiped or destroyed with a record when they are disposed of?"),
        ],
      },
    ],
  },
  {
    key: "mergers-acquisitions",
    name: "Mergers and acquisitions cyber assessment",
    assessmentType: "MERGERS_ACQUISITIONS",
    description: "The cyber position of a business to be acquired or merged, and what must happen before its networks are connected.",
    introduction: "Answer from due diligence material and interviews with the target. Mark anything the target would not disclose.",
    sections: [
      {
        key: "S1",
        title: "History and position",
        questions: [
          text("Q1", "Which entity is assessed, and what is the transaction timetable?", { mandatory: true }),
          yn("Q2", "Has the target had a security incident in the last three years that it had to report?", { scoring: { kind: "yesNo", yes: 0, no: 100 } }),
          text("Q3", "Describe each incident and what changed afterwards.", { followUpOf: "Q2", showWhen: isYes("Q2"), mandatory: true }),
          choice("Q4", "How complete was the information the target provided?", [
            ["little", "Little was provided", 0],
            ["some", "Some areas were not covered", 50],
            ["full", "Everything requested was provided", 100],
          ]),
        ],
      },
      {
        key: "S2",
        title: "Integration",
        questions: [
          yn("Q5", "Will the target's network be connected to ours before an assessment of its endpoints?", {
            scoring: { kind: "yesNo", yes: 0, no: 100 },
            weight: 2,
            findings: [finding("F1", isYes("Q5"), "HIGH", "Networks connected before the target is assessed", "Keep the networks separate until the target's endpoints are assessed and any compromise ruled out.")],
          }),
          yn("Q6", "Has a compromise assessment of the target been done or planned?"),
          date("Q7", "When will integration start?"),
        ],
      },
    ],
  },
  {
    key: "regulatory-compliance",
    name: "Regulatory compliance assessment",
    assessmentType: "REGULATORY_COMPLIANCE",
    description: "Whether the obligations that apply to a business area are known, owned and met.",
    introduction: "Answer for one business area or legal entity. The compliance lead should confirm which obligations apply.",
    sections: [
      {
        key: "S1",
        title: "Obligations",
        questions: [
          text("Q1", "Which laws, regulations and contractual obligations on security apply?", { mandatory: true }),
          yn("Q2", "Does each obligation have a named owner?", { weight: 2 }),
          yn("Q3", "Is each obligation mapped to the controls that meet it?"),
          followUp("Q4", "Q3", "Which obligations are not mapped yet?"),
        ],
      },
      {
        key: "S2",
        title: "Assurance",
        questions: [
          choice("Q5", "How often is compliance with these obligations checked?", FREQUENCY, { weight: 2 }),
          yn("Q6", "Are there open findings from a regulator or external auditor?", { scoring: { kind: "yesNo", yes: 0, no: 100 } }),
          text("Q7", "List the open findings and their due dates.", {
            followUpOf: "Q6",
            showWhen: isYes("Q6"),
            mandatory: true,
            findings: [finding("F1", { question: "Q7", op: "answered" }, "MODERATE", "Open regulatory or audit findings", "Track each finding to closure with an owner and due date.")],
          }),
          evidence("Q8", "Provide the last compliance report for this area.", "The report, its date and who it went to."),
        ],
      },
    ],
  },
  {
    key: "security-architecture",
    name: "Security architecture review",
    assessmentType: "SECURITY_ARCHITECTURE",
    description: "A design review of a solution: trust boundaries, data flows, authentication, secrets and logging.",
    introduction: "Answer from the solution's design. Attach the architecture diagram and data flow.",
    sections: [
      {
        key: "S1",
        title: "Design",
        questions: [
          file("Q1", "Attach the architecture and data flow diagrams.", { mandatory: true }),
          text("Q2", "Where are the trust boundaries, and what crosses each one?", { mandatory: true }),
          yn("Q3", "Has a threat model been produced for the design?", { weight: 2 }),
          followUp("Q4", "Q3", "When will a threat model be produced, and by whom?"),
        ],
      },
      {
        key: "S2",
        title: "Controls in the design",
        questions: [
          yn("Q5", "Are secrets kept in a managed vault rather than in code or configuration files?", {
            weight: 2,
            findings: [finding("F1", isNo("Q5"), "HIGH", "Secrets held in code or configuration", "Move secrets to a managed vault and rotate those that were exposed.")],
          }),
          yn("Q6", "Does every service authenticate the services that call it?"),
          yn("Q7", "Are security-relevant events logged centrally with enough detail to investigate?"),
          multi("Q8", "Which design principles does the solution depart from?", [
            ["least", "Least privilege"],
            ["defence", "Defence in depth"],
            ["secure-default", "Secure by default"],
            ["fail-safe", "Fail safely"],
          ]),
          followUp("Q9", "Q8", "Explain each departure and what offsets it.", { question: "Q8", op: "answered" }),
        ],
      },
    ],
  },
  {
    key: "new-technology",
    name: "New technology deployment assessment",
    assessmentType: "NEW_TECHNOLOGY",
    description: "Before a new product, platform or tool is deployed: what it touches, how it is secured and who supports it.",
    introduction: "Answer before deployment, with the person sponsoring the technology.",
    sections: [
      {
        key: "S1",
        title: "What is being deployed",
        questions: [
          text("Q1", "What is being deployed, for whom, and when?", { mandatory: true }),
          choice("Q2", "What will it connect to?", [
            ["standalone", "Nothing else"],
            ["internal", "Internal systems"],
            ["internet", "The internet"],
            ["both", "Internal systems and the internet"],
          ]),
          yn("Q3", "Will it hold or process confidential information?", { scoring: undefined, weight: 0 }),
        ],
      },
      {
        key: "S2",
        title: "Readiness",
        questions: [
          yn("Q4", "Has its configuration been reviewed against our security standards?", {
            weight: 2,
            requireWhen: { any: [is("Q2", "internet"), is("Q2", "both")] },
            mandatory: false,
          }),
          yn("Q5", "Is there a named team that will patch and support it?", { weight: 2 }),
          followUp("Q6", "Q5", "Who will support it, and how will it be patched?"),
          yn("Q7", "Can it use single sign-on?", {
            findings: [finding("F1", { all: [isNo("Q7"), isYes("Q3")] }, "MODERATE", "Confidential information in a tool without single sign-on", "Use single sign-on, or record how accounts are created, reviewed and removed.")],
          }),
        ],
      },
    ],
  },
  {
    key: "vulnerability",
    name: "Vulnerability risk assessment",
    assessmentType: "VULNERABILITY",
    description: "How vulnerabilities are found, prioritised and fixed, and how long serious ones stay open.",
    introduction: "Answer for the estate in scope, using figures from the last full quarter.",
    sections: [
      {
        key: "S1",
        title: "Discovery",
        questions: [
          pct("Q1", "What share of assets are scanned for vulnerabilities at least monthly?", COVERAGE, { weight: 2 }),
          yn("Q2", "Are internet-facing assets tested by someone independent at least yearly?"),
          date("Q3", "When was the last independent test?", { showWhen: isYes("Q2") }),
        ],
      },
      {
        key: "S2",
        title: "Remediation",
        questions: [
          num("Q4", "On average, how many days does it take to fix a critical vulnerability?", {
            weight: 3,
            scoring: { kind: "bands", bands: [{ min: 0, max: 14, score: 100 }, { min: 15, max: 30, score: 70 }, { min: 31, max: 90, score: 30 }, { min: 91, max: 1e9, score: 0 }] },
            findings: [finding("F1", gt("Q4", 30), "HIGH", "Critical vulnerabilities stay open for more than 30 days", "Agree remediation timescales by severity and report overdue fixes to their owners.")],
          }),
          num("Q5", "How many critical vulnerabilities are open past their due date?", {
            scoring: { kind: "bands", bands: [{ min: 0, max: 0, score: 100 }, { min: 1, max: 10, score: 50 }, { min: 11, max: 1e9, score: 0 }] },
          }),
          followUp("Q6", "Q5", "What is stopping them being fixed?", gt("Q5", 0)),
          yn("Q7", "Is exploit information used to prioritise fixes?"),
        ],
      },
    ],
  },
  {
    key: "crown-jewel",
    name: "Crown jewel assessment",
    assessmentType: "CROWN_JEWEL",
    description: "For one of the organization's most valuable assets: why it matters, who can reach it, and how it is watched.",
    introduction: "Answer for one asset whose loss, exposure or corruption would seriously harm the organization.",
    sections: [
      {
        key: "S1",
        title: "The asset",
        questions: [
          text("Q1", "What is the asset, and what would its loss, exposure or corruption mean?", { mandatory: true }),
          choice("Q2", "What would the worst credible outcome be?", [
            ["moderate", "Noticeable but contained harm"],
            ["major", "Major financial, legal or reputational harm"],
            ["severe", "A threat to the organization's ability to operate"],
          ]),
          num("Q3", "How many people can read or change the asset directly?", { weight: 0 }),
        ],
      },
      {
        key: "S2",
        title: "Protection",
        questions: [
          yn("Q4", "Is every route to the asset known and documented?", { weight: 2 }),
          yn("Q5", "Is access to the asset monitored with alerts for unusual activity?", {
            weight: 2,
            findings: [finding("F1", { all: [isNo("Q5"), is("Q2", "severe")] }, "CRITICAL", "Most valuable asset without access monitoring", "Monitor access to the asset and alert on unusual reads, changes and exports.")],
          }),
          followUp("Q6", "Q5", "How would misuse of the asset be noticed today?"),
          yn("Q7", "Has recovery of the asset been tested in the last year?"),
        ],
      },
    ],
  },
  {
    key: "project-security",
    name: "Project security assessment",
    assessmentType: "PROJECT_SECURITY",
    description: "Security in a change project: requirements, design review, testing and sign-off before go-live.",
    introduction: "Answer at each project gate. The project manager and the security partner should agree the answers.",
    sections: [
      {
        key: "S1",
        title: "Requirements",
        questions: [
          text("Q1", "What is the project delivering, and when does it go live?", { mandatory: true }),
          yn("Q2", "Were security requirements agreed before design started?", { weight: 2 }),
          followUp("Q3", "Q2", "How will security requirements be agreed now?"),
          choice("Q4", "What stage is the project at?", [
            ["design", "Design"],
            ["build", "Build"],
            ["test", "Testing"],
            ["live", "Ready to go live"],
          ]),
        ],
      },
      {
        key: "S2",
        title: "Testing and sign-off",
        questions: [
          yn("Q5", "Has security testing been completed?", {
            showWhen: { any: [is("Q4", "test"), is("Q4", "live")] },
            mandatory: true,
            weight: 2,
          }),
          yn("Q6", "Are all high or critical issues from testing fixed or formally accepted?", {
            showWhen: isYes("Q5"),
            mandatory: true,
            weight: 2,
            findings: [finding("F1", isNo("Q6"), "HIGH", "Project going live with unresolved serious issues", "Fix the issues, or record a formal risk acceptance before go-live.")],
          }),
          evidence("Q7", "Provide the security test report.", "The report, the scope tested and the issues found.", { showWhen: isYes("Q5") }),
        ],
      },
    ],
  },
  {
    key: "control-effectiveness",
    name: "Control effectiveness assessment",
    assessmentType: "CONTROL_EFFECTIVENESS",
    description: "Whether a control is designed to meet its objective and operated as designed, with the evidence for each.",
    introduction: "Answer for one control. Design and operation are assessed separately; a control is effective only when both are.",
    sections: [
      {
        key: "S1",
        title: "Design",
        questions: [
          text("Q1", "What is the control's objective, in one sentence?", { mandatory: true }),
          choice("Q2", "Is the control designed to meet its objective?", [
            ["no", "No", 0],
            ["partly", "Partly", 50],
            ["yes", "Yes", 100],
          ], { weight: 2 }),
          followUp("Q3", "Q2", "What is missing from the design?", { not: is("Q2", "yes") }),
        ],
      },
      {
        key: "S2",
        title: "Operation",
        questions: [
          choice("Q4", "Did the control operate as designed over the period?", [
            ["no", "No", 0],
            ["partly", "With exceptions", 50],
            ["yes", "Yes", 100],
          ], {
            weight: 2,
            findings: [finding("F1", is("Q4", "no"), "HIGH", "Control did not operate as designed", "Find why the control failed, fix it and retest it in the next period.")],
          }),
          num("Q5", "How many samples were tested?", { weight: 0, minValue: 1, showWhen: { not: is("Q4", "no") } }),
          num("Q6", "How many of them had exceptions?", { weight: 0, showWhen: { question: "Q5", op: "answered" }, mandatory: true }),
          evidence("Q7", "Provide the test evidence.", "The samples tested and the result for each.", { mandatory: true }),
          date("Q8", "When does the period tested end?", { mandatory: true }),
          followUp("Q9", "Q6", "Describe the exceptions and their cause.", gt("Q6", 0)),
        ],
      },
    ],
  },
] satisfies readonly StarterTemplate[];

export function starterByKey(key: string): StarterTemplate | undefined {
  return STARTER_TEMPLATES.find((s) => s.key === key);
}

/** A starter as the draft it becomes when added. */
export function starterDraft(s: StarterTemplate): DraftVersion {
  return {
    introduction: s.introduction,
    sections: s.sections.map((sec, i) => ({ key: sec.key, title: sec.title, description: sec.description ?? null, position: i + 1 })),
    questions: s.sections.flatMap((sec) =>
      sec.questions.map((q, i) => ({
        key: q.key,
        sectionKey: sec.key,
        position: i + 1,
        type: q.type,
        prompt: q.prompt,
        helpText: q.helpText ?? null,
        mandatory: q.mandatory,
        weight: q.weight,
        options: q.options ?? [],
        minValue: q.minValue ?? null,
        maxValue: q.maxValue ?? null,
        evidenceDescription: q.evidenceDescription ?? null,
        followUpOf: q.followUpOf ?? null,
        showWhen: q.showWhen ?? null,
        requireWhen: q.requireWhen ?? null,
        scoring: q.scoring ?? null,
        controls: [],
        findingRules: (q.findings ?? []).map((f) => ({ key: f.key, condition: f.condition, severity: f.severity, title: f.title, recommendation: f.recommendation })),
      })),
    ),
  };
}

/** All the text a starter shows, for checks that it names no licensed publication. */
export function starterText(s: StarterTemplate): string {
  const parts = [s.name, s.description, s.introduction];
  for (const sec of s.sections) {
    parts.push(sec.title, sec.description ?? "");
    for (const q of sec.questions) {
      parts.push(q.prompt, q.helpText ?? "", q.evidenceDescription ?? "", ...(q.options ?? []).map((o) => o.label));
      for (const f of q.findings ?? []) parts.push(f.title, f.recommendation);
    }
  }
  return parts.join("\n");
}