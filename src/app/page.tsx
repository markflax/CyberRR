import { redirect } from "next/navigation";
import type { RoleKey } from "@/generated/prisma/enums";
import { allModulesEnabled } from "@/lib/modules";
import { getContext } from "@/server/auth/session";
import { EXTERNAL_ROLES } from "@/server/authz/permissions";

const EXECUTIVE_LANDING: RoleKey[] = ["EXECUTIVE", "CISO"];
const BOARD_LANDING: RoleKey[] = ["BOARD_VIEWER"];

export default async function Home() {
  const ctx = await getContext();
  if (ctx.roles.length > 0 && ctx.roles.every((r) => EXTERNAL_ROLES.includes(r))) {
    if (ctx.roles.includes("EXTERNAL_AUDITOR") && !ctx.roles.includes("VENDOR_RESPONDENT")) {
      redirect("/auditor-portal");
    }
    redirect("/vendor-portal");
  }
  if (!allModulesEnabled()) redirect("/home");
  if (ctx.roles.some((r) => BOARD_LANDING.includes(r))) redirect("/reporting/board");
  if (ctx.roles.some((r) => EXECUTIVE_LANDING.includes(r))) redirect("/reporting");
  redirect("/workspace");
}