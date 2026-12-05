# syntax=docker/dockerfile:1

# ---- Stage 1: build the shared package, the API and the Expo Web export ----
FROM node:22-alpine AS builder

RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /repo

ENV CI=1 \
    EXPO_NO_TELEMETRY=1

# Manifests first, so dependency installation is cached independently of source changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/app/package.json apps/app/
RUN pnpm install --frozen-lockfile

COPY . .

RUN pnpm --filter @wine-stewart/shared build \
 && pnpm --filter @wine-stewart/api build \
 && pnpm --filter @wine-stewart/app exec expo export --platform web --output-dir dist \
 && node apps/app/scripts/inject-pwa.mjs

# ---- Stage 2: runtime image with production dependencies only ----
FROM node:22-alpine AS runner

LABEL org.opencontainers.image.title="Wine Stewart" \
      org.opencontainers.image.licenses="AGPL-3.0-or-later" \
      org.opencontainers.image.source="https://github.com/Xinil/wine-stewart"

RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

ENV NODE_ENV=production \
    API_PORT=4000 \
    STATIC_WEB_DIR=/app/apps/app/dist \
    RUN_MIGRATIONS=true

# Production install for the API and its workspace dependency (shared needs its own zod link).
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/app/package.json apps/app/
RUN pnpm install --prod --frozen-lockfile --filter @wine-stewart/api --filter @wine-stewart/shared \
 && pnpm store prune

# Runtime artifacts: compiled code, SQL migrations, the static web bundle and the licence
# that the AGPL requires us to convey with every distributed copy of the image.
COPY LICENSE LICENSE
COPY --from=builder /repo/packages/shared/dist packages/shared/dist
COPY --from=builder /repo/apps/api/dist apps/api/dist
COPY --from=builder /repo/apps/api/drizzle apps/api/drizzle
COPY --from=builder /repo/apps/app/dist apps/app/dist

WORKDIR /app/apps/api
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 CMD node -e "fetch('http://127.0.0.1:' + (process.env.API_PORT || 4000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

USER node
CMD ["node", "dist/server.js"]
