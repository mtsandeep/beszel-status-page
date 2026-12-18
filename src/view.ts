/**
 * The public projection of a node — an allow-list: only fields the page renders
 * are serialised. No id, slug, hub link or notes; a logged-in operator is the
 * one exception: an operator's cards show a deep link.
 */
import * as beszel from "./beszel.ts";
import * as store from "./store.ts";
import * as yabs from "./yabs.ts";
import { osFamily } from "./os.ts";
import { convert } from "./fx.ts";
import { DEFAULT_CURRENCY, PUBLIC_SAFE, type PublicMap } from "./config.ts";
import { fmtMem, round1, vcpuOf, gbOf } from "./format.ts";
import type { Group, Node } from "./store.ts";

/** Pair an inventory row with its Beszel system, by id. */
export function matchLive(node: Node, live: beszel.LiveSystem[]) {
  // id only: a cleared link must not re-match by name
  return node.id ? live.find((s) => s.id === node.id) || null : null;
}

/** the groups this caller may see: a private one is the operator's alone */
export const visibleGroups = (groups: Group[], authed: boolean) =>
  groups.filter((g) => authed || g.visibility === "public");

/** 12d / 3mo / 2y 4m */
/** the liveness numbers a card draws — the same shape live and frozen */
export function liveMetrics(s: beszel.LiveSystem, { stale = false } = {}) {
  const disks: { name: string; totalGB: number; usedGB: number; pct: number | null }[] = [];
  if (s.diskTotalGB > 0) {
    disks.push({ name: "root", totalGB: s.diskTotalGB, usedGB: s.diskUsedGB, pct: round1(s.disk) });
  }
  for (const f of s.extraFs || []) if (f.totalGB > 0) disks.push({ name: f.name, totalGB: f.totalGB, usedGB: f.usedGB, pct: f.pct });
  const up = s.status === "up";
  // `stale` draws the percentages a down system still carries in systems.info.
  // Absolute totals (mem, swap, disks) only survive while a stats row does.
  const show = up || stale;
  return {
    cpuPct: show ? round1(s.cpu) : null,
    memPct: show ? round1(s.mem) : null,
    // the bar tracks the fullest volume; per-volume numbers are in the tooltip
    diskPct: disks.length
      ? round1(
          Math.max(
            ...disks.map((f) =>
              f.totalGB > 0 ? ((f.usedGB || 0) / f.totalGB) * 100 : Number(f.pct) || 0,
            ),
          ),
        )
      : show
        ? round1(s.disk)
        : null,
    load: s.load || null,
    uptimeDays: up ? Math.floor(s.uptime / 86400) : null,
    uptimeSecs: up ? s.uptime : null,
    memTotalBytes: s.memTotalBytes || null,
    memUsedBytes: s.memUsedBytes ?? null,
    swapTotalBytes: s.swapTotalBytes ?? null,
    swapUsedBytes: s.swapUsedBytes ?? null,
    diskTotalGB: s.diskTotalGB ?? null,
    diskUsedGB: s.diskUsedGB ?? null,
    disks,
    diskTotalAllGB: round1(disks.reduce((a, f) => a + f.totalGB, 0)) || null,
    diskUsedAllGB: round1(disks.reduce((a, f) => a + f.usedGB, 0)) || null,
  };
}

export type LiveMetrics = ReturnType<typeof liveMetrics>;

/** "100 GB" / "100 GB | 1 TB" — the disk spec slot, from live/last-known totals. */
export function diskSpec(disks: { totalGB: number }[]): string | null {
  if (!disks.length) return null;
  const sizeLabel = (gb: number) =>
    gb >= 1000 ? `${round1(gb / 1000)} TB` : gb >= 100 ? `${Math.round(gb)} GB` : `${round1(gb)} GB`;
  return disks.map((f) => sizeLabel(f.totalGB)).join(" | ");
}

/** A reading worth freezing into the inventory: an up system with all three bars
 *  and a disk row, never the half-empty payload a down or just-connected system
 *  can produce. */
export function frozenReading(s: beszel.LiveSystem): LiveMetrics | null {
  if (s.status !== "up") return null;
  const m = liveMetrics(s);
  return m.cpuPct != null && m.memPct != null && m.diskPct != null && m.disks.length > 0 ? m : null;
}

export function ownedFor(boughtOn?: string, endOn?: string): string | null {
  if (!boughtOn) return null;
  const start = Date.parse(`${boughtOn}T00:00:00Z`);
  if (Number.isNaN(start)) return null;
  // an archived row stops at its archived-on date; a future date never pre-counts
  const endMs = endOn ? Date.parse(`${endOn}T00:00:00Z`) : Date.now();
  const end = Number.isNaN(endMs) ? Date.now() : Math.min(endMs, Date.now());
  const days = Math.floor((end - start) / 86_400_000);
  if (days < 0) return null;
  if (days < 30) return `${days}d`;
  const months = Math.floor(days / 30.44);
  if (months < 12) return `${months}mo`;
  const y = Math.floor(months / 12);
  const m = months % 12;
  return m ? `${y}y ${m}m` : `${y}y`;
}

/** the current cycle's end, so a past date means "renewed", not "overdue"; an archived row has none */
const daysToRenewal = (n: Node) => (n.archived ? null : store.daysUntil(store.nextRenewal(n) ?? undefined));

export function publicNode(
  node: Node,
  live: beszel.LiveSystem | null,
  hub: string,
  authed: boolean,
  yabsCount = 0,
  show: PublicMap = PUBLIC_SAFE,
  groups: Group[] = [],
) {
  // an archived row never reads the hub for readings; the live match is only
  // still consulted for the charts link, while the system exists
  const liveRead = node.archived ? null : live;
  const d = liveRead?.details;

  // A live reading when the system is up. When it is down, the last good reading
  // frozen in inventory.json; failing that, the percentages systems.info still
  // carries. Both are drawn as stale, never as live.
  let m: LiveMetrics | Record<string, any> | null = null;
  let frozenAt: string | null = null;
  if (liveRead?.status === "up") {
    m = liveMetrics(liveRead);
  } else if (node.lastLive) {
    m = node.lastLive;
    frozenAt = node.lastLive.at;
  } else if (liveRead?.status === "down") {
    m = liveMetrics(liveRead, { stale: true });
    frozenAt = liveRead.updated ? new Date(liveRead.updated).toISOString() : null;
  }
  const disks = m?.disks || [];
  const liveDisk = diskSpec(disks);
  // override → last synced cache → live hub
  const ov = node.overrides || {};
  // visitors get the family ("Debian"), never the version; the full string is operator-only
  const osFull = ov.os || node.os || d?.osName || null;
  const os = osFull ? osFamily(osFull) : null;
  const out: Record<string, unknown> = {
    label: node.label,
    provider: node.provider || null,
    plan: node.plan || null,
    location: node.location || null,
    osFamily: os?.family ?? null,
    // the family's name, for everyone; `os` below carries the version for the operator only
    osName: os?.name ?? null,
    os: os ? (authed ? osFull : os.name) : null,
    cpu: ov.cpu || node.cpu || (d?.cores ? `${d.cores} vCPU${d.threads ? ` / ${d.threads} thr` : ""}` : null),
    ram: ov.ram || node.ram || (d?.memoryBytes ? fmtMem(d.memoryBytes) : null),
    disk: ov.disk || node.disk || liveDisk,
    bandwidth: node.bandwidth || null,
    purpose: node.purpose || null,
    // the date itself stays private
    owned: ownedFor(node.boughtOn, node.archived ? node.archivedOn : undefined),
    price: node.price ?? null,
    currency: node.currency || DEFAULT_CURRENCY,
    cycle: node.cycle || "monthly",
    daysToRenewal: daysToRenewal(node),
    // liveness only — charts stay on beszel; with no live system the card shows the frozen reading
    status: node.archived ? "archived" : liveRead ? liveRead.status : "error",
    // Beszel stops rewriting systems.updated while a system is down, so it is the down
    // transition; an edit to the system record rewrites it. Approximate by one sample.
    downSince: liveRead && liveRead.status === "down" && liveRead.updated ? liveRead.updated : null,
    linked: Boolean(node.id),
    frozen: frozenAt,
    archived: Boolean(node.archived),
    archivedOn: node.archivedOn || null,
    cpuPct: m?.cpuPct ?? null,
    memPct: m?.memPct ?? null,
    diskPct: m?.diskPct ?? null,
    load: m?.load ?? null,
    threads: d?.threads || node.threads || d?.cores || node.cores || null,
    // cpu line tooltip: which silicon, and what it runs — hub facts, never overridden
    cpuModel: d?.cpuModel || node.cpuModel || null,
    arch: d?.arch || node.arch || null,
    uptimeDays: m?.uptimeDays ?? null,
    uptimeSecs: m?.uptimeSecs ?? (m?.uptimeDays != null ? m.uptimeDays * 86400 : null),
    memTotalBytes: m?.memTotalBytes || d?.memoryBytes || null,
    memUsedBytes: m?.memUsedBytes ?? null,
    swapTotalBytes: m?.swapTotalBytes ?? null,
    swapUsedBytes: m?.swapUsedBytes ?? null,
    // root filesystem on its own, for the fleet total
    diskTotalGB: m?.diskTotalGB ?? null,
    diskUsedGB: m?.diskUsedGB ?? null,
    // every volume, root included, in the order they should be listed
    disks,
    diskTotalAllGB: m?.diskTotalAllGB ?? null,
    diskUsedAllGB: m?.diskUsedAllGB ?? null,
  };
  // unpublished groups are removed, not nulled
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

  // a private group is not merely unlabelled on a visitor's page: it is not in the payload at all
  const inGroups = visibleGroups(groups, authed).filter((g) => node.groups?.includes(g.id));
  if (inGroups.length) out.groups = inGroups;

  // null when the link is gone: the client draws a "no beszel system" placeholder
  if (authed) out.beszelUrl = live ? `${hub}/system/${live.id}` : null;
  // a benchmark handle exists only when there are runs; it is a hash, never the slug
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
  show: PublicMap = PUBLIC_SAFE,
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
