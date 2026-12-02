/**
 * Deployment configuration, read from the environment once at startup.
 *
 * Anything that changes between installs lives here so the routes stay free of
 * magic values. Empty BESZEL_URL means mock mode; see src/beszel.ts.
 */
import { join } from "node:path";

const env = (key: string, fallback = "") => (process.env[key] ?? fallback).trim();

export const PORT = Number(env("PORT", "4317"));

export const ROOT_DIR = join(import.meta.dir, "..");
export const PUBLIC_DIR = join(ROOT_DIR, "public");
export const DATA_DIR = join(ROOT_DIR, "data");

/** password for /admin — `changeme` is a placeholder, never a real default */
export const ADMIN_PASSWORD = env("ADMIN_PASSWORD", "changeme");
/** signs the session cookie; rotating it logs every operator out */
export const SESSION_SECRET = env("SESSION_SECRET", "dev-secret-change-me");
export const SESSION_COOKIE = "vpsfx_session";
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

/** brute-force guard on /api/login */
export const LOGIN_MAX_ATTEMPTS = 8;
export const LOGIN_WINDOW_MS = 5 * 60 * 1000;

/** the public footer credits the project, never the operator's own hub */
export const BESZEL_PROJECT_URL = "https://beszel.dev";
export const DEFAULT_CURRENCY = "INR";

/** Site settings vocabulary. The palette lives in public/themes.css; the id and
 *  its ambient effect have to be known server-side so settings can validate and
 *  the HTML shell can be painted with the right theme before first paint. */
export type ThemeId = "matrix" | "amber" | "ice" | "paper" | "christmas";
export const THEME_FX: Record<ThemeId, "rain" | "snow" | "none"> = {
  matrix: "rain",
  amber: "rain",
  ice: "none",
  paper: "none",
  christmas: "snow",
};
export const THEMES = Object.keys(THEME_FX) as ThemeId[];
/** how the hero art is produced: drawn from the title, or whatever was pasted */
export type LogoMode = "auto" | "custom";
export const LOGO_MODES: LogoMode[] = ["auto", "custom"];
export const DEFAULT_LOGO_MODE: LogoMode = "auto";
export const isLogoMode = (v: unknown): v is LogoMode => LOGO_MODES.includes(v as LogoMode);

export const DEFAULT_THEME: ThemeId = "matrix";
export const isTheme = (v: unknown): v is ThemeId => THEMES.includes(v as ThemeId);

const DEFAULTS = new Set(["changeme", "dev-secret-change-me"]);

/** Loud one-time warning when the app is running on placeholder secrets. */
export function warnAboutInsecureDefaults() {
  const warnings: string[] = [];
  if (DEFAULTS.has(ADMIN_PASSWORD)) warnings.push("ADMIN_PASSWORD is still the placeholder — set it in .env");
  if (DEFAULTS.has(SESSION_SECRET)) warnings.push("SESSION_SECRET is still the placeholder — set it in .env");
  for (const w of warnings) console.warn(`! ${w}`);
}
