import { requirePermission, exceptionVisibilityWhere, type RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { validOnPeriodWhere } from "@/server/domains/exception/filters";
import { parse, toDate, isoDate } from "@/server/validation";
import { z } from "zod";

const asOfSchema = z.object({
  date: isoDate,
});

/** Count exceptions whose authorization periods covered `date`, with the caller's visibility. */
export async function countExceptionsValidOn(ctx: RequestContext, raw: unknown): Promise<{ date: Date; count: number }> {
  requirePermission(ctx, "exception.view");
  const { date: dateInput } = parse(asOfSchema, raw);
  const asOf = toDate(dateInput);
  const count = await getDb().exception.count({
    where: { AND: [exceptionVisibilityWhere(ctx), validOnPeriodWhere(asOf)] },
  });
  return { date: asOf, count };
}

/** Record versions created on or before end of `day` (UTC), newest first. */
export async function listRecordVersionsAsOf(ctx: RequestContext, raw: unknown) {
  requirePermission(ctx, "audit.view");
  const { date: dateInput } = parse(asOfSchema, raw);
  const asOf = toDate(dateInput);
  const end = new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate(), 23, 59, 59, 999));
  const versions = await getDb().recordVersion.findMany({
    where: { organizationId: ctx.organizationId, createdAt: { lte: end } },
    select: { id: true, subjectType: true, version: true, createdAt: true, contentSha256: true },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  return { date: asOf, versions };
}