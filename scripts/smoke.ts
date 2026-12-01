
const BASE = "http://localhost:4317";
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
ok("  totals", JSON.stringify(r.j.totals));

r = await call("/api/login", { method: "POST", body: JSON.stringify({ password: "wrong" }) });
ok("login wrong pw", `${r.status} ${JSON.stringify(r.j)}`);
r = await call("/api/login", { method: "POST", body: JSON.stringify({ password: process.env.ADMIN_PASSWORD || "vpsfx-console" }) });
ok("login right pw", `${r.status}`);

r = await call("/api/summary");              ok("summary authed hub", r.j.beszel.hub || "none");
r = await call("/api/admin/state");          ok("admin state nodes/yabs", `${r.j.inventory?.nodes?.length} / ${Object.keys(r.j.yabs||{}).length}`);
r = await call("/api/admin/probe");          ok("admin probe", r.status);
r = await call("/api/admin/nope");           ok("admin unknown route", `${r.status} ${JSON.stringify(r.j)}`);

// yabs round-trip
r = await call("/api/admin/node/example-node/yabs", { method: "PUT", body: JSON.stringify({ raw: "YABS v2024-06-09\nProcessor : AMD EPYC 7002", at: "2025-09-10T09:30:00.000Z" }) });
ok("yabs add", `${r.status} runs=${r.j.runs?.length}`);
const runId = r.j.runs?.[0]?.id;
r = await call("/api/admin/node/example-node/yabs");  ok("yabs list", r.status + " runs=" + r.j.runs?.length);
r = await call("/api/summary");
const node = r.j.nodes.find((n: any) => n.yabsId);
ok("public yabsId/count", node ? `${node.yabsId} / ${node.yabsCount}` : "missing");
r = await call(`/api/yabs/${node.yabsId}`);  ok("public yabs fetch", `${r.status} runs=${r.j.runs?.length} ip-masked=${!/(\d+\.\d+\.\d+\.\d+)/.test(r.j.runs?.[0]?.raw||'')}`);
r = await call("/api/yabs/deadbeef");        ok("public yabs unknown", `${r.status}`);
r = await call(`/api/admin/node/example-node/yabs/${runId}`, { method: "DELETE" }); ok("yabs delete", `${r.status} runs=${r.j.runs?.length}`);

// inventory edit round-trip (notes stamping)
r = await call("/api/admin/node/example-node", { method: "PUT", body: JSON.stringify({ notes: [{ id: "t1", text: "refactor smoke", at: "2026-12-01" }] }) });
ok("node save", `${r.status} notes=${r.j.node?.notes?.length}`);
r = await call("/api/admin/state");          ok("notes persisted", r.j.inventory.nodes.find((n:any)=>n.slug==="example-node").notes.length);
r = await call("/api/admin/node/example-node", { method: "PUT", body: JSON.stringify({ notes: [] }) }); ok("notes cleared", r.j.node?.notes?.length);

// pages + assets
for (const p of ["/", "/admin", "/style.css", "/app.js", "/admin.js", "/ytabs.js", "/vendor/tippy.umd.min.js", "/nope", "/../server.ts"]) {
  const res = await fetch(BASE + p);
  ok(`page ${p}`, res.status);
}
r = await call("/api/logout", { method: "POST" });
r = await call("/api/admin/state");          ok("after logout admin", r.status);

console.log(out.join("\n"));
