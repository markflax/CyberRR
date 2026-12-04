/**
 * Exponential backoff with full jitter (AWS style). Pure: no I/O.
 * @returns wait time in milliseconds before attempt `attempt` (1-based).
 */
export function backoffMs(attempt: number, baseMs = 500, capMs = 60_000): number {
  const exp = Math.min(capMs, baseMs * 2 ** Math.max(0, attempt - 1));
  return Math.floor(Math.random() * exp);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}