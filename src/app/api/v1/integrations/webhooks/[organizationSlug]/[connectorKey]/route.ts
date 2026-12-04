import { NextResponse } from "next/server";
import { readBoundedBody } from "@/server/api";
import { acceptIntegrationWebhook } from "@/server/domains/integration/service";

/** Inbound integration webhooks (HMAC verified, no session). */
export async function POST(request: Request, context: { params: Promise<{ organizationSlug: string; connectorKey: string }> }) {
  const { organizationSlug, connectorKey } = await context.params;
  const body = (await readBoundedBody(request, 1_048_576)).toString("utf8");
  const result = await acceptIntegrationWebhook({
    organizationSlug,
    connectorKey,
    body,
    headers: request.headers,
    now: new Date(),
  });
  return NextResponse.json({ message: result.message }, { status: result.status, headers: { "Cache-Control": "no-store" } });
}