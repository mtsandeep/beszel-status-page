# syntax=docker/dockerfile:1
FROM oven/bun:1-alpine

WORKDIR /app

# no runtime dependencies today — the step is here so adding one later just works
COPY package.json ./
RUN bun install --production

COPY server.ts ./
COPY src ./src
COPY public ./public
COPY scripts ./scripts
COPY data/inventory.example.json ./data/inventory.example.json

# the operator's inventory lives on a volume, never inside the image
ENV NODE_ENV=production \
    PORT=4317 \
    DATA_DIR=/data
RUN mkdir -p /data && chown bun:bun /data
VOLUME ["/data"]
USER bun

EXPOSE 4317

# the app answers /api/health itself, so the check needs no curl in the image
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["bun", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 4317) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["bun", "server.ts"]
