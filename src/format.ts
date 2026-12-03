/** Number/unit formatting shared by the public view, the admin console and mocks. */

export const round1 = (n: number) => Math.round(n * 10) / 10;

/** "4 vCPU / 8 thr" → 4 */
export const vcpuOf = (spec?: string) => {
  const m = String(spec || "").match(/([\d.]+)/);
  return m ? Math.round(Number(m[1])) : 0;
};

/** "1 TB", "80 GB", "512 MB" → gigabytes */
export const gbOf = (spec?: string) => {
  const m = String(spec || "").match(/([\d.]+)\s*(tb|gb|mb)/i);
  if (!m) return 0;
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  return unit === "tb" ? n * 1024 : unit === "mb" ? n / 1024 : n;
};

/** bytes → "512 MB" / "1.9 GB" / "2 TB", whole numbers left unpadded */
export const fmtMem = (bytes: number) => {
  if (!bytes) return "";
  if (bytes < 1024 ** 3) return `${Math.round(bytes / 1024 ** 2)} MB`;
  const gb = bytes / 1024 ** 3;
  return `${gb % 1 === 0 ? gb : Number(gb.toFixed(1))} GB`;
};

/** the hardware a row caches, from a hub system_details record */
export const specsFrom = (d?: {
  cores?: number;
  threads?: number;
  memoryBytes?: number;
  osName?: string;
  cpuModel?: string;
  arch?: string;
} | null) => ({
  cpu: d?.cores ? `${d.cores} vCPU${d.threads ? ` / ${d.threads} thr` : ""}` : undefined,
  ram: d?.memoryBytes ? fmtMem(d.memoryBytes) : undefined,
  os: d?.osName || undefined,
  cores: d?.cores || undefined,
  threads: d?.threads || undefined,
  cpuModel: d?.cpuModel || undefined,
  arch: d?.arch || undefined,
});

/** bytes → gigabytes, using TB once it is big enough to read better */
export const fmtGB = (bytes: number) => {
  const gb = bytes / 1024 ** 3;
  if (gb >= 1024) return `${(gb / 1024).toFixed(gb % 1024 === 0 ? 0 : 1)} TB`;
  return `${gb % 1 === 0 ? gb : gb.toFixed(1)} GB`;
};
