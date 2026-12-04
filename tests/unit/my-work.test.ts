import { afterEach, describe, expect, it } from "vitest";
import { can, type RequestContext } from "@/server/authz/authorize";
import { PERMISSIONS, ROLE_GRANTS } from "@/server/authz/permissions";
import { clearTokenCache, DeliveryError, readChannelConfig, sendEmail, sendTeams, type FetchLike } from "@/server/domains/notification/channels";
import { dedupeKey, DEFAULT_PREFERENCE, dueWindow, effectivePreferences, isRuleKey, notificationText, uniqueItems, type WorkItem } from "@/server/domains/notification/rules";
import { delegationPeriod, delegationState, MAX_DELEGATION_DAYS, overlaps } from "@/server/domains/delegation/rules";
import { CAMPAIGN_MAX_DAYS, campaignDueProblem, inAudience } from "@/server/domains/policy/rules";
import { stepAuthority, type DelegatedAuthority } from "@/server/platform/workflow/definition";
import { NAVIGATION } from "@/lib/navigation";

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const TODAY = day("2026-12-10");

const item = (overrides: Partial<WorkItem> = {}): WorkItem => ({
  rule: "exception.expiring",
  subjectType: "Exception",
  subjectId: "exc-1",
  reference: "EXC-2026-0004",
  href: "/exceptions/EXC-2026-0004",
  dueOn: day("2026-12-20"),
  phase: "DUE_SOON",
  ...overrides,
});

describe("due windows", () => {
  it("places a due date relative to today in whole UTC days", () => {
    expect(dueWindow(day("2026-12-09"), TODAY, 14)).toBe("OVERDUE");
    expect(dueWindow(day("2026-12-10"), TODAY, 14)).toBe("DUE_SOON");
    expect(dueWindow(day("2026-12-24"), TODAY, 14)).toBe("DUE_SOON");
    expect(dueWindow(day("2026-12-25"), TODAY, 14)).toBeNull();
  });

  it("ignores the time of day on both sides", () => {
    expect(dueWindow(new Date("2026-12-10T23:59:00Z"), new Date("2026-12-10T00:01:00Z"), 0)).toBe("DUE_SOON");
    expect(dueWindow(new Date("2026-12-09T23:59:00Z"), new Date("2026-12-10T00:01:00Z"), 0)).toBe("OVERDUE");
  });
});

describe("dedupe keys", () => {
  it("are the same for the same facts, so a second run creates nothing new", () => {
    expect(dedupeKey(item())).toBe(dedupeKey(item({ reference: "changed", href: "/elsewhere" })));
    expect(dedupeKey(item())).toBe("exception.expiring:Exception:exc-1:2026-12-20:DUE_SOON");
  });

  it("change when the due date or the phase changes, so each is a new reminder", () => {
    expect(dedupeKey(item({ dueOn: day("2027-01-20") }))).not.toBe(dedupeKey(item()));
    expect(dedupeKey(item({ phase: "OVERDUE" }))).not.toBe(dedupeKey(item()));
    expect(dedupeKey(item({ dueOn: null, phase: "WAITING" }))).toBe("exception.expiring:Exception:exc-1:-:WAITING");
  });

  it("removes repeated items, keeping the first", () => {
    const a = item({ detail: "first" });
    expect(uniqueItems([a, item({ detail: "second" }), item({ subjectId: "exc-2" })]).map((i) => i.detail ?? i.subjectId)).toEqual(["first", "exc-2"]);
  });
});

describe("notification text", () => {
  it("names the record by identifier and date only", () => {
    expect(notificationText(item())).toEqual({ title: "Exception expiring: EXC-2026-0004", body: "Due 2026-12-20." });
    expect(notificationText(item({ rule: "approval.waiting", dueOn: null, phase: "WAITING", detail: "Step: Compliance review." }))).toEqual({
      title: "Approval waiting: EXC-2026-0004",
      body: "Step: Compliance review. Waiting for you.",
    });
    expect(notificationText(item({ rule: "evidence.expiring", phase: "EXPIRED", dueOn: day("2026-12-01") })).title).toBe("Evidence expired: EXC-2026-0004");
    expect(notificationText(item({ phase: "OVERDUE", dueOn: day("2026-12-01") })).body).toBe("Overdue since 2026-12-01.");
  });
});

describe("notification preferences", () => {
  it("default to in-app only and accept saved choices for known rules", () => {
    const prefs = effectivePreferences([
      { ruleKey: "approval.waiting", inApp: false, email: false, teams: false },
      { ruleKey: "not.a.rule", inApp: false, email: true, teams: true },
    ]);
    expect(prefs["approval.waiting"]).toEqual({ inApp: false, email: false, teams: false });
    expect(prefs["exception.expired"]).toEqual(DEFAULT_PREFERENCE);
    expect(DEFAULT_PREFERENCE).toEqual({ inApp: true, email: false, teams: false });
    expect(isRuleKey("policy.review_due")).toBe(true);
    expect(isRuleKey("toString")).toBe(false);
  });
});

describe("approval delegation rules", () => {
  it("covers whole UTC days, starts today or later and lasts at most 90 days", () => {
    expect(delegationPeriod(day("2026-12-10"), day("2026-12-12"), TODAY)).toEqual({ startsAt: day("2026-12-10"), endsAt: day("2026-12-13") });
    expect(delegationPeriod(day("2026-12-09"), day("2026-12-12"), TODAY)).toMatch(/cannot start in the past/);
    expect(delegationPeriod(day("2026-12-12"), day("2026-12-11"), TODAY)).toMatch(/on or after the first day/);
    const last = new Date(TODAY.getTime() + (MAX_DELEGATION_DAYS - 1) * 86_400_000);
    expect(typeof delegationPeriod(TODAY, last, TODAY)).toBe("object");
    expect(delegationPeriod(TODAY, new Date(last.getTime() + 86_400_000), TODAY)).toMatch(/at most 90 days/);
  });

  it("detects overlapping periods, with the end exclusive", () => {
    const a = { startsAt: day("2026-12-10"), endsAt: day("2026-12-13") };
    expect(overlaps(a, { startsAt: day("2026-12-12"), endsAt: day("2026-12-20") })).toBe(true);
    expect(overlaps(a, { startsAt: day("2026-12-13"), endsAt: day("2026-12-20") })).toBe(false);
  });

  it("reports the state at a moment", () => {
    const d = { startsAt: day("2026-12-10"), endsAt: day("2026-12-13"), revokedAt: null };
    expect(delegationState(d, day("2026-12-09"))).toBe("UPCOMING");
    expect(delegationState(d, day("2026-12-12"))).toBe("IN_FORCE");
    expect(delegationState(d, day("2026-12-13"))).toBe("ENDED");
    expect(delegationState({ ...d, revokedAt: day("2026-12-11") }, day("2026-12-12"))).toBe("REVOKED");
  });
});

describe("deciding under a delegation", () => {
  const step = { status: "PENDING", eligibleRoles: ["CISO"] as const };
  const run = { status: "IN_PROGRESS", excludedPartyIds: ["submitter", "owner"], deciderIds: ["reviewer"] };
  const fromCiso: DelegatedAuthority = { delegationId: "d1", delegatorId: "ciso", delegatorName: "Dana", delegatorRoles: ["CISO"] };

  it("is used only when the person lacks the role and the delegator holds it", () => {
    expect(stepAuthority({ userId: "helen", roles: ["RISK_APPROVER"] }, step, run, [fromCiso])).toEqual({ blocker: null, onBehalfOf: fromCiso });
    expect(stepAuthority({ userId: "other-ciso", roles: ["CISO"] }, step, run, [fromCiso])).toEqual({ blocker: null, onBehalfOf: null });
    const fromApprover = { ...fromCiso, delegatorRoles: ["RISK_APPROVER" as const] };
    expect(stepAuthority({ userId: "helen", roles: ["RISK_APPROVER"] }, step, run, [fromApprover]).blocker).toBe("This step needs CISO.");
    expect(stepAuthority({ userId: "helen", roles: ["RISK_APPROVER"] }, step, run, []).blocker).toBe("This step needs CISO.");
  });

  it("never lets an excluded party or a previous decider act, on either side of the delegation", () => {
    expect(stepAuthority({ userId: "submitter", roles: [] }, step, run, [fromCiso]).blocker).toMatch(/submitted, wrote or own/);
    expect(stepAuthority({ userId: "reviewer", roles: [] }, step, run, [fromCiso]).blocker).toMatch(/already decided another step/);
    expect(stepAuthority({ userId: "helen", roles: [] }, step, { ...run, excludedPartyIds: ["ciso"] }, [fromCiso]).blocker).toMatch(/Dana submitted, wrote or owns this record/);
    expect(stepAuthority({ userId: "helen", roles: [] }, step, { ...run, deciderIds: ["ciso"] }, [fromCiso]).blocker).toMatch(/Dana has already decided another step/);
    expect(stepAuthority({ userId: "helen", roles: [] }, { ...step, status: "WAITING" }, run, [fromCiso]).blocker).toMatch(/not awaiting a decision/);
    expect(stepAuthority({ userId: "helen", roles: [] }, step, { ...run, status: "WITHDRAWN" }, [fromCiso]).blocker).toMatch(/no longer in progress/);
  });

  it("uses a usable delegation when another one is blocked", () => {
    const second = { ...fromCiso, delegationId: "d2", delegatorId: "ciso-2", delegatorName: "Chris" };
    expect(stepAuthority({ userId: "helen", roles: [] }, step, { ...run, excludedPartyIds: ["ciso"] }, [fromCiso, second]).onBehalfOf).toEqual(second);
  });
});

describe("acknowledgement campaigns", () => {
  it("are due after today and within a year", () => {
    expect(campaignDueProblem(TODAY, TODAY)).toMatch(/after today/);
    expect(campaignDueProblem(day("2026-12-11"), TODAY)).toBeNull();
    expect(campaignDueProblem(new Date(TODAY.getTime() + CAMPAIGN_MAX_DAYS * 86_400_000), TODAY)).toBeNull();
    expect(campaignDueProblem(new Date(TODAY.getTime() + (CAMPAIGN_MAX_DAYS + 1) * 86_400_000), TODAY)).toMatch(/within 365 days/);
  });

  it("ask everyone when no role is named, otherwise the named roles", () => {
    expect(inAudience(["READ_ONLY_USER"], [])).toBe(true);
    expect(inAudience(["READ_ONLY_USER"], ["CISO"])).toBe(false);
    expect(inAudience(["CISO", "EXECUTIVE"], ["EXECUTIVE"])).toBe(true);
  });
});

describe("scheduled jobs permission and navigation", () => {
  const ctx = (roles: RequestContext["roles"]): RequestContext => ({ userId: "u", organizationId: "o", roles, scope: null, name: "U", email: "u@example.test", correlationId: "c" });

  it("adds job.view, for 53 permissions in total until G9 added three control permissions", () => {
    expect(PERMISSIONS).toContain("job.view");
    // 76 since G13 added four Statement of Applicability permissions, 79 since G14 added three template permissions, 84 since G15 added five assessment permissions, 85 since G16 added finding triage.
    expect(PERMISSIONS).toHaveLength(85);
  });

  it("only administrators and risk leads see the job history", () => {
    for (const role of Object.keys(ROLE_GRANTS) as RequestContext["roles"]) {
      expect(can(ctx([role]), "job.view"), role).toBe(["SYSTEM_ADMINISTRATOR", "CISO", "CYBER_RISK_MANAGER"].includes(role));
    }
  });

  it("offers My Work and Notifications to everyone, and Scheduled Jobs only with job.view", () => {
    const labels = (roles: RequestContext["roles"]) =>
      NAVIGATION.flatMap((g) => g.items)
        .filter((i) => i.enabled && (!i.permission || [i.permission].flat().some((p) => can(ctx(roles), p))))
        .map((i) => i.label);
    expect(labels(["READ_ONLY_USER"])).toEqual(expect.arrayContaining(["My Work", "Notifications"]));
    expect(labels(["READ_ONLY_USER"])).not.toContain("Scheduled Jobs");
    expect(labels(["SYSTEM_ADMINISTRATOR"])).toContain("Scheduled Jobs");
  });
});

describe("email and Teams channels", () => {
  afterEach(() => clearTokenCache());

  const complete = {
    APP_BASE_URL: "https://grc.example.test",
    GRAPH_TENANT_ID: "tenant",
    GRAPH_CLIENT_ID: "client",
    GRAPH_CLIENT_SECRET: "s3cret-value",
    NOTIFY_EMAIL_SENDER: "grc@example.test",
    NOTIFY_TEAMS_APP_ID: "teams-app",
  };

  it("are off by default and on only with the flag set to true and every setting present", () => {
    expect(readChannelConfig({})).toEqual({ baseUrl: null, email: null, teams: null });
    expect(readChannelConfig(complete)).toMatchObject({ email: null, teams: null });
    expect(readChannelConfig({ ...complete, NOTIFY_EMAIL_ENABLED: "yes" }).email).toBeNull();
    expect(readChannelConfig({ ...complete, NOTIFY_EMAIL_ENABLED: "true", NOTIFY_EMAIL_SENDER: "" }).email).toBeNull();
    expect(readChannelConfig({ ...complete, NOTIFY_EMAIL_ENABLED: "true", APP_BASE_URL: "" }).email).toBeNull();
    expect(readChannelConfig({ ...complete, NOTIFY_EMAIL_ENABLED: "true" }).email).toMatchObject({ sender: "grc@example.test" });
    expect(readChannelConfig({ ...complete, NOTIFY_TEAMS_ENABLED: "true" }).teams).toMatchObject({ appId: "teams-app" });
  });

  const fakeFetch = (responses: { ok: boolean; status: number; body?: unknown }[]) => {
    const calls: { url: string; body: string; headers: Record<string, string> }[] = [];
    const impl: FetchLike = async (url, init) => {
      calls.push({ url, body: init.body, headers: init.headers });
      const r = responses.shift() ?? { ok: true, status: 202 };
      return { ok: r.ok, status: r.status, json: async () => r.body ?? {} };
    };
    return { calls, impl };
  };

  const message = { title: "Approval waiting: POL-2026-0001 v2", body: "Waiting for you.", url: "https://grc.example.test/policies/POL-2026-0001", recipient: { email: "helen@example.test", entraObjectId: "oid-1" } };

  it("send email through Graph with a cached client-credentials token", async () => {
    const config = readChannelConfig({ ...complete, NOTIFY_EMAIL_ENABLED: "true" }).email;
    if (!config) throw new Error("email channel should be on");
    const { calls, impl } = fakeFetch([{ ok: true, status: 200, body: { access_token: "tok", expires_in: 3600 } }, { ok: true, status: 202 }, { ok: true, status: 202 }]);
    await sendEmail(config, message, impl);
    await sendEmail(config, message, impl);
    expect(calls.map((c) => c.url)).toEqual([
      "https://login.microsoftonline.com/tenant/oauth2/v2.0/token",
      "https://graph.microsoft.com/v1.0/users/grc%40example.test/sendMail",
      "https://graph.microsoft.com/v1.0/users/grc%40example.test/sendMail",
    ]);
    expect(calls[1]?.headers.Authorization).toBe("Bearer tok");
    const payload = JSON.parse(calls[1]?.body ?? "{}");
    expect(payload.message.subject).toBe(message.title);
    expect(payload.message.toRecipients).toEqual([{ emailAddress: { address: "helen@example.test" } }]);
    expect(payload.message.body.content).toContain(message.url);
  });

  it("send a Teams activity notification to the person's Entra object id, and refuse without one", async () => {
    const config = readChannelConfig({ ...complete, NOTIFY_TEAMS_ENABLED: "true" }).teams;
    if (!config) throw new Error("Teams channel should be on");
    const { calls, impl } = fakeFetch([{ ok: true, status: 200, body: { access_token: "tok" } }, { ok: true, status: 204 }]);
    await sendTeams(config, message, impl);
    expect(calls[1]?.url).toBe("https://graph.microsoft.com/v1.0/users/oid-1/teamwork/sendActivityNotification");
    expect(JSON.parse(calls[1]?.body ?? "{}")).toMatchObject({ teamsAppId: "teams-app", topic: { webUrl: message.url } });
    await expect(sendTeams(config, { ...message, recipient: { ...message.recipient, entraObjectId: null } }, impl)).rejects.toBeInstanceOf(DeliveryError);
  });

  it("report failures by HTTP status without the secret or the response body", async () => {
    const config = readChannelConfig({ ...complete, NOTIFY_EMAIL_ENABLED: "true" }).email;
    if (!config) throw new Error("email channel should be on");
    const refused = fakeFetch([{ ok: false, status: 401, body: { error: "invalid_client s3cret-value" } }]);
    const error = await sendEmail(config, message, refused.impl).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DeliveryError);
    expect((error as Error).message).toBe("The Microsoft identity platform refused the token request (HTTP 401).");
    const failed = fakeFetch([{ ok: true, status: 200, body: { access_token: "tok" } }, { ok: false, status: 503, body: { detail: "s3cret-value" } }]);
    const second = await sendEmail(config, message, failed.impl).catch((e: unknown) => e);
    expect((second as Error).message).toBe("Microsoft Graph refused the email (HTTP 503).");
    expect((second as Error).message).not.toContain("s3cret");
  });
});
