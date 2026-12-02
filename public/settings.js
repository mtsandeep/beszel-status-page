/* vpsfx /admin/settings — title, tagline, theme */

import { $, esc, toast, api, showLogin, showConsole, bindLogin, bindLogout } from "./console.js";

let SAVED = null;

/** Paint the form from a saved payload. The theme <option>s are only rebuilt
 *  when the payload actually carries the theme list (the initial GET does),
 *  so reverting does not wipe the select and lose the preview. */
function fill(res) {
  SAVED = { title: res.title || "", tagline: res.tagline || "", theme: res.theme || "" };
  $("#set-title").value = SAVED.title;
  $("#set-tagline").value = SAVED.tagline;
  const sel = $("#set-theme");
  if (Array.isArray(res.themes)) {
    sel.innerHTML = res.themes
      .map((t) => `<option value="${esc(t.id)}">${esc(t.id)}${t.fx && t.fx !== "none" ? ` · ${esc(t.fx)}` : ""}</option>`)
      .join("");
    sel.dataset.fx = JSON.stringify(Object.fromEntries(res.themes.map((t) => [t.id, t.fx])));
  }
  sel.value = SAVED.theme;
  $("#settings-hint").textContent = res.updated ? `last saved ${new Date(res.updated).toLocaleString()}` : "";
}

/** preview before saving — the theme is a palette class, so this is free */
function preview() {
  const sel = $("#set-theme");
  const fx = JSON.parse(sel.dataset.fx || "{}")[sel.value];
  window.vpsfxTheme?.apply(sel.value, fx);
}

async function load() {
  const res = await api("/api/admin/settings");
  if (!res || res.error) return showLogin();
  showConsole();
  fill(res);
  preview();
}

$("#set-theme").addEventListener("change", preview);

$("#settings-revert").addEventListener("click", () => {
  if (!SAVED) return;
  fill(SAVED);
  preview();
  $("#settings-hint").textContent = "reverted (not saved)";
});

$("#settings-save").addEventListener("click", async () => {
  const btn = $("#settings-save");
  const hint = $("#settings-hint");
  btn.disabled = true;
  hint.textContent = "saving…";
  const body = {
    title: $("#set-title").value.trim(),
    tagline: $("#set-tagline").value.trim(),
    theme: $("#set-theme").value,
  };
  const res = await api("/api/admin/settings", { method: "PUT", body: JSON.stringify(body) });
  btn.disabled = false;
  if (res.error) {
    hint.textContent = res.error;
    return;
  }
  SAVED = { title: res.title, tagline: res.tagline, theme: res.theme };
  document.title = [res.title, res.tagline].filter(Boolean).join(" — ");
  hint.textContent = `saved · ${res.theme}`;
  toast("settings saved");
});

bindLogin(load);
bindLogout();
load().catch(() => showLogin());
