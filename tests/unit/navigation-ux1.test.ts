import { describe, expect, it } from "vitest";
import type { RoleKey } from "@/generated/prisma/enums";
import { NAV_SECTIONS, SETTINGS_SECTION, type NavItem } from "@/lib/navigation";
import { can, type RequestContext } from "@/server/authz/authorize";

function ctx(roles: RoleKey[]): RequestContext {
  return {
    userId: "u1",
    organizationId: "org1",
    roles,
    scope: { businessUnitIds: [], legalEntityIds: [], regionIds: [] },
    name: "Test",
    email: "t@example.com",
    correlationId: "c1",
  };
}

const visible = (c: RequestContext, item: NavItem) =>
  item.enabled && (!item.permission || (Array.isArray(item.permission) ? item.permission.some((p) => can(c, p)) : can(c, item.permission)));

function countNavLinks(c: RequestContext): number {
  let n = 0;
  const walk = (items: NavItem[]) => {
    for (const item of items) {
      const children = item.children?.filter((child) => visible(c, child));
      if (item.children?.length) {
        if (children?.length) {
          n += 1;
          n += children.length;
        }
      } else if (visible(c, item)) {
        n += 1;
      }
    }
  };
  for (const section of NAV_SECTIONS) walk(section.items);
  walk(SETTINGS_SECTION.items);
  return n;
}

describe("UX1 navigation visibility", () => {
  it("shows a slimmer link set for Executive than for CISO", () => {
    const exec = countNavLinks(ctx(["EXECUTIVE"]));
    const ciso = countNavLinks(ctx(["CISO"]));
    expect(exec).toBeLessThan(ciso);
    expect(exec).toBeGreaterThan(40);
    expect(ciso).toBeGreaterThan(exec);
  });

  it("hides Settings items from read-only users", () => {
    const readOnly = countNavLinks(ctx(["READ_ONLY_USER"]));
    const ciso = countNavLinks(ctx(["CISO"]));
    expect(readOnly).toBeGreaterThan(40);
    expect(ciso).toBeGreaterThan(readOnly);
    expect(SETTINGS_SECTION.items.filter((i) => visible(ctx(["READ_ONLY_USER"]), i))).toHaveLength(0);
  });

  it("shows methodology settings only to methodology or template managers", () => {
    const exec = SETTINGS_SECTION.items.filter((i) => visible(ctx(["EXECUTIVE"]), i)).map((i) => i.label);
    expect(exec).not.toContain("Risk Methodology");
    const ciso = SETTINGS_SECTION.items.filter((i) => visible(ctx(["CISO"]), i)).map((i) => i.label);
    expect(ciso).toContain("Risk Methodology");
    expect(ciso).toContain("Assessment Configuration");
  });

  it("does not list Notifications in navigation", () => {
    const labels = NAV_SECTIONS.flatMap((s) => s.items.map((i) => i.label));
    expect(labels).not.toContain("Notifications");
  });

  it("shows no privileged navigation for vendor respondents", () => {
    const links = countNavLinks(ctx(["VENDOR_RESPONDENT"]));
    expect(links).toBeLessThan(5);
    expect(SETTINGS_SECTION.items.filter((i) => visible(ctx(["VENDOR_RESPONDENT"]), i))).toHaveLength(0);
    expect(visible(ctx(["VENDOR_RESPONDENT"]), { label: "Risk Register", href: "/risks", enabled: true, permission: "risk.view" })).toBe(false);
  });
});