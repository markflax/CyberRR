import { NextResponse } from "next/server";
import { apiHandler } from "@/server/api";
import { addEvidenceVersion } from "@/server/domains/evidence/service";
import { EVIDENCE_UPLOAD_FIELDS } from "@/server/domains/evidence/schemas";
import { parseUpload } from "@/server/files/multipart";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ evidenceId: string }> };

/**
 * Uploads a file as the next version of a document. multipart/form-data with `file`, `rowVersion`
 * and `changeNote`; `subjectType` and `subjectId` address it through a linked record, otherwise the
 * caller needs evidence.manage on the document.
 */
export async function POST(request: Request, { params }: Context) {
  const { evidenceId } = await params;
  return apiHandler(request, async (ctx) => {
    const { fields, file } = await parseUpload(request, EVIDENCE_UPLOAD_FIELDS);
    const scope = fields.subjectType || fields.subjectId ? { type: fields.subjectType, id: fields.subjectId } : undefined;
    const added = await addEvidenceVersion(ctx, evidenceId, { ...fields, contentKind: "FILE" }, file, { scope });
    return NextResponse.json({ data: added }, { status: 201, headers: { "Cache-Control": "no-store" } });
  });
}
