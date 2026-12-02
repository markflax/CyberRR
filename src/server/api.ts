import { NextResponse } from "next/server";
import { getOptionalContext } from "@/server/auth/session";
import type { RequestContext } from "@/server/authz/authorize";
import { AppError, HTTP_STATUS } from "@/server/errors";

/**
 * Wrapper for /api/v1 route handlers: resolves the caller from the session, maps domain
 * errors to HTTP status codes and never returns internal error detail to the client.
 */
export async function apiHandler(fn: (ctx: RequestContext) => Promise<Response>): Promise<Response> {
  try {
    const ctx = await getOptionalContext();
    if (!ctx) return problem(401, "UNAUTHENTICATED", "Sign in to use this endpoint.");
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