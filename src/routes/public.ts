/** Public, anonymous-facing endpoints: everything the dashboard needs. */
import * as beszel from "../beszel.ts";
import * as store from "../store.ts";
import * as fx from "../fx.ts";
import * as yabs from "../yabs.ts";
import { isAdmin } from "../auth.ts";
import { json, safeDecode } from "../http.ts";
import { BESZEL_PROJECT_URL, DEFAULT_THEME, THEME_FX, isTheme } from "../config.ts";
import { buildTotals, matchLive, publicNode, visibleGroups } from "../view.ts";
import { mockInventory } from "../mock.ts";
import type { Node } from "../store.ts";

const byLabel = (a: Node, b: Node) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" });

export async function handlePublic(req: Request, path: string) {
  if (path === "/api/health") {
    const snap = await beszel.snapshot();
    return json({ ok: true, mode: snap.mock ? "mock" : "live" });
  }

  if (path === "/api/summary") {
    const [inv, snap] = await Promise.all([store.load(), beszel.snapshot()]);
    fx.setKeep([inv.meta.currency.base, ...inv.nodes.map((n) => n.currency)]);
    // fetched table when the operator asked for one, their own numbers otherwise
    const prefs = inv.meta.currency;
    const table = prefs.auto ? (await fx.rates()).rates : fx.manualTable(prefs);
    const authed = isAdmin(req);
    const source = snap.mock && !inv.nodes.length ? mockInventory(snap.systems) : inv.nodes;
    // alphabetical everywhere the inventory is read; archived rows sink to the end,
    // keeping the same order among themselves
    const visible = source
      .filter((n) => !n.hidden)
      .sort((a, b) => Number(Boolean(a.archived)) - Number(Boolean(b.archived)) || byLabel(a, b));
    // the tiles speak for the active fleet: archived rows still render, but never count
    const counted = visible.filter((n) => !n.archived);
    const show = inv.meta.public;
    // a private group is the operator's: a visitor gets the public ones, and a node that sits
    // only in private groups arrives ungrouped
    const groups = visibleGroups(inv.meta.groups, authed);
    const yabsCounts = await yabs.countBySlug();
    const nodes = visible.map((n) =>
      publicNode(n, matchLive(n, snap.systems), beszel.hubUrl(), authed, yabsCounts[n.slug] || 0, show, inv.meta.groups),
    );

    return json({
      meta: {
        title: inv.meta.title,
        tagline: inv.meta.tagline,
        theme: inv.meta.theme,
        themeFx: THEME_FX[isTheme(inv.meta.theme) ? inv.meta.theme : DEFAULT_THEME],
        // so the client can drop the tiles and chips instead of rendering "—"
        show,
        // how the spend tile reads, and what the single figure is expressed in —
        // the rate table itself stays here (see ARCHITECTURE.md)
        currency: { mode: inv.meta.currency.mode, base: inv.meta.currency.base },
      },
      mode: snap.mock ? "mock" : snap.ok ? "live" : "degraded",
      authed,
      beszel: {
        ok: snap.ok,
        at: snap.at,
        link: BESZEL_PROJECT_URL,
        ...(authed ? { hub: beszel.hubUrl() || null } : {}),
      },
      totals: buildTotals(counted, snap.systems, show, {
        mode: inv.meta.currency.mode,
        base: inv.meta.currency.base,
        rates: table,
      }),
      // ordered by the operator's order numbers, ties alphabetical
      groups,
      nodes,
    });
  }

  // benchmark reports are addressed by an opaque hash, never the node slug
  if (path.startsWith("/api/yabs/")) {
    const handle = safeDecode(path.slice("/api/yabs/".length));
    const inv = await store.load();
    // unpublished benchmarks are not merely unlinked: the handle stops resolving
    if (!inv.meta.public.benchmarks) return json({ error: "not found" }, 404);
    const node = inv.nodes.find((n) => !n.hidden && yabs.pubId(n.slug) === handle);
    if (!node) return json({ error: "not found" }, 404);
    const runs = await yabs.listFor(node.slug);
    if (!runs.length) return json({ error: "not found" }, 404);
    // masked on write, masked again on read: a hand-edited or restored
    // yabs.json must not be able to publish an address
    return json({ label: node.label, runs: runs.map((r) => ({ ...r, raw: yabs.redact(r.raw) })) });
  }

  return null;
}
