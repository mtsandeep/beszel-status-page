/* beszel-status-page — public page: ambient effects, boot line, fleet cards */

import { LOCALE, fmtWhen, fmtDay, fmtAge, fmtUptime } from "./locale.js";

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
  // exactly one loop: `raf` is the owned handle, `gen` invalidates callbacks
  // that were queued before a theme switch or a tab hide
  let raf = 0;
  let gen = 0;
  let lastT = 0;
  let rainAcc = 0;
  const RAIN_STEP = 0.07; // seconds per row
  const MAX_STEP = 0.05; // largest step after a tab resumes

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
    const f60 = dt * 60; // per-frame value at 60fps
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

  /** the only rAF callback: it owns the clock */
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
    // cancel first: a stale callback must not outlive its theme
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
  // a hidden tab stops animating and resumes on a fresh clock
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
/** CSS-driven meters: a segmented gradient fills the card width; `tip` anchors the tooltip to the bar.
 *  A null `k` leaves the label out — the table has a column header instead */
function meterRow(k, pct, off = false, tip = "", label = null) {
  const clamp = pct == null ? 0 : Math.max(0, Math.min(100, pct));
  const state = pct == null || off ? " off" : pct >= 90 ? " crit" : pct >= 75 ? " warn" : "";
  // data-tip is markup once the tooltip library reads it back, so the whole string is escaped into the attribute
  const attribute = tip ? ` data-tip="${esc(tip)}"` : "";
  return `<div class="meter${state}${tip ? " has-tip" : ""}"${attribute}>
    ${k == null ? "" : `<span class="meter-k">${k}</span>`}
    <span class="meter-track"><i style="width:${clamp.toFixed(1)}%"></i></span>
    <span class="meter-v">${label ?? (pct == null ? "—" : pct.toFixed(0) + "%")}</span>
  </div>`;
}

/* ---------------------------------------------------------------- tooltips */
/* `data-tip` holds markup (a few <div>s, <b>, <br>) that tippy writes into the page with
   allowHTML, as soon as the tooltips are built. Two rules keep that safe: every value is esc()'d
   when the tooltip is put together, and the finished string is esc()'d again on its way into the
   attribute. The attribute parser decodes that second pass — which is exactly what would undo the
   first one if it were skipped. Never put a value into data-tip by hand. */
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

/** Disk values arrive in GB: pick the unit that keeps the fraction ("0.4 GB", "19.49 GB"). */
const fmtGB = (gb) => {
  if (gb == null || !Number.isFinite(Number(gb))) return "—";
  const v = Number(gb);
  if (v <= 0) return "0 GB";
  if (v >= 100) return `${nf(Math.round(v))} GB`;
  if (v >= 1) return `${Number(v.toFixed(1))} GB`;
  if (v >= 0.001) return `${Number((v * 1024).toFixed(1))} MB`;
  return `${Math.round(v * 1024 * 1024)} KB`;
};

/** the number a spec line names: "2 vCPU / 2 thr" → 2, "512 MB" → 0.5, "1 TB" → 1024. The same
 *  reading the server takes for its totals (src/format.ts); null when there is no number */
function specNumber(spec) {
  const m = String(spec || "").match(/([\d.]+)\s*(tb|gb|mb)?/i);
  if (!m) return null;
  const v = Number(m[1]);
  const unit = (m[2] || "").toLowerCase();
  return unit === "tb" ? v * 1024 : unit === "mb" ? v / 1024 : v;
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
  // no glyph of its own: say the code — it is text from the inventory, so it is escaped like any other
  return !sym || sym === cur ? `${body} ${esc(cur)}` : sym + body;
};

const cycleLabel = (c) => ({ monthly: "/mo", quarterly: "/qtr", halfyearly: "/6mo", yearly: "/yr", biennial: "/2yr", triennial: "/3yr" }[c] || "");
/** months in a billing cycle: what a price is divided by to compare it with the others */
const CYCLE_MONTHS = { monthly: 1, quarterly: 3, halfyearly: 6, yearly: 12, biennial: 24, triennial: 36 };
const monthlyCost = (n) => (Number(n.price) || 0) / (CYCLE_MONTHS[n.cycle] || 1);

/* ----------------------------------------------------------------- render */
let AUTHED = false;
let LAST = null;
/** what the operator publishes; the server sends it with every summary */
let SHOW = { pricing: true, renewals: true, plans: true, benchmarks: true };
/** "single" shows one converted figure, "split" shows one per currency */
let CURRENCY = { mode: "split", base: "USD" };
/** the fleet's groups as the server sent them: the public ones for a visitor, all of them for the operator */
let GROUPS = [];
let SEARCH = "";
let VIEW = localStorage.getItem("bsp-view") === "list" ? "list" : "grid";
/** the problem kinds the fleet is narrowed down to; empty means the whole fleet */
const PROBLEM_FILTER = new Set();
/** the grouped layout — one labelled cluster per group. Remembered, like the view */
let GROUPED = localStorage.getItem("bsp-grouped") === "1";
/** the group last jumped to: a second click on its chip folds the layout again */
let FOCUS_GROUP = null;
/** the table's sort: `{ key, dir }`, or null for the server's own order. Remembered, like the view */
let SORT = readSort();
/** true until the fleet has been painted once, so only the first paint animates */
let FIRST_PAINT = true;

function readSort() {
  try {
    const s = JSON.parse(localStorage.getItem("bsp-sort") || "null");
    return s && typeof s.key === "string" && (s.dir === "asc" || s.dir === "desc") ? s : null;
  } catch {
    return null;
  }
}

/** the search box: name, provider, plan, location and groups — every word typed must appear in them */
const matchesSearch = (n, term) => {
  if (!term) return true;
  const hay =
    `${n.label} ${n.provider || ""} ${n.plan || ""} ${n.location || ""} ${(n.groups || []).map((g) => g.name).join(" ")}`.toLowerCase();
  return term.split(/\s+/).every((word) => hay.includes(word));
};
const matchesProblems = (n) => !PROBLEM_FILTER.size || PROBLEM_FILTER.has(n.status);

/** one shared bar-chart glyph for both views' beszel links */
const ICON_GAUGE = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M1.7 9.1a4.9 4.9 0 1 1 8.6 0" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><path d="M6 8.3 8.5 4.9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="6" cy="8.5" r="0.85"/></svg>`;
const ICON_CHEV = '<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M4.6 2.6 8 6l-3.4 3.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/** one glyph per spec kind: list view shows the glyph, not the word */
const SPEC_ICON = {
  cpu: '<rect x="3" y="3" width="6" height="6" rx="1"/><path d="M4.6 1v2M7.4 1v2M4.6 9v2M7.4 9v2M1 4.6h2M1 7.4h2M9 4.6h2M9 7.4h2"/>',
  ram: '<rect x="1" y="3.4" width="10" height="5.2" rx="1"/><path d="M3 8.6v1.6M5 8.6v1.6M7 8.6v1.6M9 8.6v1.6"/>',
  disk: '<ellipse cx="6" cy="3.3" rx="4.2" ry="1.7"/><path d="M1.8 3.3v5.4c0 .94 1.88 1.7 4.2 1.7s4.2-.76 4.2-1.7V3.3"/><path d="M1.8 6.1c0 .94 1.88 1.7 4.2 1.7s4.2-.76 4.2-1.7"/>',
  net: '<path d="M2.2 9.4 9.4 2.2"/><path d="M4.6 2.2h4.8v4.8"/>',
  // the glyph beszel itself uses, drawn from a 256 box
  os: '<path fill="currentColor" stroke="none" d="M231 217a12 12 0 0 1-16-2c-2-1-35-44-35-127a52 52 0 1 0-104 0c0 83-33 126-35 127a12 12 0 0 1-18-14c0-1 29-39 29-113a76 76 0 1 1 152 0c0 74 29 112 29 113a12 12 0 0 1-2 16m-127-97a16 16 0 1 0-16-16 16 16 0 0 0 16 16m64-16a16 16 0 1 0-16 16 16 16 0 0 0 16-16m-73 51 28 12a12 12 0 0 0 10 0l28-12a12 12 0 0 0-10-22l-23 10-23-10a12 12 0 0 0-10 22m33 29a57 57 0 0 0-39 15 12 12 0 0 0 17 18 33 33 0 0 1 44 0 12 12 0 1 0 17-18 57 57 0 0 0-39-15"/>',
};
/* OS family marks: the same 12-unit grid and stroke as the glyphs above, so every theme
   recolours them. The keys are what src/os.ts sends in `osFamily`. A Linux the table does not
   know gets the penguin; a system that is not Linux-like at all keeps beszel's own OS mark. */
const OS_GLYPH = {
  debian: `<path d="M10 4.4C9.2 2.7 7.3 1.7 5.4 2 2.9 2.4 1.2 4.7 1.6 7.1c.4 2.3 2.5 3.9 4.8 3.5 1.9-.3 3.2-2 2.9-3.9-.2-1.5-1.6-2.6-3.1-2.4-1.2.2-2 1.3-1.8 2.5.1 1 1 1.7 2 1.6"/>`,
  ubuntu: `<circle cx="6" cy="6" r="2.1"/><circle cx="6" cy="1.9" r=".9"/><circle cx="9.55" cy="8.05" r=".9"/><circle cx="2.45" cy="8.05" r=".9"/>`,
  mint: `<path d="M10 2C6.4 2.2 3.6 3.6 2.8 6.2c-.4 1.5.4 3.1 1.9 3.5 2.6.7 4.7-2.6 5.3-7.7Z"/><path d="M3.4 9.5C4.6 7.5 6.4 5.8 8.6 4.6"/>`,
  arch: `<path d="M6 1.6 10.6 10.5H7.7a1.7 1.7 0 0 0-3.4 0H1.4Z"/><circle cx="6" cy="7.2" r=".5" fill="currentColor" stroke="none"/>`,
  alpine: `<path d="M1.3 10.3 5 3.9l1.9 3.1 1.3-2.1 2.5 5.4Z"/><path d="M4.1 5.4l.9.8 1-.8"/>`,
  redhat: `<path d="M1.5 7.6c0-1.2 2-2.2 4.5-2.2s4.5 1 4.5 2.2-2 2.2-4.5 2.2-4.5-1-4.5-2.2Z"/><path d="M3.4 6.3c.4-2.4 1.4-3.8 2.6-3.8s2.2 1.4 2.6 3.8"/>`,
  nixos: `<path d="M6 1.5 10.3 3.9v4.2L6 10.5 1.7 8.1V3.9Z"/><path d="M4.3 8V4.5l3.4 3.6V4.5"/>`,
  void: `<circle cx="6" cy="6" r="3.7"/><circle cx="6" cy="6" r="1.4"/>`,
  suse: `<path d="M1.6 7.8c0-2.3 2-3.9 4.3-3.9 2.5 0 4.5 1.6 4.5 3.5 0 1.4-1.1 2.3-2.6 2.3H3.9C2.6 9.7 1.6 9 1.6 7.8Z"/><circle cx="7.9" cy="6.4" r=".55" fill="currentColor" stroke="none"/><path d="M2.6 5.8C1.7 5.4 1.4 4.2 2 3.2c.4.7 1.1 1.1 1.9 1.1"/>`,
  proxmox: `<path d="M6 1.5 10.4 4v4.6L6 11.1 1.6 8.6V4Z"/><path d="M1.6 4 6 6.5 10.4 4M6 6.5v4.6"/>`,
  freebsd: `<path d="M6 1.9v8.5"/><path d="M2.9 3.1v3a3.1 3.1 0 0 0 6.2 0v-3"/><path d="M4.3 7.3h3.4"/>`,
  windows: `<rect x="1.8" y="1.9" width="3.7" height="3.7" rx=".3"/><rect x="6.5" y="1.9" width="3.7" height="3.7" rx=".3"/><rect x="1.8" y="6.6" width="3.7" height="3.7" rx=".3"/><rect x="6.5" y="6.6" width="3.7" height="3.7" rx=".3"/>`,
  mac: `<path d="M9.6 6.6c0-1.5-1.1-2.6-2.4-2.6-.6 0-1 .3-1.4.3s-.8-.3-1.4-.3C3.1 4 2 5.1 2 6.6c0 2.1 1.5 4.5 2.8 4.5.5 0 .8-.3 1.3-.3s.8.3 1.3.3c1.3 0 2.2-2.4 2.2-4.5Z"/><path d="M5.9 3.9c0-1.2 1-2.2 2.2-2.3 0 1.2-1 2.2-2.2 2.3Z"/>`,
  linux: `<path d="M6 1.6c-1.2 0-2.1 1.2-2.1 2.7 0 1.2-.6 2-.6 3.2 0 1.7 1.2 2.8 2.7 2.8s2.7-1.1 2.7-2.8c0-1.2-.6-2-.6-3.2 0-1.5-.9-2.7-2.1-2.7Z"/><path d="M6 4.9c-.9 0-1.5.7-1.5 1.8S5.1 8.5 6 8.5s1.5-.7 1.5-1.8S6.9 4.9 6 4.9Z"/><path d="M3.9 10.4h1.4M6.7 10.4h1.4"/>`,
};
const osMark = (family) => {
  if (OS_GLYPH[family]) return { box: "0 0 12 12", art: OS_GLYPH[family] };
  // a system that is not Linux-like at all keeps beszel's own OS mark
  return family === "other" ? { box: "0 0 256 256", art: SPEC_ICON.os } : { box: "0 0 12 12", art: OS_GLYPH.linux };
};
// most glyphs are 12-unit line art; beszel's own mark arrives as a filled 256 path
const specIcon = (k, family = null) => {
  const mark = k === "os" ? osMark(family) : { box: "0 0 12 12", art: SPEC_ICON[k] || "" };
  return `<svg class="spec-ico" viewBox="${mark.box}" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">${mark.art}</svg>`;
};

const ICON_CHART = `<svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true" class="ico-chart"><rect x="0.5" y="5.5" width="2.2" height="4"/><rect x="3.9" y="2" width="2.2" height="7.5"/><rect x="7.3" y="4" width="2.2" height="5.5"/></svg>`;
const ICON_GROUP = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M1.4 3.3a.9.9 0 0 1 .9-.9h2.4l1.1 1.2h3.9a.9.9 0 0 1 .9.9v4.3a.9.9 0 0 1-.9.9H2.3a.9.9 0 0 1-.9-.9Z" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>`;
const ICON_LOCK = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><rect x="2.6" y="5.4" width="6.8" height="4.4" rx=".8" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M4.2 5.4V4a1.8 1.8 0 0 1 3.6 0v1.4" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>`;
const ICON_X = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M3.2 3.2 8.8 8.8M8.8 3.2 3.2 8.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;
const ICON_ARCHIVE = `<svg class="ico" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M1.6 2.2h8.8v2H1.6zM2.4 4.2v5.6h7.2V4.2M4.8 6.1h2.4" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/* An empty fleet, as this terminal would show one: a rack with nothing racked and its power light
   still waiting. Drawn with the page's own characters, so every theme recolours it. */
const EMPTY_RACK = `<pre class="empty-art" aria-hidden="true">.------------------.
| ░░░   ░░░   ░░░  |
| ░░░   ░░░   ░░░  |
| ░░░   ░░░   ░░░  |
|                  |
|        (<span class="empty-led">o</span>)       |
'------------------'</pre>`;
/* one wry line after the fact, by the day: it stays put while the page polls */
const EMPTY_QUIPS = [
  "it's quiet in here. too quiet.",
  "the rack is empty, but the plans are not.",
  "the servers are still in the mail.",
  "no uptime to report. also no downtime.",
  "the pager is off. enjoy it while it lasts.",
  "much empty. very fleet. wow.",
];

/** the rack, the fact, and what to do about it: a visitor gets a line to smile at, the operator the next step.
 *  Hidden nodes are off the page for the operator too, so empty can mean "not synced" or "all hidden". */
function emptyState() {
  const quip = EMPTY_QUIPS[Math.floor(Date.now() / 864e5) % EMPTY_QUIPS.length];
  const note = AUTHED
    ? `<a href="/admin">open the console</a> and untick “hide from public page” on the nodes to show — or hit “sync from beszel” if there are none yet.`
    : esc(quip);
  return `<div class="empty">
    ${EMPTY_RACK}
    <p class="empty-fact">0 nodes published.</p>
    <p class="empty-note">${note}</p>
  </div>`;
}

/* ------------------------------------------------------------- the fleet */
/** the statuses the alert bar lists first; any other one that is not "up" follows them */
const PROBLEM_FIRST = ["down", "error"];
const problemRank = (status) => {
  const at = PROBLEM_FIRST.indexOf(status);
  return at < 0 ? PROBLEM_FIRST.length : at;
};

/** the alert bar under the FLEET line: one chip per status that is not "up", each narrowing the
 *  fleet to its own nodes. Counted over the whole fleet, so a filter never hides what is wrong.
 *  A kind that has resolved since the last poll leaves the filter by itself. */
function renderAlerts(all) {
  const counts = new Map();
  for (const n of all) if (n.status !== "up" && n.status !== "archived") counts.set(n.status, (counts.get(n.status) || 0) + 1);
  for (const kind of [...PROBLEM_FILTER]) if (!counts.has(kind)) PROBLEM_FILTER.delete(kind);

  const bar = $("#alerts");
  const kinds = [...counts.keys()].sort((a, b) => problemRank(a) - problemRank(b) || a.localeCompare(b));
  if (!kinds.length) {
    bar.hidden = true;
    bar.innerHTML = "";
    return;
  }
  const chips = kinds.map((kind) => {
    const on = PROBLEM_FILTER.has(kind);
    return `<button type="button" class="alertchip${PROBLEM_FIRST.includes(kind) ? "" : " other"}" data-problem="${esc(
      kind,
    )}" aria-pressed="${on}" title="${on ? "stop showing only these" : "show only these"}"><span class="dot"></span>${counts.get(
      kind,
    )} ${esc(kind)}</button>`;
  });
  bar.innerHTML =
    chips.join("") +
    (PROBLEM_FILTER.size
      ? `<button type="button" class="alertclear" data-act="clear-problems">clear filter ${ICON_X}</button>`
      : `<span class="alertnote">click a status to filter</span>`);
  bar.hidden = false;
}

/** the clusters of the grouped layout, in the order the server sends the groups — the
 *  operator's order numbers, ties alphabetical. A node in several groups sits in each of
 *  them; whatever belongs to none closes the list */
function groupSections(shown) {
  const sections = GROUPS.map((group) => ({
    group,
    nodes: shown.filter((n) => (n.groups || []).some((g) => g.id === group.id)),
  })).filter((s) => s.nodes.length);
  const loose = shown.filter((n) => !(n.groups || []).length);
  if (loose.length) sections.push({ group: null, nodes: loose });
  return sections;
}

/** a cluster's heading: its name, whether it is private, and how many nodes sit in it */
function groupHead(s) {
  const g = s.group;
  const name = g
    ? `${ICON_GROUP}<span class="group-name">${esc(g.name)}</span>${
        g.visibility === "private" ? `<span class="group-priv">${ICON_LOCK}private</span>` : ""
      }`
    : `<span class="group-name dim">ungrouped</span>`;
  return `<div class="group-head">${name}<span class="group-count">${s.nodes.length} node${s.nodes.length === 1 ? "" : "s"}</span></div>`;
}

/** one chip per group a node sits in. A private one wears the lock, and only an operator ever sees it */
const groupChips = (n) =>
  (n.groups || [])
    .map((g) => {
      const priv = g.visibility === "private";
      return `<button type="button" class="group-chip${priv ? " private" : ""}" data-group="${esc(g.id)}" title="group: ${esc(
        g.name,
      )}${priv ? " (private)" : ""}" aria-label="cluster the fleet by ${priv ? "private group " : ""}${esc(g.name)}">${
        priv ? ICON_LOCK : ICON_GROUP
      }<span class="group-chip-name">${esc(g.name)}</span></button>`;
    })
    .join("");

/** renders the fleet from the last snapshot: the search box, the problem filter, the view mode,
 *  the grouped layout and the table's sort all narrow or order the same list */
function renderGrid() {
  if (!LAST) return;
  const grid = $("#grid");
  const all = LAST.nodes || [];
  renderAlerts(all);

  const shown = all.filter((n) => matchesSearch(n, SEARCH) && matchesProblems(n));
  const narrow = Boolean(SEARCH) || PROBLEM_FILTER.size > 0;
  // clustering needs something to cluster by: with no group in sight the page stays flat
  const sections = GROUPED && GROUPS.length ? groupSections(shown) : [];

  // the table is about to be rebuilt, and a rebuilt one opens at its left edge: remember how far
  // along it was, so a sort — or the refresh — does not pull it back from under the pointer
  const scrolled = grid.querySelector(".table-scroll")?.scrollLeft ?? 0;

  if (!shown.length) {
    const among = [...PROBLEM_FILTER].join(" / ");
    grid.innerHTML = SEARCH
      ? `<div class="loading">no node matches “${esc(SEARCH)}”${among ? ` among ${esc(among)} nodes` : ""}</div>`
      : among
        ? `<div class="loading">no ${esc(among)} node to show</div>`
        : emptyState();
  } else if (VIEW === "list") {
    grid.innerHTML = tableHtml(sections.length ? sections : null, shown);
  } else {
    // first paint only: a refresh replaces the markup, and re-animating makes rows jump
    const cls = FIRST_PAINT ? "grid" : "grid stable";
    FIRST_PAINT = false;
    grid.innerHTML = sections.length
      ? sections
          .map(
            (s) => `<section class="group-sec" data-group-section="${esc(s.group?.id ?? "")}">${groupHead(s)}
          <div class="${cls}">${s.nodes.map(card).join("")}</div></section>`,
          )
          .join("")
      : `<div class="${cls}">${shown.map(card).join("")}</div>`;
  }
  const box = grid.querySelector(".table-scroll");
  if (box && scrolled) box.scrollLeft = scrolled;

  let badge = "";
  if (LAST.mode === "mock") badge = ` <span class="mode-badge">mock data</span>`;
  if (LAST.mode === "degraded") badge = ` <span class="mode-badge err">beszel offline</span>`;
  const count = narrow ? `${shown.length}/${all.length}` : `${all.length}`;
  $("#fleet-count").innerHTML = `[${count} node${all.length === 1 ? "" : "s"}${sections.length ? " · grouped" : ""}]${badge}`;

  const groupBtn = $("#grouped-btn");
  groupBtn.hidden = !GROUPS.length;
  groupBtn.classList.toggle("active", GROUPED);
  groupBtn.setAttribute("aria-pressed", String(GROUPED));

  initTips();
}

$("#search")?.addEventListener("input", (e) => {
  SEARCH = e.target.value.trim().toLowerCase();
  renderGrid();
});

document.querySelectorAll(".viewtoggle .vt[data-view]").forEach((btn) => {
  btn.classList.toggle("active", btn.dataset.view === VIEW);
  btn.addEventListener("click", () => {
    VIEW = btn.dataset.view;
    localStorage.setItem("bsp-view", VIEW);
    document.querySelectorAll(".vt[data-view]").forEach((b) => b.classList.toggle("active", b === btn));
    renderGrid();
  });
});

$("#grouped-btn")?.addEventListener("click", () => {
  GROUPED = !GROUPED;
  FOCUS_GROUP = null;
  localStorage.setItem("bsp-grouped", GROUPED ? "1" : "0");
  renderGrid();
});

/** a group chip: cluster the page by group and jump to that group. The group already in focus
 *  folds the layout back, so a chip is a toggle for the group you are looking at */
function focusGroup(id) {
  const fold = GROUPED && FOCUS_GROUP === id && GROUPS.length > 0;
  GROUPED = !fold;
  FOCUS_GROUP = fold ? null : id;
  localStorage.setItem("bsp-grouped", GROUPED ? "1" : "0");
  renderGrid();
  if (fold) return;
  // looked up after the paint: the cluster was only just built
  const section = document.querySelector(`[data-group-section="${CSS.escape(id)}"]`);
  if (!section) return;
  // a glide, unless the visitor has asked for no motion
  section.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  const head = section.querySelector(".group-head");
  head.classList.add("picked");
  setTimeout(() => head.classList.remove("picked"), 1600);
}

/* the fleet's controls: alert chips, group chips, sort headers. Clicks are delegated, because
   every refresh rebuilds the markup they sit in */
document.addEventListener("click", (e) => {
  const chip = e.target.closest("[data-problem]");
  if (chip) {
    const kind = chip.dataset.problem;
    if (PROBLEM_FILTER.has(kind)) PROBLEM_FILTER.delete(kind);
    else PROBLEM_FILTER.add(kind);
    return renderGrid();
  }
  if (e.target.closest('[data-act="clear-problems"]')) {
    PROBLEM_FILTER.clear();
    return renderGrid();
  }
  const group = e.target.closest("[data-group]");
  if (group) return focusGroup(group.dataset.group);

  const th = e.target.closest("[data-sort]");
  if (th) {
    const key = th.dataset.sort;
    SORT = !SORT || SORT.key !== key ? { key, dir: "asc" } : SORT.dir === "asc" ? { key, dir: "desc" } : null;
    localStorage.setItem("bsp-sort", JSON.stringify(SORT));
    return renderGrid();
  }
});


/** everything a node's card or table row shows beyond its plain fields: the derived numbers and
 *  the tooltips that explain them. One function, so the two views cannot drift apart */
function nodeFacts(n) {
  const down = n.status === "down";
  const error = n.status === "error";
  const alive = n.status === "up";
  const archived = Boolean(n.archived) || n.status === "archived";
  // a frozen reading is drawn exactly like a live one; the pill is what says it is stale
  const frozen = Boolean(n.frozen);
  const shown = alive || frozen;

  // exact values ride on the bars, not on the spec rows
  const memTotal = n.memTotalBytes || n.ramBytes || 0;
  const memUsed = n.memUsedBytes || 0;
  const memTip = memTotal
    ? `${fmtSize(shown ? memUsed : null)} used<div class='tip-dim'>${fmtSize(memTotal)} total${
        shown && memTotal > memUsed ? ` · ~${fmtSize(memTotal - memUsed)} free` : ""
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
        "host reports no swap device"
      }</div>`;

  // same minute-resolution sample as the cpu bar
  const la = Array.isArray(n.load) ? n.load.map((x) => Number(x) || 0) : null;
  const thr = n.threads || 0;
  const loadPct = la && thr ? (la[0] / thr) * 100 : null;
  const loadTip = la
    ? `${la[0].toFixed(2)} load${thr ? ` · ${thr} threads` : ""}<div class='tip-dim'>1m ${la[0].toFixed(
        2,
      )} · 5m ${la[1].toFixed(2)} · 15m ${la[2].toFixed(2)}</div>`
    : `load not reported<div class='tip-dim'>agent did not send load average</div>`;

  // one tooltip section per volume, root first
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
  // the cpu spec row is worth hovering: it names the silicon
  const cpuTip = n.cpuModel
    ? `${esc(n.cpuModel)}${
        n.arch ? `<div class='tip-dim'>arch ${esc(n.arch)}</div>` : ""
      }`
    : "";

  // the countdown on its own, and how urgent it reads. The card spells the word out; the table has a header for it.
  // the archived chip replaces the countdown, shown regardless of the renewals toggle
  const archivedChip = archived
    ? `<span class="renew archived">archived${n.archivedOn ? ` ${esc(fmtDay(n.archivedOn))}` : ""}</span>`
    : "";
  const renewIn = n.daysToRenewal == null ? null : n.daysToRenewal <= 0 ? "due" : `T-${n.daysToRenewal}d`;
  const renewClass = n.daysToRenewal == null ? "" : n.daysToRenewal <= 7 ? "crit" : n.daysToRenewal <= 30 ? "warn" : "";
  const renewal = archived
    ? archivedChip
    : !SHOW.renewals
      ? ""
      : renewIn == null
        ? `<span class="renew">renewal --</span>`
        : `<span class="renew ${renewClass}">renew ${renewIn}</span>`;

  const price = n.price != null ? `<span class="price">${money(n.price, n.currency)}<span class="cyc">${cycleLabel(n.cycle)}</span></span>` : "";

  const up = fmtUptime(n.uptimeSecs);
  // a down node's age comes from its last status write; Beszel freezes that while down
  const downFor = down && n.downSince != null ? fmtAge(n.downSince) : null;

  // why there is no live reading, and when the one on show was taken
  const statusTip = archived
    ? `archived${n.archivedOn ? ` on ${esc(fmtDay(n.archivedOn))}` : ""}<div class='tip-dim'>record frozen — no live readings</div>`
    : error
      ? `${n.linked ? "no connected beszel system found" : "not connected to beszel"}${
          frozen ? `<div class='tip-dim'>frozen ${esc(fmtWhen(n.frozen))}</div>` : ""
        }`
      : "";

  return {
    down,
    error,
    alive,
    archived,
    frozen,
    shown,
    memTip,
    swapTotal,
    swapUsed,
    swapPct,
    hasSwap,
    swapTip,
    la,
    loadPct,
    loadTip,
    diskTip,
    cpuTip,
    renewal,
    renewIn,
    renewClass,
    price,
    up,
    downFor,
    statusTip,
  };
}

/** the status pill. An error explains itself on hover; with `uptime` set, so does a running node —
 *  for a table too narrow to keep its uptime column. An archived row draws the archive mark
 *  alone, no dot and no word. */
function statusPill(n, f, uptime = false) {
  if (f.archived) return `<span class="status archived has-tip" data-tip="${esc(f.statusTip)}">${ICON_ARCHIVE}</span>`;
  const cls = f.alive ? "up" : f.down ? "down" : f.error ? "error" : "unknown";
  const tip = f.statusTip || (uptime && f.alive && f.shown && f.up ? `up ${f.up}` : "");
  return `<span class="status ${cls}${tip ? " has-tip" : ""}"${tip ? ` data-tip="${esc(tip)}"` : ""}>
        <span class="dot"></span>${esc(n.status)}
      </span>`;
}

/** the benchmark button, for a node that has public runs */
const yabsButton = (n) =>
  n.yabsId
    ? `<button type="button" class="yabs-mini" data-yabs-id="${esc(n.yabsId)}" data-yabs-label="${esc(n.label)}"
                title="yabs benchmarks" aria-label="yabs benchmarks">${ICON_GAUGE}${
                  n.yabsCount > 1 ? `<span class="count">${n.yabsCount}</span>` : ""
                }</button>`
    : "";

function card(n, i) {
  const f = nodeFacts(n);
  const { down, alive, error, archived, shown, la, loadPct, loadTip, memTip, swapPct, hasSwap, swapTip, diskTip, cpuTip, renewal, price, up, downFor } = f;

  // grouped in a div so the glyph and its value stay together when the row wraps
  const spec = (k, label, val, tip = "", family = null) =>
    val
      ? `<div class="spec${tip ? " has-tip" : ""}" data-k="${k}">${specIcon(k, family)}<dt>${label}</dt><dd>${
          // grid view hides the glyph column, so the OS mark rides inside the value there instead
          k === "os" ? specIcon("os", family).replace('class="spec-ico"', 'class="spec-ico os-inline"') : ""
        }${
          tip ? `<span class="spec-tip" data-tip="${esc(tip)}">${esc(val)}</span>` : esc(val)
        }</dd></div>`
      : "";
  const specs = [
    spec("cpu", "cpu", n.cpu, cpuTip),
    spec("ram", "ram", n.ram),
    spec("disk", "disk", n.disk),
    spec("net", "net", n.bandwidth),
    spec("os", "os", n.os, "", n.osFamily),
  ].join("");

  return `<article class="card ${down ? "down" : ""}${archived ? " archived" : ""}" style="animation-delay:${i * 45}ms">
    <div class="card-top">
      <span class="card-name" title="${esc(n.label)}">${esc(n.label)}</span>
      ${yabsButton(n)}
      ${statusPill(n, f)}
    </div>
    ${n.groups?.length ? `<div class="card-groups">${groupChips(n)}</div>` : ""}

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
        ${meterRow("cpu", shown ? n.cpuPct : null, !shown)}
        ${meterRow(
          "load",
          shown ? loadPct : null,
          !shown || !la,
          loadTip,
          la && shown ? la[0].toFixed(2) : "n/a",
        )}
      </div>
      ${meterRow("mem", shown ? n.memPct : null, !shown, memTip)}
      ${meterRow("swap", swapPct, !hasSwap, swapTip, hasSwap ? null : "none")}
      ${meterRow("disk", n.diskPct, false, diskTip)}
    </div>

    ${n.purpose ? `<p class="purpose">// ${esc(n.purpose)}</p>` : ""}

    <div class="card-foot">
      <span>${[
        (alive || error) && shown && up ? `<span class="dim">up</span> ${up}` : "",
        down && downFor
          ? `<span><span class="dim">down</span> <span class="downval">${downFor}</span></span>`
          : "",
        n.owned ? `<span class="dim">owned</span> ${esc(n.owned)}` : "",
        renewal,
      ]
        .filter(Boolean)
        .join(" · ")}</span>
      <span>${price}</span>
    </div>

    ${
      AUTHED
        ? `<div class="card-foot" style="border:0;margin-top:9px;padding-top:0">
             ${
               n.beszelUrl
                 ? `<a class="jump" href="${esc(n.beszelUrl)}" target="_blank" rel="noopener">${ICON_CHART} charts on beszel</a>`
                 : `<span class="jump none" title="no beszel system linked">${ICON_CHART} no beszel system</span>`
             }
             ${shown ? `<span class="dim">${esc(n.location || "")}</span>` : ""}
           </div>`
        : ""
    }
  </article>`;
}

/* ------------------------------------------------------------- table view */
/** what a node is in the status column: the faults first, then whatever else is not "up",
 *  then "up", archived last */
const statusRank = (n) =>
  n.status === "down" ? 0 : n.status === "error" ? 1 : n.status === "up" ? 3 : n.status === "archived" ? 4 : 2;
const BLANK = `<span class="dim">—</span>`;
/** the muted second line of a tooltip */
const tipDim = (text) => `<div class='tip-dim'>${text}</div>`;
/** text that explains itself on hover */
const tipped = (text, tip) => (tip ? `<span class="spec-tip" data-tip="${esc(tip)}">${esc(text)}</span>` : esc(text));
/** text kept to one line. `more` is a tooltip's extra line; without one the full text is a plain title */
const clip = (text, more = "") =>
  more
    ? `<span class="cell-clip has-tip" data-tip="${esc(esc(text) + more)}">${esc(text)}</span>`
    : `<span class="cell-clip" title="${esc(text)}">${esc(text)}</span>`;

/** the table's columns, in order. `when` drops a column the operator has not published, or one
 *  with nothing to show; `sort` reads a node; `cell` paints the inside of the cell from the node
 *  and its facts. What the card gives a row of its own — load, swap, network, how long a box has
 *  been owned — rides in the tooltip of the column it belongs to, so no column is lost, only de-cluttered. */
const COLUMNS = [
  {
    key: "node",
    label: "node",
    sort: (n) => n.label.toLowerCase(),
    cell: (n) =>
      `<span class="card-name" title="${esc(n.label)}">${esc(n.label)}</span>${yabsButton(n)}${
        AUTHED && n.beszelUrl
          ? `<a class="hub-mini" href="${esc(n.beszelUrl)}" target="_blank" rel="noopener" title="charts on beszel" aria-label="charts on beszel">${ICON_CHART}</a>`
          : ""
      }`,
  },
  {
    key: "status",
    label: "status",
    sort: statusRank,
    cell: (n, f) => statusPill(n, f, true),
  },
  {
    key: "group",
    label: "group",
    when: () => GROUPS.length > 0,
    sort: (n) => n.groups?.[0]?.name.toLowerCase() ?? null,
    // a bounded row: chips wrap instead of forcing the column wide
    cell: (n) => (n.groups?.length ? `<span class="chip-row">${groupChips(n)}</span>` : BLANK),
  },
  {
    key: "provider",
    label: "provider",
    when: () => SHOW.plans,
    sort: (n) => [n.provider, n.plan, n.location].filter(Boolean).join(" ").toLowerCase() || null,
    cell: (n) => {
      const line = [n.provider, n.plan, n.location].filter(Boolean).join(" · ");
      if (!line) return `<span class="dim">unclassified</span>`;
      return clip(line, n.bandwidth ? tipDim(`network ${esc(n.bandwidth)}`) : "");
    },
  },
  {
    key: "vcpu",
    label: "vcpu",
    sort: (n) => specNumber(n.cpu),
    cell: (n, f) => {
      const load = f.la ? tipDim(`load ${f.la.map((x) => x.toFixed(2)).join(" · ")}`) : "";
      return n.cpu ? tipped(n.cpu, f.cpuTip + load) : BLANK;
    },
  },
  {
    key: "ram",
    label: "ram",
    sort: (n) => specNumber(n.ram),
    cell: (n, f) => (n.ram ? tipped(n.ram, ramTip(f)) : BLANK),
  },
  {
    key: "storage",
    label: "storage",
    sort: (n) => specNumber(n.disk),
    cell: (n, f) => (n.disk ? tipped(n.disk, f.diskTip) : BLANK),
  },
  {
    key: "os",
    label: "os",
    sort: (n) => n.osName?.toLowerCase() ?? null,
    cell: (n) => {
      if (!n.osFamily && !n.osName) return BLANK;
      // the version is the operator's: a visitor's family name is already all there is
      const tip = AUTHED && n.os && n.os !== n.osName ? `${esc(n.osName || "")}${tipDim(esc(n.os))}` : "";
      const body = `${specIcon("os", n.osFamily)}<span class="os-name">${esc(n.osName || "")}</span>`;
      return tip ? `<span class="spec-tip" data-tip="${esc(tip)}">${body}</span>` : body;
    },
  },
  {
    key: "cpu",
    label: "cpu",
    sort: (n) => n.cpuPct,
    cell: (n, f) => meterRow(null, f.shown ? n.cpuPct : null, !f.shown),
  },
  {
    key: "mem",
    label: "mem",
    sort: (n) => n.memPct,
    cell: (n, f) => meterRow(null, f.shown ? n.memPct : null, !f.shown, ramTip(f)),
  },
  {
    key: "disk",
    label: "disk",
    sort: (n) => n.diskPct,
    cell: (n, f) => meterRow(null, n.diskPct, false, f.diskTip),
  },
  {
    key: "up",
    label: "up / down",
    sort: (n) => n.uptimeSecs ?? n.uptimeDays,
    cell: (n, f) =>
      f.down && f.downFor
        ? `<span class="downval">${esc(f.downFor)}</span>`
        : (f.alive || f.error) && f.shown && f.up
          ? tipped(f.up, n.owned ? `owned ${esc(n.owned)}` : "")
          : BLANK,
  },
  {
    key: "price",
    label: "price",
    when: () => SHOW.pricing,
    sort: monthlyCost,
    cell: (n) => {
      if (n.price == null) return BLANK;
      const body = `${money(n.price, n.currency)}<span class="cyc">${cycleLabel(n.cycle)}</span>`;
      // a yearly price beside a monthly one: the monthly equivalent is what makes them comparable
      const perMonth = CYCLE_MONTHS[n.cycle] > 1 ? tipDim(`≈ ${money(monthlyCost(n), n.currency)} /mo`) : "";
      return perMonth ? `<span class="price has-tip" data-tip="${esc(perMonth)}">${body}</span>` : `<span class="price">${body}</span>`;
    },
  },
  {
    key: "renew",
    label: "renew",
    when: () => SHOW.renewals,
    sort: (n) => n.daysToRenewal,
    cell: (n, f) =>
      f.archived
        ? n.archivedOn
          ? `<span class="renew archived">${esc(fmtDay(n.archivedOn))}</span>`
          : BLANK
        : f.renewIn == null
          ? BLANK
          : `<span class="renew ${f.renewClass}">${f.renewIn}</span>`,
  },
  {
    key: "purpose",
    label: "purpose",
    cell: (n) => (n.purpose ? clip(`// ${n.purpose}`) : ""),
  },
];

/** memory as the table explains it: what the card's mem tooltip says, then the swap the card gives a bar */
function ramTip(f) {
  const swap = tipDim(f.hasSwap ? `swap ${fmtSize(f.swapUsed)} / ${fmtSize(f.swapTotal)} used` : "no swap reported");
  return f.memTip + swap;
}

/** the nodes in the chosen column's order. With nothing chosen, the server's own order stands */
function sortNodes(nodes) {
  const col = SORT && COLUMNS.find((c) => c.key === SORT.key);
  if (!col?.sort) return nodes;
  const none = (v) => v == null || v === "";
  return [...nodes].sort((a, b) => {
    // archived rows sink to the end whatever the column runs; among themselves
    // they keep the column's order like everyone else
    const arch = Number(Boolean(a.archived)) - Number(Boolean(b.archived));
    if (arch) return arch;
    const x = col.sort(a);
    const y = col.sort(b);
    // a blank is never "small": it goes last whichever way the column runs
    if (none(x) || none(y)) return none(x) && none(y) ? 0 : none(x) ? 1 : -1;
    const r =
      typeof x === "number" ? x - y : String(x).localeCompare(String(y), undefined, { sensitivity: "base", numeric: true });
    return (SORT.dir === "desc" ? -r : r) || a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
  });
}

const sortArrow = (dir) =>
  `<svg class="ico sort-ico${dir === "desc" ? " desc" : ""}" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M6 2.6 9.2 7.4H2.8Z"/></svg>`;

/** the list view: a real table, one row per node. With `sections` (the grouped layout) every
 *  cluster gets a heading row of its own ahead of its members */
function tableHtml(sections, shown) {
  const cols = COLUMNS.filter((c) => !c.when || c.when());
  const head = cols
    .map((c) => {
      const on = SORT?.key === c.key;
      const state = c.sort ? ` aria-sort="${on ? (SORT.dir === "asc" ? "ascending" : "descending") : "none"}"` : "";
      // data-col lets a narrow screen drop a whole column, header and cells together
      const label = c.sort
        ? `<button type="button" class="th-btn" data-sort="${c.key}">${c.label}${on ? sortArrow(SORT.dir) : ""}</button>`
        : `<span class="th-label">${c.label}</span>`;
      return `<th scope="col" data-col="${c.key}"${state}>${label}</th>`;
    })
    .join("");
  const row = (n) => {
    const f = nodeFacts(n);
    return `<tr class="${f.down ? "down" : ""}">${cols.map((c) => `<td class="c-${c.key}" data-col="${c.key}">${c.cell(n, f)}</td>`).join("")}</tr>`;
  };
  const rows = (nodes) => sortNodes(nodes).map(row).join("");
  const body = sections
    ? sections
        .map(
          (s) =>
            `<tr class="grp-row" data-group-section="${esc(s.group?.id ?? "")}"><td colspan="${cols.length}">${groupHead(s)}</td></tr>${rows(
              s.nodes,
            )}`,
        )
        .join("")
    : rows(shown);
  return `<div class="table-scroll"><table class="fleet-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

/** rebuilt every refresh; `data-count` divides the row evenly */
function renderReadout(t) {
  const spend = Object.entries(t.monthly || {});
  // one converted figure on top, the currencies that made it in the tooltip
  const conv = t.converted;
  const single = CURRENCY.mode === "single" && conv && spend.length > 1;
  // one line per currency, in full. money() already names a currency that has no glyph of its own
  const line = ([c, v]) => {
    const sym = symbolOf(c);
    return `<b>${money(v, c)}</b>${sym && sym !== c ? ` ${esc(c)}` : ""}`;
  };
  // the converted total's tooltip lists the currencies that made it; listed side by side, every figure
  // the tile shows — a narrow tile cuts them short, the tooltip never does
  const spendTip = single
    ? spend
        .filter(([, v]) => v > 0)
        .map(line)
        .join("<br>")
    : spend.map(line).join("<br>");
  const due = t.nextRenewal;
  const dueTip = due
    ? `${esc(due.label)}${due.price != null ? ` · ${money(due.price, due.currency)}${cycleLabel(due.cycle)}` : ""}`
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
        `<div class="ro" data-k="${x.k}"${x.tip ? ` data-tip="${esc(x.tip)}"` : ""}><span class="ro-k">${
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
  GROUPS = Array.isArray(summary.groups) ? summary.groups : [];

  renderReadout(summary.totals || {});

  // re-apply only if the theme changed while this tab was open (settings save)
  const theme = summary.meta?.theme;
  if (theme && window.bspTheme && window.bspTheme.current() !== theme) {
    window.bspTheme.apply(theme, summary.meta?.themeFx);
  }

  // already in the HTML from the server; this only keeps it current if it was changed in another tab
  $("#tagline").textContent = (summary.meta?.tagline || "").trim();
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
  // raw report, exactly as pasted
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
