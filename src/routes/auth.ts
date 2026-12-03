/** Login/logout for the operator console. */
import { ADMIN_PASSWORD, SESSION_COOKIE, SESSION_TTL_MS } from "../config.ts";
import {
  clearAttempts,
  cookieValues,
  isHttps,
  makeToken,
  revokeToken,
  sameSecret,
  tooManyAttempts,
  NO_CONTEXT,
  type Ctx,
} from "../auth.ts";
import { json, readJson } from "../http.ts";

const cookie = (value: string, maxAge: number, secure = false) =>
  // Secure once the request is known to have travelled over https
  `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/${secure ? "; Secure" : ""}; Max-Age=${maxAge}`;

/** a login body is one password: from a caller not yet trusted, nothing bigger is read — or held */
const LOGIN_MAX_BODY = 4096;

export async function handleAuth(req: Request, path: string, ctx: Ctx = NO_CONTEXT) {
  if (path === "/api/login" && req.method === "POST") {
    if (tooManyAttempts(ctx.ip)) return json({ error: "Too many attempts. Wait 5 minutes." }, 429);
    const body = await readJson<{ password?: unknown }>(req, LOGIN_MAX_BODY);
    if (!sameSecret(String(body.password || ""), ADMIN_PASSWORD)) return json({ error: "Wrong password." }, 401);
    clearAttempts(ctx.ip);
    const secure = isHttps(req, ctx.peer);
    return json({ ok: true }, 200, {
      "set-cookie": cookie(makeToken(), Math.floor(SESSION_TTL_MS / 1000), secure),
    });
  }

  if (path === "/api/logout" && req.method === "POST") {
    // the token itself is retired, not just the cookie in this browser
    revokeToken(cookieValues(req)[SESSION_COOKIE]);
    return json({ ok: true }, 200, { "set-cookie": cookie("", 0) });
  }

  return null;
}
