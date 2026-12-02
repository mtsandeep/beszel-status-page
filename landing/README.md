# landing

The project's marketing page: one static page, no build step, no framework, no
dependency on the app. Four files and a screenshot.

```
index.html                     the page
style.css                      all of it — tokens, layout, responsive
beszel-status-page-logo.png    the logo — nav, favicon, social previews (RGBA, background cut out)
shots/public.webp              the public page
shots/console.webp             operator console with every field
shots/settings.webp            settings and the visibility switches
shots/matrix.webp              the fleet in the matrix theme
shots/christmas.webp           the fleet in the christmas theme
```

Open `index.html` in a browser, or serve the folder. That's the whole workflow.

## Before you deploy

Everything that needs your domain uses the same placeholder, so one replace does it:

```bash
sed -i 's|https://status.example.com|https://your.domain|g' index.html
```

That covers `rel="canonical"`, `og:url`, `og:image` / `twitter:image` (they must
be absolute), the `url` in the JSON-LD block, and the two "live demo" buttons.
`og:image` points at `shots/public.webp` (1600×1089); swap in a 1200×630 crop if
you want the ideal link-preview ratio. Nothing else needs editing.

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
    location = /preview.png {
        expires 7d;          # the only heavy asset
    }
}
```

Then `rsync -av landing/ server:/var/www/beszel-status-page/`.

**Cloudflare Pages / Netlify / GitHub Pages**: point the build at this folder,
no build command, publish directory `landing`.

## Editing the copy

Three places: the hero (`h1`, `.lede`, `.hero-meta`), the three cards, and the
run-it snippets. Keep it short — the page is a pitch, not documentation.

Screenshots are real captures: run the app in mock mode (`MOCK=1 bun server.ts`),
shoot at 1440xN @2x, then resize to 1600px wide and save as WebP q88. Keep them
free of real hostnames, notes and prices.
