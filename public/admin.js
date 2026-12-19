/* beszel-status-page — operator console */

import { $, esc, toast, api, confirmModal, promptModal, showLogin, showConsole, bindLogin, bindLogout } from "./console.js";
import { fmtWhen, fmtTime, fmtAge, fmtUptime, fmtDay as fmtDayDate } from "./locale.js";

/** ISO 4217 codes from the runtime */
const CODES = new Set(typeof Intl !== "undefined" && Intl.supportedValuesOf ? Intl.supportedValuesOf("currency") : []);

let STATE = null;
/** what the toolbar's quick box matches: name, beszel system, provider, plan, location, groups */
let NODE_FILTER = "";
/** groups the fleet is narrowed down to; empty means every group. "-" is the nodes in no group */
const GROUP_PICKS = new Set();
/** "public" = on the public page, "private" = hidden from it; "" means both */
let VIS_PICK = "";
/** "active" or "archived"; "" means both */
let ARCH_PICK = "";
/** slugs picked in the servers dropdown. The two groups trade off: a server pick clears the
 *  ticks below, a tick below clears the server picks */
const SERVER_PICKS = new Set();

const groupsOf = () => STATE?.groups || [];
const groupById = (id) => groupsOf().find((g) => g.id === id);

/** hide node forms that the popover's rules rule out */
function applyNodeFilter() {
  const forms = [...document.querySelectorAll(".nodeform")];
  let shown = 0;
  forms.forEach((f) => {
    const hay = (f.dataset.search || f.dataset.label || "").toLowerCase();
    const node = (STATE?.inventory?.nodes || []).find((x) => x.slug === f.dataset.slug);
    const groups = node?.groups || [];
    const inGroup =
      !GROUP_PICKS.size || groups.some((g) => GROUP_PICKS.has(g)) || (GROUP_PICKS.has("-") && !groups.length);
    // every word typed has to turn up in the row's search text, wherever it falls
    const hit =
      (!SERVER_PICKS.size || SERVER_PICKS.has(f.dataset.slug)) &&
      (!NODE_FILTER || NODE_FILTER.split(/\s+/).every((word) => hay.includes(word))) &&
      (SERVER_PICKS.size ||
        (inGroup &&
          (!VIS_PICK || (VIS_PICK === "public" ? !node?.hidden : Boolean(node?.hidden))) &&
          (!ARCH_PICK || (ARCH_PICK === "archived" ? Boolean(node?.archived) : !node?.archived))));
    f.style.display = hit ? "" : "none";
    if (hit) shown++;
  });
  const el = $("#node-count");
  if (el) el.textContent = filterActive() ? `${shown} of ${forms.length}` : "";
  // the dropdown's trigger reads back the picks, however they changed
  const lbl = $("#fp-servers-label");
  if (lbl) lbl.textContent = serverPickedLabel();
  renderFilterChips();
  syncFilterModes();
}

/** anything narrowing the fleet right now */
const filterActive = () => Boolean(NODE_FILTER || SERVER_PICKS.size || GROUP_PICKS.size || VIS_PICK || ARCH_PICK);

/* ------------------------------------------------ filter popover */

/** open the popover, with both lists rebuilt — the inner search starts fresh */
function openFilterPop() {
  if ($("#fp-server-search")) $("#fp-server-search").value = "";
  renderServerChecks();
  renderGroupChecks();
  $("#filter-pop").hidden = false;
  $("#filter-btn").setAttribute("aria-expanded", "true");
}

function closeFilterPop() {
  if ($("#filter-pop").hidden) return;
  // an open servers dropdown closes with it
  closeServerPop();
  $("#filter-pop").hidden = true;
  $("#filter-btn").setAttribute("aria-expanded", "false");
}

$("#filter-btn")?.addEventListener("click", () => ($("#filter-pop").hidden ? openFilterPop() : closeFilterPop()));

// a click anywhere outside the popover closes it
document.addEventListener("click", (e) => {
  if ($("#filter-pop")?.hidden || e.target.closest(".filter-wrap")) return;
  closeFilterPop();
});

$("#node-search")?.addEventListener("input", (e) => {
  NODE_FILTER = e.target.value.trim().toLowerCase();
  applyNodeFilter();
});

/* -------------------------------------------- servers: the multi-tick dropdown */

const serverPop = () => $("#fp-servers-pop");

function closeServerPop() {
  if (serverPop()?.hidden) return;
  serverPop().hidden = true;
  $("#fp-servers-btn").setAttribute("aria-expanded", "false");
}

$("#fp-servers-btn")?.addEventListener("click", () => {
  const pop = serverPop();
  pop.hidden = !pop.hidden;
  $("#fp-servers-btn").setAttribute("aria-expanded", String(!pop.hidden));
  if (!pop.hidden) {
    renderServerChecks();
    $("#fp-server-search").focus();
  }
});

// a click anywhere outside the servers dropdown closes just it
document.addEventListener("click", (e) => {
  if (serverPop()?.hidden || e.target.closest(".fp-dd")) return;
  closeServerPop();
});

// typing here narrows the list inside the dropdown, not the fleet
$("#fp-server-search")?.addEventListener("input", () => renderServerChecks());

/** the dropdown's trigger reads back what is picked */
const serverPickedLabel = () => {
  const n = SERVER_PICKS.size;
  return n ? `${n} server${n === 1 ? "" : "s"}` : "all";
};

/** the systems, in the fleet's one order, found from within. The hub's name rides along when
 *  it differs from the label */
function renderServerChecks() {
  const nodes = [...(STATE?.inventory?.nodes || [])].sort(byLabel);
  // a node deleted since cannot stay picked
  [...SERVER_PICKS].forEach((slug) => !nodes.some((n) => n.slug === slug) && SERVER_PICKS.delete(slug));
  const q = ($("#fp-server-search")?.value || "").trim().toLowerCase();
  const shown = q ? nodes.filter((n) => `${n.label} ${systemNameOf(n)}`.toLowerCase().includes(q)) : nodes;
  $("#fp-server-list").innerHTML = shown.length
    ? shown
        .map((n) => {
          const hub = systemNameOf(n);
          const name = hub && hub !== n.label ? `${n.label} · ${hub}` : n.label;
          return `<label class="fp-g"><input type="checkbox" data-fserver="${esc(n.slug)}" ${
            SERVER_PICKS.has(n.slug) ? "checked" : ""
          } /><span>${esc(name)}</span></label>`;
        })
        .join("")
    : `<p class="fp-empty">no system named “${esc(q)}”.</p>`;
  $("#fp-servers-label").textContent = serverPickedLabel();
  $("#fp-server-list").querySelectorAll("[data-fserver]").forEach((el) =>
    el.addEventListener("change", () => {
      if (el.checked) SERVER_PICKS.add(el.dataset.fserver);
      else SERVER_PICKS.delete(el.dataset.fserver);
      // a pick of servers is the whole filter: the ticks below give way
      if (SERVER_PICKS.size) clearFilterPicks();
      applyNodeFilter();
    }),
  );
}

/** the attribute ticks give way once a server is picked */
function clearFilterPicks() {
  VIS_PICK = "";
  ARCH_PICK = "";
  GROUP_PICKS.clear();
  syncFilterControls();
  // the tick boxes read back the cleared state, not just the state itself
  renderGroupChecks();
}

/** and a tick below clears the servers: the filters are the whole filter then */
function clearServerPicks() {
  SERVER_PICKS.clear();
  renderServerChecks();
}

// the two radio rows; picking "all" clears that axis — and any server picks with it
document.querySelectorAll('input[name="fp-vis"]').forEach((el) =>
  el.addEventListener("change", () => {
    VIS_PICK = el.value;
    if (SERVER_PICKS.size) clearServerPicks();
    applyNodeFilter();
  }),
);
document.querySelectorAll('input[name="fp-arch"]').forEach((el) =>
  el.addEventListener("change", () => {
    ARCH_PICK = el.value;
    if (SERVER_PICKS.size) clearServerPicks();
    applyNodeFilter();
  }),
);

/** the group ticks, one chip per group with its node count — plus the ungrouped */
function renderGroupChecks() {
  const groups = groupsOf();
  const nodes = STATE.inventory.nodes || [];
  // a group dropped in settings cannot stay picked; "-" is the ungrouped mark, never a group
  [...GROUP_PICKS].forEach((id) => id !== "-" && !groupById(id) && GROUP_PICKS.delete(id));
  const wrap = $("#fp-groups");
  const chip = (id, name, count, priv) =>
    `<label class="fp-g${priv ? " private" : ""}"><input type="checkbox" data-fgroup="${esc(id)}" ${
      GROUP_PICKS.has(id) ? "checked" : ""
    } /><span>${esc(name)}</span>${priv ? `<span class="gp-priv" title="private">${ICON_LOCK}</span>` : ""}<span class="fp-count">${count}</span></label>`;
  const rows = groups.map((g) =>
    chip(g.id, g.name, nodes.filter((n) => (n.groups || []).includes(g.id)).length, g.visibility === "private"),
  );
  rows.push(chip("-", "UNGROUPED", nodes.filter((n) => !(n.groups || []).length).length, false));
  wrap.innerHTML = rows.join("");
  $("#fp-groups-wrap").hidden = !groups.length;
  wrap.querySelectorAll("[data-fgroup]").forEach((el) =>
    el.addEventListener("change", () => {
      if (el.checked) GROUP_PICKS.add(el.dataset.fgroup);
      else GROUP_PICKS.delete(el.dataset.fgroup);
      if (SERVER_PICKS.size) clearServerPicks();
      applyNodeFilter();
    }),
  );
}

/** the attribute ticks as removable chips beside the icon. Picked servers are not listed here —
 *  there is no room — the dropdown's own label carries them */
function renderFilterChips() {
  const chips = [];
  GROUP_PICKS.forEach((id) => chips.push({ k: `group:${id}`, label: id === "-" ? "UNGROUPED" : groupById(id)?.name || id }));
  if (VIS_PICK) chips.push({ k: "vis", label: VIS_PICK });
  if (ARCH_PICK) chips.push({ k: "arch", label: ARCH_PICK });
  const wrap = $("#filter-chips");
  wrap.innerHTML = chips
    .map(
      (c) =>
        `<span class="filter-chip">${esc(c.label)}<button type="button" data-unclear="${esc(c.k)}" aria-label="clear ${esc(
          c.label,
        )} filter">${ICON_X}</button></span>`,
    )
    .join("");
  wrap.querySelectorAll("[data-unclear]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const k = btn.dataset.unclear;
      if (k.startsWith("group:")) GROUP_PICKS.delete(k.slice(6));
      else if (k === "vis") VIS_PICK = "";
      else if (k === "arch") ARCH_PICK = "";
      syncFilterControls();
      applyNodeFilter();
    }),
  );
  // the dot and clear-all speak for anything narrowing the fleet, servers and search included
  $("#filter-dot").hidden = !filterActive();
  $("#filter-clear").hidden = !filterActive();
}

/** the radios back in step with the state, after a chip or clear-all removed one */
function syncFilterControls() {
  document.querySelectorAll('input[name="fp-vis"]').forEach((el) => (el.checked = el.value === VIS_PICK));
  document.querySelectorAll('input[name="fp-arch"]').forEach((el) => (el.checked = el.value === ARCH_PICK));
}

/** servers picked: the ticks below step back. The servers dropdown itself never dims — a pick
 *  in it always clears the ticks, whatever is selected below */
function syncFilterModes() {
  const servers = SERVER_PICKS.size > 0;
  $("#fp-filters")?.classList.toggle("fp-dim", servers);
  $("#fp-groups-wrap")?.classList.toggle("fp-dim", servers);
}

$("#filter-clear")?.addEventListener("click", () => {
  NODE_FILTER = "";
  SERVER_PICKS.clear();
  clearFilterPicks();
  if ($("#node-search")) $("#node-search").value = "";
  if ($("#fp-server-search")) $("#fp-server-search").value = "";
  renderServerChecks();
  applyNodeFilter();
});

const byText = (key) => (a, b) => key(a).localeCompare(key(b), undefined, { sensitivity: "base" });
/** the fleet's one order, alphabetical. Groups are a label on a node's form and a tick in the
 *  filter popover, not an order */
const byLabel = byText((n) => n.label);

bindLogin(loadState);
bindLogout();

/* ------------------------------------------------------------------ state */

async function loadState() {
  STATE = await api("/api/admin/state");
  if (!STATE || STATE.error) return;
  showConsole();
  renderLink();
  // picks naming things that no longer exist cannot stay; "-" is the ungrouped mark
  [...GROUP_PICKS].forEach((id) => id !== "-" && !groupById(id) && GROUP_PICKS.delete(id));
  const slugs = new Set((STATE.inventory.nodes || []).map((n) => n.slug));
  [...SERVER_PICKS].forEach((slug) => !slugs.has(slug) && SERVER_PICKS.delete(slug));
  renderNodes();
  // the open popover's lists are refreshed too
  if (!$("#filter-pop").hidden) {
    renderServerChecks();
    renderGroupChecks();
  }
}

const ICON_EXT = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M7 2.2h3.4V5.6M10.4 2.2 5 7.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_GROUP = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M1.4 3.3a.9.9 0 0 1 .9-.9h2.4l1.1 1.2h3.9a.9.9 0 0 1 .9.9v4.3a.9.9 0 0 1-.9.9H2.3a.9.9 0 0 1-.9-.9Z" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>`;
const ICON_LOCK = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><rect x="2.6" y="5.4" width="6.8" height="4.4" rx=".8" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M4.2 5.4V4a1.8 1.8 0 0 1 3.6 0v1.4" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>`;
const ICON_PLUS = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M6 2.2v7.6M2.2 6h7.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;
const ICON_X = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M3.2 3.2 8.8 8.8M8.8 3.2 3.2 8.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;
const ICON_EYE_OFF = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M1.4 6s1.8-3 4.6-3 4.6 3 4.6 3-1.8 3-4.6 3S1.4 6 1.4 6Z" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/><circle cx="6" cy="6" r="1.25" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M2 10 10 2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
const ICON_SAVE = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M2.3 2.3h5.4l2 2v5.4H2.3Z" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/><path d="M4.1 2.3v3h3.2v-3M4.1 9.7V6.6h3.8v3.1" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>`;
const ICON_TRASH = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M2.3 3.2h7.4M4.4 3.2V2.1h3.2v1.1M3.3 3.2l.5 6.5h4.4l.5-6.5M5 5v3M7 5v3" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_ARCHIVE = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M1.6 2.2h8.8v2H1.6zM2.4 4.2v5.6h7.2V4.2M4.8 6.1h2.4" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_UNARCHIVE = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M1.6 2.2h8.8v2H1.6zM2.4 4.2v5.6h7.2V4.2M6 8.4V5.2M6 5.2 4.6 6.6M6 5.2l1.4 1.4" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/* ----------------------------------------------------------------- groups */
/** a node's groups as chips for its form header: a label here, not a control */
function groupChips(node) {
  return (node.groups || [])
    .map((id) => groupById(id))
    .filter(Boolean)
    .map((g) => {
      const priv = g.visibility === "private";
      return `<span class="group-chip${priv ? " private" : ""}" title="${priv ? "private" : "public"} group">${priv ? ICON_LOCK : ICON_GROUP}${esc(g.name)}</span>`;
    })
    .join("");
}

/** the hub address, linked when known */
const hubLink = (url) =>
  url
    ? `<a class="kvlink" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}${ICON_EXT}</a>`
    : "not set";

function renderLink() {
  const b = STATE.live || {};
  const box = $("#link-status");
  const hint = $("#link-hint");

  const row = (k, v, cls = "") => `<div class="kv"><span>${k}</span><span class="${cls}">${v}</span></div>`;

  if (!STATE.configured) {
    box.innerHTML =
      row("mode", `<span class="mode-badge">mock</span>`) +
      row("fixtures", "10 synthetic nodes — no hub traffic") +
      row("hub", STATE.hub ? `${hubLink(STATE.hub)} <span class="dim">(bypassed)</span>` : "not set");
    hint.innerHTML = `<div class="hintbox">Set BESZEL_URL / BESZEL_IDENTITY / BESZEL_PASSWORD in <code>.env</code> (and unset MOCK) to go live.</div>`;
    return;
  }

  box.innerHTML =
    row("hub", hubLink(STATE.hub)) +
    row("auth", b.ok ? `<span style="color:var(--green)">connected</span>` : `<span style="color:var(--red)">failing</span>`) +
    row("systems", `${(b.systems || []).length} discovered`) +
    row("snapshot", fmtWhen(b.at || Date.now()));

  hint.innerHTML = b.ok
    ? (b.systems || []).length === 0
      ? `<div class="hintbox">Authenticated, but this account can see <b>0 systems</b>. Beszel only returns systems where the user is listed in the system's <code>users</code> field.\n\nFix A: <code>read -rs BESZEL_SUPERUSER_PASSWORD &amp;&amp; export BESZEL_SUPERUSER_PASSWORD</code> (typed blind, so it stays out of your shell history), then <code>bun scripts/assign-all.ts &lt;superuser-email&gt; ${esc("<beszel-user-email>")}</code>\nFix B: set <code>SHARE_ALL_SYSTEMS=true</code> in the hub environment and restart it.</div>`
      : ""
    : `<div class="hintbox">${esc(b.error || "unknown error")}${b.hint ? `\n\n${esc(b.hint)}` : ""}</div>`;
}

function liveFor(node) {
  const live = (STATE.live && STATE.live.systems) || [];
  // the saved link only: no system id, no live data
  return live.find((s) => s.id === node.id) || null;
}

/** what the row is connected to in beszel — a link the hub dropped is kept and named as missing */
const sysTag = (linked, id) =>
  linked ? ` → ${esc(linked.name)}` : id ? " → missing from beszel" : " → no system";

/** the row/slug form of a name: lower case, hyphens, no punctuation */
const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** the linked system's own name — what the operator sees in the hub */
function systemNameOf(node) {
  const saved = ((STATE.live && STATE.live.systems) || []).find((s) => s.id === node.id);
  return saved?.name || liveFor(node)?.name || "";
}

// cpu/ram/disk/os are hub facts, not form fields: they live behind "beszel details", with an optional override per spec.
const FIELDS = [
  ["label", "label", "text"],
  ["provider", "provider", "text"],
  ["plan", "plan", "text"],
  ["location", "location", "text"],
  ["bandwidth", "network", "text"],
  ["price", "price", "number"],
  ["currency", "currency", "text"],
  ["boughtOn", "bought on", "date"],
  ["renewsOn", "renews on", "date"],
];

/* ------------------------------------------------- beszel-reported specs */
const SPEC_KEYS = ["cpu", "ram", "disk", "os"];

const fmtBytes = (b) => {
  if (b == null || !Number.isFinite(b)) return "—";
  if (b <= 0) return "0 MB"; // a real zero, not a missing reading
  const gb = b / 1e9;
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`;
};
const fmtGB = (g) => {
  if (g == null || !Number.isFinite(g)) return "—";
  if (g < 0.05) return "0 GB";
  if (g >= 1000) return `${(g / 1000).toFixed(2)} TB`;
  return g >= 100 ? `${Math.round(g)} GB` : `${g.toFixed(1)} GB`;
};

/** what the hub would put in each spec slot, used as the override placeholder */
function beszelSpec(key, l) {
  const d = l && l.details;
  if (!l) return "";
  if (key === "cpu") return d && d.cores ? `${d.cores} vCPU${d.threads ? ` / ${d.threads} thr` : ""}` : "";
  if (key === "ram") return d && d.memoryBytes ? fmtBytes(d.memoryBytes) : "";
  if (key === "os") return (d && d.osName) || "";
  if (key === "disk") {
    const vols = [];
    if (l.diskTotalGB) vols.push(fmtGB(l.diskTotalGB));
    (l.extraFs || []).forEach((f) => f.totalGB && vols.push(fmtGB(f.totalGB)));
    return vols.join(" | ");
  }
  return "";
}

/** the "beszel details" disclosure: every fact the hub sends, plus overrides */
function specPanel(n, l) {
  const ov = n.overrides || {};
  const has = SPEC_KEYS.filter((k) => ov[k]).length;
  const d = l && l.details;
  const rows = [];
  const push = (k, v, stale) =>
    v !== undefined && v !== null && v !== "" && rows.push([k, String(v), stale ? " dim" : ""]);

  if (!l) {
    push("beszel", n.id ? "linked system is gone from the hub" : "not connected to a system");
    // last synced specs, dimmed: nothing refreshes them while the link is empty
    push("cpu", n.cpu, true);
    push("ram", n.ram, true);
    push("disk", n.disk, true);
    push("os", n.os, true);
  } else {
    push("status", l.status);
    // admin-only: when the cached specs/last reading were last refreshed
    push("last synced", n.syncedAt ? fmtWhen(n.syncedAt) : "");
    if (d) {
      push("hostname", d.hostname);
      push("os", d.osName);
      push("kernel", d.kernel);
      push("arch", d.arch);
      push("cpu model", d.cpuModel);
      push("cores", `${d.cores || 0} cores · ${d.threads || 0} threads · ${d.sockets || 0} sockets`);
    }
    push("memory", d && d.memoryBytes ? fmtBytes(d.memoryBytes) : "");
    push("disk", l.diskTotalGB ? `${fmtGB(l.diskTotalGB)} total · ${fmtGB(l.diskUsedGB)} used` : "");
    (l.extraFs || []).forEach((f) => push(`disk ${f.name}`, `${fmtGB(f.totalGB)} total · ${fmtGB(f.usedGB)} used`));
    push("swap", l.swapTotalBytes ? `${fmtBytes(l.swapUsedBytes)} / ${fmtBytes(l.swapTotalBytes)}` : "none reported");
    push("uptime", fmtUptime(l.uptime));
  }

  // console-only: the public page shows just the red duration
  const down =
    l && l.status === "down"
      ? `<div class="sp-down">
          <p class="sp-h sp-h-row">down <span class="sp-age downval">${esc(l.updated ? fmtAge(l.updated) : "—")}</span></p>
          <div class="sp-row"><span>down since</span><span class="sp-val">${esc(l.updated ? fmtWhen(l.updated) : "—")}</span></div>
          <div class="sp-row"><span>last reading</span><span class="sp-val">${esc(n.lastLive?.at ? fmtWhen(n.lastLive.at) : "none saved")}</span></div>
          <p class="sp-note">approximate; any edit to this system in Beszel resets the timer.</p>
        </div>`
      : "";

  return `<div class="spec-wrap">
    <button type="button" class="spec-toggle" data-act="toggle-specs" aria-expanded="false">
      beszel details${has ? ` <span class="sp-flag">${has} override${has === 1 ? "" : "s"}</span>` : ""}
    </button>
    <div class="spec-panel" hidden>
      <div class="sp-cols">
        <div class="sp-facts">
          <p class="sp-h">${
            l ? "what beszel reports" : `last synced from beszel${n.syncedAt ? ` · ${fmtWhen(n.syncedAt)}` : ""}`
          }</p>
          ${rows.map(([k, v, cls]) => `<div class="sp-row${cls}"><span>${esc(k)}</span><span class="sp-val">${esc(v)}</span></div>`).join("") ||
            `<p class="sp-note">nothing yet — link a system, then hit “refresh”.</p>`}
          ${down}
        </div>
        <div class="sp-over">
          <p class="sp-h">override</p>
          ${SPEC_KEYS.map(
            (k) => `<div class="field">
              <label for="ov-${esc(n.slug)}-${k}">${k}</label>
              <input id="ov-${esc(n.slug)}-${k}" data-ov="${k}" value="${esc(ov[k] || "")}" placeholder="${esc(
                beszelSpec(k, l) || "—",
              )}" />
            </div>`,
          ).join("")}
          <p class="sp-note">blank = use what beszel reports. anything typed here wins, and sync never overwrites it.</p>
        </div>
      </div>
    </div>
  </div>`;
}

const todayISO = () => new Date().toISOString().slice(0, 10);
const nowTime = () => fmtTime(new Date());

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
    <button type="button" class="ghost-btn small" data-act="add-note">${ICON_PLUS}<span>add</span></button>
  </div>`;
}

const yabsRunsOf = (slug) => (STATE.yabs || {})[slug] || [];

const fmtDay = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? String(iso)
    : fmtWhen(d);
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
  // show first, then paint: a hidden element measures zero width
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
  if (e.key === "Escape") {
    closeYview();
    closeFilterPop();
  }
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
        <span class="yabs-empty-sub">paste a report with “add” and it will show up here, newest first.</span>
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
    : fmtWhen(when);
  return `<div class="note-item" data-yabs-run data-id="${esc(run.id)}">
    <div class="note-main"><p class="note-body">${esc(label)}</p></div>
    <div class="note-side">
      <button type="button" class="note-act danger" data-act="del-yabs" title="delete run" aria-label="delete run"><svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M3.2 3.2 8.8 8.8M8.8 3.2 3.2 8.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>
    </div>
  </div>`;
}

/** What the operator typed but has not saved, kept across a re-render: adding a note, pasting a benchmark, syncing or saving rebuilds every card from the server. */
function keepDirty() {
  const keep = [];
  document.querySelectorAll(".nodeform").forEach((form) => {
    const fields = [];
    if (form.classList.contains("dirty")) {
      form.querySelectorAll("[data-key]").forEach((el) =>
        fields.push([
          el.type === "checkbox" ? "c" : "v",
          el.dataset.key,
          el.type === "checkbox" ? el.checked : el.value,
        ]),
      );
      form.querySelectorAll("[data-ov]").forEach((el) => fields.push(["o", el.dataset.ov, el.value]));
      // a tick is a half-made change like any typed value
      form.querySelectorAll("[data-group]").forEach((el) => fields.push(["g", el.dataset.group, el.checked]));
    }
    // a half-written note is unsaved work whatever the form's dirty flag says
    const draft = form.querySelector(".note-new-text")?.value || "";
    if (fields.length || draft.trim()) keep.push([form.dataset.slug, fields, draft]);
  });
  return keep;
}

function restoreDirty(keep) {
  keep.forEach(([slug, fields, draft]) => {
    const form = document.querySelector(`.nodeform[data-slug="${CSS.escape(slug)}"]`);
    if (!form) return;
    fields.forEach(([kind, key, val]) => {
      const attr = kind === "o" ? "ov" : kind === "g" ? "group" : "key";
      const el = form.querySelector(`[data-${attr}="${CSS.escape(key)}"]`);
      if (!el) return;
      if (kind === "c" || kind === "g") el.checked = Boolean(val);
      else el.value = val;
    });
    if (draft) {
      const box = form.querySelector(".note-new-text");
      if (box) box.value = draft;
    }
    if (fields.length) form.classList.add("dirty");
  });
}

function renderNodes() {
  const wrap = $("#nodes");
  const nodes = STATE.inventory.nodes || [];
  const typed = keepDirty();
  if (!nodes.length) {
    wrap.innerHTML = `<p class="small dim">no nodes yet — hit “sync from beszel” to pull the systems you already monitor. New rows start hidden from the public page.</p>`;
    return;
  }

  // one alphabetical list, narrowed by the filter popover
  let seq = 0;
  wrap.innerHTML = [...nodes]
    .sort(byLabel)
    .map((n) => {
      const i = seq++;
      const l = liveFor(n);
      // the saved link, not the live match: this is what the header names
      const linked = ((STATE.live && STATE.live.systems) || []).find((x) => x.id === n.id);
      const fields = FIELDS.map(([key, label, type]) => {
        const val = n[key] ?? "";
        const isNarrow = ["price", "currency", "renewsOn", "boughtOn"].includes(key);
        const shown = key === "renewsOn" && n.archived ? "last renewal" : label;
        return `<div class="field${isNarrow ? "" : ""}">
          <label>${shown}</label>
          <input data-key="${key}" type="${type}" value="${esc(val)}" ${
            key === "price"
              ? 'step="0.01" min="0"'
              : key === "currency"
                ? 'maxlength="3" spellcheck="false" autocomplete="off" data-code'
                : ""
          } />
        </div>`;
      }).join("");

      const sysName = systemNameOf(n);
      // what the filter box matches: name, slug, the hub's system, provider, plan, location, groups
      return `<form class="nodeform" data-slug="${esc(n.slug)}" data-search="${esc(
        `${n.label} ${n.slug} ${sysName} ${n.provider || ""} ${n.plan || ""} ${n.location || ""} ${(n.groups || [])
          .map(groupById)
          .filter(Boolean)
          .map((g) => g.name)
          .join(" ")}`,
      )}">
        <div class="nf-head">
          <span class="nf-title">${
            n.hidden
              ? `<span class="nf-private" title="hidden from public page" aria-label="hidden from public page" role="img">${ICON_EYE_OFF}</span>`
              : ""
          }${
            n.archived
              ? `<span class="nf-archived" title="archived — data frozen, sync skipped" aria-label="archived">${ICON_ARCHIVE}</span>`
              : ""
          }${esc(n.label)}<span class="dim">${sysTag(linked, n.id)}</span>${groupChips(n)}</span>
          ${
            n.archived
              ? `<span class="status archived"><span class="dot"></span>archived${n.archivedOn ? ` · ${fmtDayDate(n.archivedOn)}` : ""}</span>`
              : l
                ? `<span class="status ${l.status === "up" ? "up" : l.status === "down" ? "down" : "unknown"}"><span class="dot"></span>${esc(
                    l.status,
                  )} · cpu ${l.cpu.toFixed(0)}% · mem ${l.mem.toFixed(0)}% · disk ${l.disk.toFixed(0)}%</span>`
                : `<span class="status unknown"><span class="dot"></span>not connected</span>`
          }
          <button type="button" class="btn primary" data-act="save" title="save node" aria-label="save node">${ICON_SAVE}<span>save</span></button>
          ${
            n.archived
              ? `<button type="button" class="btn" data-act="unarchive" title="unarchive node — resumes syncing" aria-label="unarchive node">${ICON_UNARCHIVE}<span>unarchive</span></button>`
              : `<button type="button" class="btn" data-act="archive" title="archive node — freezes the record" aria-label="archive node">${ICON_ARCHIVE}<span>archive</span></button>`
          }
          <button type="button" class="btn danger" data-act="del" title="delete node" aria-label="delete node">${ICON_TRASH}<span>del</span></button>
        </div>

        <div class="nf-fields">
          ${fields}
          <div class="field">
            <label>cycle</label>
            <select data-key="cycle">
              ${[
                ["monthly", "monthly"],
                ["quarterly", "quarterly"],
                ["halfyearly", "half-yearly"],
                ["yearly", "yearly"],
                ["biennial", "every 2 years"],
                ["triennial", "every 3 years"],
              ]
                .map(([v, t]) => `<option value="${v}" ${n.cycle === v ? "selected" : ""}>${t}</option>`)
                .join("")}
            </select>
          </div>
          <div class="field">
            <label>beszel system</label>
            <select data-key="id">
              <option value="">— none —</option>
              ${
                n.id && !((STATE.live && STATE.live.systems) || []).some((s) => s.id === n.id)
                  ? `<option value="${esc(n.id)}" selected>${esc(n.id)} · gone from beszel</option>`
                  : ""
              }
              ${((STATE.live && STATE.live.systems) || [])
                .map(
                  (s) =>
                    `<option value="${esc(s.id)}" ${n.id === s.id ? "selected" : ""}>${esc(s.name)}</option>`,
                )
                .join("")}
            </select>
          </div>
          <div class="field wide">
            <label>groups</label>
            ${
              groupsOf().length
                ? `<div class="grouppick">${groupsOf()
                    .map((g) => {
                      const priv = g.visibility === "private";
                      return `<label class="gp${priv ? " private" : ""}"><input type="checkbox" data-group="${esc(g.id)}" ${
                        (n.groups || []).includes(g.id) ? "checked" : ""
                      } /><span>${esc(g.name)}</span>${priv ? `<span class="gp-priv">private</span>` : ""}</label>`;
                    })
                    .join("")}</div>`
                : `<span class="settings-hint">no groups yet — add one in the groups panel above.</span>`
            }
          </div>
          <div class="field wide">
            ${specPanel(n, l)}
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
              <button type="button" class="note-act" data-act="toggle-yabs">${ICON_PLUS}<span>add</span></button>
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
    // three letters, upper case
    form.querySelectorAll("input[data-code]").forEach((el) =>
      el.addEventListener("input", () => {
        const at = el.selectionStart;
        el.value = el.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3);
        el.setSelectionRange(at, at);
        // flag a code the runtime does not know
        el.classList.toggle("bad", el.value.length === 3 && CODES.size > 0 && !CODES.has(el.value));
      }),
    );
    const collect = () => {
      const out = {};
      form.querySelectorAll("[data-key]").forEach((el) => {
        const k = el.dataset.key;
        if (el.type === "checkbox") out[k] = el.checked;
        else out[k] = el.value.trim();
      });
      // sent even when empty: clearing a box removes the override
      const overrides = {};
      form.querySelectorAll("[data-ov]").forEach((el) => {
        const val = el.value.trim();
        if (val) overrides[el.dataset.ov] = val;
      });
      out.overrides = overrides;
      // every group ticked, sent even when there are none: an empty list clears them
      out.groups = [...form.querySelectorAll("[data-group]:checked")].map((el) => el.dataset.group);
      // notes save through their own buttons; the form omits them and the server keeps the stored array
      return out;
    };

    // only the fields "save" writes raise the flag; notes and benchmarks save through their own buttons
    form.addEventListener("input", (e) => {
      if (e.target.closest("[data-key], [data-ov], [data-group]")) form.classList.add("dirty");
    });

    const specToggle = form.querySelector('[data-act="toggle-specs"]');
    const specPanelEl = form.querySelector(".spec-panel");
    specToggle.addEventListener("click", () => {
      specPanelEl.hidden = !specPanelEl.hidden;
      specToggle.setAttribute("aria-expanded", String(!specPanelEl.hidden));
      specToggle.classList.toggle("open", !specPanelEl.hidden);
    });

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
      // clear before the request: the reload keeps unsaved drafts, and this one has just been saved
      box.value = "";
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
      yabsToggle.innerHTML = yabsAdder.hidden ? `${ICON_PLUS}<span>add</span>` : `${ICON_X}<span>close</span>`;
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
      // a rejected save keeps the typed values on screen so they can be fixed
      if (res.error) return toast(res.hint ? `${res.error} — ${res.hint}` : res.error);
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

    // the dialog asks for the date — a retirement that happened last week is dated last week
    form.querySelector('[data-act="archive"]')?.addEventListener("click", async () => {
      const on = await promptModal({
        title: "archive node?",
        message: `“${slug}” will be frozen as it stands — no more syncs or live readings. The record stays even if its beszel system is deleted, and the renewal date is kept for reference.`,
        okLabel: "archive node",
        label: "archived on",
        value: todayISO(),
      });
      if (!on) return;
      const res = await api(`/api/admin/node/${encodeURIComponent(slug)}/archive`, {
        method: "POST",
        body: JSON.stringify({ on }),
      });
      if (res.error) return toast(res.error);
      toast(res.node?.archivedOn ? `archived · ${fmtDayDate(res.node.archivedOn)}` : "archived");
      await loadState();
    });

    form.querySelector('[data-act="unarchive"]')?.addEventListener("click", async () => {
      const ok = await confirmModal({
        title: "unarchive node?",
        message: `“${slug}” resumes syncing and live readings on the next refresh. The renewal countdown picks up again from the kept date.`,
        okLabel: "unarchive node",
      });
      if (!ok) return;
      const res = await api(`/api/admin/node/${encodeURIComponent(slug)}/unarchive`, { method: "POST" });
      if (res.error) return toast(res.error);
      toast("unarchived — syncing resumes on the next refresh");
      await loadState();
    });
  });

  // a reload must not clear what was typed but not saved
  restoreDirty(typed);
  applyNodeFilter();
}

/* ----------------------------------------------------------------- actions */

$("#sync-btn").addEventListener("click", async () => {
  const res = await api("/api/admin/sync", { method: "POST" });
  if (res.error) return toast(res.error);
  toast(
    `synced · ${res.added} new${res.added ? " (hidden from the public page)" : ""}${res.missing?.length ? ` · ${res.missing.length} missing from beszel` : ""} · ${res.total} total`,
  );
  await loadState();
});

$("#refresh-btn").addEventListener("click", async () => {
  const res = await api("/api/admin/refresh", { method: "POST" });
  toast(res.ok ? `live · ${res.systems} systems` : `beszel: ${res.error || "failed"}`);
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
