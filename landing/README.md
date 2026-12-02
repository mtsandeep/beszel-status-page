# project homepage

The project homepage: one static page, no build step, no framework, no dependency on the app.

```
index.html                     the page
style.css                      all of it — tokens, layout, responsive
beszel-status-page-logo.png    the logo — nav, favicon, social previews (RGBA, background cut out)
og.html                        source of the social preview card
og.png                         the card itself — 1200×630, what link previews show
shots/public.webp              the public page
shots/console.webp             operator console with every field
shots/settings.webp            settings and the visibility switches
shots/matrix.webp              the fleet in the matrix theme
shots/christmas.webp           the fleet in the christmas theme
```

Open `index.html` in a browser, or serve the folder. That's the whole workflow.

## Before you deploy

`index.html` points at the real deployment already, in two different roles:

| what | value |
|---|---|
| `rel="canonical"`, `og:url`, JSON-LD `url` | `https://beszel-status-page.e4dx.com/` |
| `og:image`, `twitter:image` | `…/og.png` on that same host |
| nav + hero "live demo" buttons | `https://vpsfx.11b.in` |

Forking it? Replace both hosts in one go:

```bash
sed -i \
  -e 's|https://beszel-status-page.e4dx.com|https://your.domain|g' \
  -e 's|https://vpsfx.11b.in|https://demo.your.domain|g' index.html
```

`og:image` and `twitter:image` must stay absolute — most scrapers drop relative ones. They point at `og.png`, the 1200×630 card described below.

## Regenerating the preview card

`og.png` is not a screenshot — it is `og.html` rendered at 1200×630. Edit the HTML (headline, chips, the sample node card), then render it at 1200×630 `deviceScaleFactor: 2` and downscale to 1200×630. Keep the headline at 46–48px and everything inside the card at 15px or larger: link previews render at roughly 500–600px wide, and anything smaller turns to grey mush.

## Deploy

Any static host works, because there is nothing to render server-side.

**Caddy** (auto-HTTPS, one file):

```caddyfile
status.example.com {
    root * /var/www/beszel-status-page
    file_server
}
```

**nginx**:

```nginx
server {
    listen 443 ssl http2;
    server_name status.example.com;
    root /var/www/beszel-status-page;

    location / {
        try_files $uri $uri/ =404;
    }
    location = /og.png {
        expires 7d;          # the only heavy asset
    }
}
```

Then `rsync -av landing/ server:/var/www/beszel-status-page/`.

**Cloudflare Pages / Netlify / GitHub Pages**: point the build at this folder, no build command, publish directory `landing`.

## Editing the copy

Three places: the hero (`h1`, `.lede`, `.hero-meta`), the three cards, and the run-it snippets. Keep it short — the page is a pitch, not documentation.

Screenshots are real captures: run the app in mock mode (`MOCK=1 bun server.ts`), shoot at 1440×N @2x, then resize to 1600px wide and save as WebP q88. Keep them free of real hostnames, notes and prices.
