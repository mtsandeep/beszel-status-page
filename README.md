# beszel-status-page

> **Not affiliated with Beszel.** This is an independent, community-made front
> end. It is not official, not endorsed by, and not maintained by the Beszel
> project or its authors, and it makes no claim of any kind to the name,
> trademark, logo or copyright of Beszel. All credit for Beszel itself — the
> hub, the agents, the API and the documentation — belongs to its authors:
> <https://github.com/henrygd/beszel>. "Beszel" is used here only to say what
> this project talks to.

A public inventory page plus a private operator console for a small fleet of VPS
boxes. Live numbers come from [Beszel](https://beszel.dev); the facts Beszel
doesn't know (price, renewal date, provider, notes, benchmark reports) live in a
plain JSON file you edit from the console.

**Division of labour, on purpose:**

| | Owner |
|---|---|
| Charts, history, containers, alerts, per-metric detail | **Beszel** — we link out, we never re-render it |
| Live summary: up/down, CPU %, MEM %, disk % | Beszel API, merged server-side behind a 45 s cache |
| Specs (cores, threads, RAM, OS) | Beszel `system_details`, re-derived on sync |
| Price, cycle, renewal, provider, location, notes | `data/inventory.json` (edited in the console) |
| YABS benchmark reports | `data/yabs.json`, pasted verbatim, IPs masked |

The public page never receives a Beszel token, a system id, a slug, a hub URL or
your private notes: `src/view.ts` serialises an allow-list of fields, and only a
logged-in operator gets the extra `beszelUrl`.

## Before you start

Two things, and that is the whole list:

1. **A Beszel hub you can reach** — `https://beszel.example.com`, an IP, a LAN
   name, anything. This app only *reads* from it (three collections, cached for
   45 s) and never writes to it.
2. **A read-only user on that beszel hub** — the systems you want to publish
   get assigned to it. Create it in the beszel hub's dashboard, or have the app's settings
   page create it for you (see [Connecting Beszel](#connecting-beszel)). A viewer
   cannot change anything, even if its password leaks.

No beszel hub yet? Leave `BESZEL_URL` empty or run with `MOCK=1`: the app starts
with a synthetic three-box fleet so you can see the layout without one.

## Run

```bash
bun install                                  # no dependencies, this just pins the lockfile
cp .env.example .env                         # BESZEL_*, ADMIN_PASSWORD, SESSION_SECRET
cp data/inventory.example.json data/inventory.json   # optional: start from sample rows
bun server.ts                                # http://localhost:4317
```

Leave `BESZEL_URL` empty (or set `MOCK=1`) and the app runs in **mock mode**: a
synthetic ten-box fleet so the layout can be worked on without a hub. The public
page shows a `MOCK DATA` badge.

```bash
MOCK=1 bun server.ts     # theme work, no hub traffic
bun server.ts            # live
bun scripts/smoke.ts     # end-to-end check of every endpoint (server must be running)
```

### Docker

```bash
cp .env.example .env       # BESZEL_*, ADMIN_PASSWORD, SESSION_SECRET
docker compose up -d       # http://localhost:4317
```

Or straight from Docker Hub, no clone and no `.env` — the values go on the command:

```bash
docker run -d --name beszel-status-page -p 4317:4317 \
  -v bsp-data:/data \
  -e BESZEL_URL=https://beszel.example.com \
  -e BESZEL_IDENTITY=beszel-readonly@example.com \
  -e BESZEL_PASSWORD='the-readonly-password' \
  -e ADMIN_PASSWORD='the-password-you-want' \
  -e SESSION_SECRET='any-long-random-string' \
  mtsandeep/beszel-status-page:latest
```

Quote the values, and keep them in `.env` with `--env-file .env` for anything
long-lived: `-e` values are visible in `docker inspect` and in your shell history.
Leave the three `BESZEL_` values off entirely and it starts in mock mode.

The inventory, notes and YABS reports live in the `bsp-data` volume at `/data`,
so `docker compose pull && docker compose up -d` upgrades the image without
touching them. To keep the JSON somewhere you can edit directly, swap the volume
line in `compose.yaml` for `- ./data:/data`.

Two things worth knowing:

- **`PORT` only changes where the app listens inside the container**, and it is
  pinned to 4317 so the published port keeps working. Use `HOST_PORT=8080` to
  move the host side.
- **`DATA_DIR` is what points the app at the volume** (default `/data` in the
  image, `./data` on bare metal). The sample rows a fresh install seeds from ship
  with the code, not with the data, so an empty volume still starts with three
  example nodes instead of a blank page.

`.env` is optional for compose — with no `.env` the container starts in mock mode.
It is also never copied into the image (`.dockerignore`), so secrets stay on the
host.

## Connecting Beszel

`BESZEL_IDENTITY` / `BESZEL_PASSWORD` must be a **read-only** hub user — not your
admin login. Two ways to get one.

### From the settings page

`/admin/settings` → **Configure Beszel hub** → `set up`. Four steps:

| Step | What happens |
|---|---|
| superuser | logs in to the hub's PocketBase superuser. Used for this request only, never written anywhere |
| read-only user | pick a user that already exists, or create one: the address is prefilled from your hub's domain, the password is generated (32 chars) |
| systems | tick what the identity may see — search, toggle all, and it preselects what an existing user can already see |
| done | the two `.env` lines to paste |

Worth knowing:

- **It needs a superuser — which is normally just your hub login.** At setup
  Beszel creates the first account as both an admin *user* and a PocketBase
  *superuser*: same email, same password, so the login you already use works here.
  Accounts added later are not superusers even when their role is admin, and only
  superusers can create users (`403 Only superusers can perform this action`
  otherwise). The hub UI has no "add user" screen at all, so the panel at `/_/` is
  the manual route.
- **`superuser upsert` resets the panel password only** — never the hub login.
  If you change your hub password, the superuser record keeps the old one until
  you run that command again.
- **Nothing is stored.** Superuser credentials travel with each request; only the
  read-only identity ends up in `.env`, which you paste yourself.
- **The tick list is the exact set.** Ticked systems are shared, unticked ones are
  removed from that user — the section both creates and corrects access.
- **An existing user keeps its password.** Only a newly created one gets the
  generated password, and the done step tells you which case you are in.

### By hand

Everything lives in the PocketBase panel at `/_/` on your hub — Beszel hides the
links to it, but the URL works.

1. `/_/` → **users** → create one with role **Read only**. You need a superuser
   login for this; an admin-role account cannot create users.
2. `/_/` → **systems** → open a system → the `users` field → **Open picker** →
   add that user. Repeat per system, or set `SHARE_ALL_SYSTEMS=true` on the hub
   and restart if it may see everything.
3. Put its address and password in `.env` as `BESZEL_IDENTITY` and
   `BESZEL_PASSWORD`.

Either way, restart the app so it picks up `.env` — the public page then refreshes
from the hub on each 45 s cache cycle. Beszel documents the same flow in
[its user-accounts guide](https://beszel.dev/guide/user-accounts).

## Layout

```
server.ts              entry point: config, router, Bun.serve  (~40 lines)
src/config.ts          every environment-derived value in one place
src/http.ts            json()/text()/static files
src/auth.ts            session cookie, HMAC token, login throttle
src/beszel.ts          PocketBase REST client + 45 s snapshot cache (server-side only)
src/store.ts           inventory.json persistence, normalisation, date helpers
src/yabs.ts            benchmark runs: store verbatim, mask addresses, hashed handle
src/view.ts            the public projection: matchLive(), publicNode(), buildTotals()
src/provision.ts       hub onboarding: superuser token, create read-only user, share systems
src/mock.ts            synthetic fleet for mock mode
src/routes/public.ts   /api/summary, /api/health, /api/yabs/:handle
src/routes/auth.ts     /api/login, /api/logout
src/routes/admin.ts    everything under /api/admin (session required)
public/                no build step: index.html, admin.html, app.js, admin.js, ytabs.js
public/style.css       layout + components — colour is never hard-coded here
public/themes.css      palettes only: matrix (default), amber, ice
public/theme.js        applies a theme id + its ambient effect at runtime
public/console.js      shared console plumbing (login gate, api(), toast)
public/onboard.js      settings → Configure Beszel hub wizard
public/settings.html   /admin/settings — title, tagline, theme
public/settings.js     settings form: preview, save, revert
data/                  inventory.json + yabs.json (git-ignored; see inventory.example.json)
scripts/               smoke test, one-off helpers
```

## Design notes

- **Allow-list, not blacklist.** `publicNode()` builds the public payload field by
  field, so adding an inventory field can never leak it by accident.
- **No database.** A dozen nodes is a few kilobytes; a JSON file is diffable,
  hand-editable and needs no migration. Writes go through `store.save()`, which
  keeps rows alphabetical by label.
- **Benchmarks are addressed by hash.** The public page gets `yabsId`
  (a truncated SHA of the slug), so it can fetch a report without learning which
  machine it belongs to. Reports are stored exactly as pasted — only IP addresses
  are rewritten.
- **The console edits one row at a time** and writes notes immediately (each one
  its own request) so a stale form snapshot can't resurrect a deleted note.

## Pages

| Route | Who | Contents |
|---|---|---|
| `/` | public | fleet cards, specs, cost, renewal, benchmarks |
| `/admin` | operator | login gate, fleet forms, notes, renewals, YABS runs |
| `/admin/settings` | operator | title, tagline, theme, hero wordmark |

Nodes enter the inventory through **sync from beszel**: every monitored system
gets a row, and hardware without an agent can be added by hand in
`data/inventory.json` (same schema). There is deliberately no "new node" button —
a hand-made row without a system id would just render as `not monitored` and
then need the same fields the sync already fills.

The console and the settings page are separate documents that share the login
session and the plumbing in `public/console.js` — one place for the password
prompt, `api()` and the toast instead of a copy per page.

### Where the data lives

```
data/inventory.example.json   tracked — the seed, three demo nodes, full schema
data/inventory.json           ignored — your fleet; created on first run
data/yabs.json                ignored — benchmark runs; created on first run
data/inventory.corrupt-*.json ignored — kept if a write ever produced bad JSON
```

`store.load()` heals the data folder instead of assuming it exists:

| State | What happens |
|---|---|
| file missing | written from `inventory.example.json`, so the structure exists on disk and the console has something to edit |
| unparseable | the bytes are preserved as `inventory.corrupt-<stamp>.json` and the seed is rewritten — real data is never silently overwritten |
| present | parsed; unknown node fields are dropped, missing ones defaulted |

`yabs.ensure()` does the same for `data/yabs.json` (`{ "runs": {} }`), and both run
at boot, so `bun server.ts` on a fresh clone logs `inventory: 3 node(s)` and you
have a working dashboard before touching anything.

## Settings

Title, tagline, theme and the hero wordmark, stored in the inventory's `meta` block (`data/inventory.json`), so
they are git-diffable and survive a restart without a database:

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

`logo.wordmark` is the short form the hero banner draws in block letters; leave
it blank and the banner falls back to `title`. The title itself stays the long
form — it is what the `<title>`, the meta description and the shell prompt use,
and a 17-character name does not fit in a 96-column banner.

`PUT /api/admin/settings` validates (title 1–60 chars, tagline ≤ 90, theme must
be one of the known ids) and writes `meta` only — a settings save can never touch
a node. Theme choices come from the server so the palette list is not duplicated
in the client.

**The shell is painted server-side.** `servePage()` injects `data-theme` /
`data-fx` and the `<title>` while serving `index.html`, so the first paint is
already the saved theme — no flash of the default and no localStorage involved.

### What the public page may show

Four groups are switchable in `/admin/settings`, stored as `meta.public`:

| Field | Covers | Fresh install |
|---|---|---|
| `pricing` | unit price, currency, billing cycle, the spend tile | **off** |
| `renewals` | days until renewal per node, the next-renewal tile | **off** |
| `plans` | provider, plan and location line on each card | on |
| `benchmarks` | public YABS reports, addressed by hash | on |

Money and contract dates are opt-in: `data/inventory.example.json` ships with
`{"pricing": false, "renewals": false}`, so a first run never publishes what its
operator pays. An inventory written before this setting existed has no
`meta.public` key and keeps publishing everything — no install changes behaviour
on upgrade.

**Unpublished means absent, not hidden.** `publicNode()` nulls the fields out of
the payload, the totals drop the spend and renewal figures, and `/api/yabs/:hash`
returns 404 — a handle you cannot see is also a handle you cannot fetch. The
client reads `meta.show` so it removes the tiles and chips instead of rendering
"—", and always-private things (notes, nodes marked `hidden` in the console) stay
private regardless of these switches.

## Themes

A theme is a block of variables in `public/themes.css` plus one entry in
`THEME_FX` in `src/config.ts` (the id and its ambient effect). It can change **colour and structure** — nothing in `style.css`
hard-codes a hue, a radius or a border width, so a theme cannot break the grid.

| Theme | Feel | Structure | Background effect |
|---|---|---|---|
| `matrix` (default) | green phosphor | square, 1px rules, no shadow, CRT overlay | falling glyphs |
| `amber` | warm CRT | square-ish, 1px rules | falling glyphs, amber |
| `ice` | cool blueprint | 9px radius, soft drop shadow, no CRT | drifting radial glow (CSS) |
| `paper` | printed sheet, light | square, 2px rules, hard offset shadow | none — faint printed grid |
| `christmas` | evergreen + gold + berry red | 10px radius, soft shadow, garland rule under the masthead | falling snow |
| `plain-dark` | plain dark, neutral | 6px radius, 1px rules, no CRT, no glow | none |
| `plain-light` | plain light, neutral | 6px radius, 1px rules, soft 2px shadow, no CRT | none |

`plain-dark` and `plain-light` take their palette from Beszel itself — the same warm-neutral
light sheet, cool-neutral dark sheet, near-black ink and green/red/orange status
family (`internal/site/src/index.css` in the Beszel repo). Their accent is a muted
slate blue rather than a saturated one, and the masthead is ink, not a coloured
light: those two exist for people who want a dashboard, not a costume.

Every theme also defines `--up` / `--down` (plus `-rgb` twins): status is green and
red in every theme, each a shade that sits with that palette rather than the
theme accent — an amber theme must not turn "up" amber. Do not point status at
`--accent`/`--green`; those two are for chrome (prompt, links, focus).

What a theme may override:

```css
/* colour */        --bg --bg-2 --bg-3 --bg-rgb --panel --panel-solid --scrim --tip-bg
                    --accent-rgb --green --green-deep --up --up-rgb --down --down-rgb
                    --ink --dim --dimmer --line --line-hot
                    --amber --red --magenta --cyan --glow
/* structure */     --radius --line-w --card-shadow --crt-opacity
                    --well --well-soft --track-bg
```

`--accent-rgb` is a channel triple (`61, 255, 158`), so `--line`, `--line-hot`,
`--glow` and the meter gradients derive from a single value. `paper` reuses that
machinery to invert: ink accent on cream, `--crt-opacity: 0`, and a typographic
masthead (`.hero::before`) instead of the ASCII art.

`data-fx` on `<html>` names the ambient effect (`rain`, `snow`, or `none`);
`theme.js` sets it from the theme entry, and the canvas in `app.js` starts, stops
or switches to match. Snow and rain share one canvas and one palette read, so a
new effect only needs a draw loop.

Tooltips take their colours from the same block (`--tip-bg`, `--tip-ink`), which
is what keeps them readable on `paper` instead of ink-on-ink.

## License

MIT — see `LICENSE`.
