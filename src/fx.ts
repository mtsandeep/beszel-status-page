/** Reference rates for the spend roll-up, relative to USD, served from cache. */
import { join } from "node:path";
import { DATA_DIR, FX_FALLBACK, FX_OFF, FX_TIMEOUT_MS, FX_TTL_MS, FX_URL } from "./config.ts";

const FILE = join(DATA_DIR, "fx.json");
const BASE = "USD";

export type Rates = {
  /** when this table was fetched; null means it is the built-in fallback */
  at: string | null;
  base: string;
  rates: Record<string, number>;
  source: "cache" | "fetched" | "builtin";
};

let memo: Rates | null = null;
/** the codes the cache keeps: every currency the fleet bills in, plus the base */
let keep = new Set<string>([BASE]);
let refreshing: Promise<void> | null = null;
/** last fetch attempt, so an offline box retries on a timer rather than per request */
let lastAttempt = 0;
const RETRY_MS = 10 * 60 * 1000;

const builtin = (): Rates => ({ at: null, base: BASE, rates: { ...FX_FALLBACK }, source: "builtin" });

const clean = (raw: unknown): Record<string, number> | null => {
  if (!raw || typeof raw !== "object") return null;
  const out: Record<string, number> = {};
  for (const [code, value] of Object.entries(raw as Record<string, unknown>)) {
    const n = Number(value);
    // skip rates that would erase spend
    if (/^[A-Z]{3}$/.test(code) && Number.isFinite(n) && n > 0) out[code] = n;
  }
  return Object.keys(out).length ? out : null;
};

/** narrow the cache to the codes the fleet uses; the base is always kept */
export function setKeep(codes: string[]) {
  keep = new Set([BASE, ...codes.map((c) => String(c).trim().toUpperCase()).filter(Boolean)]);
}

/** the stored cache's own codes, without the fallback merge */
const storedCodes = async (): Promise<Set<string>> => {
  try {
    const data = (await Bun.file(FILE).json()) as { rates?: Record<string, unknown> };
    return new Set(Object.keys(data?.rates || {}).map((c) => c.toUpperCase()));
  } catch {
    return new Set();
  }
};

export async function load(): Promise<Rates> {
  if (memo) return memo;
  try {
    const file = Bun.file(FILE);
    if (await file.exists()) {
      const data = (await file.json()) as { at?: string; rates?: unknown };
      const rates = clean(data?.rates);
      if (rates) {
        memo = {
          at: typeof data.at === "string" && !Number.isNaN(Date.parse(data.at)) ? data.at : null,
          base: BASE,
          // the fallback fills the gaps a feed never quotes
          rates: { ...FX_FALLBACK, ...rates, [BASE]: 1 },
          source: "cache",
        };
        return memo;
      }
    }
  } catch {
    // a corrupt cache is the same as no cache: fall through to the shipped table
  }
  // not memoised: a later fetch must show
  return builtin();
}

const isStale = (r: Rates) => !r.at || Date.now() - Date.parse(r.at) > FX_TTL_MS;

async function fetchRates(): Promise<void> {
  const res = await fetch(FX_URL, { signal: AbortSignal.timeout(FX_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`rates fetch failed: ${res.status}`);
  const body = (await res.json()) as { rates?: unknown };
  const rates = clean(body?.rates);
  if (!rates) throw new Error("rates fetch returned no usable table");
  const next: Rates = {
    at: new Date().toISOString(),
    base: BASE,
    rates: { ...FX_FALLBACK, ...rates, [BASE]: 1 },
    source: "fetched",
  };
  memo = next;
  try {
    const rates = Object.fromEntries(Object.entries(next.rates).filter(([code]) => keep.has(code)));
    await Bun.write(FILE, JSON.stringify({ at: next.at, base: BASE, rates }, null, 2));
  } catch {
    // a read-only volume keeps the rates in memory for this process only
  }
}

/** Fetch now, at most one at a time. Failure keeps whatever table we already have. */
export function refresh(force = false): Promise<void> {
  if (FX_OFF) return Promise.resolve();
  if (refreshing) return refreshing;
  // retry floor for an unreachable feed
  if (!force && Date.now() - lastAttempt < RETRY_MS) return Promise.resolve();
  lastAttempt = Date.now();
  refreshing = fetchRates()
    .catch((err) => {
      console.warn(`! rates: ${err instanceof Error ? err.message : err} (keeping the last known table)`);
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/**
 * Widen the cache for `codes` and fetch when one of them is not in it yet.
 * A currency the cache has never seen has no rate, so the roll-up would drop it.
 */
export async function ensure(codes: string[]): Promise<void> {
  setKeep(codes);
  if (FX_OFF) return;
  const have = await storedCodes();
  if ([...keep].some((code) => !have.has(code))) await refresh(true);
}

/** The table to use right now, plus a background refresh when it is old. */
export async function rates(): Promise<Rates> {
  const current = await load();
  if (isStale(current) && !FX_OFF) void refresh();
  return current;
}

/** `amount` in `from` expressed in `to`; null when a rate is unknown. */
export function convert(amount: number, from: string, to: string, rates: Record<string, number>): number | null {
  const source = rates[from];
  const target = rates[to];
  if (!source || !target || !Number.isFinite(amount)) return null;
  // rates are per 1 USD, so: amount → USD → target
  return (amount / source) * target;
}

/**
 * A typed table, anchored on `base`. Same shape as a fetched one, so `convert()`
 * works unchanged; null when nothing has been typed yet.
 */
export function manualTable(prefs: { base: string; rates: Record<string, number> }): Record<string, number> | null {
  if (!Object.keys(prefs.rates).length) return null;
  return { ...prefs.rates, [prefs.base]: 1 };
}

/** The fetched table re-anchored on `base`, to prefill the manual panel. */
export async function suggested(base: string): Promise<Record<string, number>> {
  const t = await rates();
  const out: Record<string, number> = {};
  for (const code of Object.keys(t.rates)) {
    const perBase = convert(1, base, code, t.rates);
    if (perBase != null) out[code] = Math.round(perBase * 1e4) / 1e4;
  }
  return out;
}

/** Operator-facing status for the settings page; no dates reach the public page. */
export async function info() {
  const t = await rates();
  return {
    enabled: !FX_OFF,
    at: t.at,
    base: t.base,
    source: t.source,
    currencies: Object.keys(t.rates).length,
    codes: Object.keys(t.rates).sort(),
    stale: isStale(t),
  };
}
