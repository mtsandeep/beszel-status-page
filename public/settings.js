/* beszel-status-page — /admin/settings: title, tagline, theme, logo, visibility, groups */

import { $, esc, toast, api, confirmModal, showLogin, showConsole, bindLogin, bindLogout } from "./console.js";
import { fmtWhen } from "./locale.js";
import "./onboard.js";

let SAVED = null;
/** feed status, the currencies this fleet bills in, and a table to prefill the manual panel */
let FX = { codes: [], at: null, source: "", enabled: true, used: [], suggested: {} };
/** the typed table: units of that currency per 1 base. staged until the site save */
let MANUAL = {};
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

const baseCode = () => ($("#set-currency-base").value || "").trim().toUpperCase();
/** ISO 4217 codes from the runtime */
const CODES = new Set(typeof Intl !== "undefined" && Intl.supportedValuesOf ? Intl.supportedValuesOf("currency") : []);
const isCode = (v) => /^[A-Z]{3}$/.test(v) && (CODES.size === 0 || CODES.has(v));

/** show only the panel that applies: fetched table, typed table, or neither */
function syncFx() {
  const single = $("#set-currency-mode").value === "single";
  const auto = $("#fx-auto").checked;
  // split mode has no base and no rate source
  $("#fx-base-field").hidden = !single;
  $("#set-currency-base").disabled = !single;
  $("#fx-auto-field").hidden = !single;
  $("#fx-auto-box").hidden = !single || !auto;
  $("#fx-manual-box").hidden = !single || auto;

  const status = $("#fx-status");
  if (status) {
    const when = FX.at ? fmtWhen(FX.at) : "built-in defaults";
    const used = FX.used?.length || 0;
    const count = used ? ` · ${used} ${used === 1 ? "currency" : "currencies"} in use` : "";
    status.textContent = !FX.enabled
      ? "fetching disabled (FX=off)"
      : `last fetched ${when}${count}${FX.stale ? " · stale" : ""}`;
  }

  const mine = Object.keys(MANUAL);
  const manual = $("#fx-manual-status");
  if (manual) {
    const base = baseCode() || "USD";
    manual.textContent = mine.length
      ? `${mine.length} rate${mine.length === 1 ? "" : "s"} set · 1 ${base} = …`
      : `no rates yet · 1 ${base} = …`;
  }
}

const absorbFx = (info) => {
  FX = {
    ...FX,
    ...(info || {}),
    codes: info?.codes || FX.codes,
    used: info?.used || [],
    suggested: info?.suggested || {},
  };
  syncFx();
};

async function loadFx() {
  absorbFx(await api("/api/admin/fx"));
}

const selectCurrencyPrefs = (prefs) => {
  $("#set-currency-mode").value = prefs?.mode === "split" ? "split" : "single";
  $("#set-currency-base").value = prefs?.base || "USD";
  $("#fx-auto").checked = prefs?.auto !== false;
  MANUAL = { ...(prefs?.rates || {}) };
  syncFx();
};

/* ---------------------------------------------------------- manual rates modal */

/** only the currencies this fleet bills in (plus the base and anything already typed) */
const rateCodes = (base) => [...new Set([base, ...FX.used, ...Object.keys(MANUAL), ...Object.keys(FX_DRAFT)])].sort();

let FX_DRAFT = {};

const readGrid = () =>
  Object.fromEntries(
    [...document.querySelectorAll("#fx-modal-grid [data-rate]")].map((el) => [el.dataset.rate, el.value.trim()]),
  );

/** rates read as numbers: 90 not 90.000009, 0.011111 kept as typed */
const fmtRate = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  const whole = Math.round(n);
  return Math.abs(n - whole) < Math.max(1e-6 * Math.max(1, Math.abs(whole)), 1e-9)
    ? String(whole)
    : String(Number(n.toFixed(6)));
};

function renderGrid() {
  // the base comes from the panel: one place to set it, one place to read it
  const base = baseCode() || "USD";
  $("#fx-modal-sub").textContent = `1 ${base} equals…`;
  $("#fx-modal-grid").innerHTML = rateCodes(base)
    .map((code) => {
      // the pinned base cell
      if (code === base) return `<div class="fxrate"><span>${esc(code)}</span><span class="fxval">1</span></div>`;
      const value = FX_DRAFT[code] ?? MANUAL[code] ?? FX.suggested[code] ?? "";
      return `<label class="fxrate"><span>${esc(code)}</span><input data-rate="${esc(code)}" inputmode="decimal" value="${
        value === "" ? "" : esc(fmtRate(value))
      }" placeholder="${esc(fmtRate(FX.suggested[code] ?? ""))}" /></label>`;
    })
    .join("");
}

function openFxModal() {
  FX_DRAFT = { ...MANUAL };
  $("#fx-modal-err").textContent = "";
  renderGrid();
  $("#fx-modal").showModal();
}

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
    currency: {
      mode: res.currency?.mode === "split" ? "split" : "single",
      base: res.currency?.base || "USD",
      auto: res.currency?.auto !== false,
      rates: { ...(res.currency?.rates || {}) },
    },
    sync: {
      enabled: res.sync?.enabled !== false,
      minutes: Number(res.sync?.minutes) || 60,
    },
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
  selectCurrencyPrefs(SAVED.currency);
  $("#sync-enabled").checked = SAVED.sync.enabled;
  $("#sync-minutes").value = String(SAVED.sync.minutes);
  renderSyncStatus(res.sync);

  const sel = $("#set-theme");
  if (Array.isArray(res.themes)) {
    sel.innerHTML = res.themes
      .map((t) => `<option value="${esc(t.id)}">${esc(t.id)}${t.fx && t.fx !== "none" ? ` · ${esc(t.fx)}` : ""}</option>`)
      .join("");
    sel.dataset.fx = JSON.stringify(Object.fromEntries(res.themes.map((t) => [t.id, t.fx])));
  }
  sel.value = SAVED.theme;

  if (Array.isArray(res.publicFields)) renderVis(res.publicFields, res.public);
  $("#settings-hint").textContent = res.updated ? `last saved ${fmtWhen(res.updated)}` : "";
  $("#logo-saved").textContent = res.logo?.mode ? `saved · ${res.logo.mode}` : "";

  syncLogoField();
  previewArt();
}

/** The last run is operator-only: it describes the scheduler, not the fleet. */
function renderSyncStatus(sync) {
  const el = $("#sync-status");
  if (!el) return;
  if (!sync?.lastAt) {
    el.textContent = "not run yet";
    return;
  }
  const bits = [`last ${sync.lastOk ? "synced" : "failed"} ${fmtWhen(sync.lastAt)}`];
  if (sync.lastOk) bits.push(`${sync.lastCaptured || 0} node${sync.lastCaptured === 1 ? "" : "s"}`);
  if (sync.lastError) bits.push(sync.lastError);
  el.textContent = bits.join(" · ");
}

/** preview before saving — the theme is a palette class, so this is free */
function preview() {
  const sel = $("#set-theme");
  const fx = JSON.parse(sel.dataset.fx || "{}")[sel.value];
  window.bspTheme?.apply(sel.value, fx);
}

$("#fx-refresh")?.addEventListener("click", async () => {
  const btn = $("#fx-refresh");
  btn.disabled = true;
  $("#fx-status").textContent = "fetching…";
  const info = await api("/api/admin/fx", { method: "POST" });
  btn.disabled = false;
  if (info?.error) return void ($("#fx-status").textContent = info.error);
  absorbFx(info);
  toast("rates refreshed");
});

$("#set-currency-mode").addEventListener("change", syncFx);
$("#fx-auto").addEventListener("change", syncFx);
$("#set-currency-base").addEventListener("input", (e) => {
  // same rules as the node field: three letters, upper case, nothing else
  const at = e.target.selectionStart;
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3);
  e.target.setSelectionRange(at, at);
  syncFx();
});

$("#fx-manual-edit")?.addEventListener("click", openFxModal);
$("#fx-modal-cancel")?.addEventListener("click", () => $("#fx-modal").close());
// the draft, not the rendered string, is the truth — re-anchoring divides with
// full precision so USD → INR → USD comes back to the number you typed
$("#fx-modal-grid")?.addEventListener("input", (e) => {
  const cell = e.target.closest("[data-rate]");
  if (cell) FX_DRAFT[cell.dataset.rate] = cell.value.trim();
});

$("#fx-modal-save")?.addEventListener("click", () => {
  const err = $("#fx-modal-err");
  const base = baseCode();
  if (!isCode(base)) {
    err.textContent = `“${base || "empty"}” is not a currency code — fix “total shown in” first`;
    return;
  }
  const typed = readGrid();
  const rates = {};
  for (const [code, raw] of Object.entries(typed)) {
    if (!isCode(code)) {
      err.textContent = `“${code}” is not a currency code`;
      return;
    }
    if (raw === "") continue;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) {
      err.textContent = `${code}: enter a number above 0`;
      return;
    }
    rates[code] = n;
  }
  if (!Object.keys(rates).length) {
    err.textContent = "enter at least one rate";
    return;
  }
  MANUAL = { ...rates, [base]: 1 };
  $("#fx-modal").close();
  syncFx();
  saveSite();
});

async function load() {
  const res = await api("/api/admin/settings");
  if (!res || res.error) return showLogin();
  showConsole();
  fill(res);
  loadFx();
  loadGroups();
  preview();
}

/* ----------------------------------------------------------------- groups */
const ICON_GROUP = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M1.4 3.3a.9.9 0 0 1 .9-.9h2.4l1.1 1.2h3.9a.9.9 0 0 1 .9.9v4.3a.9.9 0 0 1-.9.9H2.3a.9.9 0 0 1-.9-.9Z" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>`;

/** the fleet's groups, each with how many nodes sit in it */
let GROUPS = [];

async function loadGroups() {
  const res = await api("/api/admin/groups");
  if (!res || res.error) return;
  GROUPS = res.groups || [];
  renderGroups();
}

/** a row per group, saved as soon as one of its fields changes, and the add row. A node is put
 *  into its groups from its own form in the console; nothing is staged here, so there is no revert */
function renderGroups() {
  const wrap = $("#groups");
  wrap.innerHTML = GROUPS.length
    ? GROUPS.map((g) => `<div class="groupform" data-id="${esc(g.id)}">
            ${ICON_GROUP}
            <input class="g-name" data-gk="name" value="${esc(g.name)}" maxlength="40" aria-label="group name" />
            <input class="g-order" data-gk="order" type="number" value="${g.order ?? 0}" step="1" aria-label="group order" />
            <select class="node-pick" data-gk="visibility" aria-label="group visibility">
              <option value="private" ${g.visibility === "private" ? "selected" : ""}>private</option>
              <option value="public" ${g.visibility === "public" ? "selected" : ""}>public</option>
            </select>
            <span class="dim small g-count">${g.count} node${g.count === 1 ? "" : "s"}</span>
            <button type="button" class="btn danger" data-act="del-group">del</button>
          </div>`).join("")
    : `<p class="small dim">no groups yet — add one below, then tick it on the form of each node that belongs to it.</p>`;

  wrap.querySelectorAll(".groupform").forEach((row) => {
    const id = row.dataset.id;
    const group = () => GROUPS.find((g) => g.id === id);
    const name = row.querySelector('[data-gk="name"]');
    row.querySelector('[data-gk="visibility"]').addEventListener("change", (e) => putGroup(id, { visibility: e.target.value }));
    // the order number re-draws the list, so rows move the moment it is saved
    row.querySelector('[data-gk="order"]').addEventListener("change", (e) => putGroup(id, { order: e.target.value }));
    // a name is committed when its box is left, or on enter — and enter commits from here: a box
    // left by script does not always fire `change`, and the rename would quietly be dropped
    let sent = "";
    const commit = () => {
      const value = name.value.trim();
      if (value === (group()?.name ?? "") || value === sent) return;
      sent = value;
      putGroup(id, { name: name.value });
    };
    name.addEventListener("change", commit);
    name.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      name.blur();
      commit();
    });
    row.querySelector('[data-act="del-group"]').addEventListener("click", async () => {
      const count = group()?.count ?? 0;
      const ok = await confirmModal({
        title: "delete group?",
        message: `“${group()?.name || id}” will be removed.${count ? ` Its ${count} node${count === 1 ? " stays" : "s stay"}, ungrouped.` : ""}`,
        okLabel: "delete group",
      });
      if (!ok) return;
      const res = await api(`/api/admin/group/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (res.error) return toast(res.error);
      toast("group deleted");
      await loadGroups();
    });
  });
}

/** one group's change; the panel is re-drawn from what the server kept, so a refused save falls back */
async function putGroup(id, body) {
  const res = await api(`/api/admin/group/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(body) });
  toast(res.error || "group saved");
  await loadGroups();
}

async function addGroup() {
  const input = $("#group-name");
  const name = input.value.trim();
  if (!name) return input.focus();
  const res = await api("/api/admin/groups", {
    method: "POST",
    body: JSON.stringify({ name, visibility: $("#group-visibility").value, order: $("#group-order").value }),
  });
  if (res.error) return toast(res.error);
  input.value = "";
  $("#group-order").value = "";
  toast("group added — tick it on the form of each node that belongs to it");
  await loadGroups();
}

$("#group-add-btn")?.addEventListener("click", addGroup);
$("#group-name")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    addGroup();
  }
});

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
  selectCurrencyPrefs(SAVED.currency);
  $("#sync-enabled").checked = SAVED.sync.enabled;
  $("#sync-minutes").value = String(SAVED.sync.minutes);
  preview();
  $("#settings-hint").textContent = "reverted (not saved)";
});

/** one save path: the button, and the rates modal applying what it collected */
async function saveSite() {
  const btn = $("#settings-save");
  const hint = $("#settings-hint");
  const base = baseCode();
  if (!isCode(base)) {
    hint.textContent = `“${base || "empty"}” is not a currency code — 3 letters, e.g. USD`;
    return;
  }
  btn.disabled = true;
  hint.textContent = "saving…";
  // title / tagline / theme / visibility — the logo panel owns its own save
  const body = {
    title: $("#set-title").value.trim(),
    tagline: $("#set-tagline").value.trim(),
    theme: $("#set-theme").value,
    public: visPayload(),
    currency: { mode: $("#set-currency-mode").value, base, auto: $("#fx-auto").checked, rates: MANUAL },
    sync: { enabled: $("#sync-enabled").checked, minutes: Number($("#sync-minutes").value) || 60 },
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
  if (res.currency) SAVED.currency = { ...res.currency };
  if (res.sync) {
    SAVED.sync = { enabled: res.sync.enabled, minutes: Number(res.sync.minutes) || 60 };
    renderSyncStatus(res.sync);
  }
  document.title = [res.title, res.tagline].filter(Boolean).join(" — ");
  hint.textContent = `saved · ${res.theme}`;
  toast("site saved");
}

$("#settings-save").addEventListener("click", saveSite);

$("#sync-now")?.addEventListener("click", async () => {
  const btn = $("#sync-now");
  btn.disabled = true;
  const res = await api("/api/admin/refresh", { method: "POST" });
  btn.disabled = false;
  if (res.sync) renderSyncStatus(res.sync);
  toast(res.ok ? `synced · ${res.updated ?? 0} node(s)` : `beszel: ${res.error || "failed"}`);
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
