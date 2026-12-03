/**
 * Email and Microsoft Teams delivery of notifications (G6, ADR-027). Both are off unless the
 * installation turns them on: sending anything off the machine needs Mark's approval (decision
 * M10). When on, they send a copy of an in-app notification: its title, its one-line text and a
 * link back to the platform. Never record content.
 *
 * Both use Microsoft Graph with an application (client credentials) token: email through
 * `sendMail` from a configured mailbox, Teams as an activity feed notification to the person's
 * Entra object id. Secrets are read from the environment only and never logged or stored; a failed
 * attempt records the HTTP status, not the response body.
 */

export type FetchLike = (input: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

interface GraphCredentials {
  tenantId: string;
  clientId: string;
  clientSecret: string;
}

export interface EmailChannel extends GraphCredentials {
  sender: string;
}

export interface TeamsChannel extends GraphCredentials {
  /** Teams app id the activity feed notification is sent from; the app must be installed for the person. */
  appId: string;
}

export interface ChannelConfig {
  baseUrl: string | null;
  email: EmailChannel | null;
  teams: TeamsChannel | null;
}

type Env = Readonly<Record<string, string | undefined>>;

const value = (env: Env, key: string) => {
  const v = env[key]?.trim();
  return v ? v : null;
};

function graphCredentials(env: Env): GraphCredentials | null {
  const tenantId = value(env, "GRAPH_TENANT_ID");
  const clientId = value(env, "GRAPH_CLIENT_ID");
  const clientSecret = value(env, "GRAPH_CLIENT_SECRET");
  return tenantId && clientId && clientSecret ? { tenantId, clientId, clientSecret } : null;
}

/**
 * Which channels are on. A channel is on only when its flag is exactly "true" and every setting it
 * needs is present, including the platform's public base URL for links.
 */
export function readChannelConfig(env: Env = process.env): ChannelConfig {
  const baseUrl = value(env, "APP_BASE_URL");
  const graph = graphCredentials(env);
  const sender = value(env, "NOTIFY_EMAIL_SENDER");
  const appId = value(env, "NOTIFY_TEAMS_APP_ID");
  return {
    baseUrl,
    email: env.NOTIFY_EMAIL_ENABLED === "true" && graph && sender && baseUrl ? { ...graph, sender } : null,
    teams: env.NOTIFY_TEAMS_ENABLED === "true" && graph && appId && baseUrl ? { ...graph, appId } : null,
  };
}

export interface OutboundMessage {
  title: string;
  body: string;
  /** Absolute link back to the platform. */
  url: string;
  recipient: { email: string; entraObjectId: string | null };
}

export class DeliveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeliveryError";
  }
}

const tokens = new Map<string, { token: string; expiresAt: number }>();

async function graphToken(c: GraphCredentials, fetchImpl: FetchLike, now = Date.now()): Promise<string> {
  const key = `${c.tenantId}:${c.clientId}`;
  const cached = tokens.get(key);
  if (cached && cached.expiresAt > now + 60_000) return cached.token;
  const res = await fetchImpl(`https://login.microsoftonline.com/${encodeURIComponent(c.tenantId)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: c.clientId, client_secret: c.clientSecret, scope: "https://graph.microsoft.com/.default" }).toString(),
  });
  if (!res.ok) throw new DeliveryError(`The Microsoft identity platform refused the token request (HTTP ${res.status}).`);
  const body = (await res.json()) as { access_token?: unknown; expires_in?: unknown };
  if (typeof body.access_token !== "string") throw new DeliveryError("The Microsoft identity platform returned no access token.");
  const ttl = typeof body.expires_in === "number" ? body.expires_in * 1000 : 300_000;
  tokens.set(key, { token: body.access_token, expiresAt: now + ttl });
  return body.access_token;
}

/** For tests: forget cached tokens. */
export function clearTokenCache(): void {
  tokens.clear();
}

async function post(fetchImpl: FetchLike, url: string, token: string, payload: unknown, what: string): Promise<void> {
  const res = await fetchImpl(url, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  if (!res.ok) throw new DeliveryError(`Microsoft Graph refused the ${what} (HTTP ${res.status}).`);
}

export async function sendEmail(c: EmailChannel, m: OutboundMessage, fetchImpl: FetchLike): Promise<void> {
  const token = await graphToken(c, fetchImpl);
  await post(
    fetchImpl,
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(c.sender)}/sendMail`,
    token,
    {
      message: {
        subject: m.title,
        body: { contentType: "Text", content: `${m.body}\n\nOpen in the platform: ${m.url}\n\nYou can change which reminders you receive on the Notifications page.` },
        toRecipients: [{ emailAddress: { address: m.recipient.email } }],
      },
      saveToSentItems: false,
    },
    "email",
  );
}

export async function sendTeams(c: TeamsChannel, m: OutboundMessage, fetchImpl: FetchLike): Promise<void> {
  if (!m.recipient.entraObjectId) throw new DeliveryError("This person has not signed in with Microsoft Entra ID, so Teams cannot reach them.");
  const token = await graphToken(c, fetchImpl);
  await post(
    fetchImpl,
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(m.recipient.entraObjectId)}/teamwork/sendActivityNotification`,
    token,
    {
      topic: { source: "text", value: m.title, webUrl: m.url },
      activityType: "systemDefault",
      previewText: { content: m.body.slice(0, 150) },
      templateParameters: [{ name: "systemDefaultText", value: m.title }],
      teamsAppId: c.appId,
    },
    "Teams notification",
  );
}
