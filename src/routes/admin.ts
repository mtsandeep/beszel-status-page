/** Operator console API — every route requires a session cookie. */
import * as beszel from "../beszel.ts";
import * as provision from "../provision.ts";
import * as store from "../store.ts";
import * as fx from "../fx.ts";
import * as yabs from "../yabs.ts";
import { NO_CONTEXT, crossSiteWrite, isAdmin, type Ctx } from "../auth.ts";
import { json, readJson, safeDecode } from "../http.ts";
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
import { specsFrom } from "../format.ts";
import { frozenReading } from "../view.ts";
import { diskSpecOf, syncExisting } from "../sync.ts";
import { mockInventory } from "../mock.ts";

const brief = (r: yabs.YabsRun) => ({ id: r.id, at: r.at });

/** YYYY-MM-DD, local clock — used to stamp edited notes */
const today = () => new Date().toISOString().slice(0, 10);

/** Operator console API — every route requires a session cookie. Writes to the inventory and
 *  the benchmark store wait in line, so two of them never overwrite each other. */
export function handleAdmin(req: Request, path: string, ctx: Ctx = NO_CONTEXT) {
  if (!path.startsWith("/api/admin")) return null;
  const writes = req.method !== "GET" && !/\/(fx|probe|beszel)(\/|$)/.test(path);
  return writes ? store.exclusive(() => handleAdminWrite(req, path, ctx)) : handleAdminWrite(req, path, ctx);
}

async function handleAdminWrite(req: Request, path: string, ctx: Ctx) {
  if (!isAdmin(req)) return json({ error: "unauthorised" }, 401);
  // the cookie alone is not enough on a write: the request has to come from this origin too
  const foreign = crossSiteWrite(req, ctx.peer);
  if (foreign)
    return json(
      { error: `Cross-site request refused — ${foreign}. A reverse proxy in front has to pass Host through, or set X-Forwarded-Host.` },
      403,
    );

  const inv = await store.load();
  // the rate cache holds the currencies this fleet bills in, plus the base
  const keepCodes = () => [...new Set([inv.meta.currency.base, ...inv.nodes.map((n) => n.currency || DEFAULT_CURRENCY)])];
  fx.setKeep(keepCodes());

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
      groups: inv.meta.groups,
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
        sync: inv.meta.sync,
        updated: inv.meta.updated,
      });
    }
    if (req.method === "PUT") {
      const body = await readJson(req);
      const title = String(body.title ?? "").trim();
      const tagline = String(body.tagline ?? "").trim();
      const theme = String(body.theme ?? "").trim();
      // the logo changes only when one is sent (the logo panel posts to /api/admin/logo)
      const hasLogo = !!body.logo && typeof body.logo === "object";
      const rawLogo = (hasLogo ? body.logo : {}) as Record<string, unknown>;
      const logoMode = String(rawLogo.mode ?? inv.meta.logo.mode).trim();
      const logoCustom = String(rawLogo.custom ?? inv.meta.logo.custom).replace(/\r\n?/g, "\n");
      const wordmark = String(rawLogo.wordmark ?? inv.meta.logo.wordmark).trim();
      if (!title) return json({ error: "title cannot be empty" }, 400);
      if (title.length > 60) return json({ error: "title is limited to 60 characters" }, 400);
      if (tagline.length > 90) return json({ error: "tagline is limited to 90 characters" }, 400);
      if (!isTheme(theme)) return json({ error: `unknown theme “${theme}”` }, 400);
      // only the keys sent change: a partial save must not unpublish the rest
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
      // scheduled refresh: only the console owns these two fields; last run stays server-side
      const hasSync = !!body.sync && typeof body.sync === "object";
      const rawSync = (hasSync ? body.sync : {}) as Record<string, unknown>;
      const nextSync = { ...inv.meta.sync };
      if (hasSync) {
        if (rawSync.enabled !== undefined) {
          if (typeof rawSync.enabled !== "boolean") return json({ error: "sync.enabled must be true or false" }, 400);
          nextSync.enabled = rawSync.enabled;
        }
        if (rawSync.minutes !== undefined) {
          const minutes = Number(rawSync.minutes);
          if (!Number.isFinite(minutes) || minutes < 5 || minutes > 1440) {
            return json({ error: "sync interval must be between 5 and 1440 minutes" }, 400);
          }
          nextSync.minutes = Math.round(minutes);
        }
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
      inv.meta.currency = nextCurrency;
      await fx.ensure(keepCodes());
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
          sync: nextSync,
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
        sync: saved.meta.sync,
        lines: logo.art(saved.meta).length,
      });
    }
    return json({ error: "method not allowed" }, 405);
  }

  // the block-letter font lives server-side; the client asks for a preview
  if (path === "/api/admin/logo" && req.method === "POST") {
    const body = await readJson(req);
    const mode = String(body.mode ?? "auto").trim();
    const custom = String(body.custom ?? "").replace(/\r\n?/g, "\n");
    const title = String(body.title ?? inv.meta.title);
    const wordmark = String(body.wordmark ?? inv.meta.logo.wordmark).trim();
    if (!isLogoMode(mode)) return json({ error: `unknown logo mode “${mode}”` }, 400);
    const lines = logo.art({ title, logo: { mode: mode as "auto" | "custom", custom, wordmark } });
    return json({ mode, lines, width: Math.max(0, ...lines.map((l) => l.length)) });
  }

  // the art panel has its own save
  if (path === "/api/admin/logo" && req.method === "PUT") {
    const body = await readJson(req);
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
    const { updated } = snap.ok ? syncExisting(inv, snap) : { updated: 0 };
    inv.meta.sync = {
      ...inv.meta.sync,
      lastAt: snap.at,
      lastOk: snap.ok,
      lastCaptured: snap.ok ? updated : 0,
      lastError: snap.ok ? null : snap.error || "Beszel unreachable",
    };
    await store.save(inv, { touch: false });
    return json({
      ok: snap.ok,
      at: snap.at,
      error: snap.error || null,
      systems: snap.systems.length,
      updated,
      sync: inv.meta.sync,
    });
  }

  // create inventory rows for untracked systems, specs from system_details
  if (path === "/api/admin/sync" && req.method === "POST") {
    const snap = await beszel.snapshot(true);
    if (snap.mock) return json({ error: "mock mode — configure BESZEL_* in .env first" }, 400);
    if (!snap.ok) return json({ error: snap.error, hint: snap.hint }, 400);

    const byId = new Map(snap.systems.map((s) => [s.id, s]));
    let added = 0;

    // refresh existing rows only; discovery stays below and is still explicit
    const { updated: refreshed } = syncExisting(inv, snap);

    // a linked row claims its system; anything unclaimed imports onto a free slug
    const linked = new Set(inv.nodes.filter((n) => n.id).map((n) => n.id as string));
    const taken = new Set(inv.nodes.map((n) => store.slugify(n.slug)));
    for (const s of snap.systems) {
      if (linked.has(s.id)) continue;
      const base = store.slugify(s.name);
      let slug = base;
      for (let i = 2; taken.has(slug); i++) slug = `${base.slice(0, 45)}-${i}`;
      taken.add(slug);
      // a new row starts hidden: the operator decides what the public page shows
      const reading = frozenReading(s);
      inv.nodes.push(
        store.normalize({
          id: s.id,
          label: s.name,
          slug,
          hidden: true,
          ...specsFrom(s.details),
          disk: diskSpecOf(s) || undefined,
          lastLive: reading ? { at: snap.at, ...reading } : undefined,
          syncedAt: snap.at,
        }),
      );
      added++;
    }

    // rows pointing at a system the hub no longer has: link kept, counted. An archived
    // row losing its system is the retirement it records, not a fault
    const missing = inv.nodes.filter((n) => n.id && !n.archived && !byId.has(n.id)).map((n) => n.slug);

    inv.meta.sync = {
      ...inv.meta.sync,
      lastAt: snap.at,
      lastOk: true,
      lastCaptured: refreshed,
      lastError: null,
    };
    await store.save(inv, { touch: false });
    return json({ ok: true, added, refreshed, total: inv.nodes.length, missing, sync: inv.meta.sync });
  }

  // ---- benchmark runs for one node: list, add, delete
  const yabsMatch = path.match(/^\/api\/admin\/node\/([^/]+)\/yabs(?:\/([^/]+))?$/);
  if (yabsMatch) {
    const nodeSlug = safeDecode(yabsMatch[1]);
    const runId = yabsMatch[2] ? safeDecode(yabsMatch[2]) : null;
    if (!inv.nodes.some((n) => n.slug === nodeSlug)) return json({ error: "no such node" }, 404);

    if (req.method === "PUT" && !runId) {
      const body = await readJson<Record<string, any>>(req);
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

  // ---- groups: the fleet's own clusters. The id is what nodes point at, so it is made once
  // and kept through renames
  if (path === "/api/admin/groups" && req.method === "GET") {
    // what the settings page lists: each group with how many nodes sit in it
    const count = (id: string) => inv.nodes.filter((n) => n.groups?.includes(id)).length;
    return json({ groups: inv.meta.groups.map((g) => ({ ...g, count: count(g.id) })) });
  }

  if (path === "/api/admin/groups" && req.method === "POST") {
    const body = await readJson<Record<string, any>>(req);
    const name = String(body.name ?? "").trim();
    const visibility = String(body.visibility ?? "private").trim();
    const problem = groupProblem(name, visibility, inv.meta.groups);
    if (problem) return json({ error: problem }, 400);
    const group: store.Group = {
      id: store.newGroupId(name, inv.meta.groups.map((g) => g.id)),
      name,
      visibility: visibility as store.GroupVisibility,
      order: store.normalizeGroupOrder(body.order),
    };
    inv.meta.groups.push(group);
    await store.save(inv);
    return json({ ok: true, group });
  }

  const groupMatch = path.match(/^\/api\/admin\/group\/([^/]+)$/);
  if (groupMatch) {
    const id = safeDecode(groupMatch[1]);
    const idx = inv.meta.groups.findIndex((g) => g.id === id);
    if (idx < 0) return json({ error: "no such group" }, 404);

    if (req.method === "PUT") {
      const body = await readJson<Record<string, any>>(req);
      const prev = inv.meta.groups[idx];
      const name = String(body.name ?? prev.name).trim();
      const visibility = String(body.visibility ?? prev.visibility).trim();
      const order = body.order === undefined ? prev.order : store.normalizeGroupOrder(body.order);
      const problem = groupProblem(name, visibility, inv.meta.groups, id);
      if (problem) return json({ error: problem }, 400);
      const group = { ...prev, name, visibility: visibility as store.GroupVisibility, order };
      inv.meta.groups[idx] = group;
      await store.save(inv);
      return json({ ok: true, group });
    }

    if (req.method === "DELETE") {
      inv.meta.groups.splice(idx, 1);
      // members are detached, not removed: a node left with no group is simply ungrouped
      for (const node of inv.nodes) {
        if (node.groups?.includes(id)) node.groups = node.groups.filter((g) => g !== id);
      }
      await store.save(inv);
      return json({ ok: true });
    }
    return json({ error: "method not allowed" }, 405);
  }

  // ---- archive / unarchive: the retirement switch. Archived rows are frozen — sync skips them,
  // the record stays even if its beszel system is deleted, and the renewal date stops rolling
  const archiveMatch = path.match(/^\/api\/admin\/node\/([^/]+)\/(archive|unarchive)$/);
  if (archiveMatch && req.method === "POST") {
    const slug = safeDecode(archiveMatch[1]);
    const node = inv.nodes.find((n) => n.slug === slug);
    if (!node) return json({ error: "no such node" }, 404);

    if (archiveMatch[2] === "unarchive") {
      node.archived = false;
      node.archivedOn = undefined;
      await store.save(inv);
      return json({ ok: true, node });
    }

    const body = await readJson<Record<string, any>>(req);
    const on = typeof body.on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.on) ? body.on : today();
    // one last good reading before the flag goes up; an unreachable hub archives with what it has
    const snap = await beszel.snapshot(true);
    const sys = node.id && snap.ok ? snap.systems.find((s) => s.id === node.id) : null;
    if (sys) {
      if (sys.details) {
        const specs = specsFrom(sys.details);
        node.cpu = specs.cpu || node.cpu;
        node.ram = specs.ram || node.ram;
        node.os = specs.os || node.os;
        node.cores = specs.cores || node.cores;
        node.threads = specs.threads || node.threads;
        node.cpuModel = specs.cpuModel || node.cpuModel;
        node.arch = specs.arch || node.arch;
      }
      const reading = frozenReading(sys);
      if (reading) {
        node.lastLive = { at: snap.at, ...reading };
        const disk = diskSpecOf(sys);
        if (disk) node.disk = disk;
      }
      node.syncedAt = snap.at;
    }
    node.archived = true;
    node.archivedOn = on;
    // renewsOn is kept: a record now, never a countdown while archived
    await store.save(inv);
    return json({ ok: true, node });
  }

  // ---- one inventory row
  if (path.startsWith("/api/admin/node/")) {
    const slug = safeDecode(path.replace("/api/admin/node/", ""));
    const idx = inv.nodes.findIndex((n) => n.slug === slug);

    if (req.method === "PUT") {
      const body = await readJson<Record<string, any>>(req);
      if (body.groups != null) {
        // a group the fleet does not have would be a label on the page that nothing can manage
        if (!Array.isArray(body.groups)) return json({ error: "groups must be a list of group ids" }, 400);
        const unknown = (body.groups as unknown[]).find(
          (id) => typeof id !== "string" || !inv.meta.groups.some((g) => g.id === id),
        );
        if (unknown !== undefined) {
          return json({ error: `unknown group “${typeof unknown === "string" ? unknown : ""}”` }, 400);
        }
      }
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
      // a new link is read now: specs, frozen reading and date all come from that system; a link that is gone keeps what it had
      if ((prev?.id || "") !== (merged.id || "")) {
        const snap = await beszel.snapshot();
        // freeze the old system's reading before the link moves
        const old = prev?.id ? snap.systems.find((s) => s.id === prev.id) : null;
        const oldReading = old ? frozenReading(old) : null;
        if (oldReading) merged.lastLive = { at: snap.at, ...oldReading };
        const found = merged.id ? snap.systems.find((s) => s.id === merged.id) : null;
        if (found) {
          const specs = specsFrom(found.details);
          merged.cpu = specs.cpu || merged.cpu;
          merged.ram = specs.ram || merged.ram;
          merged.os = specs.os || merged.os;
          merged.cores = specs.cores || merged.cores;
          merged.threads = specs.threads || merged.threads;
          merged.cpuModel = specs.cpuModel || merged.cpuModel;
          merged.arch = specs.arch || merged.arch;
          merged.syncedAt = snap.at;
          // a new link starts from that system's own reading, or none
          const foundReading = frozenReading(found);
          merged.lastLive = foundReading ? { at: snap.at, ...foundReading } : undefined;
          merged.disk = diskSpecOf(found) || undefined;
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
      // a currency new to the cache is fetched now, so the roll-up can convert it
      await fx.ensure(keepCodes());
      return json({ ok: true, node: merged });
    }

    if (req.method === "DELETE") {
      if (idx >= 0) inv.nodes.splice(idx, 1);
      await store.save(inv);
      fx.setKeep(keepCodes());
      return json({ ok: true });
    }
  }

  if (path === "/api/admin/meta" && req.method === "PUT") {
    const body = await readJson<Record<string, any>>(req);
    inv.meta = {
      ...inv.meta,
      title: String(body.title ?? inv.meta.title),
      tagline: String(body.tagline ?? inv.meta.tagline),
    };
    await store.save(inv);
    return json({ ok: true, meta: inv.meta });
  }

  // ------------------------------------------------------ beszel onboarding
  // optional: the same steps can be done by hand in the hub's PocketBase panel; superuser credentials arrive per request and are never stored
  if (path.startsWith("/api/admin/beszel/") && req.method === "POST") {
    const body = await readJson<Record<string, any>>(req);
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

/** Why a group cannot be saved as asked, or "" when it can. `except` is the group being
 *  renamed, which is allowed to keep its own name. */
function groupProblem(name: string, visibility: string, groups: store.Group[], except?: string): string {
  if (!name) return "a group needs a name";
  if (name.length > store.MAX_GROUP_NAME) return `a group name is limited to ${store.MAX_GROUP_NAME} characters`;
  if (visibility !== "public" && visibility !== "private") {
    return `unknown visibility “${visibility}” — public or private`;
  }
  if (groups.some((g) => g.id !== except && g.name.toLowerCase() === name.toLowerCase())) {
    return `there is already a group called “${name}”`;
  }
  return "";
}
