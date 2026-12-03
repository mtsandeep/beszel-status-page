/**
 * What the public page says about an operating system: a family — a glyph and a name — and
 * never the version. The full string ("Debian GNU/Linux 13 (trixie)") is operator-only.
 */

export type OsFamily = { family: string; name: string };

/** [what to match, glyph id on the client, name shown] — first match wins, so derivatives
 *  are listed before what they derive from */
const FAMILIES: [RegExp, string, string][] = [
  // Debian and its family
  [/linux[\s-]?mint/i, "mint", "Linux Mint"],
  [/pop!?_?os/i, "linux", "Pop!_OS"],
  [/elementary/i, "linux", "elementary OS"],
  [/zorin/i, "linux", "Zorin OS"],
  [/ubuntu/i, "ubuntu", "Ubuntu"],
  [/raspbian|raspberry pi os/i, "linux", "Raspberry Pi OS"],
  [/kali/i, "linux", "Kali Linux"],
  [/devuan/i, "debian", "Devuan"],
  [/debian/i, "debian", "Debian"],
  // Arch and its family
  [/endeavour/i, "arch", "EndeavourOS"],
  [/manjaro/i, "arch", "Manjaro"],
  [/artix/i, "arch", "Artix Linux"],
  [/cachy/i, "arch", "CachyOS"],
  [/arch/i, "arch", "Arch Linux"],
  // standalones
  [/alpine/i, "alpine", "Alpine Linux"],
  [/nixos/i, "nixos", "NixOS"],
  [/\bvoid\b/i, "void", "Void Linux"],
  [/suse linux enterprise|\bsles\b/i, "suse", "SUSE Linux Enterprise"],
  [/opensuse|suse/i, "suse", "openSUSE"],
  [/proxmox/i, "proxmox", "Proxmox VE"],
  [/pfsense/i, "freebsd", "pfSense"],
  [/opnsense/i, "freebsd", "OPNsense"],
  [/freebsd/i, "freebsd", "FreeBSD"],
  // the Red Hat line
  [/amazon linux/i, "redhat", "Amazon Linux"],
  [/oracle/i, "redhat", "Oracle Linux"],
  [/almalinux|alma\s?linux/i, "redhat", "AlmaLinux"],
  [/rocky/i, "redhat", "Rocky Linux"],
  [/centos/i, "redhat", "CentOS"],
  [/fedora/i, "redhat", "Fedora Linux"],
  [/red[\s-]?hat|\brhel\b/i, "redhat", "Red Hat Enterprise Linux"],
  [/windows/i, "windows", "Windows"],
  [/darwin|mac[\s-]?os/i, "mac", "macOS"],
];

/** The name without its version, for a system the table does not know: parenthesised
 *  codenames and the `GNU/Linux` suffix go, and so does everything from the first word with a
 *  digit in it — "Devuan GNU/Linux 5 (daedalus)" reads as "Devuan", "HP-UX B.11.31" as "HP-UX". */
export function osNameWithoutVersion(os: string): string {
  const tokens = os
    .replace(/\s*\(.*?\)/g, "")
    .replace(/\s*GNU\/Linux/i, "")
    .trim()
    .split(/\s+/);
  const cut = tokens.findIndex((word) => /\d/.test(word));
  const kept = (cut < 0 ? tokens : cut === 0 ? [tokens[0].replace(/[\d.]+.*$/, "")] : tokens.slice(0, cut))
    .join(" ")
    .replace(/[\s.,;:v-]+$/, "")
    .trim();
  return kept || "Linux";
}

export function osFamily(os: string): OsFamily {
  for (const [pattern, family, name] of FAMILIES) if (pattern.test(os)) return { family, name };
  // unknown: the generic Linux mark for anything that calls itself Linux, the plain OS mark otherwise
  return { family: /linux|gnu/i.test(os) ? "linux" : "other", name: osNameWithoutVersion(os) };
}
