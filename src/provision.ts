/**
 * Beszel onboarding: create a read-only hub user and share systems with it.
 *
 * Needs *superuser* credentials — Beszel refuses user creation from an
 * admin-role account ("Only superusers can perform this action"). They are used
 * per request and never stored; only the new identity reaches .env, by hand.
 */
import { BeszelError, hubUrl } from "./beszel.ts";

const base = () => hubUrl().replace(/\/+$/, "");

export type HubUser = { id: string; email: string; role?: string };
export type HubSystem = { id: string; name: string; users: string[] };

type Creds = { identity: string; password: string };

async function call(path: string, init: RequestInit = {}, token?: string): Promise<any> {
  const headers: Record<string, string> = { "content-type": "application/json", ...(init.headers as any) };
  if (token) headers.authorization = token;

  const res = await fetch(`${base()}${path}`, { ...init, headers });
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const fields = body?.data && typeof body.data === "object" ? Object.values(body.data) : [];
    const detail = fields.map((f: any) => f?.message).filter(Boolean).join("; ");
    throw new BeszelError(
      `hub rejected ${init.method || "GET"} ${path.split("?")[0]} (HTTP ${res.status}): ${detail || body?.message || "unknown"}`,
    );
  }
  return body;
}

/** superuser login — the `beszel superuser upsert` account, not a hub user */
export async function superuserToken({ identity, password }: Creds): Promise<string> {
  try {
    const body = await call("/api/collections/_superusers/auth-with-password", {
      method: "POST",
      body: JSON.stringify({ identity, password }),
    });
    return body.token as string;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new BeszelError(
      `not a beszel hub superuser (${msg})`,
      "Either `docker exec <hub> /beszel superuser upsert you@example.com '<password>'`, or restart the hub with USER_EMAIL and USER_PASSWORD set — then your normal hub login is the superuser too.",
    );
  }
}

export async function listUsers(token: string): Promise<HubUser[]> {
  const body = await call("/api/collections/users/records?perPage=200&skipTotal=1&sort=email", {}, token);
  return (body.items || []).map((r: any) => ({ id: r.id, email: r.email, role: r.role }));
}

export async function listSystems(token: string): Promise<HubSystem[]> {
  const body = await call("/api/collections/systems/records?perPage=200&skipTotal=1&sort=name", {}, token);
  return (body.items || []).map((r: any) => ({
    id: r.id,
    name: r.name || r.id,
    users: Array.isArray(r.users) ? r.users.map((u: any) => (typeof u === "string" ? u : u?.id)).filter(Boolean) : [],
  }));
}

/** The hub's `username` is unique and needs 3+ characters; the local part of an
 *  address is neither ("ro@x" is too short, two readers can share "beszel-readonly"). */
function usernameFor(email: string): string {
  const slug = email.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return slug.length >= 3 ? slug : `reader-${Math.random().toString(36).slice(2, 8)}`;
}

/** create the reader; if the email already exists, reuse that record instead */
export async function ensureReadOnlyUser(
  token: string,
  email: string,
  password: string,
): Promise<{ user: HubUser; created: boolean }> {
  const existing = (await listUsers(token)).find((u) => u.email?.toLowerCase() === email.toLowerCase());
  if (existing) return { user: existing, created: false };

  const body = await call("/api/collections/users/records", {
    method: "POST",
    // verified matters: the users collection's auth rule requires it, so an
    // unverified record would log in to the hub but fail from this app
    body: JSON.stringify({
      email,
      password,
      passwordConfirm: password,
      role: "readonly",
      verified: true,
      username: usernameFor(email),
    }),
  }, token).catch((err) => {
    // usernames are unique; a second reader on the same domain can collide
    const msg = err instanceof Error ? err.message : "";
    if (!msg.includes("username")) throw err;
    return call("/api/collections/users/records", {
      method: "POST",
      body: JSON.stringify({
        email,
        password,
        passwordConfirm: password,
        role: "readonly",
        verified: true,
        username: `${usernameFor(email)}-${Math.random().toString(36).slice(2, 6)}`,
      }),
    }, token);
  });

  return { user: { id: body.id, email: body.email, role: body.role }, created: true };
}

/** exact set: add the ticked systems, remove the unticked ones. Counts what the
 *  hub holds afterwards, not what we sent. */
export async function shareSystems(
  token: string,
  userId: string,
  systemIds: string[],
): Promise<{ assigned: number; total: number; changed: number }> {
  const systems = await listSystems(token);
  const wanted = new Set(systemIds);
  let changed = 0;

  for (const sys of systems) {
    const has = sys.users.includes(userId);
    const want = wanted.has(sys.id);
    if (has === want) continue;

    const users = want ? [...sys.users, userId] : sys.users.filter((id) => id !== userId);
    await call(
      `/api/collections/systems/records/${sys.id}`,
      { method: "PATCH", body: JSON.stringify({ users }) },
      token,
    );
    changed += 1;
  }

  const after = await listSystems(token);
  return { assigned: after.filter((s) => s.users.includes(userId)).length, total: after.length, changed };
}

/** the last step: create the user if needed, then share the chosen systems.
 *  One request, so the wizard cannot leave a half-created user behind. */
export async function apply(
  creds: Creds,
  target: { userId?: string; email?: string; password?: string },
  systemIds: string[],
): Promise<{ ok: true; created: boolean; id: string; email: string; assigned: number; total: number }> {
  const token = await superuserToken(creds);
  let user: HubUser | undefined;
  let created = false;

  if (target.userId) {
    user = (await listUsers(token)).find((u) => u.id === target.userId);
    if (!user) throw new BeszelError("that user is no longer on the beszel hub — reload and pick again");
  } else {
    const email = (target.email || "").trim().toLowerCase();
    if (!email.includes("@")) throw new BeszelError("that is not an email address");

    const existing = (await listUsers(token)).find((u) => u.email?.toLowerCase() === email);
    if (existing) {
      user = existing; // same address already on the hub: reuse it, keep its password
    } else {
      if (!target.password) throw new BeszelError("a password is required for a new user");
      const made = await ensureReadOnlyUser(token, email, target.password);
      user = made.user;
      created = true;
    }
  }

  const { assigned, total } = await shareSystems(token, user.id, systemIds);
  return { ok: true, created, id: user.id, email: user.email, assigned, total };
}

/** read-only preview: who can see what, before anything is changed */
export async function inspect(creds: Creds) {
  const token = await superuserToken(creds);
  const [systems, users] = await Promise.all([listSystems(token), listUsers(token)]);
  return {
    systems: systems.map((s) => ({ id: s.id, name: s.name, users: s.users })),
    users: users.map((u) => ({ id: u.id, email: u.email, role: u.role })),
    // what this page is already pointed at, so step 2 can preselect it
    envIdentity: (process.env.BESZEL_IDENTITY || "").trim().toLowerCase(),
  };
}
