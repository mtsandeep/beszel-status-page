/* vpsfx admin console */

const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let STATE = null;
let NODE_FILTER = "";

/** hide node forms that do not match the admin search box */
function applyNodeFilter() {
  let shown = 0;
  document.querySelectorAll(".nodeform").forEach((f) => {
    const hay = (f.dataset.label || "").toLowerCase();
    const hit = !NODE_FILTER || hay.includes(NODE_FILTER);
    f.style.display = hit ? "" : "none";
    if (hit) shown++;
  });
  const el = $("#node-count");
  if (el) el.textContent = NODE_FILTER ? `${shown} match${shown === 1 ? "" : "es"}` : "";
}

$("#node-search")?.addEventListener("input", (e) => {
  NODE_FILTER = e.target.value.trim().toLowerCase();
  applyNodeFilter();
});

const toast = (msg) => {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove("show"), 2200);
};

/** promise-based confirm dialog — resolves true only on an explicit confirm */
const confirmModal = ({ title = "are you sure?", message = "", okLabel = "delete" } = {}) =>
  new Promise((resolve) => {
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

async function api(path, opts = {}) {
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

/* ------------------------------------------------------------------ login */

function showLogin() {
  $("#console").hidden = true;
  $("#login").hidden = false;
  $("#pw").focus();
}

async function login() {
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
    // deliberately NOT via api(): that helper treats 401 as "session expired"
    // and calls showLogin(), which swallowed the wrong-password message.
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
    await loadState();
  } catch (e) {
    err.textContent = "cannot reach the server — " + (e?.message || "network error");
  } finally {
    btn.disabled = false;
  }
}

$("#login-btn").addEventListener("click", login);
$("#pw").addEventListener("keydown", (e) => e.key === "Enter" && login());
$("#logout-btn").addEventListener("click", async () => {
  await api("/api/logout", { method: "POST" });
  showLogin();
});

/* ------------------------------------------------------------------ state */

async function loadState() {
  STATE = await api("/api/admin/state");
  if (!STATE || STATE.error) return;
  $("#console").hidden = false;
  $("#login").hidden = true;
  renderLink();
  renderNodes();
}

function renderLink() {
  const b = STATE.live || {};
  const box = $("#link-status");
  const hint = $("#link-hint");

  const row = (k, v, cls = "") => `<div class="kv"><span>${k}</span><span class="${cls}">${v}</span></div>`;

  if (!STATE.configured) {
    box.innerHTML =
      row("mode", `<span class="mode-badge">mock</span>`) +
      row("fixtures", "10 synthetic nodes — no hub traffic") +
      row("hub", STATE.hub ? `${esc(STATE.hub)} (bypassed)` : "not set");
    hint.innerHTML = `<div class="hintbox">Set BESZEL_URL / BESZEL_IDENTITY / BESZEL_PASSWORD in <code>.env</code> (and unset MOCK) to go live.</div>`;
    return;
  }

  box.innerHTML =
    row("hub", esc(STATE.hub)) +
    row("auth", b.ok ? `<span style="color:var(--green)">connected</span>` : `<span style="color:var(--red)">failing</span>`) +
    row("systems", `${(b.systems || []).length} discovered`) +
    row("snapshot", new Date(b.at || Date.now()).toLocaleString("en-IN", { hour12: false }));

  hint.innerHTML = b.ok
    ? (b.systems || []).length === 0
      ? `<div class="hintbox">Authenticated, but this account can see <b>0 systems</b>. Beszel only returns systems where the user is listed in the system's <code>users</code> field.\n\nFix A: run <code>bun scripts/assign-all.ts &lt;superuser-email&gt; &lt;superuser-password&gt; ${esc("<beszel-user-email>")}</code>\nFix B: set <code>SHARE_ALL_SYSTEMS=true</code> in the hub environment and restart it.</div>`
      : ""
    : `<div class="hintbox">${esc(b.error || "unknown error")}${b.hint ? `\n\n${esc(b.hint)}` : ""}</div>`;
}

function liveFor(node) {
  const live = (STATE.live && STATE.live.systems) || [];
  if (node.id) {
    const byId = live.find((s) => s.id === node.id);
    if (byId) return byId;
  }
  const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return live.find((s) => slug(s.name) === node.slug) || null;
}

const FIELDS = [
  ["label", "label", "text"],
  ["provider", "provider", "text"],
  ["plan", "plan", "text"],
  ["location", "location", "text"],
  ["cpu", "cpu", "text"],
  ["ram", "ram", "text"],
  ["disk", "disk", "text"],
  ["bandwidth", "network", "text"],
  ["price", "price", "number"],
  ["currency", "currency", "text"],
  ["boughtOn", "bought on", "date"],
  ["renewsOn", "renews on", "date"],
];

const todayISO = () => new Date().toISOString().slice(0, 10);
const nowTime = () =>
  new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });

/** an existing note is read-only text, with created/edited stamps on the side */
function noteItem(note) {
  const when = [`created ${esc(note.at)}`, note.editedAt ? `edited ${esc(note.editedAt)}` : ""]
    .filter(Boolean)
    .join(" · ");
  return `<div class="note-item" data-note data-id="${esc(note.id)}">
    <div class="note-main">
      <p class="note-body">${esc(note.text)}</p>
      <textarea class="note-edit" rows="2" hidden>${esc(note.text)}</textarea>
    </div>
    <div class="note-side">
      <span class="note-when">${when}</span>
      <button type="button" class="note-act" data-act="edit-note">edit</button>
      <button type="button" class="note-act danger" data-act="del-note" title="delete note" aria-label="delete note"><svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M3.2 3.2 8.8 8.8M8.8 3.2 3.2 8.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>
    </div>
  </div>`;
}

/** the only input on the card: a fresh note, which turns into an item once added */
function newNoteBlock() {
  return `<div class="note-new">
    <textarea class="note-new-text" rows="2" placeholder="new note…"></textarea>
    <button type="button" class="ghost-btn small" data-act="add-note">+ add</button>
  </div>`;
}

const yabsRunsOf = (slug) => (STATE.yabs || {})[slug] || [];

const fmtDay = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? String(iso)
    : d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
};

/* yabs report viewer: newest tab open, older runs behind tabs */
const YVIEW = { runs: [], slug: null, active: 0 };

let yviewFit;
window.addEventListener("resize", () => {
  clearTimeout(yviewFit);
  yviewFit = setTimeout(() => {
    if (!$("#ymodal").hidden && YVIEW.runs.length) yviewSelect(YVIEW.active);
  }, 120);
});

function yviewSelect(i) {
  YVIEW.active = i;
  $("#ymodal-actions").classList.toggle("off", !YVIEW.runs.length);
  $("#ymodal-body").innerHTML = `<pre class="yabs-raw">${esc(YVIEW.runs[i]?.raw || "")}</pre>`;
  const strip = $("#ymodal-tabs");
  if (!strip || !window.paintYtabs) return;
  paintYtabs({
    strip,
    wrap: $("#ymodal").querySelector(".ytab-menuwrap"),
    runs: YVIEW.runs,
    active: i,
    fmt: fmtDay,
    onSelect: yviewSelect,
  });
}

async function openYview(slug, label) {
  const res = await api(`/api/admin/node/${encodeURIComponent(slug)}/yabs`);
  if (res.error) return toast(res.error);
  YVIEW.runs = res.runs || [];
  YVIEW.slug = slug;
  if (!YVIEW.runs.length) return toast("no yabs runs yet");
  $("#ymodal-title").innerHTML = `<span class="dim">yabs</span> ${esc(label)}`;
  const wrap = $("#ymodal");
  // show it first, then paint: a hidden element measures zero width and every
  // tab would collapse into the dropdown
  wrap.hidden = false;
  document.body.style.overflow = "hidden";
  void wrap.offsetWidth; // force layout so the tab widths can be measured
  wrap.classList.add("open");
  yviewSelect(0);
}

function closeYview() {
  const wrap = $("#ymodal");
  wrap.classList.remove("open");
  setTimeout(() => (wrap.hidden = true), 160);
  document.body.style.overflow = "";
}

document.addEventListener("click", (e) => {
  if (e.target.closest('[data-yview="close"]') || e.target.id === "ymodal") return closeYview();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeYview();
});

document.addEventListener("click", async (e) => {
  if (!e.target.closest('[data-yview="delete"]')) return;
  const run = YVIEW.runs[YVIEW.active];
  if (!run || !YVIEW.slug) return;
  const ok = await confirmModal({
    title: "delete yabs run?",
    message: `${fmtDay(run.at)} will be removed from this node.`,
    okLabel: "delete run",
  });
  if (!ok) return;
  const res = await api(`/api/admin/node/${encodeURIComponent(YVIEW.slug)}/yabs/${encodeURIComponent(run.id)}`, {
    method: "DELETE",
  });
  if (res.error) return toast(res.error);

  // stay in the viewer: refetch, then land on the previous run
  const next = await api(`/api/admin/node/${encodeURIComponent(YVIEW.slug)}/yabs`);
  if (next.error) return toast(next.error);
  YVIEW.runs = next.runs || [];
  toast("run deleted");

  if (!YVIEW.runs.length) {
    // nothing left — keep the modal open and say so
    $("#ymodal-tabs").innerHTML = "";
    $("#ymodal .ytab-more").hidden = true;
    $("#ymodal .ytab-menu").innerHTML = "";
    $("#ymodal-body").innerHTML = `
      <div class="yabs-empty">
        <span class="yabs-empty-mark"><svg class="yabs-empty-mark" viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" focusable="false"><path d="M3 2.5h10v11H3z" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M5.5 6h5M5.5 8.4h5M5.5 10.8h3" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg></span>
        <span class="yabs-empty-title">no yabs runs</span>
        <span class="yabs-empty-sub">paste a report with “+ add” and it will show up here, newest first.</span>
      </div>`;
    $("#ymodal-actions").classList.add("off");
    YVIEW.active = 0;
  } else {
    yviewSelect(Math.max(0, YVIEW.active - 1));
  }
  await loadState();
});


/** a stored yabs run: date + script, with a delete control */
function yabsItem(run) {
  const when = new Date(run.at);
  const label = Number.isNaN(when.getTime())
    ? run.at
    : when.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  return `<div class="note-item" data-yabs-run data-id="${esc(run.id)}">
    <div class="note-main"><p class="note-body">${esc(label)}</p></div>
    <div class="note-side">
      <button type="button" class="note-act danger" data-act="del-yabs" title="delete run" aria-label="delete run"><svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M3.2 3.2 8.8 8.8M8.8 3.2 3.2 8.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>
    </div>
  </div>`;
}

function renderNodes() {
  const wrap = $("#nodes");
  const nodes = STATE.inventory.nodes || [];
  if (!nodes.length) {
    wrap.innerHTML = `<p class="small dim">no nodes yet — hit “sync from beszel” to pull the systems you already monitor.</p>`;
    return;
  }

  wrap.innerHTML = nodes
    .map((n, i) => {
      const l = liveFor(n);
      const fields = FIELDS.map(([key, label, type]) => {
        const val = n[key] ?? "";
        const isNarrow = ["price", "currency", "renewsOn", "boughtOn"].includes(key);
        return `<div class="field${isNarrow ? "" : ""}">
          <label>${label}</label>
          <input data-key="${key}" type="${type}" value="${esc(val)}" ${key === "price" ? 'step="0.01" min="0"' : ""} />
        </div>`;
      }).join("");

      return `<form class="nodeform" data-slug="${esc(n.slug)}" data-label="${esc(n.label)} ${esc(n.slug)}">
        <div class="nf-head">
          <span class="nf-title">${esc(n.label)} <span class="dim">/${esc(n.slug)}</span></span>
          ${
            l
              ? `<span class="status ${l.status === "up" ? "up" : l.status === "down" ? "down" : "unknown"}"><span class="dot"></span>${esc(
                  l.status,
                )} · cpu ${l.cpu.toFixed(0)}% · mem ${l.mem.toFixed(0)}% · disk ${l.disk.toFixed(0)}%</span>`
              : `<span class="status unknown"><span class="dot"></span>not monitored</span>`
          }
          <button type="button" class="btn primary" data-act="save">save</button>
          <button type="button" class="btn danger" data-act="del">del</button>
        </div>

        <div class="nf-fields">
          ${fields}
          <div class="field">
            <label>cycle</label>
            <select data-key="cycle">
              ${["monthly", "quarterly", "yearly"]
                .map((c) => `<option value="${c}" ${n.cycle === c ? "selected" : ""}>${c}</option>`)
                .join("")}
            </select>
          </div>
          <div class="field">
            <label>beszel system</label>
            <select data-key="id">
              <option value="">— none —</option>
              ${((STATE.live && STATE.live.systems) || [])
                .map((s) => `<option value="${esc(s.id)}" ${n.id === s.id ? "selected" : ""}>${esc(s.name)}</option>`)
                .join("")}
            </select>
          </div>
          <div class="field wide">
            <label>public one-liner (shown on the public page)</label>
            <input data-key="purpose" type="text" value="${esc(n.purpose ?? "")}" />
          </div>
          <div class="field wide">
            <label>private notes (admin only — never served to the public page)</label>
            <div class="notes" data-notes>${(n.notes || []).map((x) => noteItem(x)).join("")}</div>
            ${newNoteBlock()}
          </div>
          <div class="field wide">
            <label>yabs benchmarks</label>
            <div class="yabs-bar">
              <span class="yabs-count">${
                yabsRunsOf(n.slug).length
                  ? `${yabsRunsOf(n.slug).length} run${yabsRunsOf(n.slug).length === 1 ? "" : "s"}`
                  : "none yet"
              }</span>
              <button type="button" class="note-act" data-act="view-yabs" ${
                yabsRunsOf(n.slug).length ? "" : "disabled"
              }>view</button>
              <button type="button" class="note-act" data-act="toggle-yabs">+ add</button>
            </div>
            <div class="yabs-adder" hidden>
              <textarea class="yabs-input" rows="4" placeholder="paste yabs output here…"></textarea>
              <div class="yabs-row">
                <input type="date" class="yabs-date" value="${todayISO()}" aria-label="run date" />
                <input type="time" class="yabs-time" value="${nowTime()}" aria-label="run time" />
                <button type="button" class="ghost-btn small" data-act="add-yabs">save run</button>
              </div>
            </div>
          </div>
          <div class="field check">
            <input data-key="hidden" type="checkbox" id="hid-${i}" ${n.hidden ? "checked" : ""} />
            <label for="hid-${i}">hide from public page</label>
          </div>
        </div>
      </form>`;
    })
    .join("");

  wrap.querySelectorAll(".nodeform").forEach((form) => {
    const slug = form.dataset.slug;
    const collect = () => {
      const out = {};
      form.querySelectorAll("[data-key]").forEach((el) => {
        const k = el.dataset.key;
        if (el.type === "checkbox") out[k] = el.checked;
        else out[k] = el.value.trim();
      });
      // notes are managed by their own buttons (PUT immediately), so the form's
      // save must not touch them: the server keeps the stored array when omitted
      return out;
    };

    form.addEventListener("input", () => form.classList.add("dirty"));

    const notesOf = () => STATE.inventory.nodes.find((x) => x.slug === slug)?.notes || [];
    const putNotes = async (notes) => {
      const res = await api(`/api/admin/node/${encodeURIComponent(slug)}`, {
        method: "PUT",
        body: JSON.stringify({ notes }),
      });
      if (res.error) return toast(res.error);
      toast("notes updated");
      await loadState();
    };

    form.querySelector('[data-act="add-note"]').addEventListener("click", () => {
      const box = form.querySelector(".note-new-text");
      const text = box.value.trim();
      if (!text) return box.focus();
      putNotes([...notesOf(), { text }]);
    });

    form.querySelectorAll('[data-act="del-note"]').forEach((btn) =>
      btn.addEventListener("click", async () => {
        const row = btn.closest("[data-note]");
        const text = row.querySelector(".note-body")?.innerText.trim() || "this note";
        const snippet = text.length > 70 ? `${text.slice(0, 70)}…` : text;
        const ok = await confirmModal({
          title: "delete note?",
          message: `“${snippet}” will be removed permanently.`,
          okLabel: "delete note",
        });
        if (!ok) return;
        putNotes(notesOf().filter((x) => x.id !== row.dataset.id));
      }),
    );

    /* ---------------- yabs: collapsed row, panel opens on demand ---------- */
    const yabsAdder = form.querySelector(".yabs-adder");
    const yabsToggle = form.querySelector('[data-act="toggle-yabs"]');
    yabsToggle.addEventListener("click", () => {
      yabsAdder.hidden = !yabsAdder.hidden;
      yabsToggle.textContent = yabsAdder.hidden ? "+ add" : "close";
      if (!yabsAdder.hidden) yabsAdder.querySelector(".yabs-input").focus();
    });
    form.querySelector('[data-act="view-yabs"]').addEventListener("click", () => {
      const label = STATE.inventory.nodes.find((x) => x.slug === slug)?.label || slug;
      openYview(slug, label);
    });

    form.querySelector('[data-act="add-yabs"]').addEventListener("click", async () => {
      const box = form.querySelector(".yabs-input");
      const dateEl = form.querySelector(".yabs-date");
      const timeEl = form.querySelector(".yabs-time");
      const raw = box.value.trim();
      if (!raw) return box.focus();
      const btn = form.querySelector('[data-act="add-yabs"]');
      btn.disabled = true;
      const res = await api(`/api/admin/node/${encodeURIComponent(slug)}/yabs`, {
        method: "PUT",
        body: JSON.stringify({
          raw,
          at: dateEl.value
            ? new Date(`${dateEl.value}T${timeEl?.value || "12:00"}:00`).toISOString()
            : undefined,
        }),
      });
      btn.disabled = false;
      if (res.error) return toast(res.error);
      toast(`yabs added · ${res.runs.length} run${res.runs.length === 1 ? "" : "s"} on this node`);
      await loadState();
    });

    form.querySelectorAll('[data-act="del-yabs"]').forEach((btn) =>
      btn.addEventListener("click", async () => {
        const row = btn.closest("[data-yabs-run]");
        const ok = await confirmModal({
          title: "delete yabs run?",
          message: `${row.querySelector(".note-body").innerText.trim()} will be removed.`,
          okLabel: "delete run",
        });
        if (!ok) return;
        const res = await api(`/api/admin/node/${encodeURIComponent(slug)}/yabs/${encodeURIComponent(row.dataset.id)}`, {
          method: "DELETE",
        });
        if (res.error) return toast(res.error);
        toast("run deleted");
        await loadState();
      }),
    );

    form.querySelectorAll('[data-act="edit-note"]').forEach((btn) =>
      btn.addEventListener("click", async () => {
        const row = btn.closest("[data-note]");
        const ta = row.querySelector(".note-edit");
        const body = row.querySelector(".note-body");
        if (ta.hidden) {
          ta.hidden = false;
          body.hidden = true;
          btn.innerText = "save";
          ta.focus();
          return;
        }
        const text = ta.value.trim();
        if (!text) return ta.focus();
        await putNotes(notesOf().map((x) => (x.id === row.dataset.id ? { ...x, text } : x)));
      }),
    );

    form.querySelector('[data-act="save"]').addEventListener("click", async () => {
      const res = await api(`/api/admin/node/${encodeURIComponent(slug)}`, {
        method: "PUT",
        body: JSON.stringify(collect()),
      });
      if (res.error) return toast(res.error);
      form.classList.remove("dirty");
      toast("saved");
      await loadState();
    });

    form.querySelector('[data-act="del"]').addEventListener("click", async () => {
      const ok = await confirmModal({
        title: "delete node?",
        message: `“${slug}” will be removed from the inventory. Beszel monitoring itself is untouched.`,
        okLabel: "delete node",
      });
      if (!ok) return;
      await api(`/api/admin/node/${encodeURIComponent(slug)}`, { method: "DELETE" });
      toast("deleted");
      await loadState();
    });
  });

  applyNodeFilter();
}

/* ----------------------------------------------------------------- actions */

$("#sync-btn").addEventListener("click", async () => {
  const res = await api("/api/admin/sync", { method: "POST" });
  if (res.error) return toast(res.error);
  toast(`synced · ${res.added} new · ${res.total} total`);
  await loadState();
});

$("#refresh-btn").addEventListener("click", async () => {
  const res = await api("/api/admin/refresh", { method: "POST" });
  toast(res.ok ? `live · ${res.systems} systems` : `beszel: ${res.error || "failed"}`);
  await loadState();
});

$("#add-btn").addEventListener("click", async () => {
  const label = prompt("label for the new node (e.g. hetzner-fsn1)");
  if (!label) return;
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  await api(`/api/admin/node/${encodeURIComponent(slug)}`, { method: "PUT", body: JSON.stringify({ label, slug }) });
  toast("added");
  await loadState();
});

/* ------------------------------------------------------------------- boot */

async function boot() {
  const st = await api("/api/health").catch(() => null);
  if (!st) return showLogin();
  try {
    await loadState();
  } catch {
    showLogin();
  }
}

boot();
