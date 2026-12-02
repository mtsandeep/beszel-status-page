/**
 * YABS (Yet-Another-Bench-Script) runs, stored exactly as pasted — no parsing,
 * no re-formatting. The only rewrite is masking the host's IP addresses, since
 * this text is served publicly — done here on write, and again on the public
 * read in routes/public.ts. Stored under the node slug in data/yabs.json,
 * addressed publicly by a hash so the client never learns the slug.
 */
import { createHash } from "node:crypto";
import { mkdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { DATA_DIR } from "./config.ts";

export type YabsRun = {
  id: string;
  at: string; // ISO timestamp of when the run was recorded
  raw: string; // the report verbatim, addresses masked
};

type Store = { runs: Record<string, YabsRun[]> };

const FILE = join(DATA_DIR, "yabs.json");

/** opaque, non-reversible handle so the public API never sees a slug */
export const pubId = (slug: string) =>
  createHash("sha256").update(`yabs:${slug}`).digest("hex").slice(0, 12);

const rid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);

/** mask addresses only — everything else stays exactly as pasted */
export const redact = (text: string) =>
  text
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "x.x.x.x")
    // IPv6: any form carrying a "::" shorthand, or the full eight-group form
    .replace(/\b(?:[0-9a-f]{1,4}:){2,7}:(?:[0-9a-f]{1,4}:?){0,6}[0-9a-f]{0,4}\b/gi, "x:x:x::x")
    .replace(/\b(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}\b/gi, "x:x:x::x");

async function readStore(): Promise<Store> {
  const f = Bun.file(FILE);
  if (!(await f.exists())) return { runs: {} };
  try {
    const data = await f.json();
    return { runs: data?.runs && typeof data.runs === "object" ? data.runs : {} };
  } catch {
    return { runs: {} };
  }
}

/** temp + rename, so a concurrent read never sees a half-written store */
async function writeStore(s: Store): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.tmp`;
  await Bun.write(tmp, JSON.stringify(s, null, 2) + "\n");
  await rename(tmp, FILE);
}

/** first run: create the file with its shape so data/ is complete from boot */
export async function ensure(): Promise<void> {
  const f = Bun.file(FILE);
  if (await f.exists()) return;
  await writeStore({ runs: {} });
}

/** newest first */
const sortRuns = (runs: YabsRun[]) => [...runs].sort((a, b) => (a.at < b.at ? 1 : -1));

export async function listFor(slug: string): Promise<YabsRun[]> {
  const s = await readStore();
  return sortRuns(s.runs[slug] || []);
}

export async function countBySlug(): Promise<Record<string, number>> {
  const s = await readStore();
  const out: Record<string, number> = {};
  for (const [slug, runs] of Object.entries(s.runs)) out[slug] = sortRuns(runs).length;
  return out;
}

export async function addRun(slug: string, rawText: string, at?: string): Promise<YabsRun[]> {
  const text = rawText.replace(/\r\n/g, "\n").replace(/\s+$/, "");
  if (!text.trim()) throw new Error("paste a report first");
  if (text.length > 400_000) throw new Error("that report is too large");
  const s = await readStore();
  const run: YabsRun = { id: rid(), at: at || new Date().toISOString(), raw: redact(text) };
  s.runs[slug] = sortRuns([...(s.runs[slug] || []), run]);
  await writeStore(s);
  return s.runs[slug];
}

export async function removeRun(slug: string, id: string): Promise<YabsRun[]> {
  const s = await readStore();
  s.runs[slug] = sortRuns((s.runs[slug] || []).filter((r) => r.id !== id));
  await writeStore(s);
  return s.runs[slug];
}
