/** Lifecycle status shown on Admin → Integrations for each named connector. */
export type IntegrationCatalogStatus = "NOT_BUILT" | "INTERFACE_ONLY" | "BUILT_UNVERIFIED" | "VERIFIED";

export interface IntegrationCatalogEntry {
  key: string;
  name: string;
  category: string;
  description: string;
  status: IntegrationCatalogStatus;
  /** ISO date when verified against a real tenant or feed, if applicable. */
  verifiedOn?: string;
  /** Environment flag that must be true before sync (M10). */
  enableFlagEnv?: string;
  readOnly: boolean;
}

export interface SyncSummary {
  created: number;
  updated: number;
  unchanged: number;
  source: string;
  observedAt: string;
}

import type { FetchLike } from "@/server/domains/notification/channels";
export type { FetchLike };