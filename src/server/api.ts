import { isPathAllowedForEnabledModules } from "@/lib/modules";
import { NextResponse } from "next/server";
import { getOptionalContext } from "@/server/auth/session";
import type { RequestContext } from "@/server/authz/authorize";
import { EXTERNAL_ROLES } from "@/server/authz/permissions";
import { AppError, HTTP_STATUS, forbidden, validation } from "@/server/errors";
import { crossSiteProblem, ownOrigins } from "@/server/request-origin";

/**
 * Wrapper for every /api/v1 route handler. Before anything else it refuses a request that a
 * browser reports as cross-site when the method changes data (anything but GET, HEAD, OPTIONS).
 * Then it resolves the caller from the session, maps domain errors to HTTP status codes and
 * never returns internal error detail to the client.
 */
export async function apiHandler(request: Request, fn: (ctx: RequestContext) => Promise<Response>): Promise<Response> {
  try {
    const refusal = crossSiteProblem({
      method: request.method,
      origin: request.headers.get("origin"),
      secFetchSite: request.headers.get("sec-fetch-site"),
      ownOrigins: ownOrigins(request.url, process.env.NEXTAUTH_URL),
    });
    if (refusal) throw forbidden(refusal);
    const ctx = await getOptionalContext();
    if (!ctx) return problem(401, "UNAUTHENTICATED", "Sign in to use this endpoint.");
    const path = new URL(request.url).pathname;
    if (!isPathAllowedForEnabledModules(path)) return problem(404, "NOT_FOUND", "This endpoint is not available.");
    const portalApi = path.startsWith("/api/v1/vendor-portal") || path.startsWith("/api/v1/auditor-portal");
    if (!portalApi && ctx.roles.length > 0 && ctx.roles.every((r) => EXTERNAL_ROLES.includes(r))) {
      return problem(403, "FORBIDDEN", "You do not have access to this endpoint.");
    }
    return await fn(ctx);
  } catch (error) {
    if (error instanceof AppError) return problem(HTTP_STATUS[error.code], error.code, error.message, error.issues);
    console.error(JSON.stringify({ level: "error", event: "api.failed", message: error instanceof Error ? error.message : "unknown" }));
    return problem(500, "INTERNAL", "The request could not be completed.");
  }
}

function problem(status: number, code: string, message: string, issues: unknown[] = []) {
  return NextResponse.json({ error: { code, message, issues } }, { status, headers: { "Cache-Control": "no-store" } });
}

export function searchParamsObject(request: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of new URL(request.url).searchParams) if (v !== "") out[k] = v;
  return out;
}

/**
 * Reads a request body of at most `maxBytes`, counting as it streams so a body without a
 * Content-Length cannot exceed the limit either.
 */
export async function readBoundedBody(
  request: Request,
  maxBytes: number,
  tooLarge: () => Error = () => validation("The upload is larger than the 10 MB limit.", [{ path: "file", message: "The file is too large." }]),
): Promise<Buffer> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge();
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
