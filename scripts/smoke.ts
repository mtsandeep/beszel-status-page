
import { connect } from "node:net";

// The console password of the instance under test. Never a default: a test must not be able to
// log in to someone's real instance by accident. Same value the server was started with.
const PASSWORD = process.env.ADMIN_PASSWORD || "";
if (!PASSWORD) {
  console.error("ADMIN_PASSWORD must be set — the console password of the instance under test.");
  process.exit(2);
}

const BASE = process.env.SMOKE_BASE || "http://localhost:4317";
let cookie = "";
const call = async (p: string, init: any = {}) => {
  const r = await fetch(BASE + p, { ...init, headers: { "content-type": "application/json", ...(init.headers || {}), ...(cookie ? { cookie } : {}) } });
  const s = r.headers.get("set-cookie"); if (s) cookie = s.split(";")[0];
  const t = await r.text(); let j: any; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, j };
};
const out: string[] = [];
const ok = (k: string, v: any) => out.push(`${k.padEnd(34)} ${v}`);
// what must hold for the run to pass; the ok() lines only report
const failed: string[] = [];
const check = (holds: boolean, label: string, detail = "") => {
  if (!holds) failed.push(detail ? `${label} (${detail})` : label);
};
const finish = () => {
  console.log(out.join("\n"));
  if (failed.length) {
    console.error(`\n${failed.length} check(s) failed:`);
    for (const f of failed) console.error(`  ✗ ${f}`);
  }
  process.exit(failed.length ? 1 : 0);
};
const PRIVATE_KEYS = ["slug", "beszelUrl", "notes", "id"];

let r = await call("/api/health");           ok("health", JSON.stringify(r.j));
r = await call("/api/summary");              ok("summary anon status/nodes", `${r.status} / ${r.j.nodes?.length}`);
const anon: any[] = r.j.nodes || [];
ok("  public keys", Object.keys(anon[0] || {}).length);
ok("  leaked slug/beszelUrl/notes", PRIVATE_KEYS.filter(k => k in (anon[0] || {})).join(",") || "none ✅");
check(anon.length > 0 && !anon.some((n: any) => PRIVATE_KEYS.some(k => k in n)), "a private key is in the anonymous payload", PRIVATE_KEYS.filter(k => anon.some((n: any) => k in n)).join(","));
ok("  hub absent", !("hub" in r.j.beszel));
check(!("hub" in r.j.beszel), "the anonymous summary names the hub");
// the OS is a family for visitors: a name and a glyph id, never a version
check(anon.every((n: any) => !/\d/.test(n.os ?? "") && (n.os == null || typeof n.osFamily === "string")), "an OS version is visible to visitors", anon.map((n: any) => n.os).filter((os: string) => /\d/.test(os)).join(", "));
// the rate table is operator-only; only the converted figure is public
check(!("rates" in (r.j.meta?.currency || {})), "the anonymous summary carries the rate table");
ok("  meta", Object.keys(r.j.meta || {}).join(","));
ok("  totals", JSON.stringify(r.j.totals));
// disk: one meter per host, per-volume detail only in the tooltip payload
const nodes = anon;
ok("  disks[] on every node", nodes.every((n: any) => Array.isArray(n.disks)));
ok("  extraFs gone", nodes.every((n: any) => !("extraFs" in n)));
const multi = nodes.filter((n: any) => (n.disks || []).length > 1);
ok("  multi-volume hosts", multi.length ? multi.map((n: any) => n.label).join(", ") : "none configured");
ok("  joined disk spec", multi.length ? multi.every((n: any) => n.disk.includes(" | ")) : "n/a");
ok(
  "  bar tracks fullest",
  multi.length
    ? multi.every((n: any) => {
        const worst = Math.max(...n.disks.map((f: any) => (f.totalGB > 0 ? ((f.usedGB || 0) / f.totalGB) * 100 : f.pct || 0)));
        return Math.abs(n.diskPct - worst) <= 0.2;
      })
    : "n/a",
);

// a cookie that does not decode is just no session; it must not take the page down
const badCookie = await fetch(BASE + "/api/summary", { headers: { cookie: "junk=%E0%A4%A" } });
ok("malformed cookie on /api/summary", `${badCookie.status}`);
check(badCookie.status === 200, "a malformed cookie breaks the public summary", String(badCookie.status));

// a body past the cap is refused, with or without a declared length. Sent over a raw socket on
// purpose: Bun's fetch client goes on using a connection whose upload it gave up on, and the
// request after it would then get a bogus 400. Resolves to the status, or 0 if the connection was
// closed without an answer
const upload = (headers: string, body: Buffer, end = "") =>
  new Promise<number>((resolve) => {
    const u = new URL(BASE);
    let status = 0;
    let sent = 0;
    // localhost may resolve to ::1 first, which a server on 0.0.0.0 does not answer on
    const sock = connect(Number(u.port || 80), u.hostname === "localhost" ? "127.0.0.1" : u.hostname, () => {
      sock.write(`POST /api/login HTTP/1.1\r\nHost: ${u.host}\r\nContent-Type: application/json\r\n${headers}`);
      const more = () => {
        if (sock.destroyed) return;
        if (sent < 12) { sent++; sock.write(body, (e) => !e && more()); } // 3 MB, then the end of the body
        else if (end) sock.write(end);
      };
      more();
    });
    sock.on("data", (d) => { status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(d.toString("latin1"))?.[1]) || status; sock.destroy(); });
    sock.on("error", () => {});
    sock.on("close", () => resolve(status));
    setTimeout(() => sock.destroy(), 8000);
  });
{
  const data = Buffer.alloc(256 * 1024, 0x78);
  const chunk = Buffer.concat([Buffer.from(`${data.length.toString(16)}\r\n`), data, Buffer.from("\r\n")]);
  let status = await upload("Transfer-Encoding: chunked\r\n\r\n", chunk, "0\r\n\r\n");
  ok("3 MB chunked body on /api/login", `${status || "connection closed"}`);
  check(status === 413, "an oversized body is not refused with 413", String(status || "reset"));
  status = await upload(`Content-Length: ${3 << 20}\r\n\r\n`, data);
  ok("3 MB declared body on /api/login", `${status || "connection closed by the server"}`);
  check(status === 413 || status === 0, "an oversized body with a declared length is read", String(status));
}

r = await call("/api/login", { method: "POST", body: JSON.stringify({ password: "wrong" }) });
ok("login wrong pw", `${r.status} ${JSON.stringify(r.j)}`);
check(r.status === 401, "a wrong password is not rejected", String(r.status));
r = await call("/api/admin/settings");      ok("anon settings", `${r.status} ${JSON.stringify(r.j)}`);
check(r.status === 401, "anonymous /api/admin/settings is not refused", String(r.status));
r = await call("/api/admin/groups");         ok("anon groups", `${r.status}`);
check(r.status === 401, "anonymous /api/admin/groups is not refused", String(r.status));
r = await call("/api/admin/logo", { method: "POST", body: JSON.stringify({ mode: "auto" }) });
ok("anon logo preview", `${r.status}`);
check(r.status === 401, "anonymous /api/admin/logo is not refused", String(r.status));

r = await call("/api/login", { method: "POST", body: JSON.stringify({ password: PASSWORD }) });
ok("login right pw", `${r.status}`);
check(r.status === 200, "login with the right password failed — is ADMIN_PASSWORD this instance's console password?", String(r.status));
if (r.status !== 200) finish(); // nothing behind the login can be tested

r = await call("/api/summary");              ok("summary authed hub", r.j.beszel.hub || "none");
r = await call("/api/admin/state");          ok("admin state nodes/yabs", `${r.j.inventory?.nodes?.length} / ${Object.keys(r.j.yabs||{}).length}`);
r = await call("/api/admin/probe");          ok("admin probe", r.status);
r = await call("/api/admin/nope");           ok("admin unknown route", `${r.status} ${JSON.stringify(r.j)}`);

// settings: read, reject bad input, save the current values back unchanged
r = await call("/api/admin/settings");
ok("settings read", `${r.status} title=${r.j.title} theme=${r.j.theme} themes=${r.j.themes?.length}`);
const keep = { title: r.j.title, tagline: r.j.tagline, theme: r.j.theme, logo: r.j.logo, public: r.j.public };
r = await call("/api/admin/settings", { method: "PUT", body: JSON.stringify({ ...keep, theme: "neon" }) });
ok("settings bad theme", `${r.status} ${JSON.stringify(r.j)}`);
r = await call("/api/admin/settings", { method: "PUT", body: JSON.stringify({ ...keep, title: "" }) });
ok("settings empty title", `${r.status} ${JSON.stringify(r.j)}`);
r = await call("/api/admin/settings", { method: "PUT", body: JSON.stringify(keep) });
ok("settings save", `${r.status} ${r.j.theme}`);
r = await call("/api/admin/settings", { method: "GET" });
ok("settings persisted", `${r.j.title === keep.title && r.j.theme === keep.theme}`);
check(r.j.title === keep.title && r.j.theme === keep.theme, "a settings save did not persist");

// the cookie alone is not enough: a write naming another origin is refused
r = await call("/api/admin/settings", { method: "PUT", body: JSON.stringify(keep), headers: { origin: "https://evil.example" } });
ok("cross-site write", `${r.status} ${JSON.stringify(r.j)}`);
check(r.status === 403, "a write with a foreign Origin is accepted", String(r.status));

// visibility: an unpublished group leaves the payload, it is not merely hidden
r = await call("/api/admin/settings", { method: "PUT", body: JSON.stringify({ ...keep, public: { pricing: false, renewals: false, plans: false, benchmarks: false } }) });
ok("settings visibility save", `${r.status} ${JSON.stringify(r.j.public)}`);
let vis = await call("/api/summary");
const leak = (vis.j.nodes || []).filter((n: any) => n.price != null || n.daysToRenewal != null || n.provider != null || n.yabsId);
ok("private fields absent", `${leak.length === 0} monthly=${JSON.stringify(vis.j.totals?.monthly)} next=${vis.j.totals?.nextRenewalDays}`);
check(leak.length === 0 && vis.j.totals?.nextRenewal == null && Object.keys(vis.j.totals?.monthly || {}).length === 0, "an unpublished group is still in the payload");
ok("summary reports show map", `${JSON.stringify(vis.j.meta?.show)}`);
r = await call("/api/admin/settings", { method: "PUT", body: JSON.stringify({ ...keep, public: { ...keep.public, secrets: true } }) });
ok("visibility rejects unknown", `${r.status}`);
r = await call("/api/admin/settings", { method: "PUT", body: JSON.stringify(keep) });
ok("visibility restored", `${JSON.stringify(r.j.public) === JSON.stringify(keep.public)}`);
vis = await call("/api/summary");
ok("published again", `${(vis.j.nodes || []).filter((n: any) => n.price != null).length} priced`);

// logo: one renderer serves the page and the settings preview
r = await call("/api/admin/logo", { method: "POST", body: JSON.stringify({ title: "beszel status page", mode: "auto" }) });
const drawn = (r.j.lines || []).join("\n");
ok("logo auto rows", `${r.j.lines?.length} rows, widest ${r.j.width}`);
ok("logo draws the title", `${drawn.includes("██") && drawn.includes("╚═╝")}`);
r = await call("/api/admin/logo", { method: "POST", body: JSON.stringify({ mode: "custom", custom: "hi\nthere" }) });
ok("logo custom verbatim", `${JSON.stringify(r.j.lines)}`);
r = await call("/api/admin/logo", { method: "POST", body: JSON.stringify({ mode: "neon" }) });
ok("logo bad mode", `${r.status} ${JSON.stringify(r.j)}`);
r = await call("/api/admin/settings", { method: "PUT", body: JSON.stringify({ ...keep, logo: { mode: "custom", custom: "  " } }) });
ok("logo empty custom", `${r.status} ${JSON.stringify(r.j)}`);
r = await call("/api/admin/settings", { method: "PUT", body: JSON.stringify({ ...keep, logo: { mode: "neon", custom: "x" } }) });
ok("settings bad logo mode", `${r.status} ${JSON.stringify(r.j)}`);

// the logo panel saves on its own, and a site save leaves it alone
r = await call("/api/admin/logo", { method: "PUT", body: JSON.stringify({ mode: "custom", custom: "keepme\nline two" }) });
ok("logo save alone", `${r.status} ${r.j.logo?.mode} rows=${r.j.lines}`);
r = await call("/api/admin/settings", { method: "PUT", body: JSON.stringify({ title: keep.title, tagline: keep.tagline, theme: keep.theme }) });
ok("site save no logo sent", `${r.status}`);
r = await call("/api/admin/settings");
ok("site save keeps logo", `${r.j.logo?.mode} / ${JSON.stringify(r.j.logo?.custom)}`);
r = await call("/api/admin/logo", { method: "PUT", body: JSON.stringify({ mode: "custom", custom: "  " }) });
ok("logo save empty custom", `${r.status} ${JSON.stringify(r.j)}`);

// a pasted block of art survives the round trip and is escaped on the page
const art = " _   _\n| | | |\n<script>alert(1)</script>";
r = await call("/api/admin/settings", { method: "PUT", body: JSON.stringify({ ...keep, logo: { mode: "custom", custom: art } }) });
ok("settings save custom logo", `${r.status} ${r.j.logo?.mode}`);
const page = await (await fetch(BASE + "/")).text();
ok("page shows pasted art", `${page.includes("_   _") && page.includes("&lt;script&gt;")}`);
ok("page escapes pasted html", `${!page.includes("<script>alert(1)</script>")}`);
check(page.includes("_   _") && page.includes("&lt;script&gt;") && !page.includes("<script>alert(1)</script>"), "pasted html is not escaped on the page");
// a pasted logo is the operator's own layout: it stays as typed, not cut into cells
check(!/<pre class="logo"[\s\S]*?<\/pre>/.exec(page)?.[0].includes("<i>"), "a pasted logo was cut into cells");
ok("page prompt uses title", `${page.includes("root@" + keep.title)}`);

// a `$` in the operator's own text is literal: it must not duplicate half the page
r = await call("/api/admin/settings", { method: "PUT", body: JSON.stringify({ ...keep, title: "Cost $& more", tagline: "a$'b" }) });
const dollarPage = await (await fetch(BASE + "/")).text();
ok("page with '$' in title and tagline", `${(dollarPage.match(/<pre class="logo"/g) || []).length} logo block(s)`);
check((dollarPage.match(/<pre class="logo"/g) || []).length === 1 && dollarPage.includes("root@Cost $&amp; more"), "a '$' in the title corrupts the page");
r = await call("/api/admin/settings", { method: "PUT", body: JSON.stringify({ ...keep, title: keep.title }) });
const back = await (await fetch(BASE + "/")).text();
ok("page draws title again", `${back.includes("██")}`);
// the drawn banner is one cell a character, so a glyph a phone borrows at another width cannot skew a row
const bannerHtml = (back.match(/<pre class="logo"[^>]*>([\s\S]*?)<\/pre>/)?.[1] || "").trim();
const bannerCells = bannerHtml.match(/<i>[^<]<\/i>/g) || [];
const bannerChars = [...bannerHtml.replace(/<[^>]+>/g, "")].filter((c) => c !== "\n").length;
ok("banner cells", `${bannerCells.length} cells for ${bannerChars} characters`);
check(bannerCells.length > 0 && bannerCells.length === bannerChars, "the drawn banner is not one cell a character");

// the suite edits nodes, so it makes its own: a clone has different slugs, and
// hardcoding one would make this fail on every install but the author's
const TMP = "smoke-node";
r = await call(`/api/admin/node/${TMP}`, { method: "PUT", body: JSON.stringify({ label: "smoke node" }) });
ok("temp node created", `${r.status} ${r.j.node?.slug}`);

// a group left behind by an interrupted run would be refused as a duplicate below
for (const id of ["smoke-group", "smoke-secret"]) await call(`/api/admin/group/${id}`, { method: "DELETE" });

// groups: a public one is everyone's, a private one is the operator's alone
r = await call("/api/admin/groups", { method: "POST", body: JSON.stringify({ name: "smoke group", visibility: "public" }) });
const pubGroup = r.j.group?.id;
ok("group created public", `${r.status} ${pubGroup}`);
r = await call("/api/admin/groups", { method: "POST", body: JSON.stringify({ name: "smoke secret", visibility: "private" }) });
const privGroup = r.j.group?.id;
ok("group created private", `${r.status} ${privGroup}`);
r = await call("/api/admin/groups", { method: "POST", body: JSON.stringify({ name: "smoke group" }) });
ok("group duplicate refused", `${r.status}`);
check(r.status === 400, "a second group with the same name was accepted");
r = await call(`/api/admin/node/${TMP}`, { method: "PUT", body: JSON.stringify({ groups: [pubGroup, privGroup] }) });
ok("node joins both", `${r.status} ${JSON.stringify(r.j.node?.groups)}`);
// what the settings page lists: every group with how many nodes sit in it
r = await call("/api/admin/groups");
ok("groups listed", `${r.status} ${JSON.stringify(r.j.groups)}`);
check(
  r.status === 200 &&
    [pubGroup, privGroup].every((id) => r.j.groups?.some((g: any) => g.id === id && g.count === 1)),
  "GET /api/admin/groups does not list each group with its member count",
);
r = await call(`/api/admin/node/${TMP}`, { method: "PUT", body: JSON.stringify({ groups: ["no-such-group"] }) });
ok("node unknown group refused", `${r.status}`);
check(r.status === 400, "a node was saved into a group the fleet does not have");

// a visitor gets the public group and nothing of the private one: not in the list, not on the node
const seen = await (await fetch(BASE + "/api/summary")).json();
const seenNode = (seen.nodes || []).find((n: any) => n.label === "smoke node");
const privateLeak =
  (seen.groups || []).some((g: any) => g.visibility === "private") || (seenNode?.groups || []).some((g: any) => g.visibility === "private");
const publicShown =
  (seen.groups || []).some((g: any) => g.id === pubGroup) && (seenNode?.groups || []).some((g: any) => g.id === pubGroup);
ok("visitor sees the public group only", `groups=${JSON.stringify((seen.groups || []).map((g: any) => g.id))} node=${JSON.stringify(seenNode?.groups)}`);
check(!privateLeak && publicShown, "a private group is in the anonymous summary, or the public one is missing from it");
r = await call("/api/summary");
const mine = r.j.nodes.find((n: any) => n.label === "smoke node");
ok("operator sees both", JSON.stringify(mine?.groups?.map((g: any) => g.id)));
check((mine?.groups || []).some((g: any) => g.id === privGroup), "the operator cannot see the private group");

r = await call(`/api/admin/group/${privGroup}`, { method: "PUT", body: JSON.stringify({ name: "smoke secret renamed" }) });
ok("group renamed, id kept", `${r.status} ${r.j.group?.name} id=${r.j.group?.id}`);
r = await call(`/api/admin/group/${privGroup}`, { method: "DELETE" });
ok("group deleted", r.status);
r = await call("/api/admin/state");
const after = r.j.inventory.nodes.find((n: any) => n.slug === TMP);
ok("members detached on delete", JSON.stringify(after?.groups));
check(JSON.stringify(after?.groups) === JSON.stringify([pubGroup]), "deleting a group did not detach its members cleanly");
r = await call(`/api/admin/group/${pubGroup}`, { method: "DELETE" });
check(r.status === 200, "the public smoke group could not be removed");

// the operator tag is a link to the console; the page only shows it to a logged-in operator
const shell = await (await fetch(BASE + "/")).text();
ok("operator tag links to the console", `${/<a id="whoami"[^>]*href="\/admin"/.test(shell)}`);
check(/<a id="whoami"[^>]*href="\/admin"/.test(shell), "the operator tag is not a link to /admin");

// yabs round-trip
r = await call(`/api/admin/node/${TMP}/yabs`, { method: "PUT", body: JSON.stringify({ raw: "YABS v2024-06-09\nProcessor : AMD EPYC 7002", at: "2025-09-10T09:30:00.000Z" }) });
ok("yabs add", `${r.status} runs=${r.j.runs?.length}`);
const runId = r.j.runs?.[0]?.id;
r = await call(`/api/admin/node/${TMP}/yabs`);  ok("yabs list", r.status + " runs=" + r.j.runs?.length);
r = await call("/api/summary");
// the cpu spec's hover needs the silicon and the architecture on the public node
const hw = r.j.nodes.find((n: any) => n.cpuModel);
ok("public cpu model/arch", hw ? `${hw.cpuModel} / ${hw.arch}` : "missing");
const node = r.j.nodes.find((n: any) => n.yabsId);
ok("public yabsId/count", node ? `${node.yabsId} / ${node.yabsCount}` : "missing");
r = await call(`/api/yabs/${node.yabsId}`);  ok("public yabs fetch", `${r.status} runs=${r.j.runs?.length} ip-masked=${!/(\d+\.\d+\.\d+\.\d+)/.test(r.j.runs?.[0]?.raw||'')}`);
check(r.status === 200 && !/(\d+\.\d+\.\d+\.\d+)/.test(r.j.runs?.[0]?.raw || ""), "the public benchmark fetch failed or shows an address");
r = await call("/api/yabs/deadbeef");        ok("public yabs unknown", `${r.status}`);
check(r.status === 404, "an unknown benchmark handle is not a 404", String(r.status));
r = await call("/api/yabs/%E0%A4%A");        ok("public yabs malformed handle", `${r.status}`);
check(r.status === 404, "a malformed benchmark handle is not a 404", String(r.status));
r = await call(`/api/admin/node/${TMP}/yabs/${runId}`, { method: "DELETE" }); ok("yabs delete", `${r.status} runs=${r.j.runs?.length}`);

// inventory edit round-trip (notes stamping)
r = await call(`/api/admin/node/${TMP}`, { method: "PUT", body: JSON.stringify({ notes: [{ id: "t1", text: "refactor smoke", at: "2026-12-01" }] }) });
ok("node save", `${r.status} notes=${r.j.node?.notes?.length}`);
r = await call("/api/admin/state");          ok("notes persisted", r.j.inventory.nodes.find((n:any)=>n.slug===TMP).notes.length);
r = await call(`/api/admin/node/${TMP}`, { method: "PUT", body: JSON.stringify({ notes: [] }) }); ok("notes cleared", r.j.node?.notes?.length);

// two writes in flight together both survive
r = await call(`/api/admin/node/${TMP}`, { method: "PUT", body: JSON.stringify({ provider: "smoke co", purpose: "" }) });
let both = 0;
for (let i = 0; i < 10; i++) {
  await Promise.all([
    call(`/api/admin/node/${TMP}`, { method: "PUT", body: JSON.stringify({ purpose: `p${i}` }) }),
    call(`/api/admin/node/${TMP}`, { method: "PUT", body: JSON.stringify({ notes: [{ id: `n${i}`, text: "note" + i, at: "2026-12-03" }] }) }),
  ]);
  const st = await call("/api/admin/state");
  const n = st.j?.inventory?.nodes?.find((x: any) => x.slug === TMP);
  if (n?.purpose === `p${i}` && n?.notes?.some((x: any) => x.id === `n${i}`)) both++;
}
ok("concurrent writes both kept", `${both} of 10`);
check(both === 10, "overlapping writes lose data", `${both} of 10 kept`);

// spec overrides: the operator's word beats the hub's, and sync must not touch it
r = await call(`/api/admin/node/${TMP}`, {
  method: "PUT",
  body: JSON.stringify({ label: "smoke override test", hidden: true, overrides: { cpu: "9 vCPU smoke", disk: "1 TB smoke" } }),
});
ok("override put", `${r.status} ${JSON.stringify(r.j.node?.overrides)}`);
r = await call("/api/admin/state");
const ovStored = (r.j.inventory?.nodes || []).find((n: any) => n.slug === TMP);
ok("override stored", JSON.stringify(ovStored?.overrides));
r = await call("/api/admin/sync", { method: "POST" });
if (r.j.added === 0) {
  r = await call("/api/admin/state");
  const after = (r.j.inventory?.nodes || []).find((n: any) => n.slug === TMP);
  ok("override survives sync", JSON.stringify(after?.overrides));
} else {
  ok("override survives sync", `skipped — sync added ${r.j.added} node(s), inventory not settled`);
}
r = await call(`/api/admin/node/${TMP}`, { method: "PUT", body: JSON.stringify({ overrides: { cpu: "  ", disk: "" } }) });
ok("override cleared when blank", `${r.j.node?.overrides === undefined ? "undefined ✅" : JSON.stringify(r.j.node?.overrides)}`);
r = await call(`/api/admin/node/${TMP}`, { method: "DELETE" });
ok("override test node removed", r.status);

// archive round-trip: freeze a row — renewal kept, owned frozen, tiles drop it, sync skips it
r = await call(`/api/admin/node/${TMP}`, {
  method: "PUT",
  body: JSON.stringify({ label: "smoke archive", boughtOn: "2019-01-01", renewsOn: "2020-01-01", price: 100, cycle: "monthly", hidden: false }),
});
ok("archive fixture created", `${r.status} renews=${r.j.node?.renewsOn}`);
check(r.status === 200 && r.j.node?.renewsOn === "2020-01-01", "the archive fixture did not take its renewal date");
// the spend tile only exists while pricing is published — flip it on for the block, then back
const keepSettings = await call("/api/admin/settings");
const pricingKeep = keepSettings.j.public;
await call("/api/admin/settings", { method: "PUT", body: JSON.stringify({ ...keepSettings.j, public: { ...pricingKeep, pricing: true } }) });
const before = await (await fetch(BASE + "/api/summary")).json();
r = await call(`/api/admin/node/${TMP}/archive`, { method: "POST", body: JSON.stringify({ on: "2026-06-01" }) });
ok("archived", `${r.status} on=${r.j.node?.archivedOn} renews=${r.j.node?.renewsOn ?? "kept"}`);
check(r.status === 200 && r.j.node?.archivedOn === "2026-06-01", "archive did not stamp the date it was given", String(r.j.node?.archivedOn));
check(r.j.node?.renewsOn === "2020-01-01", "archive did not keep the renewal date", String(r.j.node?.renewsOn));
r = await call("/api/summary");
// the summary carries no slug: the public row is found by label
const arc = r.j.nodes.find((n: any) => n.label === "smoke archive");
const monthlyOf = (t: any) => Object.values(t?.monthly || {}).reduce((a: number, b: any) => a + Number(b), 0);
ok("public archived row", arc ? `status=${arc.status} on=${arc.archivedOn} owned=${arc.owned} renew=${arc.daysToRenewal}` : "missing");
check(arc && arc.status === "archived" && arc.archivedOn === "2026-06-01", "the archived row is not projected as archived", JSON.stringify(arc ? { status: arc.status, archivedOn: arc.archivedOn } : null));
check(arc && arc.daysToRenewal == null, "an archived row still carries a renewal countdown");
// bought 2019-01-01 → archived 2026-06-01: owned freezes at 7y 4m
check(arc && /^7y/.test(arc.owned || ""), "the owned duration did not freeze at the archived-on date", String(arc?.owned));
check(before.totals?.nodes === (r.j.totals?.nodes ?? 0) + 1, "the fleet tile still counts the archived row", `${before.totals?.nodes} -> ${r.j.totals?.nodes}`);
check(monthlyOf(before.totals) > monthlyOf(r.j.totals), "the spend tile did not drop the archived row", `${monthlyOf(before.totals)} -> ${monthlyOf(r.j.totals)}`);
await call("/api/admin/settings", { method: "PUT", body: JSON.stringify({ ...keepSettings.j, public: pricingKeep }) });
// an archived row sinks to the end of the list, whatever its label
r = await call(`/api/admin/node/smoke-zzz`, { method: "PUT", body: JSON.stringify({ label: "smoke zzz active", hidden: false }) });
r = await call("/api/summary");
const labels = r.j.nodes.map((n: any) => n.label);
check(
  labels[labels.length - 1] === "smoke archive" && labels.indexOf("smoke zzz active") < labels.length - 1,
  "the archived row does not sink to the end of the list",
  labels.join(", "),
);
ok("archived sinks to last", labels.join(" | "));
r = await call(`/api/admin/node/smoke-zzz`, { method: "DELETE" });
// a refresh pass must not touch the frozen row
const st1 = await call("/api/admin/state");
const frozen = st1.j.inventory.nodes.find((n: any) => n.slug === TMP);
await call("/api/admin/refresh", { method: "POST" });
const st2 = await call("/api/admin/state");
const thaw = st2.j.inventory.nodes.find((n: any) => n.slug === TMP);
ok("frozen through refresh", `${frozen?.syncedAt ?? "—"} -> ${thaw?.syncedAt ?? "—"}`);
check(
  (frozen?.syncedAt || null) === (thaw?.syncedAt || null) && JSON.stringify(frozen?.lastLive || null) === JSON.stringify(thaw?.lastLive || null),
  "a refresh pass changed an archived row's syncedAt or lastLive",
);
r = await call(`/api/admin/node/${TMP}/unarchive`, { method: "POST" });
ok("unarchived", `${r.status} archived=${r.j.node?.archived} on=${r.j.node?.archivedOn ?? "cleared"} renews=${r.j.node?.renewsOn}`);
check(r.status === 200 && !r.j.node?.archived && !r.j.node?.archivedOn && r.j.node?.renewsOn === "2020-01-01", "unarchive lost the renewal date or left archive fields behind");
r = await call(`/api/admin/node/${TMP}`, { method: "DELETE" });
ok("archive test node removed", r.status);

// pages + assets
for (const p of ["/", "/admin", "/admin/settings", "/settings.js", "/onboard.js", "/console.js", "/style.css", "/themes.css", "/app.js", "/admin.js", "/ytabs.js", "/theme.js", "/vendor/tippy.umd.min.js", "/nope", "/../server.ts"]) {
  const res = await fetch(BASE + p);
  ok(`page ${p}`, res.status);
}
// every response carries the baseline headers; the console pages refuse to be framed
{
  const pub = await fetch(BASE + "/");
  const adm = await fetch(BASE + "/admin");
  ok("security headers", `${pub.headers.get("x-content-type-options")} · csp ${pub.headers.get("content-security-policy") ? "on" : "off"} · admin framed: ${adm.headers.get("x-frame-options") || "allowed"}`);
  check(pub.headers.get("x-content-type-options") === "nosniff" && !!pub.headers.get("content-security-policy"), "the public page lacks its security headers");
  check(adm.headers.get("x-frame-options") === "DENY" && (adm.headers.get("content-security-policy") || "").includes("frame-ancestors 'none'"), "the console page can be framed");
  check(!(pub.headers.get("content-security-policy") || "").includes("frame-ancestors"), "the public page must stay embeddable");
}

// the token itself has to die: a copy taken before logging out must stop working. Sent by hand,
// because call() adopts the cleared cookie the logout response sets
const kept = cookie;
await call("/api/logout", { method: "POST" });
const replay = await fetch(BASE + "/api/admin/state", { headers: { cookie: kept } });
ok("after logout admin (token kept earlier)", replay.status);
check(replay.status === 401, "the session outlives logout", String(replay.status));

finish();
