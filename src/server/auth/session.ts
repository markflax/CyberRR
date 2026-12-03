import { randomUUID } from "node:crypto";
import { getServerSession } from "next-auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { RequestContext } from "@/server/authz/authorize";
import { getDb } from "@/server/db";
import { assertDatabaseProtections } from "@/server/db-protections";
import { loadUserScope } from "@/server/domains/user/service";
import { buildAuthOptions } from "./options";

/**
 * Resolves the caller for the current request, or null when there is no valid session.
 *
 * The session token only identifies the user. Organization, active status, roles and scope are read
 * from the database on every request, so deactivating a user or removing a role takes effect
 * immediately rather than when the token expires.
 */
export const getOptionalContext = cache(async (): Promise<RequestContext | null> => {
  // No page, server action or API call proceeds against a database without its safeguards.
  await assertDatabaseProtections();
  const session = await getServerSession(buildAuthOptions());
  if (!session?.userId) return null;
  const user = await getDb().user.findFirst({
    where: { id: session.userId, isActive: true },
    include: { roles: { select: { role: true } } },
  });
  if (!user) return null;
  const correlationId = (await headers()).get("x-correlation-id") ?? randomUUID();
  return {
    userId: user.id,
    organizationId: user.organizationId,
    roles: user.roles.map((r) => r.role),
    scope: await loadUserScope(getDb(), user.organizationId, user.id),
    name: user.name,
    email: user.email,
    correlationId,
  };
});

/** For pages and server actions: redirects to sign-in when there is no valid session. */
export async function getContext(): Promise<RequestContext> {
  const ctx = await getOptionalContext();
  if (!ctx) redirect("/login");
  return ctx;
}
