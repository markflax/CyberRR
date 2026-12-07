import { NextResponse } from "next/server";
import { apiHandler, searchParamsObject } from "@/server/api";
import { listAnalyticsAlerts } from "@/server/domains/intelligence/alerts/service";

export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const params = searchParamsObject(request);
    const data = await listAnalyticsAlerts(ctx, {
      status: params.status,
      signalKey: params.signal,
    });
    return NextResponse.json({ data, meta: { count: data.length, methodology: "rule-based" } });
  });
}