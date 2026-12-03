# beszel status page

A public status page and a private operator console for a small [Beszel](https://beszel.dev)-monitored fleet. Live uptime, load and disk come from Beszel; the price, renewal date, provider and purpose come from one JSON file you edit in the console.

* **A public page** at `/` — one card per box with uptime, CPU, memory, disk and renewal countdown.
* **A console** at `/admin` — edit every field, keep timestamped notes, paste YABS benchmark reports, sync the fleet from Beszel.
* **No database** — the whole fleet is a single `inventory.json` on a volume.

Project homepage: <https://beszel-status-page.e4dx.com> · Live demo: <https://vpsfx.11b.in> · Source: <https://github.com/mtsandeep/beszel-status-page>

## Quick start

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

Public page at <http://localhost:4317>, console at <http://localhost:4317/admin>. For a permanent install put those values in `.env` with `--env-file .env` instead of `-e`: `-e` values are visible in `docker inspect` and in your shell history.

No Beszel hub yet? Start it with `-e MOCK=1` and no other variables — it runs on a synthetic ten-box fleet so you can see the layout.

## Environment

* `BESZEL_URL` — your Beszel hub's base URL, e.g. `https://beszel.example.com`. Empty means mock mode.
* `BESZEL_IDENTITY` / `BESZEL_PASSWORD` — a **read-only** Beszel user, not your admin login.
* `ADMIN_PASSWORD` — password for `/admin`. Default `changeme`, so set it.
* `SESSION_SECRET` — signs the session cookie. Any long random string; rotating it logs every operator out.
* `PORT` — default `4317`.
* `DATA_DIR` — default `/data`, which is where the volume mounts.
* `MOCK=1` — synthetic fleet, for a look without a hub.
* `FX=off` — skip the daily reference-rate fetch; totals convert from the built-in table instead.

## Volume

Everything you edit lives in `/data`:

* `/data/inventory.json` — nodes, prices, renewals, notes and settings
* `/data/yabs.json` — benchmark reports

Mount a named volume (`-v bsp-data:/data`) or a host path. The folder is seeded on first run, so an empty volume is fine. Back up that one directory and you have backed up the app.

## Images and tags

`linux/amd64` and `linux/arm64`. Every release publishes `latest`, the version tags `1.2.3` and `1.2`, and `sha-<short>` for its commit. Pin a version in production:

```bash
docker run -d -p 4317:4317 -v bsp-data:/data --env-file .env mtsandeep/beszel-status-page:1.2.3
```

## The read-only user

`BESZEL_IDENTITY` must be a Beszel user with the **Read only** role, and the systems you want to publish must be assigned to it. Create it in the Beszel hub's dashboard, or let the app do it: `/admin/settings` → **Configure Beszel hub** → `set up` creates the user, shares the systems you tick, and prints the two `.env` lines.

Publishing money and contract dates is opt-in in `/admin/settings`: a fresh install shows metrics and specs only.

## Links

* Source and full documentation: <https://github.com/mtsandeep/beszel-status-page>
* Architecture, themes and data files: <https://github.com/mtsandeep/beszel-status-page/blob/main/ARCHITECTURE.md>
* Beszel itself: <https://beszel.dev>

**Not affiliated with Beszel.** This is an independent, community-made front end — not official, not endorsed by, and not maintained by the Beszel project or its authors, and it makes no claim of any kind to the name, trademark, logo or copyright of Beszel. All credit for the hub, the agents, the API and the documentation belongs to its authors.

MIT licensed.
