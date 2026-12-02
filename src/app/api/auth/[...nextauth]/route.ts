import NextAuth from "next-auth";
import { buildAuthOptions } from "@/server/auth/options";

type RouteContext = { params: Promise<{ nextauth: string[] }> };

async function handler(request: Request, context: RouteContext) {
  return NextAuth(buildAuthOptions())(request, context) as Promise<Response>;
}

export { handler as GET, handler as POST };
