/** Vendor respondent portal (G26). Off by default until operators set the flag after security review (M8). */
export function vendorPortalEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.VENDOR_PORTAL_ENABLED?.toLowerCase() === "true";
}