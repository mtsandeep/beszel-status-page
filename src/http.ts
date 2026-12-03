/** Small HTTP helpers shared by every route module. */
import { extname, join } from "node:path";
import { DEFAULT_THEME, PUBLIC_DIR, THEME_FX, isTheme } from "./config.ts";
import * as store from "./store.ts";
import * as logo from "./logo.ts";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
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

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/** Serve the shell with theme + effect already on <html>, so the first paint
 *  is the saved theme instead of a flash of the default. */
async function serveShell(name: string, withTitle = false) {
  const file = Bun.file(join(PUBLIC_DIR, name));
  if (!(await file.exists())) return text("not found", 404);
  let html = await file.text();

  const inv = await store.load();
  const theme = isTheme(inv.meta.theme) ? inv.meta.theme : DEFAULT_THEME;
  html = html.replace(
    '<html lang="en">',
    `<html lang="en" data-theme="${theme}" data-fx="${THEME_FX[theme]}">`,
  );

  if (withTitle) {
    const name = (inv.meta.title || "").trim();

    // the art is the title, drawn — or whatever the operator pasted in settings
    const art = logo.art(inv.meta).join("\n");
    html = html.replace(
      /<pre class="logo"[^>]*>[\s\S]*?<\/pre>/,
      `<pre class="logo" aria-label="${escapeHtml(name)}">${art ? `\n${escapeHtml(art)}` : ""}</pre>`,
    );
    // `root@<title>:~$`
    html = html.replace(
      /<span class="user">root@[^<]*<\/span>/,
      `<span class="user">root@${escapeHtml(name)}</span>`,
    );
    // the paper theme replaces the art with a typographic masthead; it reads it here
    html = html.replace(
      '<header class="hero">',
      `<header class="hero" data-wordmark="${escapeHtml(name)}">`,
    );

    const title = [inv.meta.title, inv.meta.tagline].map((v) => (v || "").trim()).filter(Boolean);
    if (title.length) {
      const text = title.map(escapeHtml).join(" — ");
      html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${text}</title>`);
      html = html.replace(/<meta name="description" content="[^"]*"/, `<meta name="description" content="${escapeHtml(title.join(" · "))}"`);
    }
  }

  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

/** Page + asset routes: everything that is not under /api. */
export async function servePage(path: string) {
  if (path === "/" || path === "/index.html") return serveShell("index.html", true);
  if (path === "/admin" || path === "/admin/") return serveShell("admin.html");
  if (path === "/admin/settings" || path === "/admin/settings/") return serveShell("settings.html");
  const asset = path.match(/^\/(style|themes|app|admin|ytabs|theme|console|settings|onboard|locale)\.(css|js)$/);
  if (asset) return serveAsset(path.slice(1));
  // icons are their own allow-list: browsers ask for these by name, not by extension
  if (/^\/(favicon\.svg|favicon\.ico|favicon-\d+\.png|apple-touch-icon\.png)$/.test(path))
    return serveAsset(path.slice(1));
  if (path.startsWith("/vendor/")) return serveAsset(path.slice(1));
  return text("not found", 404);
}
