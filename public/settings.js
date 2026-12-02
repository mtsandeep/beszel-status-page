/* beszel-status-page — /admin/settings: title, tagline, theme, logo, visibility */

import { $, esc, toast, api, showLogin, showConsole, bindLogin, bindLogout } from "./console.js";
import "./onboard.js";

let SAVED = null;
let LIMITS = { chars: 4000, lines: 24, cols: 200 };

/** one checkbox per group the server says is publishable; ids come from there so
 *  the two can never disagree about what exists */
function renderVis(fields, values) {
  $("#vis-list").innerHTML = fields
    .map(
      (f) => `<label class="visrow">
        <input type="checkbox" data-vis="${esc(f.id)}"${values?.[f.id] ? " checked" : ""} />
        <span class="vislabel">${esc(f.label)}</span>
        <span class="vishint">${esc(f.hint)}</span>
      </label>`,
    )
    .join("");
}

/** the whole map, so a save is explicit about every group rather than patching one */
const visPayload = () =>
  Object.fromEntries([...document.querySelectorAll("[data-vis]")].map((el) => [el.dataset.vis, el.checked]));

const setVis = (values) => {
  document.querySelectorAll("[data-vis]").forEach((el) => {
    el.checked = Boolean(values?.[el.dataset.vis]);
  });
};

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

/** ask the server to draw it: one renderer, so the preview cannot drift */
let previewTimer = 0;
function previewArt() {
  clearTimeout(previewTimer);
  const box = $("#logo-preview");
  previewTimer = setTimeout(async () => {
    const res = await api("/api/admin/logo", {
      method: "POST",
      body: JSON.stringify({
        title: $("#set-title").value,
        mode: mode(),
        custom: $("#set-logo").value,
        wordmark: $("#set-wordmark").value,
      }),
    });
    if (res.error) {
      box.textContent = res.error;
      return;
    }
    box.textContent = res.lines.length ? res.lines.join("\n") : "(nothing to draw)";
  }, 180);
}

/** Paint the form from a saved payload. Theme <option>s are rebuilt only when
 *  the payload carries the list, so reverting does not wipe the select. */
function fill(res) {
  SAVED = {
    title: res.title || "",
    tagline: res.tagline || "",
    theme: res.theme || "",
    logo: { mode: res.logo?.mode || "auto", custom: res.logo?.custom || "", wordmark: res.logo?.wordmark || "" },
    public: { ...(res.public || {}) },
  };
  if (res.logoLimits) LIMITS = res.logoLimits;

  $("#set-title").value = SAVED.title;
  $("#set-tagline").value = SAVED.tagline;
  $("#set-logo").value = SAVED.logo.custom;
  $("#set-wordmark").value = SAVED.logo.wordmark;
  if (LIMITS.wordmark) $("#set-wordmark").maxLength = LIMITS.wordmark;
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

  if (Array.isArray(res.publicFields)) renderVis(res.publicFields, res.public);
  $("#settings-hint").textContent = res.updated ? `last saved ${new Date(res.updated).toLocaleString()}` : "";
  $("#logo-saved").textContent = res.logo?.mode ? `saved · ${res.logo.mode}` : "";

  syncLogoField();
  previewArt();
}

/** preview before saving — the theme is a palette class, so this is free */
function preview() {
  const sel = $("#set-theme");
  const fx = JSON.parse(sel.dataset.fx || "{}")[sel.value];
  window.bspTheme?.apply(sel.value, fx);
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
$("#set-wordmark").addEventListener("input", previewArt);
$("#set-logo").addEventListener("input", () => {
  syncLogoField();
  previewArt();
});

$("#settings-revert").addEventListener("click", () => {
  if (!SAVED) return;
  $("#set-title").value = SAVED.title;
  $("#set-tagline").value = SAVED.tagline;
  $("#set-theme").value = SAVED.theme;
  setVis(SAVED.public);
  preview();
  $("#settings-hint").textContent = "reverted (not saved)";
});

$("#settings-save").addEventListener("click", async () => {
  const btn = $("#settings-save");
  const hint = $("#settings-hint");
  btn.disabled = true;
  hint.textContent = "saving…";
  // title / tagline / theme / visibility — the logo panel owns its own save
  const body = {
    title: $("#set-title").value.trim(),
    tagline: $("#set-tagline").value.trim(),
    theme: $("#set-theme").value,
    public: visPayload(),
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
  if (res.public) SAVED.public = { ...res.public };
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
    body: JSON.stringify({ mode: mode(), custom: $("#set-logo").value, wordmark: $("#set-wordmark").value }),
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
  $("#set-wordmark").value = SAVED.logo.wordmark;
  $("#logo-auto").checked = SAVED.logo.mode !== "custom";
  $("#logo-custom").checked = SAVED.logo.mode === "custom";
  syncLogoField();
  previewArt();
  $("#logo-saved").textContent = "reverted (not saved)";
});

bindLogin(load);
bindLogout();
load().catch(() => showLogin());
