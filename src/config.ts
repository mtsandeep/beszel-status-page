/**
 * Deployment configuration, read from the environment once at startup.
 * Empty BESZEL_URL means mock mode; see src/beszel.ts.
 */
import { randomBytes } from "node:crypto";
import { join } from "node:path";

const env = (key: string, fallback = "") => (process.env[key] ?? fallback).trim();

export const PORT = Number(env("PORT", "4317"));

export const ROOT_DIR = join(import.meta.dir, "..");
export const PUBLIC_DIR = join(ROOT_DIR, "public");
/** runtime state; override with DATA_DIR to point a container at a volume */
export const DATA_DIR = env("DATA_DIR") || join(ROOT_DIR, "data");
/** the shipped sample, kept beside the code: a fresh volume is seeded from it */
export const EXAMPLE_FILE = join(ROOT_DIR, "data", "inventory.example.json");

/* ------------------------------------------------------------- credentials */

/** Placeholders that older versions of the docs shipped. They still count as not set, so a value
 *  copied from an old README is never mistaken for a real secret. */
const LEGACY_PLACEHOLDERS = new Set([
  "changeme",
  "dev-secret-change-me",
  "long-random-string",
  "any-long-random-string",
  "the-password-you-want",
  "the-readonly-password",
  "your-beszel-readonly-password",
]);

/** true for an empty value or a placeholder: something the operator still has to replace.
 *  Example secrets are written `change-me-<what>`, so that prefix is the test. */
export function isPlaceholder(value: unknown) {
  const v = String(value ?? "").trim().toLowerCase();
  return !v || /^change[-_ ]?me/.test(v) || LEGACY_PLACEHOLDERS.has(v);
}

// no 0, O, l or I: what gets read back off a screen or a log stays unambiguous
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

/** unbiased: a byte past the last whole multiple of the alphabet's length is dropped, not wrapped */
function randomChars(length: number) {
  const limit = 256 - (256 % ALPHABET.length);
  let out = "";
  while (out.length < length) {
    for (const byte of randomBytes(length * 2)) {
      if (out.length < length && byte < limit) out += ALPHABET[byte % ALPHABET.length];
    }
  }
  return out;
}

/** password for /admin — required; startupProblem() stops the boot on a missing or placeholder value */
export const ADMIN_PASSWORD = env("ADMIN_PASSWORD");
/** a ready-to-paste console password, for the startup message */
export const suggestPassword = () => randomChars(20);

const sessionSecret = env("SESSION_SECRET");
/** signs the session cookie; rotating it logs every operator out. A missing or placeholder
 *  value gets a random secret for this run: nothing publicly known is ever the default. */
export const SESSION_SECRET = isPlaceholder(sessionSecret) ? randomBytes(32).toString("hex") : sessionSecret;
/** true when the secret was made for this run, i.e. a restart logs the operator out */
export const SESSION_SECRET_GENERATED = isPlaceholder(sessionSecret);

export const SESSION_COOKIE = "bsp_session";
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

/** Why the app cannot start, or null. The one hard requirement is a real console password:
 *  nothing listens until it is set, so there is no default password to try. */
export function startupProblem(): string | null {
  if (!isPlaceholder(ADMIN_PASSWORD)) return null;
  return [
    `! ADMIN_PASSWORD ${ADMIN_PASSWORD ? "is still a placeholder" : "is not set"} — it protects the console, so the app will not start without a real one.`,
    "  pick a password and put it in .env (or pass it with -e), for example:",
    `    ADMIN_PASSWORD='${suggestPassword()}'`,
  ].join("\n");
}

/** printed at startup about this run's secrets; never the values themselves */
export function logSecretNotes() {
  if (SESSION_SECRET_GENERATED)
    console.warn("! SESSION_SECRET is not set — generated for this run only, so a restart logs the operator out. Set it in .env to keep sessions.");
}

/** brute-force guard on /api/login */
export const LOGIN_MAX_ATTEMPTS = 8;
export const LOGIN_WINDOW_MS = 5 * 60 * 1000;

/* ----------------------------------------------------------- reverse proxy */

/** `auto`: forwarding headers are read only when the request came from a private or loopback
 *  address — a proxy on the same host or in the same docker network. `always` / `never` override. */
export const TRUST_PROXY = env("TRUST_PROXY", "auto").toLowerCase();
/** a header your proxy fills with the visitor's address, when it is not X-Forwarded-For (e.g. cf-connecting-ip) */
export const CLIENT_IP_HEADER = env("CLIENT_IP_HEADER").toLowerCase();
/** when the session cookie is marked Secure: `auto` (whenever the request came over https), `always` or `never` */
export const COOKIE_SECURE = env("COOKIE_SECURE", "auto").toLowerCase();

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
/** what the shipped example (and so a fresh clone) starts with; a file that does not say counts as off */
export const PUBLIC_SAFE: PublicMap = { pricing: false, renewals: false, plans: true, benchmarks: true };
export const isPublicField = (v: unknown): v is PublicField => PUBLIC_IDS.includes(v as PublicField);

export const DEFAULT_THEME: ThemeId = "plain-dark";
export const isTheme = (v: unknown): v is ThemeId => THEMES.includes(v as ThemeId);
