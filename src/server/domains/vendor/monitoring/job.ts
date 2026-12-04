import { randomUUID } from "node:crypto";
import type { RequestContext } from "@/server/authz/authorize";
import type { Db } from "@/server/db";
import { loadUserScope } from "@/server/domains/user/service";
import { syncConcentrationReviewTasks, syncKevExposureSignals } from "./service";

async function schedulerActorForOrg(db: Db, organizationId: string): Promise<RequestContext | null> {
  const assignment = await db.roleAssignment.findFirst({
    where: { organizationId, role: { in: ["CISO", "CYBER_RISK_MANAGER", "VENDOR_MANAGER"] } },
    select: { userId: true },
    orderBy: { createdAt: "asc" },
  });
  if (!assignment) return null;
  const user = await db.user.findFirst({
    where: { id: assignment.userId, organizationId, isActive: true },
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
    correlationId: randomUUID(),
  };
}

export async function runVendorMonitoringJobs(db: Db, organizationId: string, now: Date) {
  const actor = await schedulerActorForOrg(db, organizationId);
  if (!actor) return { signalsCreated: 0, concentrationReviews: 0 };
  const kev = await syncKevExposureSignals(db, actor, now);
  const concentration = await syncConcentrationReviewTasks(actor, now);
  return { signalsCreated: kev.signalsCreated, concentrationReviews: concentration.created };
}