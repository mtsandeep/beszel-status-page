/** Small HTTP helpers shared by every route module. */
import { extname, join, sep } from "node:path";
import { DEFAULT_THEME, PUBLIC_DIR, THEME_FX, isTheme } from "./config.ts";
import * as store from "./store.ts";
import * as logo from "./logo.ts";
import { isHttps, type Peer } from "./auth.ts";

/** request bodies are counted as they arrive: Bun's own maxRequestBodySize is only applied to a declared length */
export const MAX_BODY = 2 << 20;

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

/** On every response. Scripts only from this origin; styles stay inline because the pages set
 *  `style=` attributes and tippy positions its poppers the same way. */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const BASE_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "content-security-policy": CSP,
};

/** security headers for a page. The console pages also refuse to be framed — a framed console
 *  could be clicked through by someone else's page — while the public page stays embeddable. */
function security(req: Request, peer: Peer, framed: boolean): Record<string, string> {
  const headers: Record<string, string> = { ...BASE_HEADERS };
  if (framed) {
    headers["content-security-policy"] = `${CSP}; frame-ancestors 'none'`;
    headers["x-frame-options"] = "DENY";
  }
  if (isHttps(req, peer)) headers["strict-transport-security"] = "max-age=31536000";
  return headers;
}

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...BASE_HEADERS, ...headers },
  });

export const text = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", ...BASE_HEADERS },
  });

/** a response the route already knows the shape of; thrown up to the server's error handler */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** path segments are decoded for matching; a stray `%` must not take the request down */
export const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** A JSON request body, read through a byte counter: `{}` when there is none or it does not
 *  parse. A chunked upload has no length to check up front, so it is cut off here instead.
 *  `max` is lower on a route where only a few bytes are ever legitimate. */
export async function readJson<T = Record<string, unknown>>(req: Request, max = MAX_BODY): Promise<T> {
  const empty = {} as T;
  if (Number(req.headers.get("content-length") || 0) > max) throw new HttpError(413, "request body too large");
  if (!req.body) return empty;
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > max) {
        await reader.cancel().catch(() => {});
        throw new HttpError(413, "request body too large");
      }
      chunks.push(value);
    }
    const parsed = JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)));
    return parsed && typeof parsed === "object" ? (parsed as T) : empty;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    return empty; // a body that broke off or does not parse reads as empty
  }
}

/** Serve a file from public/ by name, refusing anything that escapes the folder. */
export async function serveAsset(name: string) {
  const path = join(PUBLIC_DIR, name);
  // the folder itself and anything under it; a sibling whose name merely starts the same is not
  if (!path.startsWith(PUBLIC_DIR + sep)) return text("not found", 404);
  const file = Bun.file(path);
  if (!(await file.exists())) return text("not found", 404);
  return new Response(file, {
    headers: { "content-type": MIME[extname(path)] || "application/octet-stream", ...BASE_HEADERS },
  });
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/** the drawn banner, one cell a character: every character in an `<i>` exactly one character wide
 *  (`.logo i` in style.css). The art is box-drawing characters, and a phone's fonts do not promise
 *  they are as wide as the spaces between them — a borrowed glyph a fraction off pulled the rest of
 *  its row out of line. In a cell of its own, a character sits where its cell sits */
const cellArt = (art: string) =>
  art
    .split("\n")
    .map((line) => [...line].map((ch) => `<i>${escapeHtml(ch)}</i>`).join(""))
    .join("\n");

/** Serve the shell with theme + effect already on <html>, so the first paint
 *  is the saved theme instead of a flash of the default. */
async function serveShell(req: Request, peer: Peer, name: string, withTitle = false) {
  const file = Bun.file(join(PUBLIC_DIR, name));
  if (!(await file.exists())) return text("not found", 404);
  let html = await file.text();

  const inv = await store.load();
  const theme = isTheme(inv.meta.theme) ? inv.meta.theme : DEFAULT_THEME;
  // replacer functions throughout: a `$&` or `$'` in the operator's own text has to stay literal
  html = html.replace(
    '<html lang="en">',
    () => `<html lang="en" data-theme="${theme}" data-fx="${THEME_FX[theme]}">`,
  );

  if (withTitle) {
    const title = (inv.meta.title || "").trim();
    const tagline = (inv.meta.tagline || "").trim();

    // the art is the title, drawn — or whatever the operator pasted in settings
    const art = logo.art(inv.meta).join("\n");
    // the drawn banner gets a cell a character; a pasted one is kept as typed
    const body = !art ? "" : inv.meta.logo.mode === "custom" ? escapeHtml(art) : cellArt(art);
    html = html.replace(
      /<pre class="logo"[^>]*>[\s\S]*?<\/pre>/,
      () => `<pre class="logo" aria-label="${escapeHtml(title)}">${art ? `\n${body}` : ""}</pre>`,
    );
    // `root@<title>:~$`
    html = html.replace(
      /<span class="user">root@[^<]*<\/span>/,
      () => `<span class="user">root@${escapeHtml(title)}</span>`,
    );
    // the paper theme replaces the art with a typographic masthead; it reads it here
    html = html.replace(
      '<header class="hero">',
      () => `<header class="hero" data-wordmark="${escapeHtml(title)}">`,
    );
    // and the tagline, so the page never shows a placeholder until /api/summary lands
    html = html.replace(
      /<p class="tagline" id="tagline">[\s\S]*?<\/p>/,
      () => `<p class="tagline" id="tagline">${escapeHtml(tagline)}</p>`,
    );

    const heading = [inv.meta.title, inv.meta.tagline].map((v) => (v || "").trim()).filter(Boolean);
    if (heading.length) {
      const line = heading.map(escapeHtml).join(" — ");
      html = html.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${line}</title>`);
      html = html.replace(
        /<meta name="description" content="[^"]*"/,
        () => `<meta name="description" content="${escapeHtml(heading.join(" · "))}"`,
      );
    }
  }

  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      ...security(req, peer, name !== "index.html"),
    },
  });
}

/** Page + asset routes: everything that is not under /api. */
export async function servePage(req: Request, path: string, peer: Peer = null) {
  if (path === "/" || path === "/index.html") return serveShell(req, peer, "index.html", true);
  if (path === "/admin" || path === "/admin/") return serveShell(req, peer, "admin.html");
  if (path === "/admin/settings" || path === "/admin/settings/") return serveShell(req, peer, "settings.html");
  const asset = path.match(/^\/(style|themes|app|admin|ytabs|theme|console|settings|onboard|locale)\.(css|js)$/);
  if (asset) return serveAsset(path.slice(1));
  // icons are their own allow-list: browsers ask for these by name, not by extension
  if (/^\/(favicon\.svg|favicon\.ico|favicon-\d+\.png|apple-touch-icon\.png)$/.test(path))
    return serveAsset(path.slice(1));
  if (path.startsWith("/vendor/")) return serveAsset(path.slice(1));
  return text("not found", 404);
}
