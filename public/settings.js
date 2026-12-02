/* vpsfx /admin/settings — title, tagline, theme, logo */

import { $, esc, toast, api, showLogin, showConsole, bindLogin, bindLogout } from "./console.js";

let SAVED = null;
let LIMITS = { chars: 4000, lines: 24, cols: 200 };

const mode = () => ($("#logo-custom").checked ? "custom" : "auto");

/** show the textarea only in custom mode, and say what the panel is doing */
function syncLogoField() {
  const custom = mode() === "custom";
  $("#logo-custom-field").hidden = !custom;
  $("#logo-hint").textContent = custom
    ? "pasted verbatim — markup is escaped, oversized art is clipped"
    : "block letters drawn from the title";
  const art = $("#set-logo").value;
  $("#logo-count").textContent = custom
    ? `${art.length}/${LIMITS.chars} chars · ${art.split("\n").length} lines`
    : "";
}

/** ask the server to draw it: the block-letter font lives there, so there is a
 *  single renderer and the preview cannot drift from what the page ships */
let previewTimer = 0;
function previewArt() {
  clearTimeout(previewTimer);
  const box = $("#logo-preview");
  previewTimer = setTimeout(async () => {
    const res = await api("/api/admin/logo", {
      method: "POST",
      body: JSON.stringify({ title: $("#set-title").value, mode: mode(), custom: $("#set-logo").value }),
    });
    if (res.error) {
      box.textContent = res.error;
      return;
    }
    box.textContent = res.lines.length ? res.lines.join("\n") : "(nothing to draw)";
  }, 180);
}

/** Paint the form from a saved payload. The theme <option>s are only rebuilt
 *  when the payload actually carries the theme list (the initial GET does),
 *  so reverting does not wipe the select and lose the preview. */
function fill(res) {
  SAVED = {
    title: res.title || "",
    tagline: res.tagline || "",
    theme: res.theme || "",
    logo: { mode: res.logo?.mode || "auto", custom: res.logo?.custom || "" },
  };
  if (res.logoLimits) LIMITS = res.logoLimits;

  $("#set-title").value = SAVED.title;
  $("#set-tagline").value = SAVED.tagline;
  $("#set-logo").value = SAVED.logo.custom;
  $("#set-logo").maxLength = LIMITS.chars;
  $("#logo-auto").checked = SAVED.logo.mode !== "custom";
  $("#logo-custom").checked = SAVED.logo.mode === "custom";

  const sel = $("#set-theme");
  if (Array.isArray(res.themes)) {
    sel.innerHTML = res.themes
      .map((t) => `<option value="${esc(t.id)}">${esc(t.id)}${t.fx && t.fx !== "none" ? ` · ${esc(t.fx)}` : ""}</option>`)
      .join("");
    sel.dataset.fx = JSON.stringify(Object.fromEntries(res.themes.map((t) => [t.id, t.fx])));
  }
  sel.value = SAVED.theme;
  $("#settings-hint").textContent = res.updated ? `last saved ${new Date(res.updated).toLocaleString()}` : "";
  $("#logo-saved").textContent = res.logo?.mode ? `saved · ${res.logo.mode}` : "";

  syncLogoField();
  previewArt();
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
$("#logo-auto").addEventListener("change", () => {
  syncLogoField();
  previewArt();
});
$("#logo-custom").addEventListener("change", () => {
  syncLogoField();
  previewArt();
});
$("#set-title").addEventListener("input", previewArt);
$("#set-logo").addEventListener("input", () => {
  syncLogoField();
  previewArt();
});

$("#settings-revert").addEventListener("click", () => {
  if (!SAVED) return;
  $("#set-title").value = SAVED.title;
  $("#set-tagline").value = SAVED.tagline;
  $("#set-theme").value = SAVED.theme;
  preview();
  $("#settings-hint").textContent = "reverted (not saved)";
});

$("#settings-save").addEventListener("click", async () => {
  const btn = $("#settings-save");
  const hint = $("#settings-hint");
  btn.disabled = true;
  hint.textContent = "saving…";
  // title / tagline / theme only — the logo panel owns its own save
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
  SAVED.title = res.title;
  SAVED.tagline = res.tagline;
  SAVED.theme = res.theme;
  document.title = [res.title, res.tagline].filter(Boolean).join(" — ");
  hint.textContent = `saved · ${res.theme}`;
  toast("site saved");
});

$("#logo-save").addEventListener("click", async () => {
  const btn = $("#logo-save");
  const hint = $("#logo-saved");
  btn.disabled = true;
  hint.textContent = "saving…";
  const res = await api("/api/admin/logo", {
    method: "PUT",
    body: JSON.stringify({ mode: mode(), custom: $("#set-logo").value }),
  });
  btn.disabled = false;
  if (res.error) {
    hint.textContent = res.error;
    return;
  }
  SAVED.logo = res.logo;
  hint.textContent = `saved · ${res.logo.mode} · ${res.lines} rows`;
  toast("logo saved");
});

$("#logo-revert").addEventListener("click", () => {
  if (!SAVED) return;
  $("#set-logo").value = SAVED.logo.custom;
  $("#logo-auto").checked = SAVED.logo.mode !== "custom";
  $("#logo-custom").checked = SAVED.logo.mode === "custom";
  syncLogoField();
  previewArt();
  $("#logo-saved").textContent = "reverted (not saved)";
});

bindLogin(load);
bindLogout();
load().catch(() => showLogin());
