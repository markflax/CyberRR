import { apiHandler } from "@/server/api";
import { readLibraryEvidenceFile } from "@/server/domains/evidence/service";
import { evidenceFileResponse } from "@/server/files/response";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ evidenceId: string; version: string }> };

/** Downloads one file version of a document visible in the evidence library. */
export async function GET(request: Request, { params }: Context) {
  const { evidenceId, version } = await params;
  return apiHandler(request, async (ctx) => evidenceFileResponse(await readLibraryEvidenceFile(ctx, { evidenceId, version })));
}
