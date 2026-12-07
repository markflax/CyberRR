import { z } from "zod";
import { recordAudit } from "@/server/audit/audit";
import type { RequestContext } from "@/server/authz/authorize";
import { isPathAllowedForEnabledModules } from "@/lib/modules";
import { getDb } from "@/server/db";
import { notFound, validation } from "@/server/errors";
import { parse } from "@/server/validation";
import { readChannelConfig } from "./channels";
import { effectivePreferences, NOTIFICATION_RULE_KEYS, NOTIFICATION_RULES, type NotificationRuleKey, type RulePreference } from "./rules";

/**
 * A person's notification inbox and preferences (G6, ADR-027). Everyone signed in has an inbox; it
 * holds only their own notifications, so no permission beyond being signed in is needed, and
 * nobody can read or change another person's. Marking read and changing preferences are audited.
 * Notifications are created by the scheduled reminders job, never by a person.
 */

const AUDIT_TYPE = "Notification";
const PAGE_SIZE = 50;

const listQuerySchema = z.object({
  show: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.enum(["unread", "all"]).default("unread")),
  page: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number().int().min(1).max(10_000).default(1)),
});

export async function listMyNotifications(ctx: RequestContext, rawQuery: unknown = {}) {
  const query = parse(listQuerySchema, rawQuery);
  const db = getDb();
  const where = { organizationId: ctx.organizationId, recipientId: ctx.userId, ...(query.show === "unread" ? { readAt: null } : {}) };
  const [unread, rows] = await Promise.all([
    countMyUnreadNotifications(ctx),
    db.notification.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (query.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: { id: true, ruleKey: true, title: true, body: true, href: true, dueOn: true, createdAt: true, readAt: true },
    }),
  ]);
  const visible = rows.filter((n) => isPathAllowedForEnabledModules(n.href.split("?")[0] ?? n.href));
  return { rows: visible, total: visible.length, unread, page: query.page, pageSize: PAGE_SIZE, show: query.show };
}

function notificationPathAllowed(href: string): boolean {
  return isPathAllowedForEnabledModules(href.split("?")[0] ?? href);
}

export async function countMyUnreadNotifications(ctx: RequestContext): Promise<number> {
  const rows = await getDb().notification.findMany({
    where: { organizationId: ctx.organizationId, recipientId: ctx.userId, readAt: null },
    select: { href: true },
  });
  return rows.filter((n) => notificationPathAllowed(n.href)).length;
}

const markReadSchema = z.object({ notificationId: z.string().trim().min(1).max(64) });

export async function markNotificationRead(ctx: RequestContext, raw: unknown, now: Date = new Date()) {
  const input = parse(markReadSchema, raw);
  return getDb().$transaction(async (tx) => {
    const n = await tx.notification.findFirst({ where: { id: input.notificationId, organizationId: ctx.organizationId, recipientId: ctx.userId }, select: { id: true, ruleKey: true, readAt: true, href: true } });
    if (!n) throw notFound("Notification");
    if (n.readAt) return { id: n.id, href: n.href };
    const updated = await tx.notification.updateMany({ where: { id: n.id, readAt: null }, data: { readAt: now } });
    if (updated.count === 1) {
      await recordAudit(tx, ctx, { action: "notification.read", recordType: AUDIT_TYPE, recordId: n.id, recordLabel: n.ruleKey });
    }
    return { id: n.id, href: n.href };
  });
}

export async function markAllNotificationsRead(ctx: RequestContext, now: Date = new Date()) {
  return getDb().$transaction(async (tx) => {
    const updated = await tx.notification.updateMany({ where: { organizationId: ctx.organizationId, recipientId: ctx.userId, readAt: null }, data: { readAt: now } });
    if (updated.count > 0) {
      await recordAudit(tx, ctx, { action: "notification.read_all", recordType: AUDIT_TYPE, recordId: ctx.userId, recordLabel: "All notifications", newValues: { marked: updated.count } });
    }
    return { marked: updated.count };
  });
}

export async function getMyNotificationPreferences(ctx: RequestContext) {
  const saved = await getDb().userNotificationPreference.findMany({ where: { organizationId: ctx.organizationId, userId: ctx.userId } });
  const prefs = effectivePreferences(saved);
  const channels = readChannelConfig();
  return {
    channels: { email: channels.email !== null, teams: channels.teams !== null },
    rules: NOTIFICATION_RULE_KEYS.map((key) => ({ key, ...NOTIFICATION_RULES[key], ...prefs[key] })),
  };
}

const flag = z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean());
const ruleChoice = z.object({ inApp: flag, email: flag, teams: flag });

/** Form fields are named "<rule>:<channel>", e.g. "approval.waiting:inApp"; an unticked box is absent. */
function nestChoices(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) return raw;
  const fields = raw as Record<string, unknown>;
  return Object.fromEntries(
    NOTIFICATION_RULE_KEYS.map((k) => [k, { inApp: fields[`${k}:inApp`] ?? false, email: fields[`${k}:email`] ?? false, teams: fields[`${k}:teams`] ?? false }]),
  );
}

const preferencesSchema = z.preprocess(nestChoices, z.object(Object.fromEntries(NOTIFICATION_RULE_KEYS.map((k) => [k, ruleChoice])) as Record<NotificationRuleKey, typeof ruleChoice>));

/**
 * Saves a choice for every rule. A missing box means off. Email and Teams can be chosen only when
 * the channel is on for the installation, and only together with the in-app notification they copy.
 */
export async function updateMyNotificationPreferences(ctx: RequestContext, raw: unknown) {
  const input = parse(preferencesSchema, raw);
  const channels = readChannelConfig();
  const next: Record<NotificationRuleKey, RulePreference> = input;
  for (const k of NOTIFICATION_RULE_KEYS) {
    if (next[k].email && !channels.email) throw validation("Email notifications are not enabled on this installation.", [{ path: `${k}.email`, message: "Not enabled." }]);
    if (next[k].teams && !channels.teams) throw validation("Teams notifications are not enabled on this installation.", [{ path: `${k}.teams`, message: "Not enabled." }]);
    if (!next[k].inApp && (next[k].email || next[k].teams)) {
      throw validation("Email and Teams send a copy of the in-app notification, so keep it on to use them.", [{ path: `${k}.inApp`, message: "Needed for email or Teams." }]);
    }
  }
  return getDb().$transaction(async (tx) => {
    const saved = await tx.userNotificationPreference.findMany({ where: { organizationId: ctx.organizationId, userId: ctx.userId } });
    const before = effectivePreferences(saved);
    const previous: Record<string, unknown> = {};
    const changed: Record<string, unknown> = {};
    for (const k of NOTIFICATION_RULE_KEYS) {
      if (JSON.stringify(before[k]) === JSON.stringify(next[k])) continue;
      previous[k] = before[k];
      changed[k] = next[k];
      await tx.userNotificationPreference.upsert({
        where: { userId_ruleKey: { userId: ctx.userId, ruleKey: k } },
        create: { organizationId: ctx.organizationId, userId: ctx.userId, ruleKey: k, ...next[k] },
        update: next[k],
      });
    }
    if (Object.keys(changed).length === 0) return { changed: 0 };
    await recordAudit(tx, ctx, { action: "notification.preferences_changed", recordType: AUDIT_TYPE, recordId: ctx.userId, recordLabel: "Notification preferences", previousValues: previous, newValues: changed });
    return { changed: Object.keys(changed).length };
  });
}
