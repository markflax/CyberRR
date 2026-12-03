import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { UserRolesForm, UserScopeForm, UserStatusForm } from "@/components/UserForms";
import { Alert, Field, PageHeader, Panel } from "@/components/ui";
import { qs } from "@/lib/format";
import { roleLabel } from "@/lib/roles";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { getUser, getUserScopeSettings } from "@/server/domains/user/service";
import { AppError } from "@/server/errors";

export const metadata: Metadata = { title: "Manage user" };

const SAVED: Record<string, string> = {
  roles: "Roles updated. The change is recorded in audit history.",
  scope: "Scope updated. The change is recorded in audit history and applies on the user's next request.",
  status: "Account status updated. The change is recorded in audit history.",
};

export default async function ManageUserPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<{ created?: string; saved?: string }>;
}) {
  const { userId } = await params;
  const { created, saved } = await searchParams;
  const ctx = await getContext();
  if (!can(ctx, "user.manage")) return <Alert tone="error">You are not authorized to manage users.</Alert>;
  const user = await getUser(ctx, userId).catch((e) => {
    if (e instanceof AppError && e.code === "NOT_FOUND") notFound();
    throw e;
  });
  const scopeSettings = await getUserScopeSettings(ctx, userId);
  const isSelf = user.id === ctx.userId;
  const { assigned, options } = scopeSettings;
  const nameOf = (list: { id: string; name: string }[], ids: string[]) => list.filter((u) => ids.includes(u.id)).map((u) => u.name);
  const scopeNames = [
    ...nameOf(options.businessUnits, assigned.businessUnitIds).map((n) => `${n} (business unit)`),
    ...nameOf(options.legalEntities, assigned.legalEntityIds).map((n) => `${n} (legal entity)`),
    ...nameOf(options.regions, assigned.regionIds).map((n) => `${n} (region)`),
  ];
  const roles = user.roles.map((r) => r.role);
  const message = created ? "User added. They can sign in with this email address." : saved ? SAVED[saved] : undefined;

  return (
    <>
      <Breadcrumbs items={[{ label: "Users and Permissions", href: "/admin/users" }, { label: user.name }]} />
      <PageHeader title={user.name} description={user.title ?? undefined} />
      {message && <div className="mb-3"><Alert tone="success">{message}</Alert></div>}
      <Panel title="Account" className="mb-3">
        <dl>
          <Field name="Email">{user.email}</Field>
          <Field name="Status">{user.isActive ? "Active" : "Inactive"}</Field>
          <Field name="Roles">{roles.map((r) => roleLabel(r)).join(", ")}</Field>
          <Field name="Access scope">{scopeNames.length > 0 ? scopeNames.join(", ") : "Organization-wide"}</Field>
          <Field name="Open risks owned">
            {user._count.ownedRisks > 0 ? (
              <Link className="text-accent" href={`/risks${qs({ ownerId: user.id })}`}>{user._count.ownedRisks}</Link>
            ) : (
              "0"
            )}
          </Field>
        </dl>
      </Panel>
      {isSelf ? (
        <Alert>You cannot change your own roles or account status. Another administrator must do it. The same applies to your access scope.</Alert>
      ) : (
        <>
          <Panel title="Roles" className="mb-3">
            <UserRolesForm userId={user.id} roles={roles} />
          </Panel>
          <Panel title="Access scope" className="mb-3">
            <UserScopeForm userId={user.id} assigned={assigned} options={options} />
          </Panel>
          <Panel title={user.isActive ? "Deactivate" : "Reactivate"}>
            {user.isActive && user._count.ownedRisks > 0 && (
              <div className="px-3 pt-3">
                <Alert tone="warning">
                  This user is the accountable owner of {user._count.ownedRisks} open {user._count.ownedRisks === 1 ? "risk" : "risks"}. Reassign them first, or they will be left with an owner who cannot act.
                </Alert>
              </div>
            )}
            <UserStatusForm userId={user.id} isActive={user.isActive} />
          </Panel>
        </>
      )}
    </>
  );
}
