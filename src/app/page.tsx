import { redirect } from "next/navigation";
import type { RoleKey } from "@/generated/prisma/enums";
import { getContext } from "@/server/auth/session";

const EXECUTIVE_LANDING: RoleKey[] = ["EXECUTIVE", "BOARD_VIEWER", "CISO"];

export default async function Home() {
  const ctx = await getContext();
  if (ctx.roles.includes("VENDOR_RESPONDENT") && !ctx.roles.some((r) => !["VENDOR_RESPONDENT", "EXTERNAL_AUDITOR"].includes(r))) {
    redirect("/vendor-portal");
  }
  if (ctx.roles.some((r) => EXECUTIVE_LANDING.includes(r))) redirect("/reporting");
  redirect("/workspace");
}