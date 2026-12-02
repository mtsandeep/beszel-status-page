/**
 * Operator console API. Every route here requires a valid session cookie; the
 * public page never touches this module.
 */
import * as beszel from "../beszel.ts";
import * as store from "../store.ts";
import * as yabs from "../yabs.ts";
import { isAdmin } from "../auth.ts";
import { json } from "../http.ts";
import { DEFAULT_THEME, THEMES, THEME_FX, isTheme } from "../config.ts";
import { fmtMem } from "../format.ts";
import { mockInventory } from "../mock.ts";

const brief = (r: yabs.YabsRun) => ({ id: r.id, at: r.at });

/** YYYY-MM-DD, local clock — used to stamp edited notes */
const today = () => new Date().toISOString().slice(0, 10);

export async function handleAdmin(req: Request, path: string) {
  if (!path.startsWith("/api/admin")) return null;
  if (!isAdmin(req)) return json({ error: "unauthorised" }, 401);

  const inv = await store.load();

  if (path === "/api/admin/state") {
    const snap = await beszel.snapshot();
    const inventory = snap.mock && !inv.nodes.length ? { ...inv, nodes: mockInventory(snap.systems) } : inv;
    // benchmark run index, keyed by slug — admin only, never in the public payload
    const yabsIndex: Record<string, { id: string; at: string }[]> = {};
    for (const node of inventory.nodes) {
      const runs = await yabs.listFor(node.slug);
      if (runs.length) yabsIndex[node.slug] = runs.map(brief);
    }
    return json({
      inventory,
      live: snap,
      hub: beszel.hubUrl() || null,
      configured: beszel.isConfigured(),
      yabs: yabsIndex,
    });
  }

  // ---------------------------------------------------------------- settings
  if (path === "/api/admin/settings") {
    if (req.method === "GET") {
      return json({
        title: inv.meta.title,
        tagline: inv.meta.tagline,
        theme: inv.meta.theme,
        themes: THEMES.map((id) => ({ id, fx: THEME_FX[id] })),
        updated: inv.meta.updated,
      });
    }
    if (req.method === "PUT") {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const title = String(body.title ?? "").trim();
      const tagline = String(body.tagline ?? "").trim();
      const theme = String(body.theme ?? "").trim();
      if (!title) return json({ error: "title cannot be empty" }, 400);
      if (title.length > 60) return json({ error: "title is limited to 60 characters" }, 400);
      if (tagline.length > 90) return json({ error: "tagline is limited to 90 characters" }, 400);
      if (!isTheme(theme)) return json({ error: `unknown theme “${theme}”` }, 400);
      // meta only: nodes are never touched by a settings save
      const saved = await store.save({ ...inv, meta: { ...inv.meta, title, tagline, theme } });
      return json({ ok: true, title: saved.meta.title, tagline: saved.meta.tagline, theme: saved.meta.theme });
    }
    return json({ error: "method not allowed" }, 405);
  }

  if (path === "/api/admin/probe") return json(await beszel.probe());

  if (path === "/api/admin/refresh" && req.method === "POST") {
    const snap = await beszel.snapshot(true);
    return json({ ok: snap.ok, at: snap.at, error: snap.error || null, systems: snap.systems.length });
  }

  // create inventory rows for any Beszel system we do not track yet, pulling the
  // hardware specs we can read straight from system_details
  if (path === "/api/admin/sync" && req.method === "POST") {
    const snap = await beszel.snapshot(true);
    if (snap.mock) return json({ error: "mock mode — configure BESZEL_* in .env first" }, 400);
    if (!snap.ok) return json({ error: snap.error, hint: snap.hint }, 400);

    const existing = new Set(inv.nodes.map((n) => n.id || store.slugify(n.label)));
    const byId = new Map(snap.systems.map((s) => [s.id, s]));
    let added = 0;
    let refreshed = 0;

    // specs are derived facts: always re-derive them from the hub so formatting
    // fixes (and hardware changes) land without anyone re-entering data
    for (const node of inv.nodes) {
      const d = node.id ? byId.get(node.id)?.details : undefined;
      if (!d) continue;
      node.cpu = d.cores ? `${d.cores} vCPU${d.threads ? ` / ${d.threads} thr` : ""}` : node.cpu;
      node.ram = d.memoryBytes ? fmtMem(d.memoryBytes) : node.ram;
      node.os = d.osName || node.os;
      refreshed++;
    }

    for (const s of snap.systems) {
      if (existing.has(s.id)) continue;
      const d = s.details;
      inv.nodes.push(
        store.normalize({
          id: s.id,
          label: s.name,
          slug: store.slugify(s.name),
          cpu: d?.cores ? `${d.cores} vCPU${d.threads ? ` / ${d.threads} thr` : ""}` : undefined,
          ram: d?.memoryBytes ? fmtMem(d.memoryBytes) : undefined,
          os: d?.osName || undefined,
        }),
      );
      added++;
    }

    await store.save(inv);
    return json({ ok: true, added, refreshed, total: inv.nodes.length });
  }

  // ---- benchmark runs for one node: list, add, delete
  const yabsMatch = path.match(/^\/api\/admin\/node\/([^/]+)\/yabs(?:\/([^/]+))?$/);
  if (yabsMatch) {
    const nodeSlug = decodeURIComponent(yabsMatch[1]);
    const runId = yabsMatch[2] ? decodeURIComponent(yabsMatch[2]) : null;
    if (!inv.nodes.some((n) => n.slug === nodeSlug)) return json({ error: "no such node" }, 404);

    if (req.method === "PUT" && !runId) {
      const body: any = await req.json().catch(() => ({}));
      try {
        const runs = await yabs.addRun(nodeSlug, String(body.raw || ""), body.at || undefined);
        return json({ ok: true, runs: runs.map(brief) });
      } catch (err: any) {
        return json({ error: err?.message || "could not read that report" }, 400);
      }
    }
    if (req.method === "GET" && !runId) return json({ runs: await yabs.listFor(nodeSlug) });
    if (req.method === "DELETE" && runId) {
      const runs = await yabs.removeRun(nodeSlug, runId);
      return json({ ok: true, runs: runs.map(brief) });
    }
    return json({ error: "method not allowed" }, 405);
  }

  // ---- one inventory row
  if (path.startsWith("/api/admin/node/")) {
    const slug = decodeURIComponent(path.replace("/api/admin/node/", ""));
    const idx = inv.nodes.findIndex((n) => n.slug === slug);

    if (req.method === "PUT") {
      const body: any = await req.json().catch(() => ({}));
      const prevNotes = idx >= 0 ? inv.nodes[idx].notes || [] : [];
      const merged = store.normalize({
        ...(idx >= 0 ? inv.nodes[idx] : { slug }),
        ...body,
        slug: idx >= 0 ? inv.nodes[idx].slug : slug,
      });
      // stamp editedAt when an existing note's text actually changed
      const stampDay = today();
      merged.notes = (merged.notes || []).map((note) => {
        const old = prevNotes.find((p) => p.id === note.id);
        const stamp = old && old.text !== note.text ? stampDay : note.editedAt;
        return { ...note, editedAt: stamp || undefined };
      });
      if (idx >= 0) inv.nodes[idx] = merged;
      else inv.nodes.push(merged);
      await store.save(inv);
      return json({ ok: true, node: merged });
    }

    if (req.method === "DELETE") {
      if (idx >= 0) inv.nodes.splice(idx, 1);
      await store.save(inv);
      return json({ ok: true });
    }
  }

  if (path === "/api/admin/meta" && req.method === "PUT") {
    const body: any = await req.json().catch(() => ({}));
    inv.meta = {
      ...inv.meta,
      title: String(body.title ?? inv.meta.title),
      tagline: String(body.tagline ?? inv.meta.tagline),
    };
    await store.save(inv);
    return json({ ok: true, meta: inv.meta });
  }

  return json({ error: "not found" }, 404);
}
