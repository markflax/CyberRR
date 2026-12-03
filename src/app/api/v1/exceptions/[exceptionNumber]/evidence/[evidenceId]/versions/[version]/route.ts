import { apiHandler } from "@/server/api";
import { readEvidenceFile } from "@/server/domains/evidence/service";
import { evidenceFileResponse } from "@/server/files/response";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ exceptionNumber: string; evidenceId: string; version: string }> };

/** Downloads one file version of a document linked to the exception. */
export async function GET(request: Request, { params }: Context) {
  const { exceptionNumber, evidenceId, version } = await params;
  return apiHandler(request, async (ctx) => evidenceFileResponse(await readEvidenceFile(ctx, { scope: { type: "EXCEPTION", label: exceptionNumber }, evidenceId, version })));
}
