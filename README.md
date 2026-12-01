# vpsfx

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
src/mock.ts            synthetic fleet for mock mode
src/routes/public.ts   /api/summary, /api/health, /api/yabs/:handle
src/routes/auth.ts     /api/login, /api/logout
src/routes/admin.ts    everything under /api/admin (session required)
public/                no build step: index.html, admin.html, app.js, admin.js, ytabs.js, style.css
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

## License

MIT — see `LICENSE`.
