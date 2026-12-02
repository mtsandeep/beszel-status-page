
import { banner } from "../src/ascii.ts";
const cases = ["vpsfx", "VPSFX", "my homelab fleet", "averyverylongtitlewithnospaces", "héllo — wörld!", ""];
for (const c of cases) {
  const art = banner(c);
  console.log(`--- ${JSON.stringify(c)} → ${art.length} rows, width ${Math.max(0, ...art.map((r) => r.length))}`);
  if (c === "vpsfx" || c === "my homelab fleet") console.log(art.join("\n"));
}
const original = ` ██╗   ██╗██████╗ ███████╗███████╗██╗  ██╗
 ██║   ██║██╔══██╗██╔════╝██╔════╝╚██╗██╔╝
 ██║   ██║██████╔╝███████╗█████╗   ╚███╔╝
 ╚██╗ ██╔╝██╔═══╝ ╚════██║██╔══╝   ██╔██╗
  ╚████╔╝ ██║     ███████║██║     ██╔╝ ██╗
   ╚═══╝  ╚═╝     ╚══════╝╚═╝     ╚═╝  ╚═╝`;
const mine = banner("vpsfx").join("\n");
console.log("\nexact match with the old hard-coded art:", mine.trim() === original.trim());
if (mine.trim() !== original.trim()) { console.log("OLD:\n" + original + "\nNEW:\n" + mine); }
