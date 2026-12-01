/**
 * The public projection of a node.
 *
 * `publicNode` is an allow-list on purpose: only fields the page actually renders
 * are serialised. No system id, no slug, no hub deep link, no private notes — a
 * logged-in operator is the single exception, because their cards show a link.
 */
import * as beszel from "./beszel.ts";
import * as store from "./store.ts";
import * as yabs from "./yabs.ts";
import { DEFAULT_CURRENCY } from "./config.ts";
import { fmtMem, round1, vcpuOf, gbOf } from "./format.ts";
import type { Node } from "./store.ts";

/** Pair an inventory row with its Beszel system, by id first then by name. */
export function matchLive(node: Node, live: beszel.LiveSystem[]) {
  if (node.id) {
    const byId = live.find((s) => s.id === node.id);
    if (byId) return byId;
  }
  const targets = new Set([node.slug, store.slugify(node.label), store.slugify(live[0]?.name || "")].filter(Boolean));
  return (
    live.find((s) => targets.has(store.slugify(s.name))) ||
    live.find((s) => store.slugify(s.name) === node.slug || s.name.toLowerCase() === node.label.toLowerCase()) ||
    null
  );
}

export function publicNode(node: Node, live: beszel.LiveSystem | null, hub: string, authed: boolean, yabsCount = 0) {
  const d = live?.details;
  const liveDisk = live && live.diskTotalGB > 0 ? `${Math.round(live.diskTotalGB)} GB` : null;
  const out: Record<string, unknown> = {
    label: node.label,
    provider: node.provider || null,
    plan: node.plan || null,
    location: node.location || null,
    os: node.os || d?.osName || null,
    cpu: node.cpu || (d?.cores ? `${d.cores} vCPU${d.threads ? ` / ${d.threads} thr` : ""}` : null),
    ram: node.ram || (d?.memoryBytes ? fmtMem(d.memoryBytes) : null),
    disk: node.disk || liveDisk,
    bandwidth: node.bandwidth || null,
    purpose: node.purpose || null,
    price: node.price ?? null,
    currency: node.currency || DEFAULT_CURRENCY,
    cycle: node.cycle || "monthly",
    daysToRenewal: store.daysUntil(node.renewsOn),
    // summary-level liveness only — Beszel owns the charts
    status: live ? live.status : "unknown",
    cpuPct: live && live.status === "up" ? round1(live.cpu) : null,
    memPct: live && live.status === "up" ? round1(live.mem) : null,
    diskPct: live ? round1(live.disk) : null,
    load: live?.load || null,
    threads: d?.threads || d?.cores || null,
    uptimeDays: live && live.status === "up" ? Math.floor(live.uptime / 86400) : null,
    memTotalBytes: live?.memTotalBytes || d?.memoryBytes || null,
    memUsedBytes: live?.memUsedBytes ?? null,
    swapTotalBytes: live?.swapTotalBytes ?? null,
    swapUsedBytes: live?.swapUsedBytes ?? null,
    diskTotalGB: live?.diskTotalGB ?? null,
    diskUsedGB: live?.diskUsedGB ?? null,
    extraFs: (live?.extraFs || []).map((f) => ({ name: f.name, totalGB: f.totalGB, usedGB: f.usedGB, pct: f.pct })),
  };
  if (authed) out.beszelUrl = live ? `${hub}/system/${live.id}` : hub || null;
  // a benchmark handle only exists when there is something to show, and it is a
  // hash, so the client can fetch runs without ever learning the slug
  if (yabsCount > 0) {
    out.yabsId = yabs.pubId(node.slug);
    out.yabsCount = yabsCount;
  }
  return out;
}

/** Fleet totals for the readout strip. */
export function buildTotals(visible: Node[], live: beszel.LiveSystem[]) {
  const currencies: Record<string, number> = {};
  for (const n of visible) {
    const currency = n.currency || DEFAULT_CURRENCY;
    currencies[currency] = (currencies[currency] || 0) + store.monthlyCost(n);
  }
  const matched = visible.map((n) => matchLive(n, live));
  return {
    nodes: visible.length,
    online: matched.filter((s) => s?.status === "up").length,
    vcpu: visible.reduce((a, n) => a + (vcpuOf(n.cpu) || 0), 0),
    ramGB: Math.round(visible.reduce((a, n) => a + (gbOf(n.ram) || 0), 0)),
    diskGB: Math.round(
      visible.reduce(
        (a, n, i) => a + (gbOf(n.disk) || matched[i]?.diskTotalGB || 0) + (matched[i]?.extraFs || []).reduce((x, f) => x + f.totalGB, 0),
        0,
      ),
    ),
    monthly: Object.fromEntries(Object.entries(currencies).map(([c, v]) => [c, Math.round(v)])),
    nextRenewalDays:
      visible
        .map((n) => store.daysUntil(n.renewsOn))
        .filter((d): d is number => typeof d === "number" && d >= 0)
        .sort((a, b) => a - b)[0] ?? null,
  };
}
