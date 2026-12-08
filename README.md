# beszel-status-page

A public status page and a private operator console for a small [Beszel](https://beszel.dev)-monitored fleet: live uptime, load and disk from Beszel on the public side, plus the price, renewal date, provider and purpose Beszel never tracked.

Docker image `mtsandeep/beszel-status-page` · project homepage <https://beszel-status-page.e4dx.com> · live demo <https://vpsfx.11b.in>

<img src="landing/og.png" alt="beszel status page — a public page for your Beszel fleet, with a node card showing cpu, mem, disk, price and renewal" width="760">

> **Not affiliated with Beszel.** This is an independent, community-made front end: not official, not endorsed by, and not maintained by the Beszel project or its authors, and it makes no claim of any kind to the name, trademark, logo or copyright of Beszel. All credit for the hub, the agents, the API and the documentation belongs to its authors at <https://github.com/henrygd/beszel>.

## What it does

- **A public page** at `/` — one card per box with uptime, CPU, memory, disk and renewal countdown, plus the provider, price and purpose you choose to publish. A sortable table view is one click away when you would rather read columns.
- **What is wrong, at a glance** — an alert bar under the fleet title counts the boxes that are down or in error and narrows the page to them in one click. While everything is up, it is not there.
- **Groups** — put boxes in public groups, which every visitor sees, or private ones, which only you see while logged in to the console. Click a group to cluster the fleet by it.
- **A console** at `/admin` — edit every field, keep timestamped notes per node, paste YABS benchmark reports, sync the fleet from Beszel.
- **Optional scheduled refresh** — every 5–1440 minutes from settings: updates specs and the last-known reading of **existing** linked nodes, never adds or removes servers.
- **No database** — the app reads Beszel over its API and keeps everything else in `data/inventory.json`, so your fleet is a file you can diff.

## Before you start

1. **A Beszel hub you can reach** — this app only reads from it, and never writes to it.
2. **A read-only user on that beszel hub** — the systems you want to publish get assigned to it. Create it in the beszel hub's dashboard, or have the app's settings page create it for you (see [Connecting Beszel](#connecting-beszel)).

No beszel hub yet? Leave `BESZEL_URL` empty or run with `MOCK=1`: the app starts with a synthetic ten-box fleet so you can see the layout without one.

## Run

```bash
docker run -d --name beszel-status-page -p 4317:4317 \
  -v bsp-data:/data \
  -e BESZEL_URL=https://beszel.example.com \
  -e BESZEL_IDENTITY=beszel-readonly@example.com \
  -e BESZEL_PASSWORD='change-me-readonly-password' \
  -e ADMIN_PASSWORD='change-me-admin-password' \
  -e SESSION_SECRET='change-me-session-secret' \
  mtsandeep/beszel-status-page:latest
```

The three secrets are placeholders, and anything that starts with `change-me` counts as unset. `ADMIN_PASSWORD` is **required** — the app refuses to start without a real one and prints a suggestion — and `SESSION_SECRET` is optional: left unset, one is generated per run, so a restart logs you out.

Quote the values, and move them into `.env` with `--env-file .env` for anything long-lived: `-e` values are visible in `docker inspect` and in your shell history. The same values work in `compose.yaml`, which uses `env_file: .env` and `docker compose up -d`.

Without Docker: `cp .env.example .env`, set `ADMIN_PASSWORD`, then `bun server.ts` (Bun 1.1+, no dependencies, no build step) on <http://localhost:4317>. `bun scripts/smoke.ts` walks every endpoint end to end while the server is running; it needs the same `ADMIN_PASSWORD` in your environment.

## Connecting Beszel

`BESZEL_IDENTITY` / `BESZEL_PASSWORD` must be a **read-only** hub user, not your admin login. `/admin/settings` → **Configure Beszel hub** → `set up` does it in four steps: sign in as the superuser, pick or create the read-only user, tick the systems it may see, then copy the two `.env` lines.

It needs the beszel hub's superuser login, which is usually the first account you created. Credentials are used per request and never stored, and the tick list is that user's exact set — unticking a system revokes it.

By hand, in the PocketBase panel at `/_/` on your hub: create a user with role **Read only**, then open each system you want to share → the `users` field → **Open picker**. Put its address and password in `.env` and restart.

## Details

Architecture, the project layout, data files, settings, what the public page may show, themes and the release workflow all live in [ARCHITECTURE.md](ARCHITECTURE.md).

## License

MIT — see `LICENSE`.
