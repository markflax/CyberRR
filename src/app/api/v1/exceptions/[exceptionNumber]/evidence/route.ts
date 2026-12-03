import { NextResponse } from "next/server";
import { apiHandler } from "@/server/api";
import { createEvidence, getExceptionEvidenceWorkspace } from "@/server/domains/evidence/service";
import { findExceptionIdByNumber } from "@/server/domains/exception/service";
import { EVIDENCE_UPLOAD_FIELDS } from "@/server/domains/evidence/schemas";
import { parseUpload } from "@/server/files/multipart";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ exceptionNumber: string }> };

/** The documents of an exception the caller can see, with version metadata. File contents are downloaded one version at a time. */
export async function GET(request: Request, { params }: Context) {
  const { exceptionNumber } = await params;
  return apiHandler(request, async (ctx) => {
    const workspace = await getExceptionEvidenceWorkspace(ctx, exceptionNumber);
    const data = workspace.documents.map((d) => ({
      id: d.id,
      role: d.role,
      title: d.title,
      description: d.description,
      labels: d.labels,
      classification: d.classification,
      required: d.required,
      legalHold: d.legalHold,
      retainUntil: d.retainUntil,
      superseded: d.supersededAt !== null,
      rowVersion: d.rowVersion,
      versions: d.versions.map((v) => ({
        version: v.version,
        contentKind: v.contentKind,
        fileName: v.fileName,
        mediaType: v.mediaType,
        sizeBytes: v.sizeBytes,
        sha256: v.sha256,
        scanStatus: v.scanStatus,
        externalUrl: v.externalUrl,
        changeNote: v.changeNote,
        createdAt: v.createdAt,
      })),
    }));
    return NextResponse.json(
      { data, meta: { hiddenAboveClearance: workspace.hiddenCount, completeness: workspace.completeness } },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

/** Uploads a file as a new document. multipart/form-data with `file` and the document fields (kind, title, and so on). */
export async function POST(request: Request, { params }: Context) {
  const { exceptionNumber } = await params;
  return apiHandler(request, async (ctx) => {
    const exceptionId = await findExceptionIdByNumber(ctx, exceptionNumber);
    const { fields, file } = await parseUpload(request, EVIDENCE_UPLOAD_FIELDS);
    const created = await createEvidence(ctx, { type: "EXCEPTION", id: exceptionId }, { ...fields, contentKind: "FILE" }, file);
    return NextResponse.json({ data: created }, { status: 201, headers: { "Cache-Control": "no-store" } });
  });
}
