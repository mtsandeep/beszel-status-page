/**
 * The public projection of a node — an allow-list: only fields the page renders
 * are serialised. No id, slug, hub link or notes; a logged-in operator is the
 * one exception, because their cards show a deep link.
 */
import * as beszel from "./beszel.ts";
import * as store from "./store.ts";
import * as yabs from "./yabs.ts";
import { convert } from "./fx.ts";
import { DEFAULT_CURRENCY, PUBLIC_ALL, type PublicMap } from "./config.ts";
import { fmtMem, round1, vcpuOf, gbOf } from "./format.ts";
import type { Node } from "./store.ts";

/** Pair an inventory row with its Beszel system, by id first then by name. */
export function matchLive(node: Node, live: beszel.LiveSystem[]) {
  // an explicit link is the whole answer — falling back to a name match is what let a relinked row keep drawing the old system.
  if (node.id) return live.find((s) => s.id === node.id) || null;
  // legacy rows that were created before ids were stored, or rows whose system
  // was never linked: match the name the row was made from, never by position
  const targets = new Set([store.slugify(node.slug), store.slugify(node.label)].filter(Boolean));
  return live.find((s) => targets.has(store.slugify(s.name))) || null;
}

/** 12d / 3mo / 2y 4m */
export function ownedFor(boughtOn?: string): string | null {
  if (!boughtOn) return null;
  const start = Date.parse(`${boughtOn}T00:00:00Z`);
  if (Number.isNaN(start)) return null;
  const days = Math.floor((Date.now() - start) / 86_400_000);
  if (days < 0) return null;
  if (days < 30) return `${days}d`;
  const months = Math.floor(days / 30.44);
  if (months < 12) return `${months}mo`;
  const y = Math.floor(months / 12);
  const m = months % 12;
  return m ? `${y}y ${m}m` : `${y}y`;
}

/** the current cycle's end, so a past date means "renewed", not "overdue" */
const daysToRenewal = (n: Node) => store.daysUntil(store.nextRenewal(n) ?? undefined);

export function publicNode(
  node: Node,
  live: beszel.LiveSystem | null,
  hub: string,
  authed: boolean,
  yabsCount = 0,
  show: PublicMap = PUBLIC_ALL,
) {
  const d = live?.details;

  // one "disk" for the page, several volumes behind it: root first, then the
  // extras. One meter and one spec value; per-volume detail is in the tooltip.
  const disks: { name: string; totalGB: number; usedGB: number; pct: number | null }[] = [];
  if (live && live.diskTotalGB > 0) {
    disks.push({ name: "root", totalGB: live.diskTotalGB, usedGB: live.diskUsedGB, pct: round1(live.disk) });
  }
  for (const f of live?.extraFs || []) {
    if (f.totalGB > 0) disks.push({ name: f.name, totalGB: f.totalGB, usedGB: f.usedGB, pct: f.pct });
  }
  const diskTotal = round1(disks.reduce((a, f) => a + f.totalGB, 0));
  const diskUsed = round1(disks.reduce((a, f) => a + f.usedGB, 0));
  // 1006.85 GB reads as "1 TB", but 19.49 keeps its half: rounding to whole GB
  // made the spec line disagree with df on the same host
  const sizeLabel = (gb: number) =>
    gb >= 1000 ? `${round1(gb / 1000)} TB` : gb >= 100 ? `${Math.round(gb)} GB` : `${round1(gb)} GB`;
  const liveDisk =
    disks.length > 0 ? disks.map((f) => sizeLabel(f.totalGB)).join(" | ") : null;
  // override → last synced cache → live hub, so an override outlives every sync
  // and a down hub still shows the last known specification
  const ov = node.overrides || {};
  const out: Record<string, unknown> = {
    label: node.label,
    provider: node.provider || null,
    plan: node.plan || null,
    location: node.location || null,
    os: ov.os || node.os || d?.osName || null,
    cpu: ov.cpu || node.cpu || (d?.cores ? `${d.cores} vCPU${d.threads ? ` / ${d.threads} thr` : ""}` : null),
    ram: ov.ram || node.ram || (d?.memoryBytes ? fmtMem(d.memoryBytes) : null),
    disk: ov.disk || node.disk || liveDisk,
    bandwidth: node.bandwidth || null,
    purpose: node.purpose || null,
    // the date itself stays private
    owned: ownedFor(node.boughtOn),
    price: node.price ?? null,
    currency: node.currency || DEFAULT_CURRENCY,
    cycle: node.cycle || "monthly",
    daysToRenewal: daysToRenewal(node),
    // summary-level liveness only — Beszel owns the charts
    status: live ? live.status : "unknown",
    cpuPct: live && live.status === "up" ? round1(live.cpu) : null,
    memPct: live && live.status === "up" ? round1(live.mem) : null,
    // the bar tracks the fullest volume, so a root filling up behind an empty
    // data drive never hides (per-volume numbers are in the tooltip)
    diskPct: disks.length
      ? round1(
          Math.max(
            ...disks.map((f) =>
              f.totalGB > 0 ? ((f.usedGB || 0) / f.totalGB) * 100 : Number(f.pct) || 0,
            ),
          ),
        )
      : null,
    load: live?.load || null,
    threads: d?.threads || d?.cores || null,
    // cpu line tooltip: which silicon, and what it runs — hub facts, never overridden
    cpuModel: d?.cpuModel || null,
    arch: d?.arch || null,
    uptimeDays: live && live.status === "up" ? Math.floor(live.uptime / 86400) : null,
    memTotalBytes: live?.memTotalBytes || d?.memoryBytes || null,
    memUsedBytes: live?.memUsedBytes ?? null,
    swapTotalBytes: live?.swapTotalBytes ?? null,
    swapUsedBytes: live?.swapUsedBytes ?? null,
    // root filesystem on its own, for the fleet total
    diskTotalGB: live?.diskTotalGB ?? null,
    diskUsedGB: live?.diskUsedGB ?? null,
    // every volume, root included, in the order they should be listed
    disks,
    diskTotalAllGB: diskTotal || null,
    diskUsedAllGB: diskUsed || null,
  };
  // unpublished groups are removed outright — a null still tells the visitor
  // the field exists (and that a currency, a cycle or a vendor does too)
  if (!show.plans) {
    delete out.provider;
    delete out.plan;
    delete out.location;
  }
  if (!show.pricing) {
    delete out.price;
    delete out.currency;
    delete out.cycle;
  }
  if (!show.renewals) delete out.daysToRenewal;

  if (authed) out.beszelUrl = live ? `${hub}/system/${live.id}` : hub || null;
  // a benchmark handle exists only when there is something to show, and it is a
  // hash — the client fetches runs without learning the slug
  if (yabsCount > 0 && show.benchmarks) {
    out.yabsId = yabs.pubId(node.slug);
    out.yabsCount = yabsCount;
  }
  return out;
}

/** How the spend tile should read: one converted figure, or one figure per currency. */
export type MoneyRoll = { mode: "single" | "split"; base: string; rates: Record<string, number> | null };

/** Fleet totals for the readout strip; money and dates follow the same flags. */
export function buildTotals(
  visible: Node[],
  live: beszel.LiveSystem[],
  show: PublicMap = PUBLIC_ALL,
  money: MoneyRoll = { mode: "split", base: DEFAULT_CURRENCY, rates: null },
) {
  const currencies: Record<string, number> = {};
  if (show.pricing) {
    for (const n of visible) {
      const currency = n.currency || DEFAULT_CURRENCY;
      currencies[currency] = (currencies[currency] || 0) + store.monthlyCost(n);
    }
  }

  // only when every row converts
  let converted: { currency: string; amount: number } | null = null;
  if (show.pricing && money.mode === "single" && money.rates) {
    let sum = 0;
    let convertible = true;
    for (const [currency, amount] of Object.entries(currencies)) {
      const inBase = convert(amount, currency, money.base, money.rates);
      if (inBase == null) {
        convertible = false;
        break;
      }
      sum += inBase;
    }
    if (convertible) converted = { currency: money.base, amount: Math.round(sum * 100) / 100 };
  }

  const matched = visible.map((n) => matchLive(n, live));

  // in the currency that node is billed in
  const due = show.renewals
    ? visible
        .map((n) => ({ node: n, days: daysToRenewal(n) }))
        .filter((x): x is { node: Node; days: number } => typeof x.days === "number" && x.days >= 0)
        .sort((a, b) => a.days - b.days)[0]
    : undefined;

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
    // cents kept for the tooltip; the tile rounds
    monthly: Object.fromEntries(Object.entries(currencies).map(([c, v]) => [c, Math.round(v * 100) / 100])),
    converted,
    nextRenewal: due
      ? {
          days: due.days,
          label: due.node.label,
          // an unpublished price group must not reappear inside a tooltip
          price: show.pricing ? due.node.price ?? null : null,
          currency: due.node.currency || DEFAULT_CURRENCY,
          cycle: due.node.cycle || "monthly",
        }
      : null,
    nextRenewalDays: due?.days ?? null,
  };
}
