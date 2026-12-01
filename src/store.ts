/** Inventory persistence — one JSON file, git-diffable, no database needed. */

import { join } from "node:path";
import { DATA_DIR, DEFAULT_CURRENCY } from "./config.ts";

export type Note = {
  id: string;
  text: string;
  at: string; // YYYY-MM-DD, when the note was written
  editedAt?: string; // YYYY-MM-DD, set when the text is changed later
};

export type Node = {
  id?: string; // Beszel system id
  slug: string;
  label: string;
  provider?: string;
  plan?: string;
  location?: string;
  os?: string;
  cpu?: string;
  ram?: string;
  disk?: string;
  bandwidth?: string;
  price?: number;
  currency?: string;
  cycle?: "monthly" | "quarterly" | "yearly";
  boughtOn?: string; // YYYY-MM-DD
  renewsOn?: string; // YYYY-MM-DD
  purpose?: string; // public one-liner
  notes?: Note[]; // private, admin only — append/edit/remove freely
  hidden?: boolean;
};

export type Inventory = {
  meta: { title: string; tagline: string; updated: string | null };
  nodes: Node[];
};

const FILE = join(DATA_DIR, "inventory.json");
const EXAMPLE = join(DATA_DIR, "inventory.example.json");

const blank = (): Inventory => ({
  meta: { title: "vpsfx", tagline: "infrastructure field notes", updated: null },
  nodes: [],
});

const parse = (data: any): Inventory => ({
  meta: { ...blank().meta, ...(data?.meta || {}) },
  nodes: Array.isArray(data?.nodes) ? data.nodes.map(normalize).sort(byLabel) : [],
});

export async function load(): Promise<Inventory> {
  const file = Bun.file(FILE);
  if (!(await file.exists())) {
    // first run: read the bundled example (never written back, so the first
    // admin save is what creates data/inventory.json for real)
    const example = Bun.file(EXAMPLE);
    if (await example.exists()) {
      try {
        return parse(await example.json());
      } catch {
        /* fall through to an empty inventory */
      }
    }
    return blank();
  }
  try {
    return parse(await file.json());
  } catch {
    return blank();
  }
}

/** every read and write keeps the inventory alphabetical by label */
export const byLabel = (a: Node, b: Node) =>
  a.label.localeCompare(b.label, undefined, { sensitivity: "base" });

export async function save(inv: Inventory): Promise<Inventory> {
  const clean: Inventory = {
    meta: { ...inv.meta, updated: new Date().toISOString() },
    nodes: inv.nodes.map(normalize).filter((n) => n.slug).sort(byLabel),
  };
  await Bun.write(FILE, JSON.stringify(clean, null, 2) + "\n");
  return clean;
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
    currency: str(n.currency) || DEFAULT_CURRENCY,
    cycle: ["monthly", "quarterly", "yearly"].includes(n.cycle) ? n.cycle : "monthly",
    boughtOn: dateStr(n.boughtOn),
    renewsOn: dateStr(n.renewsOn),
    purpose: str(n.purpose),
    notes: normalizeNotes(n.notes),
    hidden: Boolean(n.hidden),
  };
}

const dateStr = (v: any) => {
  const s = String(v ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined;
};

const today = () => new Date().toISOString().slice(0, 10);

const noteId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);

/** notes are an array so they can be added/edited/removed one at a time.
 *  A legacy single-string note is lifted into the first entry. */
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

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "node";

const str = (v: any) => (v == null ? undefined : String(v).trim() || undefined);

export const monthlyCost = (n: Node) => {
  const p = Number(n.price) || 0;
  if (n.cycle === "yearly") return p / 12;
  if (n.cycle === "quarterly") return p / 3;
  return p;
};

export const daysUntil = (iso?: string) => {
  if (!iso) return null;
  const then = new Date(iso + "T00:00:00Z").getTime();
  if (Number.isNaN(then)) return null;
  return Math.round((then - Date.now()) / 86_400_000);
};
