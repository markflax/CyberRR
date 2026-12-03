/**
 * Cross-site request check for API routes that change data. The session cookie is
 * SameSite-protected, but a mutating route also refuses any request that a browser reports as
 * coming from another site. Pure, so it is unit tested.
 */

const SAFE_METHODS = ["GET", "HEAD", "OPTIONS"];

export interface OriginCheckInput {
  method: string;
  /** The Origin request header, if any. */
  origin: string | null;
  /** The Sec-Fetch-Site request header, if any. */
  secFetchSite: string | null;
  /** Origins this application is served from. */
  ownOrigins: readonly string[];
}

/** Why the request must be refused, or null when it may proceed. Safe methods are never refused here. */
export function crossSiteProblem(input: OriginCheckInput): string | null {
  if (SAFE_METHODS.includes(input.method.toUpperCase())) return null;
  if (input.secFetchSite) {
    return input.secFetchSite === "same-origin" ? null : "This request came from another site and was refused.";
  }
  if (input.origin) {
    return input.ownOrigins.includes(input.origin) ? null : "This request came from another site and was refused.";
  }
  return "This request must be made from the application.";
}

/** The origins of this request's URL and of NEXTAUTH_URL, which covers a deployment behind a TLS-terminating proxy. */
export function ownOrigins(requestUrl: string, configuredUrl: string | undefined): string[] {
  const origins = new Set<string>([new URL(requestUrl).origin]);
  if (configuredUrl) {
    try {
      origins.add(new URL(configuredUrl).origin);
    } catch {
      // An unusable NEXTAUTH_URL adds nothing; the request's own origin still applies.
    }
  }
  return [...origins];
}
