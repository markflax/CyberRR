import { forbidden } from "@/server/errors";

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

/**
 * Simple in-process rate limit for portal mutations. Single-instance only; documented in SECURITY.md.
 */
export function assertPortalRateLimit(userId: string, action: string, limit = 60, windowMs = 60_000, now = Date.now()): void {
  const key = `${userId}:${action}`;
  const bucket = buckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  bucket.count += 1;
  if (bucket.count > limit) throw forbidden("Too many requests. Wait a moment and try again.");
}