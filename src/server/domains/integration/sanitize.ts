const SENSITIVE_KEY = /secret|password|token|credential|authorization/i;

/** Removes values that might be secrets before writing audit JSON. */
export function sanitizeAuditValues(values: Record<string, unknown> | null | undefined): Record<string, unknown> | undefined {
  if (!values) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    if (SENSITIVE_KEY.test(k)) {
      out[k] = "[redacted]";
    } else if (v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = sanitizeAuditValues(v as Record<string, unknown>) ?? {};
    } else {
      out[k] = v;
    }
  }
  return out;
}