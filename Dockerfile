# syntax=docker/dockerfile:1
FROM oven/bun:1-alpine

WORKDIR /app

COPY package.json ./
RUN bun install --production

COPY server.ts ./
COPY src ./src
COPY public ./public
# assign-all.ts is referenced by the console's "0 systems" hint, so it ships too
COPY scripts ./scripts
COPY data/inventory.example.json ./data/inventory.example.json

# inventory lives on the volume below, never in the image
ENV NODE_ENV=production \
    PORT=4317 \
    DATA_DIR=/data
RUN mkdir -p /data && chown bun:bun /data
VOLUME ["/data"]
USER bun

EXPOSE 4317

# no curl in the image, so the health check uses bun
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["bun", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 4317) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["bun", "server.ts"]
