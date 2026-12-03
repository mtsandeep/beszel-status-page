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
