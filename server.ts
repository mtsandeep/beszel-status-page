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
console.log(`vpsfx listening on http://localhost:${server.port}`);
console.log(`beszel: ${beszel.isConfigured() ? beszel.hubUrl() : "not configured (mock mode)"}`);
