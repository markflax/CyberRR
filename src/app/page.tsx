import { redirect } from "next/navigation";
import type { RoleKey } from "@/generated/prisma/enums";
import { getContext } from "@/server/auth/session";

const EXECUTIVE_LANDING: RoleKey[] = ["EXECUTIVE", "CISO"];
const BOARD_LANDING: RoleKey[] = ["BOARD_VIEWER"];

export default async function Home() {
  const ctx = await getContext();
  if (ctx.roles.includes("VENDOR_RESPONDENT") && !ctx.roles.some((r) => !["VENDOR_RESPONDENT", "EXTERNAL_AUDITOR"].includes(r))) {
    redirect("/vendor-portal");
  }
  if (ctx.roles.some((r) => BOARD_LANDING.includes(r))) redirect("/reporting/board");
  if (ctx.roles.some((r) => EXECUTIVE_LANDING.includes(r))) redirect("/reporting");
  redirect("/workspace");
}