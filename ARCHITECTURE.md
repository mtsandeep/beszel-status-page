# Architecture

What comes from Beszel, what lives in JSON, and where each file sits.

## Division of labour

| | Owner |
|---|---|
| Charts, history, containers, alerts, per-metric detail | **Beszel** — the public page links out to the hub for these |
| Live summary: up/down, CPU %, MEM %, disk % | Beszel API, merged server-side behind a 45 s cache |
| Specs (cores, threads, RAM, OS) | Beszel `system_details`, re-derived on sync |
| Price, cycle, renewal, provider, location, notes | `data/inventory.json`, edited in the console |
| YABS benchmark reports | `data/yabs.json`, stored as pasted, IP addresses masked |

The public page never receives a Beszel token, a system id, a slug, a hub URL or your private notes. `src/view.ts` serialises an allow-list of fields, and only a logged-in operator gets the extra `beszelUrl`.

## Layout

```
server.ts              entry point: config, router, Bun.serve  (~40 lines)
src/config.ts          every environment-derived value in one place
src/http.ts            json()/text()/static files
src/auth.ts            session cookie, HMAC token, login throttle
src/beszel.ts          PocketBase REST client + 45 s snapshot cache (server-side only)
src/provision.ts       hub onboarding: superuser token, create read-only user, share systems
src/store.ts           inventory.json persistence, normalisation, date helpers
src/yabs.ts            benchmark runs: store verbatim, mask addresses, hashed handle
src/view.ts            the public projection: matchLive(), publicNode(), buildTotals()
src/mock.ts            synthetic fleet for mock mode
src/routes/public.ts   /api/summary, /api/health, /api/yabs/:handle
src/routes/auth.ts     /api/login, /api/logout
src/routes/admin.ts    everything under /api/admin (session required)
public/                no build step: index.html, admin.html, app.js, admin.js, ytabs.js
public/console.js      shared console plumbing (login gate, api(), toast)
public/onboard.js      settings → Configure Beszel hub wizard
public/style.css       layout + components
public/themes.css      palettes: matrix (default), amber, ice, paper, christmas, plain-dark, plain-light
public/theme.js        applies a theme id + its ambient effect at runtime
public/settings.html   /admin/settings — title, tagline, theme, beszel access
public/settings.js     settings form: preview, save, revert
data/                  inventory.json + yabs.json (git-ignored; see inventory.example.json)
scripts/               smoke test, one-off helpers
```

## Pages

| Route | Who | Contents |
|---|---|---|
| `/` | public | fleet cards, specs, cost, renewal, benchmarks |
| `/admin` | operator | login gate, fleet forms, notes, renewals, YABS runs |
| `/admin/settings` | operator | title, tagline, theme, hero wordmark, beszel access |

Nodes arrive by syncing from Beszel: every monitored system gets a row. Hardware without an agent can be added by hand in `data/inventory.json` using the same schema as the synced rows.

## Data files

```
data/inventory.example.json   tracked — the seed, three demo nodes, full schema
data/inventory.json           ignored — your fleet; created on first run
data/yabs.json                ignored — benchmark runs; created on first run
data/inventory.corrupt-*.json ignored — kept if a write ever produced bad JSON
```

`store.load()` creates the data folder rather than assuming it exists:

| State | What happens |
|---|---|
| file missing | `meta` is written from `inventory.example.json`, `nodes` starts empty — a fresh install publishes nothing until it syncs |
| unparseable | the bytes are kept as `inventory.corrupt-<stamp>.json` and the app refuses to start rather than overwrite them; an empty file is reseeded |
| present | parsed; unknown node fields are dropped, missing ones defaulted |

`yabs.ensure()` does the same for `data/yabs.json` (`{ "runs": {} }`). Both run at boot, so `bun server.ts` on a fresh clone logs `inventory: 0 node(s)` and the dashboard is ready before you edit anything. In Docker the inventory lives in the `bsp-data` volume at `/data`; `DATA_DIR` points the app at it.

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

`PUT /api/admin/settings` validates (title 1–60 chars, tagline ≤ 90, theme must be one of the known ids) and writes `meta` only, never a node.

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

Unpublished data is absent from the payload, not hidden in the client: `publicNode()` nulls those fields, the totals drop the spend and renewal figures, and `/api/yabs/:hash` returns 404. Notes, and nodes marked `hidden` in the console, are never published regardless of these switches.

## Themes

A theme is a block of variables in `public/themes.css` plus one entry in `THEME_FX` in `src/config.ts` (the id and its ambient effect). A theme changes colour and structure; nothing in `style.css` hard-codes a hue, a radius or a border width.

| Theme | Feel | Structure | Background effect |
|---|---|---|---|
| `matrix` | green phosphor | square, 1px rules, no shadow, CRT overlay | falling glyphs |
| `amber` | warm CRT | square-ish, 1px rules | falling glyphs, amber |
| `ice` | cool blueprint | 9px radius, soft drop shadow, no CRT | drifting radial glow (CSS) |
| `paper` | printed sheet, light | square, 2px rules, hard offset shadow | none — faint printed grid |
| `christmas` | evergreen + gold + berry red | 10px radius, soft shadow, garland rule under the masthead | falling snow |
| `plain-dark` | plain dark, neutral | 6px radius, 1px rules, no CRT, no glow | none |
| `plain-light` | plain light, neutral | 6px radius, 1px rules, soft 2px shadow, no CRT | none |

What a theme may override:

```css
/* colour */        --bg --bg-2 --bg-3 --bg-rgb --panel --panel-solid --scrim --tip-bg
                    --accent-rgb --green --green-deep --up --up-rgb --down --down-rgb
                    --ink --dim --dimmer --line --line-hot
                    --amber --red --magenta --cyan --glow
/* structure */     --radius --line-w --card-shadow --crt-opacity
                    --well --well-soft --track-bg
```

`--accent-rgb` is a channel triple such as `61, 255, 158`; `--line`, `--line-hot` and `--glow` derive from it.

`data-fx` on `<html>` names the ambient effect (`rain`, `snow`, or `none`). `theme.js` sets it from the theme entry, and the canvas in `app.js` starts, stops or switches to match.

## Releasing

`.github/workflows/release.yml` builds and publishes the image:

| Trigger | What runs |
|---|---|
| any push to a branch | smoke test only — nothing is published |
| pull request | smoke test, then an amd64 build with no push |
| push a `v*` tag | smoke test, then amd64 + arm64 pushed as `latest`, `1.2.3`, `1.2` and `sha-<short>`, then a GitHub release with generated notes |

The same workflow pushes the Docker Hub description from `DOCKERHUB.md` on every non-PR run. Publishing needs a Docker Hub repository named `beszel-status-page` and two repository secrets: `DOCKERHUB_USERNAME`, and `DOCKERHUB_TOKEN` (a Personal access token with Read & Write). Release with `git tag v0.1.0 && git push origin v0.1.0`. The image name is built from `DOCKERHUB_USERNAME`, so a fork publishes under its own account.
