/** Login/logout for the operator console. */
import { ADMIN_PASSWORD, SESSION_COOKIE, SESSION_TTL_MS } from "../config.ts";
import { clearAttempts, clientIp, makeToken, tooManyAttempts } from "../auth.ts";
import { json } from "../http.ts";

const cookie = (value: string, maxAge: number) =>
  `${SESSION_COOKIE}=${value}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}`;

export async function handleAuth(req: Request, path: string) {
  if (path === "/api/login" && req.method === "POST") {
    const ip = clientIp(req);
    if (tooManyAttempts(ip)) return json({ error: "Too many attempts. Wait 5 minutes." }, 429);
    const body: any = await req.json().catch(() => ({}));
    if (String(body.password || "") !== ADMIN_PASSWORD) return json({ error: "Wrong password." }, 401);
    clearAttempts(ip);
    return json({ ok: true }, 200, { "set-cookie": cookie(makeToken(), Math.floor(SESSION_TTL_MS / 1000)) });
  }

  if (path === "/api/logout" && req.method === "POST") {
    return json({ ok: true }, 200, { "set-cookie": cookie("", 0) });
  }

  return null;
}
