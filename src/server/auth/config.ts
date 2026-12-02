type Env = Record<string, string | undefined>;

/**
 * Development sign-in lets a developer pick a seeded persona without a password.
 * It is available only when explicitly enabled AND the process is not running in production mode.
 */
export function devLoginEnabled(env: Env = process.env): boolean {
  return env.AUTH_DEV_LOGIN === "true" && env.NODE_ENV !== "production";
}

export function entraConfig(env: Env = process.env): { tenantId: string; clientId: string; clientSecret: string } | null {
  const { ENTRA_TENANT_ID: tenantId, ENTRA_CLIENT_ID: clientId, ENTRA_CLIENT_SECRET: clientSecret } = env;
  if (!tenantId || !clientId || !clientSecret) return null;
  return { tenantId, clientId, clientSecret };
}

/** Configuration problems that must stop a production deployment. */
export function authConfigProblems(env: Env = process.env): string[] {
  const problems: string[] = [];
  if (env.NODE_ENV === "production") {
    if (env.AUTH_DEV_LOGIN === "true") problems.push("AUTH_DEV_LOGIN must not be enabled in production.");
    if (!env.NEXTAUTH_SECRET || env.NEXTAUTH_SECRET.length < 32) problems.push("NEXTAUTH_SECRET must be set to at least 32 characters.");
    if (!entraConfig(env)) problems.push("Microsoft Entra ID is not configured; no sign-in method is available.");
  }
  return problems;
}
