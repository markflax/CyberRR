import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_ENABLED_MODULES,
  enabledModules,
  isModuleEnabled,
  isNavHrefEnabled,
  isPathAllowedForEnabledModules,
  moduleForPathname,
  resetEnabledModulesCacheForTests,
} from "@/lib/modules";
import { activeNavSections, activeSettingsSection, type NavItem } from "@/lib/navigation";
import { can, type RequestContext } from "@/server/authz/authorize";

function ctx(roles: RequestContext["roles"]): RequestContext {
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
  isNavHrefEnabled(item.href, item.enabled) &&
  (!item.permission || (Array.isArray(item.permission) ? item.permission.some((p) => can(c, p)) : can(c, item.permission)));

function visibleLabels(c: RequestContext): string[] {
  const labels: string[] = [];
  const walk = (items: NavItem[]) => {
    for (const item of items) {
      const children = item.children?.filter((child) => visible(c, child));
      if (item.children?.length) {
        if (children?.length) labels.push(item.label);
        for (const child of children ?? []) labels.push(child.label);
      } else if (visible(c, item)) {
        labels.push(item.label);
      }
    }
  };
  for (const section of activeNavSections()) walk(section.items);
  walk(activeSettingsSection().items);
  return labels;
}

describe("product module switch", () => {
  const prev = process.env.ENABLED_MODULES;
  afterEach(() => {
    process.env.ENABLED_MODULES = prev;
    resetEnabledModulesCacheForTests();
  });

  it("defaults to risk and exception only", () => {
    delete process.env.ENABLED_MODULES;
    resetEnabledModulesCacheForTests();
    expect([...enabledModules()].sort()).toEqual([...DEFAULT_ENABLED_MODULES].sort());
    expect(isModuleEnabled("control")).toBe(false);
    expect(isModuleEnabled("risk")).toBe(true);
  });

  it("parses ENABLED_MODULES lists and aliases", () => {
    process.env.ENABLED_MODULES = "risk,exception,controls,vendors";
    resetEnabledModulesCacheForTests();
    expect(isModuleEnabled("control")).toBe(true);
    expect(isModuleEnabled("vendor")).toBe(true);
    expect(isModuleEnabled("policy")).toBe(false);
  });

  it("maps path prefixes to modules and blocks disabled routes", () => {
    delete process.env.ENABLED_MODULES;
    resetEnabledModulesCacheForTests();
    expect(moduleForPathname("/controls/library")).toBe("control");
    expect(isPathAllowedForEnabledModules("/controls")).toBe(false);
    expect(isPathAllowedForEnabledModules("/risks")).toBe(true);
    expect(isPathAllowedForEnabledModules("/home")).toBe(true);
    expect(isPathAllowedForEnabledModules("/workspace")).toBe(true);
  });

  it("shows scoped navigation labels for a sysadmin", () => {
    delete process.env.ENABLED_MODULES;
    resetEnabledModulesCacheForTests();
    const labels = visibleLabels(ctx(["SYSTEM_ADMINISTRATOR"]));
    expect(labels).toContain("Risk Register");
    expect(labels).toContain("Register");
    expect(labels).toContain("My Work");
    expect(labels).toContain("Users & Permissions");
    expect(labels).not.toContain("Control Library");
    expect(labels).not.toContain("Executive Overview");
    expect(labels).not.toContain("Integrations");
  });
});