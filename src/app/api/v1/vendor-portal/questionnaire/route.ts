import { NextResponse } from "next/server";
import { apiHandler } from "@/server/api";
import { getVendorPortalQuestionnaire } from "@/server/domains/vendor/portal/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const data = await getVendorPortalQuestionnaire(ctx);
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  });
}