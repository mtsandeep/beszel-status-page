
const BASE = process.env.SMOKE_BASE || "http://localhost:4317";
let cookie = "";
const call = async (p: string, init: any = {}) => {
  const r = await fetch(BASE + p, { ...init, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) } });
  const s = r.headers.get("set-cookie"); if (s) cookie = s.split(";")[0];
  const t = await r.text(); let j: any; try { j = JSON.parse(t); } catch { j = t; }
  return { status: r.status, j };
};
const out: string[] = [];
const ok = (k: string, v: any) => out.push(`${k.padEnd(34)} ${v}`);

let r = await call("/api/health");           ok("health", JSON.stringify(r.j));
r = await call("/api/summary");              ok("summary anon status/nodes", `${r.status} / ${r.j.nodes?.length}`);
ok("  public keys", Object.keys(r.j.nodes?.[0] || {}).length);
ok("  leaked slug/beszelUrl/notes", ["slug","beszelUrl","notes","id"].filter(k => k in (r.j.nodes?.[0]||{})).join(",") || "none ✅");
ok("  hub absent", !("hub" in r.j.beszel));
ok("  beszel link", r.j.beszel.link);
ok("  meta", Object.keys(r.j.meta || {}).join(","));
ok("  totals", JSON.stringify(r.j.totals));
// disk: one meter per host, per-volume detail only in the tooltip payload
const nodes = r.j.nodes || [];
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

r = await call("/api/login", { method: "POST", body: JSON.stringify({ password: "wrong" }) });
ok("login wrong pw", `${r.status} ${JSON.stringify(r.j)}`);
r = await call("/api/admin/settings");      ok("anon settings", `${r.status} ${JSON.stringify(r.j)}`);
r = await call("/api/admin/logo", { method: "POST", body: JSON.stringify({ mode: "auto" }) });
ok("anon logo preview", `${r.status}`);

r = await call("/api/login", { method: "POST", body: JSON.stringify({ password: process.env.ADMIN_PASSWORD || "changeme" }) });
ok("login right pw", `${r.status}`);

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

// visibility: an unpublished group leaves the payload, it is not merely hidden
r = await call("/api/admin/settings", { method: "PUT", body: JSON.stringify({ ...keep, public: { pricing: false, renewals: false, plans: false, benchmarks: false } }) });
ok("settings visibility save", `${r.status} ${JSON.stringify(r.j.public)}`);
let vis = await call("/api/summary");
const leak = (vis.j.nodes || []).filter((n: any) => n.price != null || n.daysToRenewal != null || n.provider != null || n.yabsId);
ok("private fields absent", `${leak.length === 0} monthly=${JSON.stringify(vis.j.totals?.monthly)} next=${vis.j.totals?.nextRenewalDays}`);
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
ok("page prompt uses title", `${page.includes("root@" + keep.title)}`);
r = await call("/api/admin/settings", { method: "PUT", body: JSON.stringify(keep) });
ok("settings restored", `${r.status} ${r.j.logo?.mode}`);
const back = await (await fetch(BASE + "/")).text();
ok("page draws title again", `${back.includes("██")}`);

// the suite edits nodes, so it makes its own: a clone has different slugs, and
// hardcoding one would make this fail on every install but the author's
const TMP = "smoke-node";
r = await call(`/api/admin/node/${TMP}`, { method: "PUT", body: JSON.stringify({ label: "smoke node" }) });
ok("temp node created", `${r.status} ${r.j.node?.slug}`);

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
r = await call("/api/yabs/deadbeef");        ok("public yabs unknown", `${r.status}`);
r = await call(`/api/admin/node/${TMP}/yabs/${runId}`, { method: "DELETE" }); ok("yabs delete", `${r.status} runs=${r.j.runs?.length}`);

// inventory edit round-trip (notes stamping)
r = await call(`/api/admin/node/${TMP}`, { method: "PUT", body: JSON.stringify({ notes: [{ id: "t1", text: "refactor smoke", at: "2026-12-01" }] }) });
ok("node save", `${r.status} notes=${r.j.node?.notes?.length}`);
r = await call("/api/admin/state");          ok("notes persisted", r.j.inventory.nodes.find((n:any)=>n.slug===TMP).notes.length);
r = await call(`/api/admin/node/${TMP}`, { method: "PUT", body: JSON.stringify({ notes: [] }) }); ok("notes cleared", r.j.node?.notes?.length);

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

// pages + assets
for (const p of ["/", "/admin", "/admin/settings", "/settings.js", "/onboard.js", "/console.js", "/style.css", "/themes.css", "/app.js", "/admin.js", "/ytabs.js", "/theme.js", "/vendor/tippy.umd.min.js", "/nope", "/../server.ts"]) {
  const res = await fetch(BASE + p);
  ok(`page ${p}`, res.status);
}
r = await call("/api/logout", { method: "POST" });
r = await call("/api/admin/state");          ok("after logout admin", r.status);

console.log(out.join("\n"));
