# Architecture

What comes from Beszel, what lives in JSON, and how the pieces fit.

## Division of labour

| | Owner |
|---|---|
| Charts, history, containers, alerts, per-metric detail | **Beszel** — the public page links out to the hub for these |
| Live summary: up/down, CPU %, MEM %, disk % | Beszel API, merged server-side behind a 45 s cache |
| Specs (cores, threads, RAM, OS) | Beszel `system_details`, re-derived on sync |
| Price, cycle, renewal, provider, location, notes | `data/inventory.json`, edited in the console |
| YABS benchmark reports | `data/yabs.json`, stored as pasted, IP addresses masked |
| Reference conversion rates | `data/fx.json`, fetched at most once a day while fetching is on |

The public page never receives a Beszel token, a system id, a slug, a hub URL or your private notes. `src/view.ts` serialises an allow-list of fields, and only a logged-in operator gets the extra `beszelUrl`.

## Layout

```
server.ts   routes and Bun.serve
src/        config, auth, Beszel client, store, the public projection, route handlers
public/     the pages — plain ES modules, no build step
data/       inventory.json, yabs.json, fx.json — git-ignored, seeded at boot
scripts/    smoke test, one-off helpers
```

`public/` is served by name from an allow-list in `servePage()`, so a new file there has to be added to it.

## Pages

| Route | Who | Contents |
|---|---|---|
| `/` | public | fleet cards, specs, cost, renewal, benchmarks |
| `/admin` | operator | login gate, fleet forms, notes, renewals, YABS runs |
| `/admin/settings` | operator | title, tagline, theme, hero wordmark, beszel access |

Nodes arrive by syncing from Beszel: every monitored system gets a row. Hardware without an agent can be added by hand in `data/inventory.json` using the same schema as the synced rows.

A renewal date is derived, never edited by the clock: the cycle is added to `renewsOn`, or to `boughtOn` when no renewal date is set, until the date is today or later — a past date means the service was renewed, not that it is overdue.

## Data files

```
data/inventory.example.json   tracked — the seed, three demo nodes, full schema
data/inventory.json           ignored — your fleet; created on first run
data/yabs.json                ignored — benchmark runs; created on first run
data/fx.json                  ignored — reference rates and when they were fetched
```

The inventory and the benchmark file are created at boot, so a fresh clone is ready before you edit anything: a missing file is seeded with `nodes: []`, and a fresh install publishes nothing until it syncs. An unparseable file is kept as `inventory.corrupt-<stamp>.json` and the app refuses to start rather than write over it; an empty file is reseeded. In Docker the volume is mounted at `/data` (`DATA_DIR`).

## Settings

Title, tagline, theme and the hero wordmark live in the inventory's `meta` block:

```json
{
  "meta": {
    "title": "beszel status page",
    "tagline": "infrastructure field notes",
    "theme": "plain-dark",
    "logo": { "mode": "auto", "custom": "", "wordmark": "beszel sp" }
  }
}
```

`logo.wordmark` is the short form the hero banner draws in block letters; when it is blank the banner uses `title`. The title is the long form used by `<title>`, the meta description and the shell prompt.

`PUT /api/admin/settings` writes `meta` only, never a node.

Pages are rendered server-side with `data-theme`, `data-fx` and `<title>` injected into `index.html`, so the first paint already uses the saved theme.

## What the public page may show

Four groups are switchable in `/admin/settings`, stored as `meta.public`:

| Field | Covers | Fresh install |
|---|---|---|
| `pricing` | unit price, currency, billing cycle, the spend tile | **off** |
| `renewals` | days until renewal per node, the next-renewal tile | **off** |
| `plans` | provider, plan and location line on each card | on |
| `benchmarks` | public YABS reports, addressed by hash | on |

`data/inventory.example.json` ships with `{"pricing": false, "renewals": false}`, so a first run does not publish what its operator pays.

## Spend currency

`/admin/settings` decides how the spend tile reads: one figure converted into a base currency, or one figure per currency. Per-node prices always stay in the currency they are billed in, and rates never reach the public page — only the converted figure.

`fetch rates automatically` caches a rate table at `data/fx.json` holding the currencies the fleet bills in plus the base, pulled at most once a day and refreshed in the background; a currency the cache has never seen is fetched when the row using it is saved; a failed fetch keeps the last table, and a box that never reached the feed falls back to the table compiled into the binary. Switched off, the table is the one typed in the rates dialog — units of each currency per one base — and nothing leaves the box. `FX=off`, `FX_URL` and `FX_TTL_HOURS` override all of it.

A currency code is accepted when `Intl.supportedValuesOf("currency")` knows it, on the server and in the console. A real currency the table cannot convert is still saved; the tile then shows one figure per currency.

## Themes

A theme is a block of variables in `public/themes.css` plus its entry in `THEME_FX` (the id and its ambient effect).

| Theme | Feel |
|---|---|
| `matrix` | green phosphor, CRT overlay, falling glyphs (default) |
| `amber` | warm CRT, falling glyphs |
| `ice` | cool blueprint, soft shadows, drifting glow |
| `paper` | printed sheet, light, hard offset shadow |
| `christmas` | evergreen and gold, garland rule, falling snow |
| `plain-dark` | neutral dark, no effects |
| `plain-light` | neutral light, no effects |

A theme may change colour and structure, never layout or wording: nothing in `style.css` hard-codes a hue, a radius or a border width. `data-fx` on `<html>` names its effect (`rain`, `snow`, `none`) and is set at render time, so the first paint already matches.

## Releasing

`.github/workflows/release.yml` builds and publishes the image:

| Trigger | What runs |
|---|---|
| any push to a branch | smoke test only — nothing is published |
| pull request | smoke test, then an amd64 build with no push |
| push a `v*` tag | smoke test, then amd64 + arm64 pushed as `latest`, `1.2.3`, `1.2` and `sha-<short>`, then a GitHub release with generated notes |

The same workflow pushes the Docker Hub description from `DOCKERHUB.md` on every non-PR run. Publishing needs a Docker Hub repository named `beszel-status-page` and two repository secrets: `DOCKERHUB_USERNAME`, and `DOCKERHUB_TOKEN` (a Personal access token with Read & Write). Release with `git tag v0.1.0 && git push origin v0.1.0`. The image name is built from `DOCKERHUB_USERNAME`, so a fork publishes under its own account.
