/** External auditor portal (G30). Off by default until operators set the flag after security review. */
export function auditorAccessEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.AUDITOR_ACCESS_ENABLED?.toLowerCase() === "true";
}