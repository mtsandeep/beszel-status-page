/**
 * beszel-status-page — public inventory + private operator console.
 * Beszel credentials stay server-side; the browser only ever sees an
 * allow-listed summary (see src/view.ts). Charts and history stay in Beszel.
 */
import * as beszel from "./src/beszel.ts";
import * as store from "./src/store.ts";
import * as yabs from "./src/yabs.ts";
import { DATA_DIR, PORT, warnAboutInsecureDefaults } from "./src/config.ts";
import { join, relative } from "node:path";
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

// create the data files before the first request, so a fresh clone has them on disk
const inventory = await store.load();
await yabs.ensure();
// the real path, not a guess: DATA_DIR decides where the file lands
console.log(`inventory: ${inventory.nodes.length} node(s) · ${relative(process.cwd(), join(DATA_DIR, "inventory.json"))}`);
console.log(`beszel-status-page listening on http://localhost:${server.port}`);
console.log(`beszel: ${beszel.isConfigured() ? beszel.hubUrl() : "not configured (mock mode)"}`);
