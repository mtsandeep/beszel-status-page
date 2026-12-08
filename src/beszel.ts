/** Beszel client — PocketBase REST, server-side only; the browser sees no token. */

export type LiveDetails = {
  hostname: string;
  kernel: string;
  cores: number;
  threads: number;
  sockets: number;
  cpuModel: string;
  osName: string;
  arch: string;
  memoryBytes: number;
};

export type ExtraFs = {
  /** device/partition name as Beszel reports it, e.g. "sdb1" or "sdc1__Media" */
  name: string;
  totalGB: number;
  usedGB: number;
  pct: number | null;
};

export type LiveSystem = {
  id: string;
  name: string;
  status: "up" | "down" | "paused" | "pending" | string;
  cpu: number;
  mem: number;
  disk: number;
  uptime: number;
  /** `systems.updated`, epoch ms. Frozen at the down transition while a system is
   *  down, so it doubles as "down since" — but any edit to the system record
   *  rewrites it. See the down-time note in ARCHITECTURE.md. */
  updated: number;
  load: number[] | null;
  temp: number | null;
  details: LiveDetails | null;
  /** from the latest system_stats record — bytes for mem/swap, GB for disk */
  memTotalBytes: number;
  memUsedBytes: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
  diskTotalGB: number;
  diskUsedGB: number;
  /** additional disks/partitions (EXTRA_FILESYSTEMS / extra-filesystems mount) */
  extraFs: ExtraFs[];
};

export type Snapshot = {
  ok: boolean;
  mock: boolean;
  at: string;
  error?: string;
  hint?: string;
  systems: LiveSystem[];
};

const BASE = (process.env.BESZEL_URL || "").replace(/\/+$/, "");
const IDENTITY = process.env.BESZEL_IDENTITY || "";
const PASSWORD = process.env.BESZEL_PASSWORD || "";
const TTL_MS = 45_000;
/** a hub that stops answering must not hold every request on it */
const HUB_TIMEOUT_MS = 10_000;

export const isConfigured = () => process.env.MOCK !== "1" && Boolean(BASE && IDENTITY && PASSWORD);
export const hubUrl = () => BASE;

let token = "";
let tokenAt = 0;
let cache: { at: number; snap: Snapshot } | null = null;

async function login(): Promise<string> {
  const res = await fetch(`${BASE}/api/collections/users/auth-with-password`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identity: IDENTITY, password: PASSWORD }),
    signal: AbortSignal.timeout(HUB_TIMEOUT_MS),
  });
  const body: any = await res.json().catch(() => ({}));

  if (res.status === 403) {
    // PocketBase authRule on Beszel's users collection is `verified = true`.
    throw new BeszelError(
      "Beszel rejected the login: account exists and the password is correct, but the user record is not marked verified.",
      "Fix: open the PocketBase panel at /_/ (create access with `docker exec <hub> /beszel superuser upsert you@example.com <pw>`), then in the `users` collection set `verified = true` for this account.",
    );
  }
  if (!res.ok) {
    throw new BeszelError(
      `Beszel login failed (HTTP ${res.status}): ${body?.message || "unknown error"}`,
      "Check BESZEL_IDENTITY / BESZEL_PASSWORD in .env — the identity is the account email.",
    );
  }
  tokenAt = Date.now();
  return body.token as string;
}

export class BeszelError extends Error {
  hint?: string;
  /** the hub's HTTP status, when it answered at all */
  status?: number;
  /** nothing answered: wrong address, hub down, or no network */
  unreachable?: boolean;
  constructor(message: string, hint?: string, extra: { status?: number; unreachable?: boolean } = {}) {
    super(message);
    this.hint = hint;
    this.status = extra.status;
    this.unreachable = extra.unreachable;
  }
}

async function api(path: string): Promise<any> {
  if (!token || Date.now() - tokenAt > 20 * 60_000) token = await login();

  let res = await fetch(`${BASE}${path}`, { headers: { authorization: token }, signal: AbortSignal.timeout(HUB_TIMEOUT_MS) });
  if (res.status === 401) {
    token = await login();
    res = await fetch(`${BASE}${path}`, { headers: { authorization: token }, signal: AbortSignal.timeout(HUB_TIMEOUT_MS) });
  }
  if (!res.ok) {
    const body: any = await res.json().catch(() => ({}));
    throw new BeszelError(`Beszel API ${path} failed (HTTP ${res.status}): ${body?.message || "unknown"}`);
  }
  return res.json();
}

function num(v: any, fallback = 0): number {
  const n = typeof v === "number" ? v : parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
}

/** PocketBase dates are "YYYY-MM-DD HH:MM:SS.sssZ"; keep the epoch close to hand. */
function epoch(v: any): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v !== "string" || !v) return 0;
  const ms = Date.parse(v.replace(" ", "T"));
  return Number.isFinite(ms) ? ms : 0;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function mapSystem(rec: any, detail: any | null, stat: any | null): LiveSystem {
  const info = rec.info || {};
  const st = stat?.stats || {};
  const memArr: number[] = Array.isArray(st.mem) ? st.mem : [];
  const swapArr: number[] = Array.isArray(st.swap) ? st.swap : [];
  // extra disks: stats.efs = { device: { d: totalGB, du: usedGB } }, info.efs = { device: pct }
  const efsRaw = st.efs && typeof st.efs === "object" ? st.efs : {};
  const efsPct = info.efs && typeof info.efs === "object" ? info.efs : {};
  const extraFs: ExtraFs[] = Object.entries(efsRaw).map(([name, v]: [string, any]) => {
    const total = num(v?.d);
    const used = num(v?.du);
    return {
      name,
      totalGB: total,
      usedGB: used,
      pct: total > 0 ? r1((used / total) * 100) : r1(num(efsPct[name])),
    };
  });
  return {
    id: rec.id,
    name: rec.name || detail?.hostname || rec.id,
    status: rec.status || "pending",
    cpu: num(info.cpu),
    mem: num(info.mp),
    disk: num(info.dp),
    uptime: num(info.u),
    updated: epoch(rec.updated),
    load: Array.isArray(info.la) ? info.la.map((x: any) => num(x)) : null,
    temp: Number.isFinite(info.dt) ? num(info.dt) : null,
    // stats carries the absolute numbers; info only carries percentages
    memTotalBytes: num(memArr[0]) || num(detail?.memory),
    memUsedBytes: num(memArr[1]),
    swapTotalBytes: num(swapArr[0]),
    swapUsedBytes: num(swapArr[1]),
    diskTotalGB: num(st.d),
    diskUsedGB: num(st.du),
    extraFs,
    details: detail
      ? {
          hostname: detail.hostname || "",
          kernel: detail.kernel || "",
          cores: num(detail.cores),
          threads: num(detail.threads),
          sockets: num(detail.sockets),
          cpuModel: detail.cpu || "",
          osName: detail.os_name || "",
          arch: detail.arch || "",
          memoryBytes: num(detail.memory),
        }
      : null,
  };
}

/** read the hub and replace the cache */
async function refresh(): Promise<Snapshot> {
  if (!isConfigured()) {
    const snap: Snapshot = { ok: true, mock: true, at: new Date().toISOString(), systems: mockSystems() };
    cache = { at: Date.now(), snap };
    return snap;
  }

  try {
    const [systems, details] = await Promise.all([
      api("/api/collections/systems/records?perPage=200&skipTotal=1"),
      api("/api/collections/system_details/records?perPage=200&skipTotal=1"),
    ]);
    const bySystem = new Map<string, any>();
    for (const d of details?.items || []) bySystem.set(d.system || d.id, d);

    // one request per system: the newest 1-minute stats row is where disk totals
    // and swap live — systems.info carries only percentages
    const rows = systems?.items || [];
    const latest = await Promise.all(
      rows.map((s: any) =>
        api(
          `/api/collections/system_stats/records?perPage=1&skipTotal=1&sort=-created&filter=${encodeURIComponent(
            `system='${s.id}' && type='1m'`,
          )}`,
        ).catch(() => null),
      ),
    );

    const snap: Snapshot = {
      ok: true,
      mock: false,
      at: new Date().toISOString(),
      systems: rows.map((s: any, i: number) => mapSystem(s, bySystem.get(s.id) || null, latest[i]?.items?.[0] || null)),
    };
    cache = { at: Date.now(), snap };
    return snap;
  } catch (err: any) {
    const snap: Snapshot = {
      ok: false,
      mock: false,
      at: new Date().toISOString(),
      error: err?.name === "TimeoutError" ? `Beszel did not answer within ${HUB_TIMEOUT_MS / 1000}s` : err?.message || "Beszel unreachable",
      hint: err?.hint,
      systems: [],
    };
    cache = { at: Date.now() - TTL_MS + 15_000, snap }; // retry sooner than a good snapshot
    return snap;
  }
}

/** one refresh at a time: every caller that finds the cache stale waits on the same promise,
 *  so a burst of requests costs one round of hub calls instead of one each */
let inflight: Promise<Snapshot> | null = null;

export async function snapshot(force = false): Promise<Snapshot> {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return cache.snap;
  if (!force && inflight) return inflight;
  const run = refresh().finally(() => {
    if (inflight === run) inflight = null;
  });
  inflight = run;
  return run;
}

/** Probe used by the admin "test connection" button. */
export async function probe() {
  if (!isConfigured()) return { configured: false, mock: true };
  try {
    token = await login();
    const s = await api("/api/collections/systems/records?perPage=500&skipTotal=1");
    return { configured: true, authenticated: true, systems: s?.items?.length ?? 0 };
  } catch (err: any) {
    return { configured: true, authenticated: false, error: err?.message, hint: err?.hint };
  }
}

/* ------------------------------------------------------------------ mock */
function mockSystems(): LiveSystem[] {
  const rows: Array<[string, number, number, number, string, string, number]> = [
    ["mock-01", 2, 4096, 80, "Singapore", "amd", 1],
    ["mock-02", 4, 8192, 256, "Nuremberg", "amd", 1],
    ["mock-03", 4, 8192, 200, "Toronto", "intel", 1],
    ["mock-04", 1, 512, 10, "Mumbai", "amd", 1],
    ["mock-05", 2, 4096, 40, "Falkenstein", "amd", 1],
    ["mock-06", 4, 8192, 160, "Gravelines", "amd", 0],
    ["mock-07", 4, 4096, 64, "Home", "arm", 1],
    ["mock-08", 8, 16384, 400, "Düsseldorf", "amd", 1],
    ["mock-09", 4, 24576, 200, "Mumbai", "arm", 1],
    ["mock-10", 1, 1024, 1024, "Toronto", "intel", 1],
  ];
  return rows.map(([name, cores, mem, disk, loc, arch, up], i) => {
    const rnd = (seed: number) => Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1;
    const alive = up === 1;
    return {
      id: `mock${i}`,
      name,
      status: alive ? "up" : "down",
      // a down system keeps the last values its agent reported in systems.info
      cpu: +(8 + rnd(i + 1) * 62).toFixed(1),
      mem: +(22 + rnd(i + 2) * 58).toFixed(1),
      disk: +(11 + rnd(i + 3) * 71).toFixed(1),
      uptime: alive ? Math.round(3600 * (24 * (i + 3) + rnd(i) * 20)) : 0,
      // the one mock down node has been down 30h, so both the hours and days forms show up
      updated: Date.now() - (alive ? 0 : 30 * 3600 * 1000),
      load: [0.12 + rnd(i) * 0.7, 0.2 + rnd(i) * 0.6, 0.3 + rnd(i) * 0.5],
      temp: alive ? Math.round(35 + rnd(i + 5) * 22) : null,
      memTotalBytes: mem * 1024 * 1024,
      memUsedBytes: Math.round(mem * 1024 * 1024 * (0.22 + rnd(i + 2) * 0.58)),
      swapTotalBytes: mem > 1024 ? 2 * 1024 ** 3 : 512 * 1024 ** 2,
      swapUsedBytes: Math.round((mem > 1024 ? 2 * 1024 ** 3 : 512 * 1024 ** 2) * rnd(i + 7) * 0.3),
      diskTotalGB: disk,
      diskUsedGB: Math.round(disk * (11 + rnd(i + 3) * 0.71) * 10) / 1000,
      // a couple of mock nodes carry an extra disk, so that row can be seen
      extraFs:
        i % 5 === 1
          ? [
              {
                name: i % 10 === 1 ? "sdb1__Storage" : "sdc1",
                totalGB: 1000 + i * 250,
                usedGB: Math.round((180 + rnd(i) * 420) * 10) / 10,
                pct: null,
              },
            ]
          : [],
      details: {
        hostname: name,
        kernel: "6." + (6 + i) + ".0-" + (i + 1) + "-generic",
        cores,
        threads: cores * (arch === "amd" ? 2 : 1),
        sockets: 1,
        cpuModel:
          arch === "amd" ? "AMD EPYC 7002 Series" : arch === "arm" ? "ARM Neoverse-N1" : "Intel Xeon E5-2670 v3",
        osName: "Ubuntu 24.04 LTS",
        arch: arch === "arm" ? "arm64" : "amd64",
        memoryBytes: mem * 1024 * 1024,
      },
    };
  });
}
