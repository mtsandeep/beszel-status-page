/**
 * One-shot: give a Beszel user access to every system on the hub.
 *
 *   read -rs BESZEL_SUPERUSER_PASSWORD && export BESZEL_SUPERUSER_PASSWORD
 *   bun scripts/assign-all.ts <superuser-email> <user-email>
 *
 * Why this exists: Beszel's `systems` collection only returns rows where the
 * authenticated user is listed in the record's `users` field. A freshly created
 * read-only account therefore sees an empty API — this bulk-assigns it.
 * (Alternative, no script: set SHARE_ALL_SYSTEMS=true on the hub and restart.)
 *
 * The superuser password is read from the environment — never passed as an argument,
 * which would leave it in the shell history and in the process list.
 */

const [suEmail, targetEmail] = process.argv.slice(2);
const BASE = (process.env.BESZEL_URL || "").replace(/\/+$/, "");
const suPass = (process.env.BESZEL_SUPERUSER_PASSWORD || "").trim();

const usage = () => {
  console.error("usage: read -rs BESZEL_SUPERUSER_PASSWORD && export BESZEL_SUPERUSER_PASSWORD");
  console.error("       bun scripts/assign-all.ts <superuser-email> <user-email>");
  console.error("       BESZEL_URL must be set (read from .env)");
};

// more than two arguments means a password passed on the command line: refuse it, without echoing anything
if (process.argv.length > 4) {
  console.error("the superuser password is no longer an argument — it would sit in your shell history.");
  usage();
  process.exit(1);
}

if (!suEmail || !suPass || !targetEmail || !BASE) {
  if (!suPass) console.error("BESZEL_SUPERUSER_PASSWORD is not set in the environment.");
  usage();
  process.exit(1);
}

const post = (path: string, body: unknown, token?: string) =>
  fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: token } : {}) },
    body: JSON.stringify(body),
  });

const patch = (path: string, body: unknown, token: string) =>
  fetch(`${BASE}${path}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", authorization: token },
    body: JSON.stringify(body),
  });

const get = (path: string, token: string) => fetch(`${BASE}${path}`, { headers: { authorization: token } });

const suRes = await post("/api/collections/_superusers/auth-with-password", { identity: suEmail, password: suPass });
if (!suRes.ok) {
  console.error(`superuser auth failed: HTTP ${suRes.status} ${JSON.stringify(await suRes.json().catch(() => ({})))}`);
  process.exit(1);
}
const suToken = (await suRes.json()).token as string;
console.log("superuser ok");

const filter = encodeURIComponent(`email='${targetEmail}'`);
const ur = await get(`/api/collections/users/records?filter=${filter}&perPage=1`, suToken);
const user = (await ur.json()).items?.[0];
if (!user) {
  console.error(`no user record with email ${targetEmail}`);
  process.exit(1);
}
console.log(`target user ${user.email} (${user.id}) role=${user.role} verified=${user.verified}`);

const sr = await get(`/api/collections/systems/records?perPage=200&skipTotal=1`, suToken);
const systems = (await sr.json()).items || [];
console.log(`systems on hub: ${systems.length}`);

let changed = 0;
for (const s of systems) {
  const users: string[] = Array.isArray(s.users) ? s.users : [];
  if (users.includes(user.id)) continue;
  const res = await patch(`/api/collections/systems/records/${s.id}`, { users: [...users, user.id] }, suToken);
  if (res.ok) {
    changed++;
    console.log(`  + ${s.name}`);
  } else {
    console.error(`  ! ${s.name}: HTTP ${res.status} ${await res.text()}`);
  }
}
console.log(`done — granted access to ${changed} system(s)`);
