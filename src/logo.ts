/**
 * The hero art above the prompt.
 *
 * Two sources, one output:
 *  - `auto`   — the title drawn as block letters by `banner()` (figlet ANSI
 *               Shadow, baked into src/ascii.ts);
 *  - `custom` — a pasted block of text, kept exactly as typed.
 *
 * Custom art is untrusted enough to be capped: a paste of 2000 lines would
 * either break the layout or ship a megabyte per request, and neither is worth
 * the freedom. Both paths return plain strings — escaping happens at the edge.
 */
import { banner } from "./ascii.ts";
import type { Meta } from "./store.ts";

export const MAX_CUSTOM_CHARS = 4000;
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
  return banner(meta.title || "");
}
