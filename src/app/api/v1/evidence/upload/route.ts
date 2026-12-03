import { NextResponse } from "next/server";
import { apiHandler } from "@/server/api";
import { createEvidenceForRecord } from "@/server/domains/evidence/service";
import { EVIDENCE_UPLOAD_FIELDS } from "@/server/domains/evidence/schemas";
import { parseUpload } from "@/server/files/multipart";

export const dynamic = "force-dynamic";

/** Uploads a file as a new document on a record. multipart/form-data with `file`, `subjectType`, `subjectId` and the document fields. */
export async function POST(request: Request) {
  return apiHandler(request, async (ctx) => {
    const { fields, file } = await parseUpload(request, EVIDENCE_UPLOAD_FIELDS);
    const created = await createEvidenceForRecord(ctx, { ...fields, contentKind: "FILE" }, file);
    return NextResponse.json({ data: created }, { status: 201, headers: { "Cache-Control": "no-store" } });
  });
}
