/* beszel-status-page — public page: ambient effects, boot line, fleet cards */

import { LOCALE, fmtWhen, fmtDay } from "./locale.js";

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
  // exactly one loop: `raf` is the handle we own, `gen` invalidates callbacks
  // that were queued before a theme switch or a tab hide
  let raf = 0;
  let gen = 0;
  let lastT = 0;
  let rainAcc = 0;
  const RAIN_STEP = 0.07;  // seconds per row — the original fixed cadence
  const MAX_STEP = 0.05;   // a frozen tab resumes with a 50ms step, not a 20-minute jump

  function drawRain(rows) {
    ctx.fillStyle = PALETTE.fade;
    ctx.fillRect(0, 0, innerWidth, innerHeight);
    for (let i = 0; i < cols; i++) {
      const y = drops[i] * size;
      if (y > -size && y < innerHeight) {
        const glyph = glyphs[(Math.random() * glyphs.length) | 0];
        ctx.fillStyle = Math.random() > 0.965 ? PALETTE.spark : PALETTE.accent;
        ctx.fillText(glyph, i * size, y);
      }
      drops[i] += rows;
      if (drops[i] * size > innerHeight && Math.random() > 0.985) drops[i] = 0;
    }
  }

  function drawSnow(dt) {
    const f60 = dt * 60; // the seeds were tuned as per-frame values at 60fps
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.fillStyle = PALETTE.snow;
    ctx.globalAlpha = 0.9;
    for (const f of flakes) {
      f.y += f.vy * f60;
      f.x += Math.sin(performance.now() / 1400 + f.phase) * f.sway * 0.4 * f60;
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
  }

  /** the only rAF callback: it owns the clock, so no two loops can ever run */
  function frame(t) {
    if (!running) return;
    const mine = gen;
    const dt = lastT ? Math.min((t - lastT) / 1000, MAX_STEP) : 0;
    lastT = t;
    if (mode === "snow") drawSnow(dt);
    else if (dt > 0) {
      rainAcc += dt;
      if (rainAcc >= RAIN_STEP) {
        drawRain(rainAcc / RAIN_STEP);
        rainAcc = 0;
      }
    }
    if (gen !== mine || !running) return; // a switch happened mid-draw
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    gen++;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    mode = "";
    lastT = 0;
    rainAcc = 0;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
  }

  function start() {
    // cancel first, then decide: a stale callback must never outlive its theme
    const wasSnow = mode === "snow";
    stop();
    readPalette();
    const want = fx();
    if (want !== "rain" && want !== "snow") return;
    if (want === "snow" && (!wasSnow || !flakes.length)) seedSnow();
    running = true;
    mode = want;
    gen++;
    raf = requestAnimationFrame(frame);
  }

  resize();
  addEventListener("resize", resize, { passive: true });
  document.addEventListener("bsp:theme", start);
  // a hidden tab stops animating (and stops burning battery); coming back
  // restarts on a fresh clock instead of catching up in one giant step
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else start();
  });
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
/** CSS-driven meters: a segmented gradient fills the card width. `tip` anchors
 *  a tooltip to the bar rather than the spec row. */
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
    theme: "bsp",
    placement: "top",
    maxWidth: 360,
    duration: 130,
    delay: [110, 0],
    interactive: false,
    appendTo: () => document.body,
    content: (el) => el.getAttribute("data-tip") || "",
  });
}

/** attribute-safe for our own tooltip markup: keep <b>/<br>, never a raw quote */
const tipAttr = (s) => String(s).replace(/"/g, "&quot;");

const nf = (n) => Number(n).toLocaleString(LOCALE);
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

/** Disk values arrive in GB; whole-GB rounding threw detail away ("0.4 GB" →
 *  "0 GB", 19.49 → "19" while df said 20). Pick the unit that stays honest. */
const fmtGB = (gb) => {
  if (gb == null || !Number.isFinite(Number(gb))) return "—";
  const v = Number(gb);
  if (v <= 0) return "0 GB";
  if (v >= 100) return `${nf(Math.round(v))} GB`;
  if (v >= 1) return `${Number(v.toFixed(1))} GB`;
  if (v >= 0.001) return `${Number((v * 1024).toFixed(1))} MB`;
  return `${Math.round(v * 1024 * 1024)} KB`;
};

/** "160 GB NVMe" -> 160 (as GB); returns null when unparseable */
function declaredGB(s) {
  const m = String(s || "").match(/([\d.]+)\s*(tb|gb|mb)/i);
  if (!m) return null;
  const v = Number(m[1]);
  const u = m[2].toLowerCase();
  return u === "tb" ? v * 1024 : u === "mb" ? v / 1024 : v;
}

/** the glyph for a currency code, or null. */
function glyph(code, display) {
  try {
    const parts = new Intl.NumberFormat(LOCALE, { style: "currency", currency: code, currencyDisplay: display }).formatToParts(0);
    return parts.find((p) => p.type === "currency")?.value || null;
  } catch {
    return null;
  }
}

/** resolved once per code */
const SYMBOLS = new Map();
function symbolOf(code) {
  if (!code) return null;
  if (SYMBOLS.has(code)) return SYMBOLS.get(code);
  const narrow = glyph(code, "narrowSymbol");
  // "$" alone is ambiguous (USD/CAD/NZD/MXN); the wide form names it
  const sym = narrow === "$" && code !== "USD" ? glyph(code, "symbol") || narrow : narrow;
  SYMBOLS.set(code, sym);
  return sym;
}

/** cents on a card, whole numbers in the fleet total */
const money = (v, cur, { round = false } = {}) => {
  if (v == null) return null;
  const n = round ? Math.round(v) : Math.round(v * 100) / 100;
  const body =
    round || Number.isInteger(n)
      ? n.toLocaleString(LOCALE)
      : n.toLocaleString(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (!cur) return body;
  const sym = symbolOf(cur);
  // no glyph of its own: say the code
  return !sym || sym === cur ? `${body} ${cur}` : sym + body;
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
/** what the operator publishes; the server sends it with every summary */
let SHOW = { pricing: true, renewals: true, plans: true, benchmarks: true };
/** "single" shows one converted figure, "split" shows one per currency */
let CURRENCY = { mode: "split", base: "USD" };
let SEARCH = "";
let VIEW = localStorage.getItem("bsp-view") === "list" ? "list" : "grid";
/** true until the fleet has been painted once, so only the first paint animates */
let FIRST_PAINT = true;

const matchesSearch = (n, term) =>
  !term || `${n.label} ${n.provider || ""} ${n.plan || ""}`.toLowerCase().includes(term);

/** one shared bar-chart glyph for both views' beszel links */
const ICON_GAUGE = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M1.7 9.1a4.9 4.9 0 1 1 8.6 0" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M6 8.3 8.5 4.9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="6" cy="8.5" r="0.85"/></svg>`;
const ICON_CHEV = '<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M4.6 2.6 8 6l-3.4 3.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/** one glyph per spec kind: list view shows this instead of the word */
const SPEC_ICON = {
  cpu: '<rect x="3" y="3" width="6" height="6" rx="1"/><path d="M4.6 1v2M7.4 1v2M4.6 9v2M7.4 9v2M1 4.6h2M1 7.4h2M9 4.6h2M9 7.4h2"/>',
  ram: '<rect x="1" y="3.4" width="10" height="5.2" rx="1"/><path d="M3 8.6v1.6M5 8.6v1.6M7 8.6v1.6M9 8.6v1.6"/>',
  disk: '<ellipse cx="6" cy="3.3" rx="4.2" ry="1.7"/><path d="M1.8 3.3v5.4c0 .94 1.88 1.7 4.2 1.7s4.2-.76 4.2-1.7V3.3"/><path d="M1.8 6.1c0 .94 1.88 1.7 4.2 1.7s4.2-.76 4.2-1.7"/>',
  net: '<path d="M2.2 9.4 9.4 2.2"/><path d="M4.6 2.2h4.8v4.8"/>',
  // the glyph beszel itself uses, drawn from a 256 box
  os: '<path fill="currentColor" stroke="none" d="M231 217a12 12 0 0 1-16-2c-2-1-35-44-35-127a52 52 0 1 0-104 0c0 83-33 126-35 127a12 12 0 0 1-18-14c0-1 29-39 29-113a76 76 0 1 1 152 0c0 74 29 112 29 113a12 12 0 0 1-2 16m-127-97a16 16 0 1 0-16-16 16 16 0 0 0 16 16m64-16a16 16 0 1 0-16 16 16 16 0 0 0 16-16m-73 51 28 12a12 12 0 0 0 10 0l28-12a12 12 0 0 0-10-22l-23 10-23-10a12 12 0 0 0-10 22m33 29a57 57 0 0 0-39 15 12 12 0 0 0 17 18 33 33 0 0 1 44 0 12 12 0 1 0 17-18 57 57 0 0 0-39-15"/>',
};
// most glyphs are 12-unit line art; beszel's own mark arrives as a filled 256 path
const SPEC_VIEWBOX = { os: "0 0 256 256" };
const specIcon = (k) =>
  `<svg class="spec-ico" viewBox="${SPEC_VIEWBOX[k] || "0 0 12 12"}" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">${
    SPEC_ICON[k] || ""
  }</svg>`;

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
    // first paint only: a 60s refresh replaces the markup, and re-animating
    // the rows makes them look like they jump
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
    localStorage.setItem("bsp-view", VIEW);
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

  // same minute-resolution sample, so the 1-min cpu bar and 1-min load
  // describe the same window
  const la = Array.isArray(n.load) ? n.load.map((x) => Number(x) || 0) : null;
  const thr = n.threads || 0;
  const loadPct = la && thr ? (la[0] / thr) * 100 : null;
  const loadTip = la
    ? `${la[0].toFixed(2)} load<div class='tip-dim'>1m ${la[0].toFixed(2)} · 5m ${la[1].toFixed(
        2,
      )} · 15m ${la[2].toFixed(2)}${thr ? ` · ${thr} threads` : ""}</div>`
    : `load not reported<div class='tip-dim'>agent did not send load average</div>`;

  // one tooltip section per volume, root first, so a three-disk box stays
  // readable
  const vol =
    Array.isArray(n.disks) && n.disks.length
      ? n.disks
      : n.diskTotalGB
        ? [{ name: "root", totalGB: n.diskTotalGB, usedGB: n.diskUsedGB, pct: n.diskPct }]
        : [];
  const gb = fmtGB;
  const diskTip = vol.length
    ? vol
        .map((f) => {
          const total = Number(f.totalGB) || 0;
          const used = Number(f.usedGB) || 0;
          const head =
            total > 0
              ? `${gb(used)} used<div class='tip-dim'>${gb(total)} total${
                  total > used ? ` · ~${gb(total - used)} free` : ""
                }</div>`
              : `${f.pct != null ? `${Number(f.pct).toFixed(1)}% used` : "—"}<div class='tip-dim'>capacity not reported</div>`;
          return `<div class='tip-sec'><span class='tip-name'>${esc(f.name)}</span>${head}</div>`;
        })
        .join("")
    : n.diskPct != null
      ? `${Number(n.diskPct).toFixed(1)}% used<div class='tip-dim'>capacity not reported</div>`
      : "";
  // the cpu spec is the one row worth hovering: "1 vCPU / 1 thr" says nothing
  // about the silicon behind it
  const cpuTip = n.cpuModel
    ? `${esc(n.cpuModel)}${
        n.arch ? `<div class='tip-dim'>arch ${esc(n.arch)}</div>` : ""
      }`
    : "";

  // grouped in a div so the glyph and its value stay together when the row wraps
  const spec = (k, label, val, tip = "") =>
    val
      ? `<div class="spec${tip ? " has-tip" : ""}" data-k="${k}">${specIcon(k)}<dt>${label}</dt><dd>${
          tip ? `<span class="spec-tip" data-tip="${tip}">${esc(val)}</span>` : esc(val)
        }</dd></div>`
      : "";
  const specs = [
    spec("cpu", "cpu", n.cpu, cpuTip),
    spec("ram", "ram", n.ram),
    spec("disk", "disk", n.disk),
    spec("net", "net", n.bandwidth),
    spec("os", "os", n.os),
  ].join("");

  const renewal = !SHOW.renewals
    ? ""
    : n.daysToRenewal == null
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

    ${
      SHOW.plans
        ? `<div class="card-sub">
      ${n.provider ? `<span>${esc(n.provider)}</span>` : ""}
      ${n.plan ? `<span class="sep">·</span><span>${esc(n.plan)}</span>` : ""}
      ${n.location ? `<span class="sep">·</span><span>${esc(n.location)}</span>` : ""}
      ${!n.provider && !n.location ? `<span class="dim">unclassified</span>` : ""}
    </div>`
        : ""
    }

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
    </div>

    ${n.purpose ? `<p class="purpose">// ${esc(n.purpose)}</p>` : ""}

    <div class="card-foot">
      <span>${[
        alive && up ? `<span class="dim">up</span> ${up}` : "",
        n.owned ? `<span class="dim">owned</span> ${esc(n.owned)}` : "",
        renewal,
      ]
        .filter(Boolean)
        .join(" · ")}</span>
      <span>${price}</span>
      ${
        // the foot row is only a row in list view; the purpose follows the
        // footer there instead of sitting above the specs
        n.purpose ? `<span class="purpose-inline">// ${esc(n.purpose)}</span>` : ""
      }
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

/** rebuilt every refresh; `data-count` divides the row evenly */
function renderReadout(t) {
  const spend = Object.entries(t.monthly || {});
  // one converted figure on top, the currencies that made it in the tooltip
  const conv = t.converted;
  const single = CURRENCY.mode === "single" && conv && spend.length > 1;
  // one line per contributing currency; zero rows are noise, the base is the tile
  const spendTip = single
    ? spend
        .filter(([, v]) => v > 0)
        .map(([c, v]) => `<b>${money(v, c)}</b> ${esc(c)}`)
        .join("<br>")
    : "";
  const due = t.nextRenewal;
  const dueTip = due
    ? `${due.label}${due.price != null ? ` · ${money(due.price, due.currency)}${cycleLabel(due.cycle)}` : ""}`
    : "";
  const tiles = [
    { k: "nodes", label: "nodes", v: `${t.online}/${t.nodes}` },
    { k: "vcpu", label: "vcpu", v: t.vcpu || "—" },
    { k: "ram", label: "ram", v: t.ramGB ? `${t.ramGB}<small> GB</small>` : "—" },
    {
      k: "disk",
      label: "disk",
      v: t.diskGB ? (t.diskGB >= 1024 ? `${(t.diskGB / 1024).toFixed(1)}<small> TB</small>` : `${t.diskGB}<small> GB</small>`) : "—",
    },
    SHOW.pricing
      ? {
          k: "spend",
          label: "spend / mo",
          v: !spend.length
            ? "—"
            : single
              ? money(conv.amount, conv.currency, { round: true })
              : spend.map(([c, v]) => money(v, c, { round: true })).join(" <small>+</small> "),
          tip: spendTip,
        }
      : null,
    SHOW.renewals
      ? {
          k: "renew",
          label: "next renewal",
          v: t.nextRenewalDays == null ? "—" : `${t.nextRenewalDays}<small> days</small>`,
          tip: dueTip,
        }
      : null,
  ].filter(Boolean);

  const box = $("#readout");
  if (!box) return;
  box.dataset.count = String(tiles.length);
  box.innerHTML = tiles
    .map(
      (x) =>
        `<div class="ro" data-k="${x.k}"${x.tip ? ` data-tip="${tipAttr(x.tip)}"` : ""}><span class="ro-k">${
          x.label
        }</span><span class="ro-v">${x.v}</span></div>`,
    )
    .join("");
}

function outlet(summary) {
  AUTHED = Boolean(summary.authed);
  LAST = summary;
  SHOW = { ...SHOW, ...(summary.meta?.show || {}) };
  CURRENCY = { ...CURRENCY, ...(summary.meta?.currency || {}) };

  renderReadout(summary.totals || {});

  // re-apply only if the theme changed while this tab was open (settings save)
  const theme = summary.meta?.theme;
  if (theme && window.bspTheme && window.bspTheme.current() !== theme) {
    window.bspTheme.apply(theme, summary.meta?.themeFx);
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

    $("#stamp").textContent = `snapshot ${fmtWhen(summary.beszel?.at || Date.now())}${
      summary.beszel?.ok ? "" : " · beszel unreachable"
    }`;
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

/** read-only handle on the last snapshot, handy from devtools (`bsp.last`) */
window.bsp = {
  get last() {
    return LAST;
  },
  render: renderGrid,
};
