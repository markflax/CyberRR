import { NextResponse } from "next/server";
import { apiHandler, readBoundedBody } from "@/server/api";
import { validation } from "@/server/errors";
import { globalSearch } from "@/server/platform/search/service";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 2048;

/**
 * Global search across the record types the caller may see (ADR-028). POST with a JSON body
 * `{ "q": "..." }` rather than GET, so the query text never appears in a URL, browser history or
 * request logs. Same visibility as each type's register; hidden records are never returned or
 * counted. Not audited.
 */
export async function POST(request: Request) {
  return apiHandler(request, async (ctx) => {
    const body = await readBoundedBody(request, MAX_BODY_BYTES, () => validation("The search request is too large.", [{ path: "q", message: "Enter a shorter query." }]));
    let input: unknown;
    try {
      input = JSON.parse(body.toString("utf8"));
    } catch {
      throw validation("The request body must be JSON with a query.", [{ path: "q", message: "Enter a query." }]);
    }
    const result = await globalSearch(ctx, input);
    return NextResponse.json({ data: result }, { headers: { "Cache-Control": "no-store" } });
  });
}
