/**
 * Notification rules (G6, ADR-027). Pure: no database. A scheduled job turns each person's work, as
 * the owning services report it, into work items; each item becomes at most one notification per
 * person, identified by its dedupe key, so running the job again creates nothing new.
 *
 * A notification names records by identifier, never by title or content: it outlives changes to
 * the record and to the person's access, and it may be sent off the machine once a channel is
 * enabled. The record page, opened from the link, applies the person's access at that time.
 */

export const NOTIFICATION_RULES = {
  "approval.waiting": { label: "Approvals waiting for my decision", description: "A risk assessment, exception step or policy step you may decide has been submitted." },
  "approval.overdue": {
    label: "Approvals past their target date",
    description: "An approval you may decide, or one whose stage escalates to your role, has passed its service-level target.",
  },
  "exception.expiring": { label: "My exceptions expiring", description: "An exception you requested, own or assessed expires within the exception policy's window." },
  "exception.expired": { label: "My exceptions expired", description: "An exception you requested, own or assessed has passed its expiry date." },
  "exception.review_due": { label: "Exception reviews due", description: "A periodic review of your exception is due within 14 days or overdue." },
  "evidence.expiring": { label: "Evidence expiring", description: "A current evidence document you own, or uploaded without an owner, expires within 30 days or has expired." },
  "policy.review_due": { label: "Policy reviews due", description: "A policy document you own is due for review within 30 days or overdue." },
  "policy.acknowledgement_due": { label: "Policy acknowledgements", description: "You have been asked to acknowledge a policy version." },
  "engagement.overdue": { label: "Assessments overdue", description: "An engagement assessment you own or assess is past its due date." },
  "engagement.reassessment_due": { label: "Reassessments due", description: "An approved assessment you own or assess is due for reassessment." },
  "contract.expiring": {
    label: "Vendor contracts expiring",
    description: "A vendor contract you own (relationship, procurement, legal, security or business) reaches its end or renewal date within 30 days or has passed.",
  },
} as const;

export type NotificationRuleKey = keyof typeof NOTIFICATION_RULES;
export const NOTIFICATION_RULE_KEYS = Object.keys(NOTIFICATION_RULES) as NotificationRuleKey[];

export function isRuleKey(key: string): key is NotificationRuleKey {
  return Object.hasOwn(NOTIFICATION_RULES, key);
}

/** WAITING has no date; the others place a due date relative to today. */
export type WorkPhase = "WAITING" | "DUE_SOON" | "OVERDUE" | "EXPIRED";

export interface WorkItem {
  rule: NotificationRuleKey;
  /** Record type of the subject, e.g. "Exception" or "ApprovalStep". */
  subjectType: string;
  subjectId: string;
  /** The identifier shown to the person, e.g. "EXC-2026-0004" or "POL-2026-0002 v3". */
  reference: string;
  href: string;
  /** Calendar day (UTC midnight) the item is due or expires, or null. */
  dueOn: Date | null;
  phase: WorkPhase;
  /** Short extra context without record content, e.g. a step label from the approval definition. */
  detail?: string;
}

const DAY_MS = 86_400_000;

function utcDay(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** Calendar day in UTC as YYYY-MM-DD. */
export function isoDayOf(d: Date): string {
  return new Date(utcDay(d)).toISOString().slice(0, 10);
}

/**
 * Where a due date falls relative to today, in whole UTC calendar days: OVERDUE when it is before
 * today, DUE_SOON when it is today or within `soonDays`, otherwise null (nothing to remind about).
 */
export function dueWindow(due: Date, today: Date, soonDays: number): "DUE_SOON" | "OVERDUE" | null {
  const days = (utcDay(due) - utcDay(today)) / DAY_MS;
  if (days < 0) return "OVERDUE";
  if (days <= soonDays) return "DUE_SOON";
  return null;
}

/**
 * The identity of one reminder: rule, subject, the due day it is about and its phase. A changed due
 * date (a renewal, a new review date) or a move from due soon to overdue is a new reminder; a second
 * run over the same facts produces the same key and so nothing new.
 */
export function dedupeKey(item: Pick<WorkItem, "rule" | "subjectType" | "subjectId" | "dueOn" | "phase">): string {
  return [item.rule, item.subjectType, item.subjectId, item.dueOn ? isoDayOf(item.dueOn) : "-", item.phase].join(":");
}

const PHASE_TEXT: Record<WorkPhase, (due: string | null) => string> = {
  WAITING: () => "Waiting for you.",
  DUE_SOON: (due) => (due ? `Due ${due}.` : "Due soon."),
  OVERDUE: (due) => (due ? `Overdue since ${due}.` : "Overdue."),
  EXPIRED: (due) => (due ? `Expired ${due}.` : "Expired."),
};

const TITLE: Record<NotificationRuleKey, string> = {
  "approval.waiting": "Approval waiting",
  "approval.overdue": "Approval overdue",
  "exception.expiring": "Exception expiring",
  "exception.expired": "Exception expired",
  "exception.review_due": "Exception review due",
  "evidence.expiring": "Evidence expiring",
  "policy.review_due": "Policy review due",
  "policy.acknowledgement_due": "Policy acknowledgement requested",
  "engagement.overdue": "Assessment overdue",
  "engagement.reassessment_due": "Reassessment due",
  "contract.expiring": "Vendor contract expiring",
};

/** The text of a notification: rule, identifier and date only. */
export function notificationText(item: WorkItem): { title: string; body: string } {
  const title = `${item.rule === "evidence.expiring" && item.phase === "EXPIRED" ? "Evidence expired" : TITLE[item.rule]}: ${item.reference}`;
  const due = item.dueOn ? isoDayOf(item.dueOn) : null;
  const body = [item.detail, PHASE_TEXT[item.phase](due)].filter(Boolean).join(" ");
  return { title: title.slice(0, 200), body: body.slice(0, 1000) };
}

/** Removes repeated items (same dedupe key), keeping the first. */
export function uniqueItems(items: readonly WorkItem[]): WorkItem[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    const key = dedupeKey(i);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export interface RulePreference {
  inApp: boolean;
  email: boolean;
  teams: boolean;
}

export const DEFAULT_PREFERENCE: RulePreference = { inApp: true, email: false, teams: false };

/** A person's preference for each rule; rules without a saved choice use the defaults. */
export function effectivePreferences(saved: readonly ({ ruleKey: string } & RulePreference)[]): Record<NotificationRuleKey, RulePreference> {
  const out = Object.fromEntries(NOTIFICATION_RULE_KEYS.map((k) => [k, { ...DEFAULT_PREFERENCE }])) as Record<NotificationRuleKey, RulePreference>;
  for (const p of saved) if (isRuleKey(p.ruleKey)) out[p.ruleKey] = { inApp: p.inApp, email: p.email, teams: p.teams };
  return out;
}
