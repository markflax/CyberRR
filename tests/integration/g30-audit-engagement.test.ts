import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RoleKey } from "@/generated/prisma/enums";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { createControl } from "@/server/domains/control/service";
import { createEvidence } from "@/server/domains/evidence/service";
import {
  acceptAuditorAccessGrant,
  getAuditorHome,
  viewRequestWithEvidence,
} from "@/server/domains/audit-engagement/portal/service";
import { getAuditEngagementOverview } from "@/server/domains/audit-engagement/metrics";
import {
  createAuditEngagement,
  createAuditRequest,
  createAuditorAccessGrant,
  fulfillRequestWithEvidence,
  listAuditEngagements,
} from "@/server/domains/audit-engagement/service";
import { createTestOrg } from "./helpers";

let prevFlag: string | undefined;

beforeAll(() => {
  prevFlag = process.env.AUDITOR_ACCESS_ENABLED;
  process.env.AUDITOR_ACCESS_ENABLED = "true";
});

afterAll(() => {
  process.env.AUDITOR_ACCESS_ENABLED = prevFlag;
});

async function auditorContext(organizationId: string, userId: string): Promise<RequestContext> {
  const u = await getDb().user.findFirstOrThrow({ where: { id: userId } });
  return {
    userId: u.id,
    organizationId,
    roles: ["EXTERNAL_AUDITOR"],
    scope: null,
    name: u.name,
    email: u.email,
    correlationId: "g30-test",
  };
}

describe("G30 audit engagement and auditor portal", () => {
  it("staff fulfills a request and auditor views linked evidence only", async () => {
    const org = await createTestOrg("G30 flow");
    const staff = await org.user("staff", [RoleKey.INTERNAL_AUDITOR, RoleKey.CISO]);
    const engagement = await createAuditEngagement(staff, {
      name: "FY26 external audit",
      auditType: "EXTERNAL",
      scopeDescription: "Financial statement IT controls for the fiscal year.",
      auditorFirm: "Example CPAs",
      ownerId: staff.userId,
      periodStart: "2026-01-01",
      periodEnd: "2026-12-31",
      status: "IN_PROGRESS",
    });
    const request = await createAuditRequest(staff, {
      engagementNumber: engagement.engagementNumber,
      title: "Access review evidence",
      description: "Provide the quarterly access review attestation for the period.",
      ownerId: staff.userId,
      dueOn: "2026-06-30",
    });
    const control = await createControl(staff, { name: "Access review", nature: "PREVENTIVE" });
    const linked = await createEvidence(
      staff,
      { type: "CONTROL", id: control.id },
      { role: "OPERATING_EVIDENCE", title: "Access review Q1", contentKind: "NOTE", body: "Reviewed." },
    );
    await fulfillRequestWithEvidence(staff, {
      requestNumber: request.requestNumber,
      evidenceNumber: linked.evidenceNumber,
      role: "PROVIDED_BY_CLIENT",
      required: true,
    });
    const other = await createEvidence(
      staff,
      { type: "CONTROL", id: control.id },
      { role: "OPERATING_EVIDENCE", title: "Unshared note", contentKind: "NOTE", body: "Not for auditor." },
    );
    expect(other.evidenceNumber).not.toBe(linked.evidenceNumber);

    const email = `auditor-${randomUUID()}@example.test`;
    const granted = await createAuditorAccessGrant(staff, {
      engagementNumber: engagement.engagementNumber,
      inviteeEmail: email,
      validUntil: new Date(Date.now() + 7 * 86_400_000),
      scope: [],
    });
    const token = new URL(granted.acceptUrl).searchParams.get("token");
    const accepted = await acceptAuditorAccessGrant({ grantId: granted.grantId, token: token!, inviteeName: "Pat Auditor" });
    const auditor = await auditorContext(accepted.organizationId, accepted.userId);
    const home = await getAuditorHome(auditor);
    expect(home.engagement.engagementNumber).toBe(engagement.engagementNumber);
    const view = await viewRequestWithEvidence(auditor, request.requestNumber);
    expect(view.evidence.map((e) => e.evidenceNumber)).toEqual([linked.evidenceNumber]);
    expect(view.evidence.some((e) => e.evidenceNumber === other.evidenceNumber)).toBe(false);

    const reads = await getDb().auditEvent.count({
      where: { organizationId: org.organizationId, action: "auditor.read", actorId: auditor.userId },
    });
    expect(reads).toBeGreaterThanOrEqual(2);
  });

  it("refuses expired grants and staff-only mutations for auditors", async () => {
    const org = await createTestOrg("G30 refuse");
    const staff = await org.user("staff", [RoleKey.INTERNAL_AUDITOR]);
    const engagement = await createAuditEngagement(staff, {
      name: "Other engagement",
      auditType: "INTERNAL",
      scopeDescription: "Internal audit of change management for the year.",
      auditorFirm: "Internal audit",
      ownerId: staff.userId,
      periodStart: "2026-01-01",
      periodEnd: "2026-12-31",
    });
    const granted = await createAuditorAccessGrant(staff, {
      engagementNumber: engagement.engagementNumber,
      inviteeEmail: `expired-${randomUUID()}@example.test`,
      validFrom: new Date(Date.now() - 14 * 86_400_000),
      validUntil: new Date(Date.now() - 86_400_000),
      scope: [],
    });
    const token = new URL(granted.acceptUrl).searchParams.get("token");
    await expect(
      acceptAuditorAccessGrant({ grantId: granted.grantId, token: token!, inviteeName: "Late Auditor" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const auditor = await auditorContext(org.organizationId, staff.userId);
    await expect(
      createAuditEngagement(auditor, {
        name: "Nope",
        auditType: "INTERNAL",
        scopeDescription: "Auditors cannot create engagements in this integration test.",
        auditorFirm: "N/A",
        ownerId: staff.userId,
        periodStart: "2026-01-01",
        periodEnd: "2026-12-31",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("refuses audit engagement list and readiness metrics without audit.engagement.view", async () => {
    const org = await createTestOrg("G30 view refuse");
    const staff = await org.user("staff", [RoleKey.INTERNAL_AUDITOR]);
    await createAuditEngagement(staff, {
      name: "Scope for view refusal",
      auditType: "INTERNAL",
      scopeDescription: "Engagement used to prove read roles are enforced on list and metrics.",
      auditorFirm: "Internal audit",
      ownerId: staff.userId,
      periodStart: "2026-01-01",
      periodEnd: "2026-12-31",
    });
    for (const role of [RoleKey.BOARD_VIEWER, RoleKey.READ_ONLY_USER, RoleKey.VENDOR_MANAGER] as const) {
      const denied = await org.user(`denied-${role}`, [role]);
      await expect(listAuditEngagements(denied, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(getAuditEngagementOverview(denied, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  });

  it("auditor cannot view requests on another engagement", async () => {
    const org = await createTestOrg("G30 isolation");
    const staff = await org.user("staff", [RoleKey.INTERNAL_AUDITOR]);
    const e1 = await createAuditEngagement(staff, {
      name: "Engagement A",
      auditType: "EXTERNAL",
      scopeDescription: "First engagement scope for isolation testing in G30.",
      auditorFirm: "Firm A",
      ownerId: staff.userId,
      periodStart: "2026-01-01",
      periodEnd: "2026-12-31",
    });
    const e2 = await createAuditEngagement(staff, {
      name: "Engagement B",
      auditType: "EXTERNAL",
      scopeDescription: "Second engagement scope for isolation testing in G30.",
      auditorFirm: "Firm B",
      ownerId: staff.userId,
      periodStart: "2026-01-01",
      periodEnd: "2026-12-31",
    });
    const r2 = await createAuditRequest(staff, {
      engagementNumber: e2.engagementNumber,
      title: "Secret pack",
      description: "Evidence pack that belongs only to engagement B.",
      ownerId: staff.userId,
      dueOn: "2026-07-01",
    });
    const grantA = await createAuditorAccessGrant(staff, {
      engagementNumber: e1.engagementNumber,
      inviteeEmail: `iso-${randomUUID()}@example.test`,
      validUntil: new Date(Date.now() + 5 * 86_400_000),
      scope: [],
    });
    const token = new URL(grantA.acceptUrl).searchParams.get("token");
    const accepted = await acceptAuditorAccessGrant({ grantId: grantA.grantId, token: token!, inviteeName: "Scoped Auditor" });
    const auditor = await auditorContext(accepted.organizationId, accepted.userId);
    await expect(viewRequestWithEvidence(auditor, r2.requestNumber)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});