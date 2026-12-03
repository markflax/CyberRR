import { NextResponse } from "next/server";
import { apiHandler, searchParamsObject } from "@/server/api";
import { listExceptions } from "@/server/domains/exception/service";

export const dynamic = "force-dynamic";

/** Paginated exception register. Same filters, authorization and visibility rules as the register page. */
export async function GET(request: Request) {
  return apiHandler(request, async (ctx) => {
    const { rows, total, page, pageSize, sort, dir } = await listExceptions(ctx, searchParamsObject(request));
    return NextResponse.json({ data: rows, meta: { total, page, pageSize, sort, dir } }, { headers: { "Cache-Control": "no-store" } });
  });
}
