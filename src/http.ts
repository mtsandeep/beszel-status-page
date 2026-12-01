/** Small HTTP helpers shared by every route module. */
import { extname, join } from "node:path";
import { PUBLIC_DIR } from "./config.ts";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".json": "application/json",
};

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

export const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

/** Serve a file from public/ by name, refusing anything that escapes the folder. */
export async function serveAsset(name: string) {
  const path = join(PUBLIC_DIR, name);
  if (!path.startsWith(PUBLIC_DIR)) return text("not found", 404);
  const file = Bun.file(path);
  if (!(await file.exists())) return text("not found", 404);
  return new Response(file, { headers: { "content-type": MIME[extname(path)] || "application/octet-stream" } });
}

/** Page + asset routes: everything that is not under /api. */
export function servePage(path: string) {
  if (path === "/" || path === "/index.html") return serveAsset("index.html");
  if (path === "/admin" || path === "/admin/") return serveAsset("admin.html");
  const asset = path.match(/^\/(style|app|admin|ytabs)\.(css|js)$/);
  if (asset) return serveAsset(path.slice(1));
  if (path.startsWith("/vendor/")) return serveAsset(path.slice(1));
  return text("not found", 404);
}
