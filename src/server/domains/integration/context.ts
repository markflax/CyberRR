import type { IntegrationConnection } from "@/generated/prisma/client";

/** Integration service identity for sync and webhook handling (actor type INTEGRATION). */
export const INTEGRATION_SERVICE_IDENTITY = "integration";

export interface IntegrationContext {
  organizationId: string;
  correlationId: string;
  connection: IntegrationConnection;
  observedAt: Date;
}