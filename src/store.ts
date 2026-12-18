/** Inventory persistence — one JSON file, git-diffable, no database needed. */

import { copyFile, mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { DATA_DIR, DEFAULT_CURRENCY, DEFAULT_THEME, EXAMPLE_FILE, PUBLIC_IDS, PUBLIC_SAFE, isTheme, type PublicMap } from "./config.ts";

/** the four specs Beszel derives, and the only fields an override covers */
export const SPEC_KEYS = ["cpu", "ram", "disk", "os"] as const;
export type SpecKey = (typeof SPEC_KEYS)[number];
/** operator's word beats the hub's reading; sync never touches this */
export type Overrides = Partial<Record<SpecKey, string>>;

export type Note = {
  id: string;
  text: string;
  at: string; // YYYY-MM-DD, when the note was written
  editedAt?: string; // YYYY-MM-DD, set when the text is changed later
};

/** who gets to see a group: everyone, or only a logged-in operator */
export type GroupVisibility = "public" | "private";
export type Group = {
  id: string; // what a node's `groups` points at; made once, kept through renames
  name: string;
  visibility: GroupVisibility;
  /** where the group sits on the page: smaller shows first, ties alphabetical, 0 is the default */
  order: number;
};
/** a group name is a chip on a card, so it stays short */
export const MAX_GROUP_NAME = 40;

/** billing cycles, in months */
export const CYCLE_MONTHS = {
  monthly: 1,
  quarterly: 3,
  halfyearly: 6,
  yearly: 12,
  biennial: 24,
  triennial: 36,
} as const;

export type Cycle = keyof typeof CYCLE_MONTHS;

export type Node = {
  id?: string; // Beszel system id
  slug: string;
  label: string;
  provider?: string;
  plan?: string;
  location?: string;
  // cpu/ram/disk/os come from the hub; overrides is the operator's word and sync never writes it.
  os?: string;
  cpu?: string;
  ram?: string;
  disk?: string;
  bandwidth?: string;
  price?: number;
  currency?: string;
  cycle?: Cycle;
  /** hub hardware facts behind the cpu line: threads, cores, model, arch */
  cores?: number;
  threads?: number;
  cpuModel?: string;
  arch?: string;
  /** when cpu/ram/os were last read from the hub */
  syncedAt?: string;
  /** the liveness numbers as of the last good reading — drawn when there is no live
   *  system, or when the live system is down/paused */
  lastLive?: ({ at: string } & Record<string, any>) | undefined;
  boughtOn?: string; // YYYY-MM-DD
  renewsOn?: string; // YYYY-MM-DD
  overrides?: Overrides; // per-spec manual values, survive every sync
  purpose?: string; // public one-liner
  notes?: Note[]; // private, admin only — append/edit/remove freely
  hidden?: boolean;
  groups?: string[]; // ids of the groups this node sits in
  /** frozen row: sync skips it, and the record outlives its beszel system */
  archived?: boolean;
  archivedOn?: string; // YYYY-MM-DD
};

export type Logo = {
  /** "auto" draws the wordmark as block letters, "custom" is pasted art/text */
  mode: "auto" | "custom";
  custom: string;
  /** short text for the hero banner; the page title stays the long form */
  wordmark: string;
};

/** how the spend tile reads: one converted figure, or one figure per currency */
export type CurrencyMode = "single" | "split";
export type CurrencyPrefs = {
  mode: CurrencyMode;
  /** the currency the single figure is expressed in */
  base: string;
  /** fetch a daily table, or use `rates` */
  auto: boolean;
  /** units of each currency per 1 `base` */
  rates: Record<string, number>;
};

export type Meta = {
  title: string;
  tagline: string;
  theme: string;
  logo: Logo;
  /** which field groups the public page may render */
  public: PublicMap;
  currency: CurrencyPrefs;
  /** the fleet's own clusters, ordered by their order numbers, ties alphabetical */
  groups: Group[];
  /** scheduled refresh of cached specs and last-good readings; admin-only state */
  sync: SyncPrefs;
  updated: string | null;
};

export type SyncPrefs = {
  enabled: boolean;
  /** minutes between runs */
  minutes: number;
  /** last completed attempt, shown only in the console */
  lastAt: string | null;
  lastOk: boolean | null;
  lastCaptured: number;
  lastError: string | null;
};

export type Inventory = {
  meta: Meta;
  nodes: Node[];
};

const FILE = join(DATA_DIR, "inventory.json");
const EXAMPLE = EXAMPLE_FILE;

/** The env var seeds a new fleet; after that the console setting wins. */
function syncDefaults(): SyncPrefs {
  const raw = Number(process.env.LIVE_SNAPSHOT_MINUTES);
  const minutes = Number.isFinite(raw) && raw > 0 ? Math.min(Math.max(Math.round(raw), 5), 1440) : 60;
  return {
    enabled: !(Number.isFinite(raw) && raw === 0),
    minutes,
    lastAt: null,
    lastOk: null,
    lastCaptured: 0,
    lastError: null,
  };
}

function normalizeSync(v: any): SyncPrefs {
  const d = syncDefaults();
  const minutes = Number(v?.minutes);
  return {
    enabled: typeof v?.enabled === "boolean" ? v.enabled : d.enabled,
    minutes: Number.isFinite(minutes) && minutes >= 5 && minutes <= 1440 ? Math.round(minutes) : d.minutes,
    lastAt: typeof v?.lastAt === "string" && v.lastAt ? v.lastAt : null,
    lastOk: typeof v?.lastOk === "boolean" ? v.lastOk : null,
    lastCaptured: Number.isFinite(Number(v?.lastCaptured)) ? Math.max(0, Math.round(Number(v.lastCaptured))) : 0,
    lastError: typeof v?.lastError === "string" && v.lastError ? v.lastError : null,
  };
}

const blank = (): Inventory => ({
  meta: {
    title: "beszel status page",
    tagline: "infrastructure field notes",
    theme: "plain-dark",
    logo: { mode: "auto", custom: "", wordmark: "" },
    public: { ...PUBLIC_SAFE },
    currency: { mode: "single", base: DEFAULT_CURRENCY, auto: true, rates: {} },
    groups: [],
    sync: syncDefaults(),
    updated: null,
  },
  nodes: [],
});

const parse = (data: any): Inventory => {
  const groups = normalizeGroups(data?.meta?.groups);
  const known = new Set(groups.map((g) => g.id));
  return {
    meta: {
      ...blank().meta,
      ...(data?.meta || {}),
      theme: isTheme(data?.meta?.theme) ? data.meta.theme : DEFAULT_THEME,
      logo: {
        mode: data?.meta?.logo?.mode === "custom" ? "custom" : "auto",
        custom: typeof data?.meta?.logo?.custom === "string" ? data.meta.logo.custom : "",
        wordmark: typeof data?.meta?.logo?.wordmark === "string" ? data.meta.logo.wordmark.trim() : "",
      },
      // a group no file has ever spoken for stays private: only an explicit `true` publishes
      public: PUBLIC_IDS.reduce(
        (acc, id) => ({ ...acc, [id]: data?.meta?.public?.[id] === true }),
        {} as PublicMap,
      ),
      // absent in older files: one converted total from the daily table
      currency: {
        mode: data?.meta?.currency?.mode === "split" ? "split" : "single",
        base: isCurrencyCode(data?.meta?.currency?.base)
          ? data.meta.currency.base.trim().toUpperCase()
          : DEFAULT_CURRENCY,
        auto: data?.meta?.currency?.auto !== false,
        rates: cleanRates(data?.meta?.currency?.rates),
      },
      groups,
      sync: normalizeSync(data?.meta?.sync),
    },
    // a node may still name a group the file no longer lists: that id is dropped here, and on the next save
    nodes: Array.isArray(data?.nodes) ? data.nodes.map((n: any) => pruneGroups(normalize(n), known)).sort(byLabel) : [],
  };
};

/** A fresh install gets the example's schema and settings — but no nodes: demo rows would publish themselves. */
async function seed(): Promise<Inventory> {
  try {
    const example = Bun.file(EXAMPLE);
    if (await example.exists()) return { ...parse(await example.json()), nodes: [] };
  } catch {
    /* a broken example must not stop the app from starting */
  }
  return blank();
}

/** Temp file + rename, previous version kept as .bak — rename is atomic, a plain overwrite is not. */
const write = async (inv: Inventory): Promise<Inventory> => {
  await mkdir(DATA_DIR, { recursive: true });
  const body = JSON.stringify(inv, null, 2) + "\n";
  const tmp = `${FILE}.tmp`;
  await Bun.write(tmp, body);
  try {
    await copyFile(FILE, `${FILE}.bak`);
  } catch {
    /* first write, or the file is unreadable — a missing backup is not fatal */
  }
  await rename(tmp, FILE);
  return inv;
};

/** atomically replace the bytes of a file this store did not write (corrupt keep) */
const writeRaw = async (target: string, text: string) => {
  const tmp = `${target}.tmp`;
  await Bun.write(tmp, text);
  await rename(tmp, target);
};

/** one at a time: each caller waits for the one before it, however that ended. Inventory and
 *  benchmark writes are read-modify-write on a single file, so two in flight together would lose one. */
let tail: Promise<unknown> = Promise.resolve();
export function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = tail.then(fn, fn);
  tail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
};

/** Read the inventory, creating it when missing; an unparseable file is copied to .corrupt-<stamp> and the load refuses to continue. */
export async function load(): Promise<Inventory> {
  await mkdir(DATA_DIR, { recursive: true });
  if (!(await Bun.file(FILE).exists())) return write(await seed());
  // a read racing a write can come back short: retry twice before calling it corrupt
  for (let attempt = 0; ; attempt++) {
    const raw = await Bun.file(FILE).text();
    try {
      return parse(JSON.parse(raw));
    } catch {
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 60));
        continue;
      }
      // never overwrite bytes that do not parse
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const backup = FILE.replace(/\.json$/, `.corrupt-${stamp}.json`);
      try {
        await writeRaw(backup, raw);
        console.warn(`! inventory.json did not parse — kept a copy at ${backup}`);
      } catch {
        console.warn(`! inventory.json did not parse and could not be backed up`);
      }
      if (raw.trim().length > 2) {
        console.warn(`! inventory.json is unreadable (${raw.length} bytes) — refusing to reseed; fix or restore it`);
        throw new Error(`inventory.json is unreadable — kept ${backup}, not overwriting`);
      }
      return write(await seed());
    }
  }
}

/** every read and write keeps the inventory alphabetical by label */
export const byLabel = (a: Node, b: Node) =>
  a.label.localeCompare(b.label, undefined, { sensitivity: "base" });

export async function save(inv: Inventory, { touch = true } = {}): Promise<Inventory> {
  const groups = normalizeGroups(inv.meta.groups);
  const known = new Set(groups.map((g) => g.id));
  const clean: Inventory = {
    meta: { ...inv.meta, groups, updated: touch ? new Date().toISOString() : inv.meta.updated },
    nodes: inv.nodes.map((n) => pruneGroups(normalize(n), known)).filter((n) => n.slug).sort(byLabel),
  };
  // every admin mutation goes through the atomic write()
  return write(clean);
}

export function normalize(n: any): Node {
  const label = String(n.label || n.name || n.slug || "node").trim();
  return {
    id: n.id ? String(n.id) : undefined,
    slug: String(n.slug || slugify(label)),
    label,
    provider: str(n.provider),
    plan: str(n.plan),
    location: str(n.location),
    os: str(n.os),
    cpu: str(n.cpu),
    ram: str(n.ram),
    disk: str(n.disk),
    bandwidth: str(n.bandwidth),
    price: n.price === "" || n.price == null ? undefined : Number(n.price),
    // three letters or nothing: a hand-edited file must not put arbitrary text on the public page
    currency: (isCurrencyCode(n.currency) ? String(n.currency).trim().toUpperCase() : undefined) || DEFAULT_CURRENCY,
    cycle: n.cycle && n.cycle in CYCLE_MONTHS ? n.cycle : "monthly",
    cores: n.cores || undefined,
    threads: n.threads || undefined,
    cpuModel: n.cpuModel || undefined,
    arch: n.arch || undefined,
    syncedAt: n.syncedAt || undefined,
    lastLive: n.lastLive && typeof n.lastLive === "object" && n.lastLive.at ? n.lastLive : undefined,
    boughtOn: dateStr(n.boughtOn),
    renewsOn: dateStr(n.renewsOn),
    overrides: normalizeOverrides(n.overrides),
    purpose: str(n.purpose),
    notes: normalizeNotes(n.notes),
    hidden: Boolean(n.hidden),
    groups: normalizeGroupIds(n.groups),
    archived: Boolean(n.archived),
    archivedOn: n.archived ? dateStr(n.archivedOn) : undefined,
  };
}

/** the groups a node sits in: unique, non-empty ids. A lone string is lifted into a list. */
export function normalizeGroupIds(v: any): string[] | undefined {
  const raw = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
  const out: string[] = [];
  for (const one of raw) {
    const id = str(one);
    if (id && !out.includes(id)) out.push(id);
  }
  return out.length ? out : undefined;
}

/** the id a new group starts from: its name in slug form. slugify() answers "node" for a name
 *  with nothing slugifiable in it, which would be an odd id for a group */
const groupSlug = (name: string) => (slugify(name) === "node" && name.trim().toLowerCase() !== "node" ? "group" : slugify(name));

/** an id nothing points at yet: the name in slug form, numbered past the ids already taken */
export function newGroupId(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let id = groupSlug(name);
  for (let i = 2; used.has(id); i++) id = `${groupSlug(name).slice(0, 45)}-${i}`;
  return id;
}

/** the order groups list themselves in: the operator's number first, ties broken alphabetically */
export const byGroupOrder = (a: Group, b: Group) =>
  a.order - b.order || a.name.localeCompare(b.name, undefined, { sensitivity: "base" });

/** the fleet's groups, ordered by the operator's number, ties alphabetical. An entry is
 *  `{ id?, name, visibility?, order? }` — or just a name. One the file gives no visibility
 *  stays private: only an explicit "public" publishes. */
export function normalizeGroups(raw: unknown): Group[] {
  if (!Array.isArray(raw)) return [];
  const out: Group[] = [];
  for (const entry of raw) {
    const g: any = entry && typeof entry === "object" ? entry : { name: entry };
    const name = String(g.name ?? "").trim().slice(0, MAX_GROUP_NAME);
    const id = str(g.id) || groupSlug(name);
    if (!name || !id || out.some((x) => x.id === id)) continue;
    out.push({
      id,
      name,
      visibility: g.visibility === "public" ? "public" : "private",
      order: normalizeGroupOrder(g.order),
    });
  }
  return out.sort(byGroupOrder);
}

/** an order number: a whole number in sane bounds, 0 when absent or absurd */
export function normalizeGroupOrder(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), -999), 999) : 0;
}

/** a node's groups, cut back to the ones the fleet has */
function pruneGroups(n: Node, known: Set<string>): Node {
  const groups = n.groups?.filter((id) => known.has(id));
  return { ...n, groups: groups?.length ? groups : undefined };
}

/** empty keys drop out, which is how clearing an override clears it */
const normalizeOverrides = (v: any): Overrides | undefined => {
  if (!v || typeof v !== "object") return undefined;
  const out: Overrides = {};
  for (const key of SPEC_KEYS) {
    const val = str(v[key]);
    if (val) out[key] = val;
  }
  return Object.keys(out).length ? out : undefined;
};

const dateStr = (v: any) => {
  const s = String(v ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined;
};

const today = () => new Date().toISOString().slice(0, 10);

const noteId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);

/** notes are an array; a single-string note is lifted into the first entry */
export function normalizeNotes(v: any): Note[] {
  if (Array.isArray(v)) {
    return v
      .map((x) =>
        typeof x === "string"
          ? { id: noteId(), text: x.trim(), at: today() }
          : {
              id: String(x?.id || noteId()),
              text: String(x?.text ?? "").trim(),
              at: dateStr(x?.at) || today(),
              ...(dateStr(x?.editedAt) ? { editedAt: dateStr(x?.editedAt) } : {}),
            },
      )
      .filter((n) => n.text);
  }
  const legacy = String(v ?? "").trim();
  return legacy ? [{ id: noteId(), text: legacy, at: today() }] : [];
}

export const isCurrencyCode = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Z]{3}$/.test(v.trim().toUpperCase());

/** drop manual rates that are not usable numbers */
export const cleanRates = (raw: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [code, value] of Object.entries(raw as Record<string, unknown>)) {
    const key = String(code).trim().toUpperCase();
    const n = Number(value);
    if (isCurrencyCode(key) && Number.isFinite(n) && n > 0) out[key] = n;
  }
  return out;
};

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "node";

const str = (v: any) => (v == null ? undefined : String(v).trim() || undefined);

export const monthlyCost = (n: Node) => (Number(n.price) || 0) / (CYCLE_MONTHS[n.cycle as Cycle] ?? 1);

export const daysUntil = (iso?: string) => {
  if (!iso) return null;
  const then = new Date(iso + "T00:00:00Z").getTime();
  if (Number.isNaN(then)) return null;
  return Math.round((then - Date.now()) / 86_400_000);
};

/** whole months from a YYYY-MM-DD, clamped to the last day of the month it lands in */
const addMonths = (iso: string, months: number) => {
  const [y, m, d] = iso.split("-").map(Number);
  const to = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0)).getUTCDate();
  to.setUTCDate(Math.min(d, lastDay));
  return to.toISOString().slice(0, 10);
};

/** the end of the current cycle: from the renewal date, else the purchase date */
export const nextRenewal = (n: Node): string | null => {
  const anchor = n.renewsOn || n.boughtOn;
  if (!anchor) return null;
  const step = CYCLE_MONTHS[n.cycle ?? "monthly"];
  const now = today();
  if (anchor >= now) return anchor;
  const [ay, am] = anchor.split("-").map(Number);
  const [ty, tm] = now.split("-").map(Number);
  let k = Math.ceil(((ty - ay) * 12 + (tm - am)) / step);
  let iso = addMonths(anchor, k * step);
  while (iso < now) iso = addMonths(anchor, ++k * step);
  return iso;
};
