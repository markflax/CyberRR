import { NextResponse } from "next/server";
import { apiHandler } from "@/server/api";
import { submitVendorPortalQuestionnaire } from "@/server/domains/vendor/portal/service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return apiHandler(request, async (ctx) => {
    const body = (await request.json()) as unknown;
    const data = await submitVendorPortalQuestionnaire(ctx, body);
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  });
}