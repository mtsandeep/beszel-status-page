/**
 * Mock mode: a synthetic fleet so the UI can be worked on without a hub.
 * Used when BESZEL_URL is empty (or MOCK=1) AND the inventory is empty.
 * Nothing here is persisted.
 */
import * as beszel from "./beszel.ts";
import * as store from "./store.ts";
import { DEFAULT_CURRENCY } from "./config.ts";
import { fmtMem } from "./format.ts";
import type { Node } from "./store.ts";

type Fixture = { provider: string; plan: string; price: number; cycle: Node["cycle"]; location: string };

const FIXTURES: Record<string, Fixture> = {
  "mock-01": { provider: "OVH", plan: "VPS-2 2026", price: 600, cycle: "monthly", location: "Singapore" },
  "mock-02": { provider: "Netcup", plan: "RS 8000", price: 8000, cycle: "yearly", location: "Nuremberg" },
  "mock-03": { provider: "Servarica", plan: "Shared 8", price: 4000, cycle: "yearly", location: "Toronto" },
  "mock-04": { provider: "Vultr", plan: "Cloud 512", price: 300, cycle: "monthly", location: "Mumbai" },
  "mock-05": { provider: "Hetzner", plan: "CX22", price: 450, cycle: "monthly", location: "Falkenstein" },
  "mock-06": { provider: "OVH", plan: "VPS-4", price: 1200, cycle: "monthly", location: "Gravelines" },
  "mock-07": { provider: "self-hosted", plan: "Pi 5 8GB", price: 0, cycle: "yearly", location: "Home" },
  "mock-08": { provider: "Contabo", plan: "VPS L", price: 1100, cycle: "monthly", location: "Düsseldorf" },
  "mock-09": { provider: "Oracle", plan: "A1 free tier", price: 0, cycle: "monthly", location: "Mumbai" },
  "mock-10": { provider: "Servarica", plan: "Pegasus 1TB", price: 4200, cycle: "yearly", location: "Toronto" },
};

const DISKS = ["40 GB NVMe", "80 GB NVMe", "160 GB SSD", "256 GB NVMe", "400 GB HDD", "1 TB HDD"];
const PURPOSES = ["app + CI runner", "primary box", "build fleet", "demo box", "", "", "home lab", "", "", "backups"];

export function mockInventory(systems: beszel.LiveSystem[]): Node[] {
  return systems.map((s, i) => {
    const m = FIXTURES[s.name] || { provider: "unknown", plan: "—", price: 0, cycle: "monthly" as const, location: "—" };
    const renewsOn = new Date(Date.now() + (4 + i * 17) * 86_400_000).toISOString().slice(0, 10);
    return store.normalize({
      id: s.id,
      label: s.name,
      slug: store.slugify(s.name),
      provider: m.provider,
      plan: m.plan,
      location: m.location,
      cpu: `${s.details?.cores ?? 1} vCPU / ${s.details?.threads ?? 1} thr`,
      ram: s.details?.memoryBytes ? fmtMem(s.details.memoryBytes) : undefined,
      disk: DISKS[i % DISKS.length],
      bandwidth: i % 3 === 0 ? "1 Gbit unmetered" : "32 TB @ 1 Gbit",
      price: m.price,
      currency: DEFAULT_CURRENCY,
      cycle: m.cycle,
      renewsOn,
      purpose: PURPOSES[i] || undefined,
      notes: [{ id: "fixture", text: "fixture row — mock mode", at: "2026-01-01" }],
      // one fixture is private so the hidden-from-public icon is visible in the console
      hidden: i === 2,
    });
  });
}
