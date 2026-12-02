/**
 * vpsfx — public VPS inventory + private operator console.
 *
 * The public side never touches Beszel with credentials in the browser: the
 * server merges data/inventory.json with a cached Beszel snapshot and publishes
 * an allow-listed summary. Charts and history stay in Beszel, where we link out.
 *
 * Everything below is wiring; the behaviour lives in src/.
 */
import * as beszel from "./src/beszel.ts";
import * as store from "./src/store.ts";
import * as yabs from "./src/yabs.ts";
import { PORT, warnAboutInsecureDefaults } from "./src/config.ts";
import { json, servePage } from "./src/http.ts";
import { handlePublic } from "./src/routes/public.ts";
import { handleAuth } from "./src/routes/auth.ts";
import { handleAdmin } from "./src/routes/admin.ts";

const API_ROUTES = [handlePublic, handleAuth, handleAdmin];

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const { pathname } = new URL(req.url);

    if (pathname.startsWith("/api/")) {
      for (const route of API_ROUTES) {
        const res = await route(req, pathname);
        if (res) return res;
      }
      return json({ error: "not found" }, 404);
    }

    return servePage(pathname);
  },
});

warnAboutInsecureDefaults();

// materialise data/inventory.json + data/yabs.json before the first request, so a
// fresh clone has the full structure on disk and nothing exists only in memory
const inventory = await store.load();
await yabs.ensure();
console.log(`inventory: ${inventory.nodes.length} node(s) · data/inventory.json`);
console.log(`vpsfx listening on http://localhost:${server.port}`);
console.log(`beszel: ${beszel.isConfigured() ? beszel.hubUrl() : "not configured (mock mode)"}`);
