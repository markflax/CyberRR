import type { Metadata } from "next";
import Link from "next/link";
import { UserCreateForm } from "@/components/UserForms";
import { Alert, Badge, PageHeader, Panel } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import { roleLabel } from "@/lib/roles";
import { getContext } from "@/server/auth/session";
import { can } from "@/server/authz/authorize";
import { listUsers } from "@/server/domains/user/service";

export const metadata: Metadata = { title: "Users and Permissions" };

export default async function UsersPage() {
  const ctx = await getContext();
  if (!can(ctx, "user.manage")) return <Alert tone="error">You are not authorized to manage users.</Alert>;
  const users = await listUsers(ctx);
  const active = users.filter((u) => u.isActive).length;

  return (
    <>
      <PageHeader
        title="Users and Permissions"
        description="People who can sign in and the roles they hold. Role and status changes need a reason and are recorded in audit history. You cannot change your own roles or status."
      />
      <Panel title="Add a user" className="mb-3">
        <UserCreateForm />
      </Panel>
      <div className="panel">
        <div className="border-b border-line px-3 py-1.5 text-muted">{users.length} users, {active} active</div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>{["Name", "Email", "Roles", "Status", "Open risks owned", "Added", ""].map((h, i) => <th key={i} scope="col" className="th">{h || <span className="sr-only">Actions</span>}</th>)}</tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="align-top hover:bg-surface-2">
                  <td className="td whitespace-nowrap">
                    {u.name}
                    {u.id === ctx.userId && <span className="ml-1 text-xs text-muted">(you)</span>}
                    {u.title && <p className="text-xs text-muted">{u.title}</p>}
                  </td>
                  <td className="td">{u.email}</td>
                  <td className="td">
                    <div className="flex flex-wrap gap-1">
                      {u.roles.map((r) => <Badge key={r.role} className="border-line bg-surface-2 text-fg">{roleLabel(r.role)}</Badge>)}
                    </div>
                  </td>
                  <td className="td whitespace-nowrap">{u.isActive ? "Active" : <span className="font-medium text-moderate">Inactive</span>}</td>
                  <td className="td tabular-nums">
                    {u._count.ownedRisks}
                    {!u.isActive && u._count.ownedRisks > 0 && <span className="ml-1 font-medium text-critical">needs new owner</span>}
                  </td>
                  <td className="td whitespace-nowrap">{fmtDate(u.createdAt)}</td>
                  <td className="td whitespace-nowrap">
                    <Link className="text-accent" href={`/admin/users/${u.id}`}>Manage<span className="sr-only"> {u.name}</span></Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
