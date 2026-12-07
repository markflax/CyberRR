import { createHash } from "node:crypto";
import type { AnalyticsAlertSignal } from "@/generated/prisma/enums";
import type { AlertSourceRef } from "./types";

export function alertFingerprint(signalKey: AnalyticsAlertSignal, sources: readonly AlertSourceRef[]): string {
  const parts = [...sources]
    .map((s) => `${s.kind}:${s.id}`)
    .sort((a, b) => a.localeCompare(b));
  return createHash("sha256").update(`${signalKey}|${parts.join("|")}`).digest("hex").slice(0, 40);
}