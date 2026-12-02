/* vpsfx public page — ambient effects, boot line, fleet cards */

const $ = (s) => document.querySelector(s);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ------------------------------------------------------- ambient effects */
(function ambience() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const canvas = $("#rain");
  if (!canvas) return;
  const ctx = canvas.getContext("2d", { alpha: true });
  const glyphs = "0123456789abcdef<>[]{}/\\$#*+-=|_".split("");

  // which effect the active theme asks for; theme.js sets <html data-fx>
  const fx = () => document.documentElement.dataset.fx || "rain";

  const PALETTE = { fade: "", accent: "", spark: "", snow: "#eaf5ec" };
  const readPalette = () => {
    const css = getComputedStyle(document.documentElement);
    const ch = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
    PALETTE.fade = `rgba(${ch("--bg-rgb", "4, 7, 10")}, 0.10)`;
    PALETTE.accent = `rgba(${ch("--accent-rgb", "61, 255, 158")}, 0.38)`;
    PALETTE.spark = `rgba(${ch("--amber-rgb", "255, 180, 84")}, 0.55)`;
    PALETTE.snow = ch("--ink", "#eaf5ec");
  };

  let cols = 0;
  let drops = [];
  let flakes = [];
  let size = 14;

  function seedRain() {
    cols = Math.ceil(innerWidth / size);
    drops = Array.from({ length: cols }, () => Math.random() * -60);
  }

  function seedSnow() {
    const count = Math.min(420, Math.round((innerWidth * innerHeight) / 11000));
    flakes = Array.from({ length: count }, () => ({
      x: Math.random() * innerWidth,
      y: Math.random() * innerHeight,
      r: 0.8 + Math.random() * 1.9,
      vy: 0.25 + Math.random() * 0.75,
      sway: 0.3 + Math.random() * 0.9,
      phase: Math.random() * Math.PI * 2,
    }));
  }

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = innerWidth * dpr;
    canvas.height = innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    size = innerWidth < 620 ? 11 : 14;
    ctx.font = `${size}px ui-monospace, monospace`;
    seedRain();
    seedSnow();
  }

  let running = false;
  let mode = "";

  function rainFrame(t) {
    if (!running || mode !== "rain") return;
    if (t - rainFrame.last > 70) {
      rainFrame.last = t;
      ctx.fillStyle = PALETTE.fade;
      ctx.fillRect(0, 0, innerWidth, innerHeight);
      for (let i = 0; i < cols; i++) {
        const glyph = glyphs[(Math.random() * glyphs.length) | 0];
        const y = drops[i] * size;
        ctx.fillStyle = Math.random() > 0.965 ? PALETTE.spark : PALETTE.accent;
        ctx.fillText(glyph, i * size, y);
        if (y > innerHeight && Math.random() > 0.985) drops[i] = 0;
        else drops[i] += 1;
      }
    }
    requestAnimationFrame(rainFrame);
  }
  rainFrame.last = 0;

  function snowFrame(t) {
    if (!running || mode !== "snow") return;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.fillStyle = PALETTE.snow;
    ctx.globalAlpha = 0.9;
    for (const f of flakes) {
      f.y += f.vy;
      f.x += Math.sin(t / 1400 + f.phase) * f.sway * 0.4;
      if (f.y - f.r > innerHeight) {
        f.y = -f.r;
        f.x = Math.random() * innerWidth;
      }
      if (f.x < -4) f.x = innerWidth + 4;
      if (f.x > innerWidth + 4) f.x = -4;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(snowFrame);
  }

  function stop() {
    running = false;
    mode = "";
    ctx.clearRect(0, 0, innerWidth, innerHeight);
  }

  function start() {
    readPalette();
    const want = fx();
    if (want !== "rain" && want !== "snow") return stop();
    if (running && mode === want) return;
    running = true;
    mode = want;
    if (want === "snow") seedSnow();
    requestAnimationFrame(want === "snow" ? snowFrame : rainFrame);
  }

  resize();
  addEventListener("resize", resize, { passive: true });
  document.addEventListener("vpsfx:theme", start);
  start();
})();

/* --------------------------------------------------------------- boot line */
(function boot() {
  const el = $("#typed");
  if (!el) return;
  const text = " watch --fleet";
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    el.textContent = text;
    return;
  }
  let i = 0;
  const tick = () => {
    el.textContent = text.slice(0, ++i);
    if (i < text.length) setTimeout(tick, 55 + Math.random() * 45);
  };
  setTimeout(tick, 320);
})();

/* ------------------------------------------------------------------- bars */
/** Meters are CSS-driven so they fill the card's full width; the block texture
 *  comes from a segmented repeating-gradient rather than fixed-width glyphs.
 *  `tip` (optional) renders a tooltip anchored to the bar, not the spec row. */
function meterRow(k, pct, off = false, tip = "", label = null) {
  const clamp = pct == null ? 0 : Math.max(0, Math.min(100, pct));
  const state = pct == null || off ? " off" : pct >= 90 ? " crit" : pct >= 75 ? " warn" : "";
  const tipAttr = tip ? ` data-tip="${tip}"` : "";
  return `<div class="meter${state}${tip ? " has-tip" : ""}"${tipAttr}>
    <span class="meter-k">${k}</span>
    <span class="meter-track"><i style="width:${clamp.toFixed(1)}%"></i></span>
    <span class="meter-v">${label ?? (pct == null ? "—" : pct.toFixed(0) + "%")}</span>
  </div>`;
}

/* ---------------------------------------------------------------- tooltips */
let tips = [];

function initTips() {
  if (typeof window.tippy !== "function") return; // lib failed to load — page still works
  tips.forEach((i) => i.destroy());
  tips = window.tippy("[data-tip]", {
    allowHTML: true,
    theme: "vpsfx",
    placement: "top",
    maxWidth: 360,
    duration: 130,
    delay: [110, 0],
    interactive: false,
    appendTo: () => document.body,
    content: (el) => el.getAttribute("data-tip") || "",
  });
}

const nf = (n) => Number(n).toLocaleString("en-US");
const gib = (b) => b / 1024 ** 3;

/** same rule as the server: MB below 1 GiB, GB above */
const fmtMemClient = (b) => {
  if (!b) return "";
  if (b < 1024 ** 3) return `${Math.round(b / 1024 ** 2)} MB`;
  const gb = b / 1024 ** 3;
  return `${gb % 1 === 0 ? gb : Number(gb.toFixed(1))} GB`;
};

/** used/total tooltip values: MB with one decimal when small, GB above */
const fmtSize = (b) => {
  if (b == null) return "—";
  if (b === 0) return "0 MB";
  if (b < 1024 ** 3) {
    const mb = b / 1024 ** 2;
    return `${mb >= 100 ? Math.round(mb) : Number(mb.toFixed(1))} MB`;
  }
  const gb = b / 1024 ** 3;
  return `${gb % 1 === 0 ? gb : Number(gb.toFixed(1))} GB`;
};

/** "160 GB NVMe" -> 160 (as GB); returns null when unparseable */
function declaredGB(s) {
  const m = String(s || "").match(/([\d.]+)\s*(tb|gb|mb)/i);
  if (!m) return null;
  const v = Number(m[1]);
  const u = m[2].toLowerCase();
  return u === "tb" ? v * 1024 : u === "mb" ? v / 1024 : v;
}

const money = (v, cur) => {
  if (v == null) return null;
  const sym = { INR: "₹", USD: "$", EUR: "€", GBP: "£" }[cur] || "";
  const n = Math.round(v);
  return sym + n.toLocaleString("en-IN");
};

const cycleLabel = (c) => ({ monthly: "/mo", quarterly: "/qtr", yearly: "/yr" }[c] || "");

const uptimeLabel = (days) => {
  if (days == null) return null;
  if (days >= 1) return `${days}d`;
  return "<1d";
};

/* ----------------------------------------------------------------- render */
let AUTHED = false;
let LAST = null;
let SEARCH = "";
let VIEW = localStorage.getItem("vpsfx-view") === "list" ? "list" : "grid";
/** true until the fleet has been painted once, so only the first paint animates */
let FIRST_PAINT = true;

const matchesSearch = (n, term) =>
  !term || `${n.label} ${n.provider || ""} ${n.plan || ""}`.toLowerCase().includes(term);

/** one shared bar-chart glyph for both views' beszel links */
const ICON_GAUGE = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M1.7 9.1a4.9 4.9 0 1 1 8.6 0" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M6 8.3 8.5 4.9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="6" cy="8.5" r="0.85"/></svg>`;
const ICON_CHEV = '<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M4.6 2.6 8 6l-3.4 3.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_CHART = `<svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true" class="ico-chart"><rect x="0.5" y="5.5" width="2.2" height="4"/><rect x="3.9" y="2" width="2.2" height="7.5"/><rect x="7.3" y="4" width="2.2" height="5.5"/></svg>`;

/** renders the fleet from the last snapshot, honouring the search box + view mode */
function renderGrid() {
  if (!LAST) return;
  const grid = $("#grid");
  const all = LAST.nodes || [];
  const shown = all.filter((n) => matchesSearch(n, SEARCH));

  grid.classList.toggle("list", VIEW === "list");

  if (!shown.length) {
    grid.innerHTML = SEARCH
      ? `<div class="loading">no node matches “${esc(SEARCH)}”</div>`
      : AUTHED
        ? `<div class="loading">no nodes yet — open <a class="jump" href="/admin">/admin</a> and hit “sync from beszel”.</div>`
        : `<div class="loading">no nodes published yet.</div>`;
  } else {
    grid.innerHTML = shown.map(card).join("");
    // entry animation belongs to the first paint only — later 60s refreshes
    // replace the markup, and re-animating makes the rows look like they jump
    if (FIRST_PAINT) FIRST_PAINT = false;
    else grid.classList.add("stable");
  }

  let badge = "";
  if (LAST.mode === "mock") badge = ` <span class="mode-badge">mock data</span>`;
  if (LAST.mode === "degraded") badge = ` <span class="mode-badge err">beszel offline</span>`;
  const count = SEARCH ? `${shown.length}/${all.length}` : `${all.length}`;
  $("#fleet-count").innerHTML = `[${count} node${all.length === 1 ? "" : "s"}]${badge}`;

  initTips();
}

$("#search")?.addEventListener("input", (e) => {
  SEARCH = e.target.value.trim().toLowerCase();
  renderGrid();
});

document.querySelectorAll(".vt").forEach((btn) => {
  btn.classList.toggle("active", btn.dataset.view === VIEW);
  btn.addEventListener("click", () => {
    VIEW = btn.dataset.view;
    localStorage.setItem("vpsfx-view", VIEW);
    document.querySelectorAll(".vt").forEach((b) => b.classList.toggle("active", b === btn));
    renderGrid();
  });
});


function card(n, i) {
  const down = n.status === "down";
  const unknown = n.status === "unknown";
  const alive = n.status === "up";

  // exact values ride on the bars, not on the spec rows
  const memTotal = n.memTotalBytes || n.ramBytes || 0;
  const memUsed = n.memUsedBytes || 0;
  const memTip = memTotal
    ? `${fmtSize(alive ? memUsed : null)} used<div class='tip-dim'>${fmtSize(memTotal)} total${
        alive && memTotal > memUsed ? ` · ~${fmtSize(memTotal - memUsed)} free` : ""
      }</div>`
    : "";

  const swapTotal = n.swapTotalBytes || 0;
  const swapUsed = n.swapUsedBytes || 0;
  const hasSwap = swapTotal > 0;
  const swapPct = hasSwap ? (swapUsed / swapTotal) * 100 : null;
  const swapTip = hasSwap
    ? `${fmtSize(swapUsed)} used<div class='tip-dim'>${fmtSize(swapTotal)} total${
        swapTotal > swapUsed ? ` · ~${fmtSize(swapTotal - swapUsed)} free` : ""
      }</div>`
    : `no swap reported<div class='tip-dim'>${
        alive ? "host reports no swap device" : "host offline · last report had no swap"
      }</div>`;

  // load average rides next to the cpu %: same minute-resolution sample, so a
  // 1-min cpu bar and the 1-min load number describe the same window
  const la = Array.isArray(n.load) ? n.load.map((x) => Number(x) || 0) : null;
  const thr = n.threads || 0;
  const loadPct = la && thr ? (la[0] / thr) * 100 : null;
  const loadTip = la
    ? `${la[0].toFixed(2)} load<div class='tip-dim'>1m ${la[0].toFixed(2)} · 5m ${la[1].toFixed(
        2,
      )} · 15m ${la[2].toFixed(2)}${thr ? ` · ${thr} threads` : ""}</div>`
    : `load not reported<div class='tip-dim'>agent did not send load average</div>`;

  const dGB = n.diskTotalGB || declaredGB(n.disk);
  const dUsed = n.diskUsedGB;
  const diskTip =
    dGB && dUsed
      ? `${nf(Math.round(dUsed * 10) / 10)} GB used<div class='tip-dim'>${nf(Math.round(dGB))} GB total · ~${nf(
          Math.round((dGB - dUsed) * 10) / 10,
        )} GB free</div>`
      : dGB
        ? `${n.diskPct != null ? `${n.diskPct.toFixed(1)}% used` : "—"}<div class='tip-dim'>${nf(
            Math.round(dGB),
          )} GB total</div>`
        : n.diskPct != null
          ? `${n.diskPct.toFixed(1)}% used<div class='tip-dim'>capacity not reported</div>`
          : "";

  const specs = [
    n.cpu ? `<dt>cpu</dt><dd>${esc(n.cpu)}</dd>` : "",
    n.ram ? `<dt>ram</dt><dd>${esc(n.ram)}</dd>` : "",
    n.disk ? `<dt>disk</dt><dd>${esc(n.disk)}</dd>` : "",
    n.bandwidth ? `<dt>net</dt><dd>${esc(n.bandwidth)}</dd>` : "",
    n.os ? `<dt>os</dt><dd>${esc(n.os)}</dd>` : "",
  ].join("");

  const renewal =
    n.daysToRenewal == null
      ? `<span class="renew">renewal --</span>`
      : `<span class="renew ${n.daysToRenewal <= 7 ? "crit" : n.daysToRenewal <= 30 ? "warn" : ""}">renew ${
          n.daysToRenewal <= 0 ? "due" : "T-" + n.daysToRenewal + "d"
        }</span>`;

  const price = n.price != null ? `<span class="price">${money(n.price, n.currency)}<span class="cyc">${cycleLabel(n.cycle)}</span></span>` : "";

  const up = uptimeLabel(n.uptimeDays);

  return `<article class="card ${down ? "down" : ""}" style="animation-delay:${i * 45}ms">
    <div class="card-top">
      <span class="card-name" title="${esc(n.label)}">${esc(n.label)}</span>
      ${
        AUTHED && n.beszelUrl
          ? `<a class="hub-mini" href="${esc(n.beszelUrl)}" target="_blank" rel="noopener"
                title="charts on beszel" aria-label="charts on beszel">${ICON_CHART}</a>`
          : ""
      }
      ${
        n.yabsId
          ? `<button type="button" class="yabs-mini" data-yabs-id="${esc(n.yabsId)}" data-yabs-label="${esc(n.label)}"
                title="yabs benchmarks" aria-label="yabs benchmarks">${ICON_GAUGE}${
                  n.yabsCount > 1 ? `<span class="count">${n.yabsCount}</span>` : ""
                }</button>`
          : ""
      }
      <span class="status ${alive ? "up" : down ? "down" : "unknown"}">
        <span class="dot"></span>${esc(n.status)}
      </span>
    </div>

    <div class="card-sub">
      ${n.provider ? `<span>${esc(n.provider)}</span>` : ""}
      ${n.plan ? `<span class="sep">·</span><span>${esc(n.plan)}</span>` : ""}
      ${n.location ? `<span class="sep">·</span><span>${esc(n.location)}</span>` : ""}
      ${!n.provider && !n.location ? `<span class="dim">unclassified</span>` : ""}
    </div>

    ${specs ? `<dl class="specs">${specs}</dl>` : ""}
    <div class="meters">
      <div class="meter-pair">
        ${meterRow("cpu", alive ? n.cpuPct : null, !alive)}
        ${meterRow(
          "load",
          alive ? loadPct : null,
          !alive || !la,
          loadTip,
          la && alive ? la[0].toFixed(2) : "n/a",
        )}
      </div>
      ${meterRow("mem", alive ? n.memPct : null, !alive, memTip)}
      ${meterRow("swap", swapPct, !hasSwap, swapTip, hasSwap ? null : "none")}
      ${meterRow("disk", n.diskPct, false, diskTip)}
      ${(n.extraFs || [])
        .map((f) => {
          const total = f.totalGB;
          const used = f.usedGB;
          const pct = f.pct != null ? f.pct : total > 0 ? (used / total) * 100 : null;
          // "sdc1__Media" means: sdc1 is the device, "Media" is the display name
          const disp = f.name.includes("__") ? f.name.split("__")[1] : f.name;
          const label = disp.length > 8 ? `${disp.slice(0, 7)}…` : disp;
          const tip =
            total > 0
              ? `${nf(Math.round(used * 10) / 10)} GB used<div class='tip-dim'>${nf(
                  Math.round(total),
                )} GB total · ~${nf(Math.round((total - used) * 10) / 10)} GB free · ${esc(f.name)}</div>`
              : `${pct != null ? `${pct.toFixed(1)}% used` : "—"}<div class='tip-dim'>${esc(
                  f.name,
                )} · capacity not reported</div>`;
          return meterRow(label, pct, false, tip);
        })
        .join("")}
    </div>

    ${n.purpose ? `<p class="purpose">// ${esc(n.purpose)}</p>` : ""}

    <div class="card-foot">
      <span>${alive && up ? `<span class="dim">up</span> ${up} · ` : ""}${renewal}</span>
      <span>${price}</span>
    </div>

    ${
      AUTHED && n.beszelUrl
        ? `<div class="card-foot" style="border:0;margin-top:9px;padding-top:0">
             <a class="jump" href="${esc(n.beszelUrl)}" target="_blank" rel="noopener">${ICON_CHART} charts on beszel</a>
             ${alive ? `<span class="dim">${esc(n.location || "")}</span>` : ""}
           </div>`
        : ""
    }
  </article>`;
}

function outlet(summary) {
  AUTHED = Boolean(summary.authed);
  LAST = summary;

  $("#t-nodes").textContent = `${summary.totals.online}/${summary.totals.nodes}`;
  $("#t-vcpu").textContent = summary.totals.vcpu || "—";
  $("#t-ram").innerHTML = summary.totals.ramGB ? `${summary.totals.ramGB}<small> GB</small>` : "—";
  $("#t-disk").innerHTML = summary.totals.diskGB
    ? summary.totals.diskGB >= 1024
      ? `${(summary.totals.diskGB / 1024).toFixed(1)}<small> TB</small>`
      : `${summary.totals.diskGB}<small> GB</small>`
    : "—";
  const spend = Object.entries(summary.totals.monthly || {});
  $("#t-spend").innerHTML = spend.length ? spend.map(([c, v]) => `${money(v, c)}`).join(" <small>+</small> ") : "—";

  const d = summary.totals.nextRenewalDays;
  $("#t-renew").innerHTML = d == null ? "—" : `${d}<small> days</small>`;

  // the server already painted the theme into the shell; re-apply only if it
  // changed while this tab was open (settings save)
  const theme = summary.meta?.theme;
  if (theme && window.vpsfxTheme && window.vpsfxTheme.current() !== theme) {
    window.vpsfxTheme.apply(theme, summary.meta?.themeFx);
  }

  // only overwrite when there is something to show, so the line never blanks out
  const tag = summary.meta?.tagline?.trim();
  if (tag) $("#tagline").textContent = tag;
  renderGrid();

  // operator-only chrome: links, snapshot stamp, logged-in badge
  // public credit link (hub when configured, else the project page)
  const credit = $("#beszel-credit");
  if (credit && summary.beszel?.link) credit.href = summary.beszel.link;

  $("#whoami").hidden = !AUTHED;
  $("#foot").hidden = !AUTHED;

  if (AUTHED) {
    const a = $("#hub-link");
    if (summary.beszel?.hub) {
      a.href = summary.beszel.hub;
      a.style.display = "";
      a.innerHTML = `${ICON_CHEV} live metrics & charts`;
    } else {
      a.style.display = "none";
    }

    $("#stamp").textContent = `snapshot ${new Date(summary.beszel?.at || Date.now()).toLocaleString("en-IN", {
      hour12: false,
    })}${summary.beszel?.ok ? "" : " · beszel unreachable"}`;
  }
}


/* ------------------------------------------------------------------- yabs */
/** benchmark reports, fetched on demand and shown with one tab per run */
const YABS = { runs: [], open: false, active: 0 };

// fold/unfold the tab strip when the window changes width
let yfitTimer;
window.addEventListener("resize", () => {
  clearTimeout(yfitTimer);
  yfitTimer = setTimeout(() => {
    if (YABS.open && YABS.runs.length) renderYabsTabs(YABS.active || 0);
  }, 120);
});

const fmtDay = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

function yabsRunHtml(run) {
  // raw report, exactly as pasted — nobody needs it re-formatted
  return `<pre class="yabs-raw">${esc(run.raw || "")}</pre>`;
}

function renderYabsTabs(active = 0) {
  const strip = $("#yabs-tabs");
  if (!strip || !window.paintYtabs) return;
  paintYtabs({
    strip,
    wrap: $("#yabs").querySelector(".ytab-menuwrap"),
    runs: YABS.runs,
    active,
    fmt: fmtDay,
    onSelect: selectYabs,
  });
}

function selectYabs(i) {
  const run = YABS.runs[i];
  if (!run) return;
  YABS.active = i;
  $("#yabs-body").innerHTML = yabsRunHtml(run);
  renderYabsTabs(i);
}

async function openYabs(id, label) {
  const wrap = $("#yabs");
  $("#yabs-title").innerHTML = `<span class="dim">yabs</span> ${esc(label)}`;
  $("#yabs-tabs").innerHTML = `<span class="dim small">loading…</span>`;
  $("#yabs-body").innerHTML = "";
  wrap.hidden = false;
  YABS.open = true;
  requestAnimationFrame(() => wrap.classList.add("open"));
  document.body.style.overflow = "hidden";
  try {
    const res = await fetch(`/api/yabs/${encodeURIComponent(id)}`, { cache: "no-store" });
    if (!res.ok) throw new Error("no reports yet");
    const data = await res.json();
    YABS.runs = data.runs || [];
    renderYabsTabs(0);
    selectYabs(0);
  } catch (err) {
    $("#yabs-tabs").innerHTML = "";
    $("#yabs-body").innerHTML = `<p class="dim">could not load benchmarks — ${esc(err.message)}</p>`;
  }
}

function closeYabs() {
  const wrap = $("#yabs");
  YABS.open = false;
  wrap.classList.remove("open");
  setTimeout(() => (wrap.hidden = true), 160);
  document.body.style.overflow = "";
}

document.addEventListener("click", (e) => {
  const open = e.target.closest("[data-yabs-id]");
  if (open) return openYabs(open.dataset.yabsId, open.dataset.yabsLabel || "");
  if (e.target.closest('[data-yabs="close"]') || e.target.id === "yabs") return closeYabs();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && YABS.open) closeYabs();
});

async function load() {
  try {
    const res = await fetch("/api/summary", { cache: "no-store" });
    outlet(await res.json());
  } catch (err) {
    $("#grid").innerHTML = `<div class="loading">link down — ${esc(err.message)}</div>`;
  }
}

load();
setInterval(load, 60_000);

/** read-only handle on the last snapshot, handy from devtools (`vpsfx.last`) */
window.vpsfx = {
  get last() {
    return LAST;
  },
  render: renderGrid,
};
