/* one locale for the whole app — dates, times and money read the same everywhere */

export const LOCALE = "en-US";

const WHEN = { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false };
const DAY = { day: "2-digit", month: "short", year: "numeric" };
const TIME = { hour: "2-digit", minute: "2-digit", hour12: false };

/** Dec 03, 2026, 09:52 */
export const fmtWhen = (d) => new Date(d).toLocaleString(LOCALE, WHEN);

/** Dec 03, 2026 */
export const fmtDay = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString(LOCALE, DAY);
};

/** 09:52 */
export const fmtTime = (d) => new Date(d).toLocaleTimeString(LOCALE, TIME);

/** a compact age from an epoch-ms instant: 12m, 5h, 1d 6h, 8d.
 *  Hours are useful for the first week; after that only days matter. */
const AGE_HOUR_CUTOFF_DAYS = 7;
export const fmtAge = (since) => {
  const ms = Math.max(0, Date.now() - Number(since));
  if (!Number.isFinite(ms)) return "";
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m`;
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days >= AGE_HOUR_CUTOFF_DAYS) return `${days}d`;
  const rest = hours % 24;
  return rest ? `${days}d ${rest}h` : `${days}d`;
};

/** uptime is seconds since boot; format it like any other age */
export const fmtUptime = (secs) => (Number(secs) > 0 ? fmtAge(Date.now() - Number(secs) * 1000) : "");
