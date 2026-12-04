import { NextResponse } from "next/server";
import { apiHandler } from "@/server/api";
import { createEvidence } from "@/server/domains/evidence/service";
import { findVendorForEvidence } from "@/server/domains/vendor/service";
import { getVendorDueDiligenceWorkspace } from "@/server/domains/vendor/due-diligence/service";
import { EVIDENCE_UPLOAD_FIELDS } from "@/server/domains/evidence/schemas";
import { parseUpload } from "@/server/files/multipart";
import { getDb } from "@/server/db";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ vendorNumber: string }> };

export async function GET(request: Request, { params }: Context) {
  const { vendorNumber } = await params;
  return apiHandler(request, async (ctx) => {
    const workspace = await getVendorDueDiligenceWorkspace(ctx, vendorNumber);
    return NextResponse.json({ data: workspace.documents, meta: { hidden: workspace.hiddenCount } }, { headers: { "Cache-Control": "no-store" } });
  });
}

export async function POST(request: Request, { params }: Context) {
  const { vendorNumber } = await params;
  return apiHandler(request, async (ctx) => {
    const vendor = await findVendorForEvidence(getDb(), ctx, { vendorNumber });
    const { fields, file } = await parseUpload(request, EVIDENCE_UPLOAD_FIELDS);
    const created = await createEvidence(ctx, { type: "VENDOR", id: vendor.id }, { ...fields, contentKind: "FILE" }, file);
    return NextResponse.json({ data: created }, { status: 201, headers: { "Cache-Control": "no-store" } });
  });
}