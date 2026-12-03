import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PERMISSIONS, ROLE_GRANTS } from "@/server/authz/permissions";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("documentation states facts that the code can check", () => {
  const roleCount = Object.keys(ROLE_GRANTS).length;
  const permissionCount = PERMISSIONS.length;
  const claim = `${roleCount} roles`;

  it.each(["docs/SECURITY.md", "docs/IMPLEMENTATION_STATUS.md"])(
    "%s states the current role and permission counts",
    (path) => {
      const text = read(path);
      expect(text).toContain(`${claim}, ${permissionCount} permissions`);
    },
  );

  it("FRAMEWORK_TRACEABILITY.md states the current counts", () => {
    expect(read("docs/FRAMEWORK_TRACEABILITY.md")).toContain(`${claim} and ${permissionCount} permissions`);
  });

  it("no document states an out-of-date permission count", () => {
    for (const path of ["docs/SECURITY.md", "docs/IMPLEMENTATION_STATUS.md", "docs/FRAMEWORK_TRACEABILITY.md", "docs/GRC_PLATFORM_PLAN.md"]) {
      for (const match of read(path).matchAll(/(\d+) permissions/g)) {
        expect(Number(match[1]), `${path}: "${match[0]}"`).toBe(permissionCount);
      }
    }
  });

  it("no document states an out-of-date role count", () => {
    for (const path of ["docs/SECURITY.md", "docs/IMPLEMENTATION_STATUS.md", "docs/FRAMEWORK_TRACEABILITY.md", "docs/DATABASE_SCHEMA.md"]) {
      for (const match of read(path).matchAll(/(\d+) roles/g)) {
        expect(Number(match[1]), `${path}: "${match[0]}"`).toBe(roleCount);
      }
    }
  });

  it("the CI workflow exists and runs the verification commands", () => {
    const workflow = read(".github/workflows/ci.yml");
    for (const command of ["npm run verify", "npm run build", "npm run test:e2e", "npm audit"]) {
      expect(workflow).toContain(command);
    }
  });

  it(".env.example lists the variable names the application reads", () => {
    const example = read(".env.example");
    for (const name of ["DATABASE_URL", "MIGRATION_DATABASE_URL", "NEXTAUTH_URL", "NEXTAUTH_SECRET", "AUTH_DEV_LOGIN", "CLAMAV_HOST"]) {
      expect(example).toMatch(new RegExp(`^${name}=`, "m"));
    }
  });
});
