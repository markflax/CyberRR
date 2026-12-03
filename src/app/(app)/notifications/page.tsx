import type { Metadata } from "next";
import Link from "next/link";
import { MarkAllReadButton, MarkReadButton, NotificationLink, NotificationPreferencesForm } from "@/components/MyWorkForms";
import { Alert, EmptyState, PageHeader, Panel } from "@/components/ui";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { getContext } from "@/server/auth/session";
import { getMyNotificationPreferences, listMyNotifications } from "@/server/domains/notification/service";

export const metadata: Metadata = { title: "Notifications" };

type Props = { searchParams: Promise<{ tab?: string; show?: string; page?: string; saved?: string }> };

export default async function NotificationsPage({ searchParams }: Props) {
  const ctx = await getContext();
  const params = await searchParams;
  const tab = params.tab === "preferences" ? "preferences" : "inbox";

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Reminders the scheduler creates from your own work: approvals waiting for you, deadlines on exceptions, evidence and policies, and acknowledgements you have been asked for. Each one names its record by identifier and links to it; the record page applies your access at the time you open it."
      />
      <nav aria-label="Notification sections" className="mb-3 flex gap-1 border-b border-line">
        <TabLink href="/notifications" active={tab === "inbox"}>
          Inbox
        </TabLink>
        <TabLink href="/notifications?tab=preferences" active={tab === "preferences"}>
          Preferences
        </TabLink>
      </nav>
      {tab === "inbox" ? <Inbox ctx={ctx} show={params.show} page={params.page} /> : <Preferences ctx={ctx} saved={params.saved} />}
    </>
  );
}

function TabLink({ href, active, children }: { href: string; active: boolean; children: string }) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={`-mb-px border-b-2 px-3 py-1.5 ${active ? "border-accent font-semibold" : "border-transparent text-muted hover:text-fg"}`}>
      {children}
    </Link>
  );
}

async function Inbox({ ctx, show, page }: { ctx: Awaited<ReturnType<typeof getContext>>; show?: string; page?: string }) {
  const list = await listMyNotifications(ctx, { show, page });
  const other = list.show === "unread" ? "all" : "unread";
  return (
    <Panel
      title={list.show === "unread" ? "Unread" : "All notifications"}
      actions={
        <span className="flex items-center gap-3">
          <span className="text-muted" data-testid="unread-count">{list.unread} unread</span>
          <Link className="link" href={`/notifications?show=${other}`}>
            {other === "all" ? "Show all" : "Show unread only"}
          </Link>
          <MarkAllReadButton count={list.unread} />
        </span>
      }
    >
      <div data-testid="notification-list">
        {list.rows.length === 0 ? (
          <EmptyState title={list.show === "unread" ? "No unread notifications" : "No notifications yet"}>
            Notifications are created when the scheduled reminders job runs. An administrator schedules it; the Scheduled Jobs page shows when it last ran.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {list.rows.map((n) => (
              <li key={n.id} data-notification={n.ruleKey} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2">
                <div className="min-w-0">
                  <NotificationLink id={n.id} href={n.href} title={n.title} unread={!n.readAt} />
                  <p className="text-muted">
                    {n.body} Created {fmtDateTime(n.createdAt)}
                    {n.dueOn ? `; date ${fmtDate(n.dueOn)}` : ""}.{n.readAt ? ` Read ${fmtDateTime(n.readAt)}.` : ""}
                  </p>
                </div>
                {!n.readAt && <MarkReadButton id={n.id} title={n.title} />}
              </li>
            ))}
          </ul>
        )}
        {list.total > list.rows.length && (
          <p className="px-3 py-1.5 text-muted">
            Showing {(list.page - 1) * list.pageSize + 1}–{(list.page - 1) * list.pageSize + list.rows.length} of {list.total}.{" "}
            {list.page * list.pageSize < list.total && (
              <Link className="link" href={`/notifications?show=${list.show}&page=${list.page + 1}`}>
                Next page
              </Link>
            )}
          </p>
        )}
      </div>
    </Panel>
  );
}

async function Preferences({ ctx, saved }: { ctx: Awaited<ReturnType<typeof getContext>>; saved?: string }) {
  const prefs = await getMyNotificationPreferences(ctx);
  return (
    <div className="space-y-3">
      {saved === "1" && <Alert tone="success">Preferences saved.</Alert>}
      {saved === "0" && <Alert>Nothing changed.</Alert>}
      <Panel title="Which reminders you receive">
        <div className="p-3">
          <NotificationPreferencesForm rules={prefs.rules} channels={prefs.channels} />
        </div>
      </Panel>
      {!prefs.channels.email && !prefs.channels.teams && (
        <p className="text-muted">Email and Microsoft Teams delivery are not enabled on this installation, so reminders appear in the platform only.</p>
      )}
    </div>
  );
}
