/** Session cookie, HMAC token check and the login throttle. */
import { createHmac } from "node:crypto";
import { LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS, SESSION_COOKIE, SESSION_SECRET, SESSION_TTL_MS } from "./config.ts";

const sign = (payload: string) => createHmac("sha256", SESSION_SECRET).update(payload).digest("hex");

/** `<expiry>.<hmac>` — stateless, no store to keep in sync */
export function makeToken(ttlMs = SESSION_TTL_MS) {
  const exp = Date.now() + ttlMs;
  return `${exp}.${sign(String(exp))}`;
}

export function validToken(token?: string | null) {
  if (!token) return false;
  const [exp, sig] = token.split(".");
  if (!exp || !sig) return false;
  if (Number(exp) < Date.now()) return false;
  return sign(exp) === sig;
}

export function cookieValues(req: Request) {
  const out: Record<string, string> = {};
  for (const part of (req.headers.get("cookie") || "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key) out[key] = decodeURIComponent(rest.join("="));
  }
  return out;
}

export const isAdmin = (req: Request) => validToken(cookieValues(req)[SESSION_COOKIE]);

export const clientIp = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";

const attempts = new Map<string, { count: number; resetAt: number }>();

/** Count a failed attempt; true once the caller is over the limit. */
export function tooManyAttempts(ip: string) {
  const now = Date.now();
  const record = attempts.get(ip);
  if (!record || now > record.resetAt) {
    attempts.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return false;
  }
  record.count += 1;
  return record.count > LOGIN_MAX_ATTEMPTS;
}

export const clearAttempts = (ip: string) => attempts.delete(ip);
