import { isPathAllowedForEnabledModules } from "@/lib/modules";
import { getToken } from "next-auth/jwt";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Runs before every matched request.
 * 1. Assigns a correlation identifier used in audit events and logs.
 * 2. Sets a nonce-based Content Security Policy.
 * 3. Sends unauthenticated visitors to sign-in. This is a convenience gate only:
 *    authorization is enforced again, per record, in the server domain layer.
 */
const PUBLIC_PATHS = [
  "/login",
  "/api/auth",
  "/api/v1/health",
  "/vendor-portal/accept",
  "/api/v1/vendor-portal/accept",
  "/auditor-portal/accept",
  "/api/v1/auditor-portal/accept",
];

function contentSecurityPolicy(nonce: string): string {
  const dev = process.env.NODE_ENV !== "production";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // Inline style attributes are used by the framework; scripts remain nonce-restricted.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self'${dev ? " ws: wss:" : ""}`,
    "form-action 'self' https://login.microsoftonline.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join("; ");
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const nonce = btoa(crypto.randomUUID());
  const csp = contentSecurityPolicy(nonce);
  const correlationId = crypto.randomUUID();

  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!isPublic) {
    const token = await getToken({ req: request, secret: process.env.NEXTAUTH_SECRET });
    if (!token?.userId) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json(
          { error: { code: "UNAUTHENTICATED", message: "Sign in to use this API.", correlationId } },
          { status: 401, headers: { "x-correlation-id": correlationId } },
        );
      }
      const login = new URL("/login", request.url);
      if (pathname !== "/") login.searchParams.set("callbackUrl", pathname + request.nextUrl.search);
      return NextResponse.redirect(login);
    }
    if (!isPathAllowedForEnabledModules(pathname)) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json(
          { error: { code: "NOT_FOUND", message: "This endpoint is not available.", correlationId } },
          { status: 404, headers: { "x-correlation-id": correlationId } },
        );
      }
      return NextResponse.rewrite(new URL("/not-found", request.url), { headers: { "x-correlation-id": correlationId } });
    }
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("x-correlation-id", correlationId);
  requestHeaders.set("content-security-policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("content-security-policy", csp);
  response.headers.set("x-correlation-id", correlationId);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
