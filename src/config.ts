/**
 * Deployment configuration, read from the environment once at startup.
 * Empty BESZEL_URL means mock mode; see src/beszel.ts.
 */
import { join } from "node:path";

const env = (key: string, fallback = "") => (process.env[key] ?? fallback).trim();

export const PORT = Number(env("PORT", "4317"));

export const ROOT_DIR = join(import.meta.dir, "..");
export const PUBLIC_DIR = join(ROOT_DIR, "public");
/** runtime state; override with DATA_DIR to point a container at a volume */
export const DATA_DIR = env("DATA_DIR") || join(ROOT_DIR, "data");
/** the shipped sample, kept beside the code: a fresh volume is seeded from it */
export const EXAMPLE_FILE = join(ROOT_DIR, "data", "inventory.example.json");

/** password for /admin — `changeme` is a placeholder, never a real default */
export const ADMIN_PASSWORD = env("ADMIN_PASSWORD", "changeme");
/** signs the session cookie; rotating it logs every operator out */
export const SESSION_SECRET = env("SESSION_SECRET", "dev-secret-change-me");
export const SESSION_COOKIE = "bsp_session";
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

/** brute-force guard on /api/login */
export const LOGIN_MAX_ATTEMPTS = 8;
export const LOGIN_WINDOW_MS = 5 * 60 * 1000;

/** the public footer credits the project, never the operator's own hub */
export const BESZEL_PROJECT_URL = "https://beszel.dev";
/** fallback for a node that has no currency of its own, and the default base */
export const DEFAULT_CURRENCY = "USD";

/** Fallback rates per 1 USD, used until a fetch succeeds. */
export const FX_URL = env("FX_URL", "https://api.frankfurter.dev/v1/latest?from=USD");
export const FX_TTL_MS = Number(env("FX_TTL_HOURS", "24")) * 60 * 60 * 1000;
export const FX_TIMEOUT_MS = 5000;
export const FX_OFF = env("FX", "").toLowerCase() === "off";
/** ISO 4217 codes, as known by the runtime. */
export const CURRENCY_CODES: ReadonlySet<string> = new Set(
  (Intl as any).supportedValuesOf?.("currency") ?? [],
);

export const FX_FALLBACK: Record<string, number> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.77,
  INR: 93,
  AUD: 1.51,
  CAD: 1.43,
  JPY: 161,
  SGD: 1.33,
  CHF: 0.85,
  AED: 3.67,
};

/** Palette lives in public/themes.css; the id and its effect are needed
 *  server-side to validate settings and paint the shell before first paint. */
export type ThemeId = "matrix" | "amber" | "ice" | "paper" | "christmas" | "plain-dark" | "plain-light";
export const THEME_FX: Record<ThemeId, "rain" | "snow" | "none"> = {
  matrix: "rain",
  amber: "rain",
  ice: "none",
  paper: "none",
  christmas: "snow",
  // the two plain palettes: nothing ambient, for people who just want a dashboard
  "plain-dark": "none",
  "plain-light": "none",
};
export const THEMES = Object.keys(THEME_FX) as ThemeId[];
/** how the hero art is produced: drawn from the title, or whatever was pasted */
export type LogoMode = "auto" | "custom";
export const LOGO_MODES: LogoMode[] = ["auto", "custom"];
export const DEFAULT_LOGO_MODE: LogoMode = "auto";
export const isLogoMode = (v: unknown): v is LogoMode => LOGO_MODES.includes(v as LogoMode);

/** What the public page may show; money and dates are opt-in. */
export type PublicField = "pricing" | "renewals" | "plans" | "benchmarks";
export const PUBLIC_FIELDS: { id: PublicField; label: string; hint: string }[] = [
  {
    id: "pricing",
    label: "prices & spend",
    hint: "unit price, currency, billing cycle and the spend tile",
  },
  {
    id: "renewals",
    label: "renewal dates",
    hint: "days until each node renews and the next-renewal tile",
  },
  {
    id: "plans",
    label: "provider, plan & location",
    hint: "the vendor line under each node name",
  },
  {
    id: "benchmarks",
    label: "benchmark reports",
    hint: "public YABS reports, addressed by hash",
  },
];
export type PublicMap = Record<PublicField, boolean>;
export const PUBLIC_IDS = PUBLIC_FIELDS.map((f) => f.id);
/** an inventory written before this setting existed publishes everything */
export const PUBLIC_ALL: PublicMap = { pricing: true, renewals: true, plans: true, benchmarks: true };
/** what the shipped example (and so a fresh clone) starts with */
export const PUBLIC_SAFE: PublicMap = { pricing: false, renewals: false, plans: true, benchmarks: true };
export const isPublicField = (v: unknown): v is PublicField => PUBLIC_IDS.includes(v as PublicField);

export const DEFAULT_THEME: ThemeId = "plain-dark";
export const isTheme = (v: unknown): v is ThemeId => THEMES.includes(v as ThemeId);

const DEFAULTS = new Set(["changeme", "dev-secret-change-me"]);

/** Loud one-time warning when the app is running on placeholder secrets. */
export function warnAboutInsecureDefaults() {
  const warnings: string[] = [];
  if (DEFAULTS.has(ADMIN_PASSWORD)) warnings.push("ADMIN_PASSWORD is still the placeholder — set it in .env");
  if (DEFAULTS.has(SESSION_SECRET)) warnings.push("SESSION_SECRET is still the placeholder — set it in .env");
  for (const w of warnings) console.warn(`! ${w}`);
}
