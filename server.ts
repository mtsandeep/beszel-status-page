/**
 * beszel-status-page — public inventory + private operator console.
 * Beszel credentials stay server-side; the browser only ever sees an
 * allow-listed summary (see src/view.ts). Charts and history stay in Beszel.
 */
import * as beszel from "./src/beszel.ts";
import * as store from "./src/store.ts";
import * as yabs from "./src/yabs.ts";
import { syncExisting } from "./src/sync.ts";
import { DATA_DIR, PORT, logSecretNotes, startupProblem } from "./src/config.ts";
import { join, relative } from "node:path";
import { HttpError, MAX_BODY, json, servePage } from "./src/http.ts";
import { requestContext } from "./src/auth.ts";
import { handlePublic } from "./src/routes/public.ts";
import { handleAuth } from "./src/routes/auth.ts";
import { handleAdmin } from "./src/routes/admin.ts";

// a missing or placeholder console password stops the boot before anything listens
const problem = startupProblem();
if (problem) {
  console.error(problem);
  process.exit(1);
}
logSecretNotes();

const API_ROUTES = [handlePublic, handleAuth, handleAdmin];

const server = Bun.serve({
  port: PORT,
  // turns away a body with a declared length; readJson() counts the rest as it arrives
  maxRequestBodySize: MAX_BODY,
  async fetch(req) {
    const { pathname } = new URL(req.url);
    // who the request came from, as far as this process can tell
    const ctx = requestContext(req, server.requestIP(req));

    if (pathname.startsWith("/api/")) {
      for (const route of API_ROUTES) {
        const res = await route(req, pathname, ctx);
        if (res) return res;
      }
      return json({ error: "not found" }, 404);
    }

    return servePage(req, pathname, ctx.peer);
  },
  // an exception anywhere above becomes a plain 500: no stack, no paths, the same shape as every other error
  error(err) {
    if (err instanceof HttpError) return json({ error: err.message }, err.status);
    console.error("! unhandled error:", err);
    return json({ error: "internal error" }, 500);
  },
});

// create the data files before the first request, so a fresh clone has them on disk
const inventory = await store.load();
await yabs.ensure();
// the real path, not a guess: DATA_DIR decides where the file lands
console.log(`inventory: ${inventory.nodes.length} node(s) · ${relative(process.cwd(), join(DATA_DIR, "inventory.json"))}`);
console.log(`beszel-status-page listening on http://localhost:${server.port}`);
console.log(`beszel: ${beszel.isConfigured() ? beszel.hubUrl() : "not configured (mock mode)"}`);

/** The console owns the interval; this only checks whether a run is due. A minute
 *  is fine-grained enough for anything between 5 and 1440 minutes. */
const SYNC_CHECK_MS = 60_000;
let syncing = false;

async function scheduledSync() {
  if (syncing) return;
  syncing = true;
  try {
    const inv = await store.load();
    const pref = inv.meta.sync;
    if (!pref.enabled) return;
    const last = pref.lastAt ? Date.parse(pref.lastAt) : 0;
    if (Number.isFinite(last) && Date.now() - last < pref.minutes * 60_000) return;

    const snap = await beszel.snapshot(true);
    await store.exclusive(async () => {
      const cur = await store.load();
      if (snap.ok) {
        const { updated } = syncExisting(cur, snap);
        cur.meta.sync = {
          ...cur.meta.sync,
          lastAt: snap.at,
          lastOk: true,
          lastCaptured: updated,
          lastError: null,
        };
      } else {
        cur.meta.sync = {
          ...cur.meta.sync,
          lastAt: snap.at,
          lastOk: false,
          lastCaptured: 0,
          lastError: snap.error || "Beszel unreachable",
        };
      }
      await store.save(cur, { touch: false });
    });
  } catch (err) {
    console.error("! scheduled sync failed:", err);
    // record the failure, but don't retry more often than the configured interval
    try {
      await store.exclusive(async () => {
        const cur = await store.load();
        cur.meta.sync = {
          ...cur.meta.sync,
          lastAt: new Date().toISOString(),
          lastOk: false,
          lastCaptured: 0,
          lastError: err instanceof Error ? err.message : "sync failed",
        };
        await store.save(cur, { touch: false });
      });
    } catch {
      /* the file itself is unreadable; the next request will surface it */
    }
  } finally {
    syncing = false;
  }
}

if (beszel.isConfigured()) {
  void scheduledSync();
  setInterval(scheduledSync, SYNC_CHECK_MS);
}
