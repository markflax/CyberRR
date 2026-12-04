import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_SKEW_MS = 5 * 60 * 1000;

export interface WebhookHeaders {
  signature: string | null;
  timestamp: string | null;
  nonce: string | null;
}

export function parseWebhookHeaders(headers: Headers): WebhookHeaders {
  return {
    signature: headers.get("x-cyberrr-signature"),
    timestamp: headers.get("x-cyberrr-timestamp"),
    nonce: headers.get("x-cyberrr-nonce"),
  };
}

/**
 * Verifies HMAC-SHA256 over `${timestamp}.${nonce}.${body}` using the shared secret.
 * Returns a refusal message suitable for clients, or null when valid.
 */
export function verifyWebhookSignature(secret: string, body: string, hdr: WebhookHeaders, now: Date): string | null {
  if (!hdr.signature?.startsWith("sha256=") || !hdr.timestamp || !hdr.nonce) return "The webhook signature is missing or invalid.";
  const ts = Number(hdr.timestamp);
  if (!Number.isFinite(ts)) return "The webhook timestamp is invalid.";
  if (Math.abs(now.getTime() - ts) > MAX_SKEW_MS) return "The webhook timestamp is too old.";
  const expected = createHmac("sha256", secret).update(`${hdr.timestamp}.${hdr.nonce}.${body}`).digest("hex");
  const provided = hdr.signature.slice("sha256=".length);
  try {
    const a = Buffer.from(expected, "hex");
    const b = Buffer.from(provided, "hex");
    if (a.length !== b.length || !timingSafeEqual(a, b)) return "The webhook signature does not match.";
  } catch {
    return "The webhook signature does not match.";
  }
  return null;
}