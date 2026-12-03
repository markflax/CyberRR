import { NextResponse } from "next/server";
import { apiHandler } from "@/server/api";
import { addEvidenceVersion } from "@/server/domains/evidence/service";
import { EVIDENCE_UPLOAD_FIELDS } from "@/server/domains/evidence/schemas";
import { parseUpload } from "@/server/files/multipart";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ exceptionNumber: string; evidenceId: string }> };

/** Uploads a file as the next version of a document. multipart/form-data with `file`, `rowVersion` and `changeNote`. */
export async function POST(request: Request, { params }: Context) {
  const { exceptionNumber, evidenceId } = await params;
  return apiHandler(request, async (ctx) => {
    const { fields, file } = await parseUpload(request, EVIDENCE_UPLOAD_FIELDS);
    const added = await addEvidenceVersion(ctx, evidenceId, { ...fields, contentKind: "FILE" }, file, { subjectLabel: exceptionNumber });
    return NextResponse.json({ data: added }, { status: 201, headers: { "Cache-Control": "no-store" } });
  });
}
