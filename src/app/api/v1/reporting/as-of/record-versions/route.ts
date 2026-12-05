import { NextResponse } from "next/server";
import { apiHandler } from "@/server/api";
import { listRecordVersionsAsOf } from "@/server/domains/reporting/as-of";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const date = new URL(request.url).searchParams.get("date");
    const result = await listRecordVersionsAsOf(ctx, { date });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  });
}