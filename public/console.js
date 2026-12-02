/**
 * Shared operator-console plumbing.
 *
 * /admin and /admin/settings are separate documents, so the login gate, the
 * fetch helper and the toast live here instead of being copied into both.
 * Convention: authed sections carry `data-auth-gate`, the login panel is `#login`.
 */

export const $ = (s) => document.querySelector(s);

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function toast(msg) {
  const t = $("#toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove("show"), 2200);
}

export function showLogin() {
  document.querySelectorAll("[data-auth-gate]").forEach((el) => (el.hidden = true));
  const login = $("#login");
  if (!login) return;
  login.hidden = false;
  $("#pw")?.focus();
}

export function showConsole() {
  document.querySelectorAll("[data-auth-gate]").forEach((el) => (el.hidden = false));
  const login = $("#login");
  if (login) login.hidden = true;
}

/** fetch + JSON, treating 401 as "session gone" — except on the login call itself */
export async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { "content-type": "application/json", ...(opts.headers || {}) },
    cache: "no-store",
  });
  if (res.status === 401) {
    showLogin();
    throw new Error("not authorised");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok && !body.error) body.error = `HTTP ${res.status}`;
  return body;
}

let afterLogin = null;

export function bindLogin(onAuthed) {
  afterLogin = onAuthed;
  $("#login-btn")?.addEventListener("click", submitLogin);
  $("#pw")?.addEventListener("keydown", (e) => e.key === "Enter" && submitLogin());
}

async function submitLogin() {
  const btn = $("#login-btn");
  const err = $("#login-err");
  const password = $("#pw").value;
  if (!password) {
    err.textContent = "enter a password";
    $("#pw").focus();
    return;
  }
  btn.disabled = true;
  err.textContent = "";
  try {
    // not via api(): that helper treats 401 as "session expired" and would
    // replace the wrong-password message with a redirect to the login form
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password }),
      cache: "no-store",
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      err.textContent = body.error || `login failed (HTTP ${res.status})`;
      err.animate(
        [
          { transform: "translateX(0)" },
          { transform: "translateX(-5px)" },
          { transform: "translateX(5px)" },
          { transform: "translateX(0)" },
        ],
        { duration: 220, easing: "ease-in-out" },
      );
      $("#pw").select();
      return;
    }
    $("#pw").value = "";
    await afterLogin?.();
  } catch (e) {
    err.textContent = "cannot reach the server — " + (e?.message || "network error");
  } finally {
    btn.disabled = false;
  }
}

export function bindLogout() {
  $("#logout-btn")?.addEventListener("click", async () => {
    await api("/api/logout", { method: "POST" }).catch(() => {});
    showLogin();
  });
}
