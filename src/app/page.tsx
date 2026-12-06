import { redirect } from "next/navigation";
import type { RoleKey } from "@/generated/prisma/enums";
import { getContext } from "@/server/auth/session";

const EXECUTIVE_LANDING: RoleKey[] = ["EXECUTIVE", "BOARD_VIEWER", "CISO"];

export default async function Home() {
  const ctx = await getContext();
  const externalOnly = ctx.roles.length > 0 && ctx.roles.every((r) => ["VENDOR_RESPONDENT", "EXTERNAL_AUDITOR"].includes(r));
  if (externalOnly && ctx.roles.includes("VENDOR_RESPONDENT")) {
    redirect("/vendor-portal");
  }
  if (externalOnly && ctx.roles.includes("EXTERNAL_AUDITOR")) {
    redirect("/auditor-portal");
  }
  if (ctx.roles.some((r) => EXECUTIVE_LANDING.includes(r))) redirect("/reporting");
  redirect("/workspace");
}