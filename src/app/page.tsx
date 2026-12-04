import { redirect } from "next/navigation";
import type { RoleKey } from "@/generated/prisma/enums";
import { getContext } from "@/server/auth/session";

const EXECUTIVE_LANDING: RoleKey[] = ["EXECUTIVE", "BOARD_VIEWER", "CISO"];

export default async function Home() {
  const ctx = await getContext();
  if (ctx.roles.some((r) => EXECUTIVE_LANDING.includes(r))) redirect("/dashboard");
  redirect("/workspace");
}