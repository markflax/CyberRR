import { NextResponse } from "next/server";
import { apiHandler } from "@/server/api";
import { viewRequestWithEvidence } from "@/server/domains/audit-engagement/portal/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ requestNumber: string }> }) {
  const { requestNumber } = await params;
  return apiHandler(request, async (ctx) => {
    const data = await viewRequestWithEvidence(ctx, requestNumber);
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  });
}