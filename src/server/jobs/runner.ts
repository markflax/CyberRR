import { randomUUID } from "node:crypto";
import { Client } from "pg";
import type { Prisma } from "@/generated/prisma/client";
import { recordSystemAudit, type SystemContext } from "@/server/audit/audit";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb, type Db } from "@/server/db";
import { DeliveryError, readChannelConfig, sendEmail, sendTeams, type ChannelConfig, type FetchLike } from "@/server/domains/notification/channels";
import { dedupeKey, effectivePreferences, notificationText, type NotificationRuleKey, type WorkItem } from "@/server/domains/notification/rules";
import { loadUserScope } from "@/server/domains/user/service";
import { runAssessmentSchedules } from "./assessment-schedules";
import { runReportSnapshots } from "@/server/domains/reporting/job";
import { runReportSchedules } from "@/server/domains/report-builder/job";
import { syncOrganizationConnectors } from "@/server/domains/integration/sync";
import { runVendorMonitoringJobs } from "@/server/domains/vendor/monitoring/job";
import { runAnalyticsAlerts } from "@/server/domains/intelligence/alerts/job";
import { isJobEnabledForModules } from "@/lib/modules";
import { collectWorkItems } from "./reminders";

/**
 * The scheduler's job runner (G6, ADR-027), started by `npm run jobs:run` from an external
 * scheduler (cron, a systemd timer or Windows Task Scheduler).
 *
 * - Runs hold a PostgreSQL session advisory lock per job, so two runs started together wait for
 *   each other rather than overlap.
 * - Each run records one JobRun per organization and one system audit event for it, written as the
 *   service identity "scheduler" (actor type SYSTEM), never as a person.
 * - Jobs record facts and create reminders. They never decide, approve, expire or change a record:
 *   validity, expiry and overdue states are derived from dates wherever they are shown, whether or
 *   not a job has run. Each person's work is read through the owning services with a read-only
 *   context for that person, which every audited change refuses.
 * - Running again over the same facts creates nothing new: each notification has a dedupe key,
 *   unique per recipient.
 */

export const SERVICE_IDENTITY = "scheduler";
export const JOB_KEYS = ["reminders", "assessment_schedules", "integration_sync", "report_snapshots", "report_schedules", "analytics_alerts"] as const;
export type JobKey = (typeof JOB_KEYS)[number];

const MAX_DELIVERY_ATTEMPTS = 3;

export interface RunOptions {
  now?: Date;
  /** Limit the run to these organizations. Default: every organization. */
  organizationIds?: readonly string[];
  /** Delivery channels; defaults to the environment, where both are off unless enabled. */
  channels?: ChannelConfig;
  fetchImpl?: FetchLike;
  log?: (line: string) => void;
}

export interface OrganizationRunResult {
  organizationId: string;
  jobRunId: string;
  status: "SUCCEEDED" | "FAILED";
  summary: RunSummary | null;
  error: string | null;
}

export interface RunSummary {
  people: number;
  items: Partial<Record<NotificationRuleKey | string, number>>;
  created: Partial<Record<NotificationRuleKey | string, number>>;
  suppressedByPreference: number;
  deliveries: { sent: number; failed: number };
}

/** A context that reads one person's work under their own access rules and can change nothing. */
export async function readContextFor(db: Db, organizationId: string, userId: string, correlationId: string): Promise<RequestContext | null> {
  const user = await db.user.findFirst({
    where: { id: userId, organizationId, isActive: true },
    select: { id: true, name: true, email: true, roles: { where: { organizationId }, select: { role: true } } },
  });
  if (!user) return null;
  return {
    userId: user.id,
    organizationId,
    roles: user.roles.map((r) => r.role),
    scope: await loadUserScope(db, organizationId, user.id),
    name: user.name,
    email: user.email,
    correlationId,
    readOnly: true,
  };
}

const lockKey = (job: JobKey) => `crip:job:${job}`;

/** Holds the job's advisory lock on its own connection for the duration of `body`. */
async function withJobLock<T>(job: JobKey, body: () => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("SELECT pg_advisory_lock(hashtext($1))", [lockKey(job)]);
    try {
      return await body();
    } finally {
      await client.query("SELECT pg_advisory_unlock(hashtext($1))", [lockKey(job)]);
    }
  } finally {
    await client.end();
  }
}

const safeMessage = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 500) || "Unknown error.";

/** Marks runs left RUNNING by a process that stopped. Safe only while holding the job's lock. */
async function closeAbandonedRuns(db: Db, job: JobKey, now: Date): Promise<void> {
  const stale = await db.jobRun.findMany({ where: { jobKey: job, status: "RUNNING" }, select: { id: true, organizationId: true, correlationId: true } });
  for (const run of stale) {
    await db.$transaction(async (tx) => {
      await tx.jobRun.update({ where: { id: run.id }, data: { status: "FAILED", finishedAt: now, errorMessage: "The run did not finish: the process stopped before recording an outcome." } });
      await recordSystemAudit(tx, { organizationId: run.organizationId, serviceIdentity: SERVICE_IDENTITY, correlationId: run.correlationId }, {
        action: "job.run_abandoned",
        recordType: "JobRun",
        recordId: run.id,
        recordLabel: job,
      });
    });
  }
}

export async function runJob(job: JobKey, options: RunOptions = {}): Promise<OrganizationRunResult[]> {
  const db = getDb();
  const log = options.log ?? (() => undefined);
  return withJobLock(job, async () => {
    const now = options.now ?? new Date();
    const definition = await db.job.findUnique({ where: { key: job }, select: { enabled: true } });
    if (!definition) throw new Error(`Job ${job} is not installed. Run the database migrations.`);
    if (!definition.enabled) {
      log(`Job ${job} is disabled; nothing to do.`);
      return [];
    }
    if (!isJobEnabledForModules(job)) {
      log(`Job ${job} is not enabled for the current product modules; nothing to do.`);
      return [];
    }
    await closeAbandonedRuns(db, job, now);
    const organizations = await db.organization.findMany({
      where: options.organizationIds ? { id: { in: [...options.organizationIds] } } : {},
      select: { id: true, slug: true },
      orderBy: { slug: "asc" },
    });
    const channels = options.channels ?? readChannelConfig();
    const fetchImpl = options.fetchImpl ?? (fetch as unknown as FetchLike);
    const results: OrganizationRunResult[] = [];
    for (const org of organizations) {
      const result = await runForOrganization(db, job, org.id, now, channels, fetchImpl);
      log(`${job} ${org.slug}: ${result.status}${result.error ? ` (${result.error})` : ""}${result.summary ? ` created ${sum(result.summary.created)} notification(s) for ${result.summary.people} people` : ""}`);
      results.push(result);
    }
    return results;
  });
}

const sum = (counts: Partial<Record<string, number>>) => Object.values(counts).reduce<number>((a, b) => a + (b ?? 0), 0);

async function runForOrganization(db: Db, job: JobKey, organizationId: string, now: Date, channels: ChannelConfig, fetchImpl: FetchLike): Promise<OrganizationRunResult> {
  const sys: SystemContext = { organizationId, serviceIdentity: SERVICE_IDENTITY, correlationId: randomUUID() };
  const run = await db.jobRun.create({ data: { jobKey: job, organizationId, asOf: now, correlationId: sys.correlationId }, select: { id: true } });
  try {
    const summary =
      job === "assessment_schedules"
        ? await assessmentSchedules(db, organizationId, run.id, now, sys)
        : job === "integration_sync"
          ? await integrationSync(db, organizationId, run.id, now, fetchImpl)
          : job === "report_snapshots"
            ? await reportSnapshots(db, organizationId, run.id, now, sys)
            : job === "report_schedules"
              ? await reportScheduleJob(db, organizationId, run.id, now, sys)
              : job === "analytics_alerts"
                ? await analyticsAlertsJob(db, organizationId, run.id, now, sys)
                : await reminders(db, organizationId, run.id, now, sys.correlationId, channels, fetchImpl);
    await db.$transaction(async (tx) => {
      await tx.jobRun.update({ where: { id: run.id }, data: { status: "SUCCEEDED", finishedAt: new Date(), summary: summary as unknown as Prisma.InputJsonValue } });
      await recordSystemAudit(tx, sys, { action: "job.run_completed", recordType: "JobRun", recordId: run.id, recordLabel: job, newValues: { ...summary, asOf: now.toISOString() } });
    });
    return { organizationId, jobRunId: run.id, status: "SUCCEEDED", summary, error: null };
  } catch (e) {
    const error = safeMessage(e);
    await db.$transaction(async (tx) => {
      await tx.jobRun.update({ where: { id: run.id }, data: { status: "FAILED", finishedAt: new Date(), errorMessage: error } });
      await recordSystemAudit(tx, sys, { action: "job.run_failed", recordType: "JobRun", recordId: run.id, recordLabel: job, newValues: { error, asOf: now.toISOString() } });
    });
    return { organizationId, jobRunId: run.id, status: "FAILED", summary: null, error };
  }
}

async function integrationSync(db: Db, organizationId: string, jobRunId: string, now: Date, fetchImpl: FetchLike): Promise<RunSummary> {
  const results = await syncOrganizationConnectors(db, organizationId, now, jobRunId, fetchImpl);
  const created = results.reduce((a, r) => a + (r.summary?.created ?? 0), 0);
  const updated = results.reduce((a, r) => a + (r.summary?.updated ?? 0), 0);
  const monitoring = await runVendorMonitoringJobs(db, organizationId, now);
  return {
    people: 0,
    items: { connectors: results.length },
    created: { threatIndicators: created + updated, monitoringSignals: monitoring.signalsCreated, concentrationReviews: monitoring.concentrationReviews },
    suppressedByPreference: 0,
    deliveries: { sent: 0, failed: 0 },
  };
}

async function reportScheduleJob(db: Db, organizationId: string, jobRunId: string, now: Date, sys: SystemContext): Promise<RunSummary> {
  const result = await runReportSchedules(db, organizationId, now, sys, jobRunId);
  return {
    people: 0,
    items: { schedulesDue: result.schedulesDue },
    created: { reportRuns: result.runsCreated },
    suppressedByPreference: 0,
    deliveries: { sent: 0, failed: result.runsFailed },
  };
}

async function analyticsAlertsJob(db: Db, organizationId: string, _jobRunId: string, now: Date, sys: SystemContext): Promise<RunSummary> {
  const result = await runAnalyticsAlerts(db, organizationId, now, sys);
  return {
    people: 0,
    items: { evaluated: result.evaluated },
    created: { analyticsAlerts: result.created, analyticsAlertsUpdated: result.updated, analyticsAlertsCleared: result.cleared },
    suppressedByPreference: 0,
    deliveries: { sent: 0, failed: 0 },
  };
}

async function reportSnapshots(db: Db, organizationId: string, _jobRunId: string, now: Date, sys: SystemContext): Promise<RunSummary> {
  const result = await runReportSnapshots(db, organizationId, now, sys);
  return {
    people: 0,
    items: { monthlyCreated: result.monthlyCreated, quarterlyCreated: result.quarterlyCreated },
    created: { reportSnapshots: result.monthlyCreated + result.quarterlyCreated },
    suppressedByPreference: 0,
    deliveries: { sent: 0, failed: 0 },
  };
}

async function assessmentSchedules(db: Db, organizationId: string, _jobRunId: string, now: Date, sys: SystemContext): Promise<RunSummary> {
  const schedule = await runAssessmentSchedules(db, organizationId, now, sys);
  return {
    people: 0,
    items: {
      schedulesDue: schedule.schedulesDue,
      reassessmentMarked: schedule.reassessmentDue,
    },
    created: { assessmentsMaterialized: schedule.assessmentsCreated },
    suppressedByPreference: 0,
    deliveries: { sent: 0, failed: 0 },
  };
}

async function reminders(db: Db, organizationId: string, jobRunId: string, now: Date, correlationId: string, channels: ChannelConfig, fetchImpl: FetchLike): Promise<RunSummary> {
  const summary: RunSummary = { people: 0, items: {}, created: {}, suppressedByPreference: 0, deliveries: { sent: 0, failed: 0 } };
  const people = await db.user.findMany({ where: { organizationId, isActive: true }, select: { id: true, email: true, entraObjectId: true }, orderBy: { id: "asc" } });
  for (const person of people) {
    const ctx = await readContextFor(db, organizationId, person.id, correlationId);
    if (!ctx) continue;
    summary.people += 1;
    const items = await collectWorkItems(ctx, now);
    const prefs = effectivePreferences(await db.userNotificationPreference.findMany({ where: { organizationId, userId: person.id } }));
    const wanted: WorkItem[] = [];
    for (const item of items) {
      summary.items[item.rule] = (summary.items[item.rule] ?? 0) + 1;
      if (prefs[item.rule].inApp) wanted.push(item);
      else summary.suppressedByPreference += 1;
    }
    if (wanted.length > 0) {
      const created = await db.notification.createManyAndReturn({
        data: wanted.map((item) => ({
          organizationId,
          recipientId: person.id,
          ruleKey: item.rule,
          dedupeKey: dedupeKey(item),
          ...notificationText(item),
          href: item.href,
          subjectType: item.subjectType,
          subjectId: item.subjectId,
          dueOn: item.dueOn,
          jobRunId,
          createdAt: now,
        })),
        skipDuplicates: true,
        select: { ruleKey: true },
      });
      for (const n of created) summary.created[n.ruleKey as NotificationRuleKey] = (summary.created[n.ruleKey as NotificationRuleKey] ?? 0) + 1;
    }
    if (channels.email || channels.teams) {
      const d = await deliver(db, organizationId, person, prefs, channels, fetchImpl, now);
      summary.deliveries.sent += d.sent;
      summary.deliveries.failed += d.failed;
    }
  }
  return summary;
}

/**
 * Sends copies of a person's unread notifications on the channels that are on and that they chose,
 * once each: a sent delivery is never repeated, a failed one is retried up to three attempts.
 */
async function deliver(
  db: Db,
  organizationId: string,
  person: { id: string; email: string; entraObjectId: string | null },
  prefs: ReturnType<typeof effectivePreferences>,
  channels: ChannelConfig,
  fetchImpl: FetchLike,
  now: Date,
): Promise<{ sent: number; failed: number }> {
  const out = { sent: 0, failed: 0 };
  if (!channels.baseUrl) return out;
  const pending = await db.notification.findMany({
    where: { organizationId, recipientId: person.id, readAt: null },
    select: { id: true, ruleKey: true, title: true, body: true, href: true, deliveries: { select: { id: true, channel: true, status: true, attempts: true } } },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  for (const n of pending) {
    const pref = prefs[n.ruleKey as NotificationRuleKey];
    if (!pref) continue;
    const message = { title: n.title, body: n.body, url: new URL(n.href, channels.baseUrl).toString(), recipient: person };
    const { email, teams } = channels;
    const targets = [
      email && pref.email ? { channel: "EMAIL" as const, send: () => sendEmail(email, message, fetchImpl) } : null,
      teams && pref.teams ? { channel: "TEAMS" as const, send: () => sendTeams(teams, message, fetchImpl) } : null,
    ].filter((t) => t !== null);
    for (const t of targets) {
      const previous = n.deliveries.find((d) => d.channel === t.channel);
      if (previous && (previous.status === "SENT" || previous.attempts >= MAX_DELIVERY_ATTEMPTS)) continue;
      let status: "SENT" | "FAILED" = "SENT";
      let errorMessage: string | null = null;
      try {
        await t.send();
        out.sent += 1;
      } catch (e) {
        status = "FAILED";
        errorMessage = e instanceof DeliveryError ? e.message : "The delivery failed.";
        out.failed += 1;
      }
      if (previous) {
        await db.notificationDelivery.update({ where: { id: previous.id }, data: { status, errorMessage, attempts: { increment: 1 }, lastAttemptAt: now } });
      } else {
        await db.notificationDelivery.create({ data: { organizationId, notificationId: n.id, channel: t.channel, status, errorMessage, lastAttemptAt: now } });
      }
    }
  }
  return out;
}
