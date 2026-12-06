import { NextResponse } from "next/server";
import { acceptAuditorAccessGrant } from "@/server/domains/audit-engagement/portal/service";
import { AppError, HTTP_STATUS } from "@/server/errors";
import { crossSiteProblem, ownOrigins } from "@/server/request-origin";

export const dynamic = "force-dynamic";

/** Public accept endpoint (token in body). Session is created through normal sign-in after accept. */
export async function POST(request: Request) {
  try {
    const refusal = crossSiteProblem({
      method: request.method,
      origin: request.headers.get("origin"),
      secFetchSite: request.headers.get("sec-fetch-site"),
      ownOrigins: ownOrigins(request.url, process.env.NEXTAUTH_URL),
    });
    if (refusal) {
      return NextResponse.json({ error: { code: "FORBIDDEN", message: refusal } }, { status: 403 });
    }
    const body = (await request.json()) as unknown;
    const data = await acceptAuditorAccessGrant(body);
    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, issues: error.issues ?? [] } },
        { status: HTTP_STATUS[error.code], headers: { "Cache-Control": "no-store" } },
      );
    }
    console.error(JSON.stringify({ level: "error", event: "auditor_portal.accept_failed" }));
    return NextResponse.json({ error: { code: "INTERNAL", message: "The request could not be completed." } }, { status: 500 });
  }
}