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

### Down time

A down node shows how long it has been down, read from Beszel's `systems.updated` field. Beszel rewrites that field on every live sample but stops updating the record while a system is down, so it holds the moment the system went down; the page subtracts it from the current time.

It is an estimate, not an incident log:

- Any edit to the system record — rename, address, port, users, or a `config.yml` sync at hub startup — rewrites `updated` and resets the clock.
- A system is marked down on the first failed collection, so the duration is up to one collection interval (about 60 s) short.

The console's **beszel details** panel shows the down-for duration, down-since, last reading and last synced times, plus the note that an edit resets the timer. The public page shows only the red duration; the detail stays admin-side.

The bars on a down node are the last good reading, stored as `lastLive` in `data/inventory.json`. A scheduled pass refreshes it while the system is up (see below). If no frozen reading exists yet, the percentages still sitting in `systems.info` are shown instead, with the down transition as their timestamp. Sync/refresh only replace `lastLive` with another good reading — never with the half-empty payload a down or just-connected system can produce.

### Scheduled refresh

The console owns one timer: `meta.sync`, on by default every 60 minutes (the `LIVE_SNAPSHOT_MINUTES` env only seeds a new inventory file). Each run updates **existing linked rows only**:

- `system_details` specs: CPU/cores/threads, RAM, OS, CPU model, arch
- the last-good `lastLive` reading
- the disk spec, derived from the latest stats row, so a resized disk is picked up

It never adds, renames or removes a node — full discovery stays the explicit **Sync** button in the console. The last run, failure and node count are stored in `meta.sync` and shown only in `/admin/settings`; the public projection carries neither that status nor the per-node `syncedAt`.

### Archive

Archive is the retirement switch, next to save and delete in the console's fleet forms. The dialog asks for the archived-on date — a retirement that happened last week is dated last week — and on confirm the row is frozen:

- **No more data.** The scheduled pass, manual Refresh and the Sync button all skip archived rows (`syncExisting`); the public projection never reads the hub for them either — a card draws its frozen `lastLive` reading, never a live one. One last good reading is captured at archive time, so the freeze starts from the freshest data the hub had.
- **The renewal date becomes a record.** `renewsOn` is left exactly as it was; no roll-forward is ever displayed for an archived row — the public chip is `archived <date>` instead of a countdown, and the row drops out of every fleet tile (spend, next renewal, node and online counts, vCPU/RAM/disk totals). The console relabels the field **last renewal** on archived rows. `boughtOn` stays, so the owned duration freezes at bought → archived-on instead of growing forever.
- **The row outlives its system.** Deleting the beszel system on the hub changes nothing for an archived row: no `missing from beszel` warning, no duplicate import (its id still claims the system), no up/down pill — a card makes no status claim at all, the table shows a quiet `archived`. The *charts on beszel* link keeps working while the hub still holds the system; once the link is gone, the card shows a `no beszel system` placeholder instead.
- **Visibility is unchanged.** Archiving is not hiding: whether the row appears on the public page is still the `hide from public page` tick. An unhidden archived row shows its archived chip and frozen bars; a hidden one is simply off the page.
- **Archived rows order last.** The public list stays alphabetical for the active fleet and sinks archived rows to the end — within each group section in the grouped layout, and in the table under any active sort. The console's own list is unchanged.

Unarchive clears the flag and the date; syncing and readings resume on the next pass or Refresh. The renewal countdown picks up again from the kept date — a past anchor rolls forward, per the usual semantics. Archived rows otherwise edit as usual: notes, price, specs and the beszel link all still save.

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
| `/` | public | fleet cards or a sortable table, specs, cost, renewal, benchmarks, an alert bar |
| `/admin` | operator | login gate, fleet forms in one alphabetical list, notes, renewals, YABS runs |
| `/admin/settings` | operator | title, tagline, theme, hero wordmark, groups, beszel access |

Nodes arrive by syncing from Beszel: every monitored system gets a row, hidden from the public page until the operator unticks “hide from public page” in the console. Hardware without an agent can be added by hand in `data/inventory.json` using the same schema as the synced rows.

A renewal date is derived, never edited by the clock: the cycle is added to `renewsOn`, or to `boughtOn` when no renewal date is set, until the date is today or later — a past date means the service was renewed, not that it is overdue.

## Secrets and placeholders

`ADMIN_PASSWORD` is the one required setting: the app refuses to start without a real one, and prints a suggestion. `SESSION_SECRET` is optional — a missing one is generated per run, so a restart logs the operator out.

Example secrets — in these docs and on the landing page — are written `change-me-<what>`, and the app treats any value that starts with `change-me` as not set. New examples follow the same pattern.

The console is one password, checked with a per-address throttle (`src/auth.ts`). Behind a reverse proxy the visitor's address comes from the last `X-Forwarded-For` hop, and only when the request arrived from a private address — a proxy on the same host or in the same docker network. A client that reaches the app directly is known by its socket address, and any forwarding header it sends is ignored. `TRUST_PROXY`, `CLIENT_IP_HEADER` and `COOKIE_SECURE` adjust this; `DOCKERHUB.md` lists them.

A write to the console is also checked against `Origin`: a request whose `Origin` names another site is refused, so no other page can drive the console with the operator's cookie. The host it is held against is `Host` — or `X-Forwarded-Host`, when a trusted proxy says the browser asked for something else.

## Data files

```
data/inventory.example.json   tracked — the seed, three demo nodes, full schema
data/inventory.json           ignored — your fleet; created on first run
data/yabs.json                ignored — benchmark runs; created on first run
data/fx.json                  ignored — reference rates and when they were fetched
```

The inventory and the benchmark file are created at boot, so a fresh clone is ready before you edit anything: a missing file is seeded with `nodes: []`, so a fresh install's public page stays empty until rows are made public. An unparseable file is kept as `inventory.corrupt-<stamp>.json` and the app refuses to start rather than write over it; an empty file is reseeded. In Docker the volume is mounted at `/data` (`DATA_DIR`).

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

The drawn banner is served as one cell a character — each character in an `<i>` exactly one character wide (`.logo i` in `style.css`). It is box-drawing characters, and a phone's fonts do not guarantee they are as wide as the spaces between them; a borrowed glyph a fraction off used to pull the rest of its row out of line. A pasted logo is the operator's own layout and is kept as typed.

`PUT /api/admin/settings` writes `meta` only, never a node.

Pages are rendered server-side with `data-theme`, `data-fx` and `<title>` injected into `index.html`, so the first paint already uses the saved theme.

## Groups

A group is a label a node can carry, so the fleet reads in clusters. A node may sit in several. Groups live in the inventory's `meta`; a node points at them by id:

```json
{
  "meta": {
    "groups": [
      { "id": "production", "name": "production", "visibility": "public" },
      { "id": "lab", "name": "lab", "visibility": "private" }
    ]
  },
  "nodes": [{ "slug": "athena", "groups": ["production"] }]
}
```

An entry may be a bare name (`"groups": ["production"]`), and `id` may be left out: it is the name in slug form, made once and kept through renames, because it is what nodes point at. A group the file gives no visibility stays private — only an explicit `"public"` publishes. An id that names no group is dropped when the file loads.

`visibility` decides who sees the group, never who sees the node:

| | visitor | logged-in operator |
|---|---|---|
| public group | listed, and its nodes wear its chip | the same |
| private group | not in the payload; its nodes arrive ungrouped | listed with a lock, and its nodes wear its chip |

`src/view.ts` drops a private group from the anonymous summary the way it drops an unpublished price: the key is removed, not blanked. To keep a node itself off the public page, tick "hide from public page" as before.

The **groups** panel on `/admin/settings` adds, renames and deletes groups — each change is saved as it is made, and `GET /api/admin/groups` lists them with a member count each. A node's form in the console ticks the ones it belongs to. The console's fleet list is one alphabetical run: a group is a filter in its dropdown, never an ordering. Deleting a group detaches its nodes and leaves them ungrouped. On the public page a node's chips cluster the fleet by that group — a node in several groups appears under each — and the layout is remembered, like the card/table choice.

## What the public page may show

Four field groups are switchable in `/admin/settings`, stored as `meta.public` — groups of *fields*, not the fleet's own groups above:

| Field | Covers | Fresh install |
|---|---|---|
| `pricing` | unit price, currency, billing cycle, the spend tile | **off** |
| `renewals` | days until renewal per node, the next-renewal tile | **off** |
| `plans` | provider, plan and location line on each card | on |
| `benchmarks` | public YABS reports, addressed by hash | on |

`data/inventory.example.json` ships with `{"pricing": false, "renewals": false}`, so a first run does not publish what its operator pays. A group that an inventory file does not mention counts as off: only an explicit `true` publishes.

The operating system is published as a family — a glyph and a name, `Debian` rather than `Debian GNU/Linux 13`. `src/os.ts` maps the hub's string to the family; the full string is only sent to a logged-in operator.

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
