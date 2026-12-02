import type { NextAuthOptions } from "next-auth";
import AzureADProvider from "next-auth/providers/azure-ad";
import CredentialsProvider from "next-auth/providers/credentials";
import { getDb } from "@/server/db";
import { authConfigProblems, devLoginEnabled, entraConfig } from "./config";

declare module "next-auth" {
  interface Session {
    userId?: string;
  }
}
declare module "next-auth/jwt" {
  interface JWT {
    userId?: string;
  }
}

function providers(): NextAuthOptions["providers"] {
  const list: NextAuthOptions["providers"] = [];
  const entra = entraConfig();
  if (entra) {
    // MFA and conditional access are enforced by Entra ID policy, not by this application.
    list.push(AzureADProvider({ clientId: entra.clientId, clientSecret: entra.clientSecret, tenantId: entra.tenantId }));
  }
  if (devLoginEnabled()) {
    list.push(
      CredentialsProvider({
        id: "dev",
        name: "Development sign-in",
        credentials: { email: { label: "Email", type: "email" } },
        async authorize(credentials) {
          if (!devLoginEnabled()) return null;
          const email = credentials?.email?.trim().toLowerCase();
          if (!email) return null;
          const user = await getDb().user.findFirst({ where: { email, isActive: true } });
          return user ? { id: user.id, email: user.email, name: user.name } : null;
        },
      }),
    );
  }
  return list;
}

export function buildAuthOptions(): NextAuthOptions {
  const problems = authConfigProblems();
  if (problems.length > 0) throw new Error(`Authentication is misconfigured: ${problems.join(" ")}`);
  return {
    session: { strategy: "jwt", maxAge: 8 * 60 * 60 },
    pages: { signIn: "/login", error: "/login" },
    providers: providers(),
    callbacks: {
      /**
       * Entra ID users must already exist in the platform; there is no just-in-time provisioning.
       * The Entra object id is bound to the user on first sign-in and must match afterwards.
       */
      async signIn({ account, profile, user }) {
        if (account?.provider !== "azure-ad") return true;
        const oid = (profile as { oid?: string } | undefined)?.oid;
        const email = (user.email ?? "").toLowerCase();
        if (!oid || !email) return false;
        const db = getDb();
        const existing = await db.user.findFirst({ where: { OR: [{ entraObjectId: oid }, { email }], isActive: true } });
        if (!existing) return false;
        if (existing.entraObjectId && existing.entraObjectId !== oid) return false;
        if (!existing.entraObjectId) await db.user.update({ where: { id: existing.id }, data: { entraObjectId: oid } });
        user.id = existing.id;
        return true;
      },
      jwt({ token, user }) {
        if (user?.id) token.userId = user.id;
        return token;
      },
      session({ session, token }) {
        session.userId = token.userId;
        return session;
      },
    },
  };
}
