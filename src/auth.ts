/** Session cookie, HMAC token check, the login throttle, and who the request really came from. */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  CLIENT_IP_HEADER,
  COOKIE_SECURE,
  LOGIN_MAX_ATTEMPTS,
  LOGIN_WINDOW_MS,
  SESSION_COOKIE,
  SESSION_SECRET,
  SESSION_TTL_MS,
  TRUST_PROXY,
} from "./config.ts";

const sign = (payload: string) => createHmac("sha256", SESSION_SECRET).update(payload).digest("hex");

/** constant-time even when the lengths differ: both sides are hashed first */
export const sameSecret = (a: string, b: string) => {
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(a), digest(b));
};

/** `<expiry>.<session id>.<hmac>` — stateless; the id exists only so logout can retire that one token */
export function makeToken(ttlMs = SESSION_TTL_MS) {
  const exp = String(Date.now() + ttlMs);
  const sid = randomBytes(8).toString("hex");
  return `${exp}.${sid}.${sign(`${exp}.${sid}`)}`;
}

/** logged-out session ids → the moment each token would have expired anyway */
const revoked = new Map<string, number>();
const REVOKED_MAX = 10_000;

export function validToken(token?: string | null) {
  if (!token) return false;
  const [exp, sid, sig] = token.split(".");
  const until = Number(exp);
  if (!exp || !sid || !sig || !Number.isFinite(until) || until < Date.now()) return false;
  if (revoked.has(sid)) return false;
  return sameSecret(sign(`${exp}.${sid}`), sig);
}

/** a token that was logged out stays useless until it would have expired. Only a token this
 *  process really signed is remembered: a forged one must not cost so much as a list entry. */
export function revokeToken(token?: string | null) {
  if (!validToken(token)) return;
  const [exp, sid] = String(token).split(".") as [string, string];
  if (revoked.size >= REVOKED_MAX) {
    const now = Date.now();
    for (const [id, t] of revoked) if (t < now) revoked.delete(id);
    // still full: the one closest to expiring is forgotten — it would have been dead soonest
    let soonest = "";
    let until = Infinity;
    for (const [id, t] of revoked)
      if (t < until) {
        until = t;
        soonest = id;
      }
    revoked.delete(soonest);
  }
  revoked.set(sid, Number(exp));
}

const decode = (s: string) => {
  // a stray `%` must not throw: the raw value is as good as anything for a signature check
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export function cookieValues(req: Request) {
  // no prototype: a cookie called `__proto__` is then just a key
  const out: Record<string, string> = Object.create(null);
  for (const part of (req.headers.get("cookie") || "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key) out[key] = decode(rest.join("="));
  }
  return out;
}

export const isAdmin = (req: Request) => validToken(cookieValues(req)[SESSION_COOKIE]);

/* --------------------------------------------------------- client address */

/** the socket the request arrived on, as Bun reports it */
export type Peer = { address: string; family: string; port: number } | null;

/** what a route needs to know about where a request came from */
export type Ctx = { peer: Peer; ip: string };

export const NO_CONTEXT: Ctx = { peer: null, ip: "local" };

/** lower case, no brackets, no zone (`%eth0`); `::ffff:192.0.2.1` is an IPv4 address in an IPv6 coat */
export const normalizeIp = (ip?: string | null) =>
  (ip || "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/^::ffff:/, "")
    .replace(/%.+$/, "");

/** loopback, private and link-local ranges: where a reverse proxy on the same host or in the
 *  same docker network lives, and nowhere a visitor comes from directly */
export function isPrivateAddress(ip: string): boolean {
  if (ip === "::1") return true;
  if (/^::ffff:/i.test(ip)) return isPrivateAddress(ip.replace(/^::ffff:/i, ""));
  if (/^(fe[89ab]|fc|fd)/i.test(ip)) return true;
  const v4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!v4) return false;
  const [a, b] = [Number(v4[1]), Number(v4[2])];
  return (
    a === 127 ||
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) || // link-local
    (a === 100 && b >= 64 && b <= 127) // carrier-grade NAT
  );
}

/** may the forwarding headers be read for a request that arrived on this socket? */
export function trustsForwarding(peer: Peer): boolean {
  if (TRUST_PROXY === "always") return true;
  if (TRUST_PROXY === "never") return false;
  const ip = normalizeIp(peer?.address);
  return Boolean(ip) && isPrivateAddress(ip);
}

/** the visitor's address: what the proxy chain reports, else the socket itself.
 *  A client that talks to the app directly gets its own address, and any forwarding header
 *  it cares to send is ignored. */
export function clientIp(req: Request, peer: Peer): string {
  if (CLIENT_IP_HEADER) {
    const listed = (req.headers.get(CLIENT_IP_HEADER) || "").split(",")[0].trim();
    if (listed) return normalizeIp(listed);
  }
  if (trustsForwarding(peer)) {
    // the last entry is the one our own proxy wrote; the ones before it are whatever the client sent
    const last = (req.headers.get("x-forwarded-for") || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .at(-1);
    if (last) return normalizeIp(last);
  }
  return normalizeIp(peer?.address) || "local";
}

export const requestContext = (req: Request, peer: Peer): Ctx => ({ peer, ip: clientIp(req, peer) });

/** did this request arrive over https — served that way, or through a proxy that says so? */
export function isHttps(req: Request, peer: Peer): boolean {
  if (COOKIE_SECURE === "always") return true;
  if (COOKIE_SECURE === "never") return false;
  if (req.url.startsWith("https://")) return true;
  return (
    trustsForwarding(peer) &&
    (req.headers.get("x-forwarded-proto") || "").split(",")[0].trim().toLowerCase() === "https"
  );
}

/** the host the browser asked for: what a trusted proxy says it was, else what arrived */
function requestHost(req: Request, peer: Peer): string {
  if (trustsForwarding(peer)) {
    const forwarded = (req.headers.get("x-forwarded-host") || "").split(",")[0].trim().toLowerCase();
    if (forwarded) return forwarded;
  }
  return (req.headers.get("host") || "").trim().toLowerCase();
}

/** Browsers send Origin on every write; one naming another site means that site is driving the
 *  request. Returns "" when the write may pass, otherwise why not. A proxy that rewrites Host has
 *  to say so in X-Forwarded-Host, or the operator's own saves read as foreign. */
export function crossSiteWrite(req: Request, peer: Peer): string {
  if (req.method === "GET" || req.method === "HEAD") return "";
  const origin = req.headers.get("origin");
  if (!origin) return ""; // not a browser; the session check still applies
  let from = origin; // "null", or not a site address at all: neither is this host
  try {
    from = new URL(origin).host.toLowerCase();
  } catch {}
  const here = requestHost(req, peer);
  return from === here ? "" : `it names "${from}", this host is "${here}"`;
}

/* --------------------------------------------------------------- throttle */

const attempts = new Map<string, { count: number; resetAt: number }>();
/** a ceiling, so a flood of distinct addresses cannot grow the map without bound */
const ATTEMPTS_MAX = 10_000;

/** Count a failed attempt; true once the caller is over the limit. */
export function tooManyAttempts(ip: string) {
  const now = Date.now();
  if (attempts.size >= ATTEMPTS_MAX) {
    for (const [key, record] of attempts) if (now > record.resetAt) attempts.delete(key);
    // still full: the oldest record goes, a little early
    if (attempts.size >= ATTEMPTS_MAX) attempts.delete(attempts.keys().next().value as string);
  }
  const record = attempts.get(ip);
  if (!record || now > record.resetAt) {
    attempts.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return false;
  }
  record.count += 1;
  return record.count > LOGIN_MAX_ATTEMPTS;
}

export const clearAttempts = (ip: string) => attempts.delete(ip);
