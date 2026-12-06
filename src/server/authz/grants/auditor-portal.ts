import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type AuditorPortalPermission = Extract<Permission, `auditorPortal.${string}`>;

const PORTAL: Grants<AuditorPortalPermission> = {
  "auditorPortal.view": "any",
};

/** External auditors (G30). Scoped in the domain layer to a single time-boxed grant. */
export const AUDITOR_PORTAL_GRANTS: Partial<Record<RoleKey, Grants<AuditorPortalPermission>>> = {
  EXTERNAL_AUDITOR: PORTAL,
};