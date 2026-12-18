/**
 * Refresh what we already track. A scheduled or manual pass updates the cached
 * specs and last-good reading of linked nodes; it never adds, renames or removes
 * inventory rows. Full discovery stays an explicit console action.
 */
import * as beszel from "./beszel.ts";
import * as store from "./store.ts";
import { specsFrom } from "./format.ts";
import { diskSpec, frozenReading, liveMetrics } from "./view.ts";

export type SyncResult = {
  /** linked rows whose specs or last-good reading changed */
  updated: number;
};

export function syncExisting(inv: store.Inventory, snap: beszel.Snapshot): SyncResult {
  const byId = new Map(snap.systems.map((s) => [s.id, s]));
  let updated = 0;

  for (const node of inv.nodes) {
    // an archived row is frozen: never updated, even while its system is still on the hub
    if (node.archived) continue;
    const sys = node.id ? byId.get(node.id) : null;
    if (!sys) continue; // a system that left the hub keeps its last known specs
    let touched = false;

    if (sys.details) {
      const specs = specsFrom(sys.details);
      node.cpu = specs.cpu || node.cpu;
      node.ram = specs.ram || node.ram;
      node.os = specs.os || node.os;
      node.cores = specs.cores || node.cores;
      node.threads = specs.threads || node.threads;
      node.cpuModel = specs.cpuModel || node.cpuModel;
      node.arch = specs.arch || node.arch;
      touched = true;
    }

    // the disk size is only in system_stats, and only while the agent is up
    const reading = frozenReading(sys);
    if (reading) {
      node.lastLive = { at: snap.at, ...reading };
      const disk = diskSpec(reading.disks);
      if (disk) node.disk = disk;
      touched = true;
    }

    if (touched) {
      node.syncedAt = snap.at;
      updated++;
    }
  }

  return { updated };
}

/** the disk spec for a system about to be imported; null when no stats row exists */
export function diskSpecOf(sys: beszel.LiveSystem): string | null {
  return diskSpec(liveMetrics(sys).disks);
}
