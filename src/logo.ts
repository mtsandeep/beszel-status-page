/**
 * The hero art above the prompt.
 *  - `auto`   — the title drawn by `banner()` (src/ascii.ts)
 *  - `custom` — a pasted block of text, kept as typed (capped: a 2000-line
 *               paste would break the layout, and escaping happens at the edge)
 */
import { banner } from "./ascii.ts";
import type { Meta } from "./store.ts";

export const MAX_CUSTOM_CHARS = 4000;
/** the hero banner wraps at 96 columns, so a wordmark longer than this is a wall */
export const MAX_WORDMARK_CHARS = 24;
export const MAX_CUSTOM_LINES = 24;
export const MAX_CUSTOM_COLS = 200;

/** right-trim each line and drop blank ones at both ends — pasted art arrives
 *  with padding from whatever it was copied out of */
const trimArt = (lines: string[]) => {
  const out = lines.map((l) => l.replace(/\s+$/, ""));
  while (out.length && !out[0].trim()) out.shift();
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out;
};

export function art(meta: Pick<Meta, "title" | "logo">): string[] {
  const custom = meta.logo?.custom ?? "";
  if (meta.logo?.mode === "custom" && custom.trim()) {
    return trimArt(
      custom
        .replace(/\r\n?/g, "\n")
        .split("\n")
        .slice(0, MAX_CUSTOM_LINES)
        .map((l) => l.slice(0, MAX_CUSTOM_COLS)),
    );
  }
  // the banner carries the short form; the page title can stay descriptive
  return banner((meta.logo?.wordmark || "").trim() || meta.title || "");
}
