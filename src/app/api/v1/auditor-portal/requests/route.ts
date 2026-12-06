import { NextResponse } from "next/server";
import { apiHandler } from "@/server/api";
import { listEngagementRequestsForAuditor } from "@/server/domains/audit-engagement/portal/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const data = await listEngagementRequestsForAuditor(ctx);
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  });
}