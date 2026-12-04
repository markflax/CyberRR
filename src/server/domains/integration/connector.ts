import type { Tx } from "@/server/db";
import type { IntegrationContext } from "./context";
import type { FetchLike, SyncSummary } from "./types";

export interface IntegrationConnector {
  readonly key: string;
  /** Pull remote data and persist under the integration service identity. */
  sync(ctx: IntegrationContext, tx: Tx, fetchImpl: FetchLike): Promise<SyncSummary>;
  /** Optional inbound webhook handler after signature verification. */
  handleWebhook?(ctx: IntegrationContext, tx: Tx, body: string): Promise<{ accepted: boolean; message: string }>;
}

const implementations = new Map<string, IntegrationConnector>();

export function registerConnector(connector: IntegrationConnector): void {
  implementations.set(connector.key, connector);
}

export function getConnector(key: string): IntegrationConnector | undefined {
  return implementations.get(key);
}

export function registeredConnectorKeys(): string[] {
  return [...implementations.keys()].sort();
}