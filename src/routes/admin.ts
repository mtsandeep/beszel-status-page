/** Operator console API — every route requires a session cookie. */
import * as beszel from "../beszel.ts";
import * as provision from "../provision.ts";
import * as store from "../store.ts";
import * as fx from "../fx.ts";
import * as yabs from "../yabs.ts";
import { isAdmin } from "../auth.ts";
import { json } from "../http.ts";
import {
  CURRENCY_CODES,
  DEFAULT_CURRENCY,
  DEFAULT_THEME,
  THEMES,
  THEME_FX,
  LOGO_MODES,
  PUBLIC_FIELDS,
  isTheme,
  isLogoMode,
  isPublicField,
} from "../config.ts";
import * as logo from "../logo.ts";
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
        logo: { mode: inv.meta.logo.mode, custom: inv.meta.logo.custom, wordmark: inv.meta.logo.wordmark },
        logoModes: LOGO_MODES,
        logoLimits: {
          chars: logo.MAX_CUSTOM_CHARS,
          lines: logo.MAX_CUSTOM_LINES,
          cols: logo.MAX_CUSTOM_COLS,
          wordmark: logo.MAX_WORDMARK_CHARS,
        },
        public: inv.meta.public,
        publicFields: PUBLIC_FIELDS,
        currency: inv.meta.currency,
        updated: inv.meta.updated,
      });
    }
    if (req.method === "PUT") {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const title = String(body.title ?? "").trim();
      const tagline = String(body.tagline ?? "").trim();
      const theme = String(body.theme ?? "").trim();
      // a site save must not silently rewrite the logo: only touch it when the
      // caller actually sends one (the logo panel saves through /api/admin/logo)
      const hasLogo = !!body.logo && typeof body.logo === "object";
      const rawLogo = (hasLogo ? body.logo : {}) as Record<string, unknown>;
      const logoMode = String(rawLogo.mode ?? inv.meta.logo.mode).trim();
      const logoCustom = String(rawLogo.custom ?? inv.meta.logo.custom).replace(/\r\n?/g, "\n");
      const wordmark = String(rawLogo.wordmark ?? inv.meta.logo.wordmark).trim();
      if (!title) return json({ error: "title cannot be empty" }, 400);
      if (title.length > 60) return json({ error: "title is limited to 60 characters" }, 400);
      if (tagline.length > 90) return json({ error: "tagline is limited to 90 characters" }, 400);
      if (!isTheme(theme)) return json({ error: `unknown theme “${theme}”` }, 400);
      // only the fields the caller actually sent change: the settings page sends
      // the whole map, but a partial save must not silently unpublish the rest
      const hasPublic = !!body.public && typeof body.public === "object";
      const rawPublic = (hasPublic ? body.public : {}) as Record<string, unknown>;
      const nextPublic = { ...inv.meta.public };
      for (const [id, value] of Object.entries(rawPublic)) {
        if (!isPublicField(id)) return json({ error: `unknown visibility field “${id}”` }, 400);
        if (typeof value !== "boolean") return json({ error: `${id} must be true or false` }, 400);
        nextPublic[id] = value;
      }
      // currency: which figure the spend tile shows, and where its rates come from
      const hasCurrency = !!body.currency && typeof body.currency === "object";
      const rawCurrency = (hasCurrency ? body.currency : {}) as Record<string, unknown>;
      const nextCurrency = { ...inv.meta.currency };
      if (hasCurrency) {
        const mode = String(rawCurrency.mode ?? nextCurrency.mode).trim();
        if (mode !== "single" && mode !== "split") return json({ error: `unknown currency mode “${mode}”` }, 400);
        const base = String(rawCurrency.base ?? nextCurrency.base).trim().toUpperCase();
        if (!store.isCurrencyCode(base)) {
          return json({ error: `“${String(rawCurrency.base ?? "").trim() || "empty"}” is not a currency code — 3 letters, e.g. USD` }, 400);
        }
        nextCurrency.mode = mode;
        nextCurrency.base = base;
        nextCurrency.auto = rawCurrency.auto !== false;
        if (rawCurrency.rates !== undefined) {
          if (!rawCurrency.rates || typeof rawCurrency.rates !== "object") {
            return json({ error: "rates must be an object of code → number" }, 400);
          }
          const rates: Record<string, number> = {};
          for (const [code, value] of Object.entries(rawCurrency.rates as Record<string, unknown>)) {
            const key = String(code).trim().toUpperCase();
            if (!store.isCurrencyCode(key)) return json({ error: `“${String(code)}” is not a currency code — 3 letters, e.g. USD` }, 400);
            const n = Number(value);
            if (!Number.isFinite(n) || n <= 0) return json({ error: `rate for ${key} must be a number above 0` }, 400);
            rates[key] = n;
          }
          // the base is 1
          nextCurrency.rates = { ...rates, [base]: 1 };
        }
        const known = store.isCurrencyCode(base) && (CURRENCY_CODES.size === 0 || CURRENCY_CODES.has(base));
        if (!known) return json({ error: `“${base}” is not a currency code` }, 400);
      }
      if (hasLogo) {
        if (!isLogoMode(logoMode)) return json({ error: `unknown logo mode “${logoMode}”` }, 400);
        if (logoMode === "custom" && !logoCustom.trim())
          return json({ error: "custom logo is empty — paste some art or switch to auto" }, 400);
        if (logoCustom.length > logo.MAX_CUSTOM_CHARS)
          return json({ error: `custom logo is limited to ${logo.MAX_CUSTOM_CHARS} characters` }, 400);
        if (wordmark.length > logo.MAX_WORDMARK_CHARS)
          return json({ error: `wordmark is limited to ${logo.MAX_WORDMARK_CHARS} characters` }, 400);
      }
      // meta only: nodes are never touched by a settings save
      const saved = await store.save({
        ...inv,
        meta: {
          ...inv.meta,
          title,
          tagline,
          theme,
          logo: hasLogo ? { mode: logoMode as "auto" | "custom", custom: logoCustom, wordmark } : inv.meta.logo,
          public: nextPublic,
          currency: nextCurrency,
        },
      });
      return json({
        ok: true,
        title: saved.meta.title,
        tagline: saved.meta.tagline,
        theme: saved.meta.theme,
        logo: saved.meta.logo,
        public: saved.meta.public,
        currency: saved.meta.currency,
        lines: logo.art(saved.meta).length,
      });
    }
    return json({ error: "method not allowed" }, 405);
  }

  // the block-letter font lives server-side, so the client asks for a preview
  if (path === "/api/admin/logo" && req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const mode = String(body.mode ?? "auto").trim();
    const custom = String(body.custom ?? "").replace(/\r\n?/g, "\n");
    const title = String(body.title ?? inv.meta.title);
    const wordmark = String(body.wordmark ?? inv.meta.logo.wordmark).trim();
    if (!isLogoMode(mode)) return json({ error: `unknown logo mode “${mode}”` }, 400);
    const lines = logo.art({ title, logo: { mode: mode as "auto" | "custom", custom, wordmark } });
    return json({ mode, lines, width: Math.max(0, ...lines.map((l) => l.length)) });
  }

  // the art panel saves on its own, so it never shares the site form's save
  if (path === "/api/admin/logo" && req.method === "PUT") {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const mode = String(body.mode ?? "").trim();
    const custom = String(body.custom ?? "").replace(/\r\n?/g, "\n");
    const wordmark = String(body.wordmark ?? inv.meta.logo.wordmark).trim();
    if (!isLogoMode(mode)) return json({ error: `unknown logo mode “${mode}”` }, 400);
    if (wordmark.length > logo.MAX_WORDMARK_CHARS)
      return json({ error: `wordmark is limited to ${logo.MAX_WORDMARK_CHARS} characters` }, 400);
    if (mode === "custom" && !custom.trim())
      return json({ error: "custom logo is empty — paste some art or switch to auto" }, 400);
    if (custom.length > logo.MAX_CUSTOM_CHARS)
      return json({ error: `custom logo is limited to ${logo.MAX_CUSTOM_CHARS} characters` }, 400);
    const saved = await store.save({ ...inv, meta: { ...inv.meta, logo: { mode, custom, wordmark } } });
    return json({ ok: true, logo: saved.meta.logo, lines: logo.art(saved.meta).length });
  }

  if (path === "/api/admin/probe") return json(await beszel.probe());

  // reference rates: status, fleet currencies, and a table re-anchored on the base
  if (path === "/api/admin/fx") {
    const inv = await store.load();
    const prefs = inv.meta.currency;
    if (req.method === "POST") await fx.refresh(true);
    const info = await fx.info();
    return json({
      ok: true,
      ...info,
      anchor: info.base,
      base: prefs.base,
      auto: prefs.auto,
      used: [...new Set(inv.nodes.map((n) => (n.currency || DEFAULT_CURRENCY).toUpperCase()))].sort(),
      suggested: await fx.suggested(prefs.base),
    });
  }

  if (path === "/api/admin/refresh" && req.method === "POST") {
    const snap = await beszel.snapshot(true);
    return json({ ok: snap.ok, at: snap.at, error: snap.error || null, systems: snap.systems.length });
  }

  // create inventory rows for untracked systems, specs from system_details
  if (path === "/api/admin/sync" && req.method === "POST") {
    const snap = await beszel.snapshot(true);
    if (snap.mock) return json({ error: "mock mode — configure BESZEL_* in .env first" }, 400);
    if (!snap.ok) return json({ error: snap.error, hint: snap.hint }, 400);

    // a row claims its system by id, and its own name/slug: a relinked row must
    // not make sync create a second copy of a system that is already tracked,
    // because two rows sharing a slug are edited as one
    const existing = new Set<string>();
    for (const n of inv.nodes) {
      if (n.id) existing.add(n.id);
      existing.add(store.slugify(n.slug));
      existing.add(store.slugify(n.label));
    }
    const byId = new Map(snap.systems.map((s) => [s.id, s]));
    let added = 0;
    let refreshed = 0;

    // specs are re-derived from the hub every sync. `node.overrides` is absent
    // on purpose: the operator's values are the one thing a sync never touches.
    for (const node of inv.nodes) {
      const d = node.id ? byId.get(node.id)?.details : undefined;
      if (!d) continue;
      node.cpu = d.cores ? `${d.cores} vCPU${d.threads ? ` / ${d.threads} thr` : ""}` : node.cpu;
      node.ram = d.memoryBytes ? fmtMem(d.memoryBytes) : node.ram;
      node.os = d.osName || node.os;
      refreshed++;
    }

    for (const s of snap.systems) {
      if (existing.has(s.id) || existing.has(store.slugify(s.name))) continue;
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
      if (body.currency !== undefined) {
        const raw = String(body.currency ?? "").trim();
        if (raw) {
          const code = raw.toUpperCase();
          const known = store.isCurrencyCode(code) && (CURRENCY_CODES.size === 0 || CURRENCY_CODES.has(code));
          if (!known) return json({ error: `“${code || raw}” is not a currency code` }, 400);
          body.currency = code;
        }
      }
      const prev = idx >= 0 ? inv.nodes[idx] : null;
      const prevNotes = prev?.notes || [];
      const merged = store.normalize({
        ...(prev || { slug }),
        ...body,
        slug: prev ? prev.slug : slug,
      });
      // new system, new hardware: cached specs must not outlive the link (overrides are the operator's).
      const relinked = (prev?.id || "") !== (merged.id || "");
      if (relinked) {
        merged.cpu = undefined;
        merged.ram = undefined;
        merged.os = undefined;
      }
      // one system belongs to one row, and picking a held one is how two links get swapped.
      let swappedWith: string | undefined;
      if (merged.id) {
        const holder = inv.nodes.find((n, i) => i !== idx && n.id === merged.id);
        if (holder) {
          holder.id = prev?.id || undefined;
          holder.cpu = undefined;
          holder.ram = undefined;
          holder.os = undefined;
          swappedWith = holder.slug;
        }
      }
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
      return json({ ok: true, node: merged, ...(swappedWith ? { swappedWith } : {}) });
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

  // ------------------------------------------------------ beszel onboarding
  // optional: the operator can do all of this by hand in the hub's PocketBase
  // panel. Superuser credentials arrive with each request and are never stored.
  if (path.startsWith("/api/admin/beszel/") && req.method === "POST") {
    const body: any = await req.json().catch(() => ({}));
    if (!beszel.hubUrl()) return json({ error: "BESZEL_URL is not set — point it at your hub first" }, 400);
    const creds = { identity: String(body.identity || ""), password: String(body.password || "") };

    try {
      if (path === "/api/admin/beszel/inspect") {
        return json({ ok: true, hub: beszel.hubUrl(), ...(await provision.inspect(creds)) });
      }
      if (path === "/api/admin/beszel/apply") {
        const ids = Array.isArray(body.systemIds) ? body.systemIds.map(String) : [];
        if (!ids.length) return json({ error: "pick at least one system" }, 400);
        return json(
          await provision.apply(
            creds,
            { userId: body.userId || undefined, email: body.email || undefined, password: body.readerPassword || undefined },
            ids,
          ),
        );
      }
    } catch (err) {
      return json(beszelError(err), 400);
    }
    return json({ error: "not found" }, 404);
  }

  return json({ error: "not found" }, 404);
}

/** BeszelError carries a `hint`; keep both so the modal can show a fix, not just a failure */
function beszelError(err: unknown) {
  const e = err as Error & { hint?: string };
  return { error: e?.message || String(err), hint: e?.hint || "" };
}
