/**
 * Shared console plumbing: /admin and /admin/settings are separate documents, so
 * the login gate, fetch helper and toast live here. Convention: authed sections
 * carry `data-auth-gate`, the login panel is `#login`.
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

/** promise-based confirm dialog — resolves true only on an explicit confirm. Both console pages
 *  carry the `#modal` backdrop it reads */
export function confirmModal({ title = "are you sure?", message = "", okLabel = "delete" } = {}) {
  return new Promise((resolve) => {
    const wrap = $("#modal");
    const ok = wrap.querySelector('[data-modal="ok"]');
    $("#modal-title").textContent = title;
    $("#modal-body").textContent = message;
    ok.textContent = okLabel;
    wrap.hidden = false;
    requestAnimationFrame(() => wrap.classList.add("open"));

    const close = (val) => {
      wrap.classList.remove("open");
      setTimeout(() => (wrap.hidden = true), 160);
      wrap.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
      resolve(val);
    };
    const onClick = (e) => {
      const role = e.target.closest("[data-modal]")?.dataset.modal;
      if (role === "ok") close(true);
      else if (role === "cancel" || e.target === wrap) close(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") close(false);
      else if (e.key === "Enter") close(true);
    };
    wrap.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    // default focus goes to cancel, never to the destructive button
    wrap.querySelector('[data-modal="cancel"]').focus();
  });
}

/** promise-based one-field prompt on the `#modal` backdrop (the page must carry the
 *  `#modal-input` row). Resolves the field value, or null on cancel. The ok button loses
 *  its danger styling while the prompt is up. */
export function promptModal({
  title = "",
  message = "",
  okLabel = "ok",
  label = "date",
  type = "date",
  value = "",
} = {}) {
  return new Promise((resolve) => {
    const wrap = $("#modal");
    const ok = wrap.querySelector('[data-modal="ok"]');
    const row = $("#modal-input");
    const field = $("#modal-input-field");
    $("#modal-title").textContent = title;
    $("#modal-body").textContent = message;
    $("#modal-input-label").textContent = label;
    row.hidden = false;
    field.type = type;
    field.value = value;
    ok.textContent = okLabel;
    ok.classList.remove("danger");
    wrap.hidden = false;
    requestAnimationFrame(() => wrap.classList.add("open"));

    const close = (val) => {
      row.hidden = true;
      field.value = "";
      ok.classList.add("danger");
      wrap.classList.remove("open");
      setTimeout(() => (wrap.hidden = true), 160);
      wrap.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
      resolve(val);
    };
    const onClick = (e) => {
      const role = e.target.closest("[data-modal]")?.dataset.modal;
      if (role === "ok") close(field.value);
      else if (role === "cancel" || e.target === wrap) close(null);
    };
    const onKey = (e) => {
      if (e.key === "Escape") close(null);
      else if (e.key === "Enter") close(field.value);
    };
    wrap.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    field.focus();
  });
}
