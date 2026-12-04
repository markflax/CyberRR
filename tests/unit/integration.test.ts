import { describe, expect, it } from "vitest";
import { backoffMs } from "@/server/domains/integration/backoff";
import { contentHash, dailySyncIdempotencyKey } from "@/server/domains/integration/dedupe";
import { INTEGRATION_CATALOG, statusLabel } from "@/server/domains/integration/registry";
import { sanitizeAuditValues } from "@/server/domains/integration/sanitize";
import { parseWebhookHeaders, verifyWebhookSignature } from "@/server/domains/integration/webhook";
import { createHmac } from "node:crypto";

describe("integration backoff and dedupe", () => {
  it("caps exponential backoff", () => {
    expect(backoffMs(1, 1000, 5000)).toBeLessThan(5000);
    expect(backoffMs(10, 1000, 5000)).toBeLessThan(5000);
  });

  it("builds a stable daily idempotency key", () => {
    const day = new Date("2026-12-04T15:00:00.000Z");
    expect(dailySyncIdempotencyKey("cisa_kev", day)).toBe("cisa_kev:2026-12-04");
  });

  it("hashes content deterministically", () => {
    expect(contentHash({ a: 1 })).toBe(contentHash({ a: 1 }));
    expect(contentHash({ a: 1 })).not.toBe(contentHash({ a: 2 }));
  });
});

describe("webhook signature verification", () => {
  const secret = "test-secret";
  const body = '{"vulnerabilities":[]}';
  const ts = String(Date.now());
  const nonce = "nonce-1";
  const sig = `sha256=${createHmac("sha256", secret).update(`${ts}.${nonce}.${body}`).digest("hex")}`;

  it("accepts a valid signature", () => {
    const headers = new Headers({
      "x-cyberrr-signature": sig,
      "x-cyberrr-timestamp": ts,
      "x-cyberrr-nonce": nonce,
    });
    expect(verifyWebhookSignature(secret, body, parseWebhookHeaders(headers), new Date(Number(ts)))).toBeNull();
  });

  it("refuses a bad signature", () => {
    const headers = new Headers({
      "x-cyberrr-signature": "sha256=deadbeef",
      "x-cyberrr-timestamp": ts,
      "x-cyberrr-nonce": nonce,
    });
    expect(verifyWebhookSignature(secret, body, parseWebhookHeaders(headers), new Date(Number(ts)))).toMatch(/match/);
  });
});

describe("audit sanitization", () => {
  it("redacts sensitive keys", () => {
    expect(sanitizeAuditValues({ clientSecret: "x", counts: 1 })).toEqual({ clientSecret: "[redacted]", counts: 1 });
  });
});

describe("integration catalog", () => {
  it("lists CISA KEV as built and file import as verified", () => {
    const cisa = INTEGRATION_CATALOG.find((e) => e.key === "cisa_kev");
    expect(cisa?.status).toBe("BUILT_UNVERIFIED");
    expect(statusLabel(cisa!.status)).toBe("Built, not verified");
    const file = INTEGRATION_CATALOG.find((e) => e.key === "file_import");
    expect(file?.status).toBe("VERIFIED");
  });
});