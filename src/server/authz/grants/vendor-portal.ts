import type { RoleKey } from "@/generated/prisma/enums";
import type { Permission } from "../permissions";
import type { Grants } from "./types";

type PortalPermission = Extract<Permission, `vendorPortal.${string}`>;

const PORTAL: Grants<PortalPermission> = {
  "vendorPortal.view": "any",
  "vendorPortal.respond": "any",
  "vendorPortal.upload": "any",
};

/** External vendor respondents (G26). Scoped in the domain layer to a single invitation. */
export const VENDOR_PORTAL_GRANTS: Partial<Record<RoleKey, Grants<PortalPermission>>> = {
  VENDOR_RESPONDENT: PORTAL,
};