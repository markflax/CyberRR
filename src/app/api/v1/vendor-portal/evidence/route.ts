import { NextResponse } from "next/server";
import { apiHandler } from "@/server/api";
import { EVIDENCE_UPLOAD_FIELDS } from "@/server/domains/evidence/schemas";
import { uploadVendorPortalEvidence } from "@/server/domains/vendor/portal/service";
import { parseUpload } from "@/server/files/multipart";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return apiHandler(request, async (ctx) => {
    const { fields, file } = await parseUpload(request, EVIDENCE_UPLOAD_FIELDS);
    const data = await uploadVendorPortalEvidence(ctx, file, fields);
    return NextResponse.json({ data }, { status: 201, headers: { "Cache-Control": "no-store" } });
  });
}