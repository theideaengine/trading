# Trading desk - multi-stage build for Next.js 16.

FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS base
RUN apk upgrade --no-cache

# Stage 1: install dependencies
FROM base AS deps
WORKDIR /app
RUN apk add --no-cache libc6-compat
COPY package.json package-lock.json* ./
RUN npm ci

# Stage 2: build the application
FROM base AS builder
WORKDIR /app
ARG DATABASE_URL="postgresql://build:build@localhost:5432/build"
ENV DATABASE_URL=${DATABASE_URL}
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
RUN npm run build

# One-shot container that brings the database to the current version (docker/migrate.sh).
FROM base AS migrator
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json prisma.config.ts ./
COPY prisma ./prisma
COPY docker/migrate.sh ./docker/migrate.sh
USER node
CMD ["sh", "docker/migrate.sh"]

# Stage 3: production runtime
FROM base AS runner
# The runtime never calls npm: its bundled copy only adds findings to image scans.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /app
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs
# pdftotext for the broker PDF import
RUN apk add --no-cache poppler-utils
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma
# Defense-in-depth: remove any .env leaked into standalone output
RUN rm -f .env .env.*
# Journal screenshots live on the named volume mounted here (the root filesystem is read-only);
# a fresh volume copies this directory's ownership, so the app user can write to it.
RUN mkdir -p /app/data/journal && chown -R nextjs:nodejs /app/data
COPY docker/app.sh ./docker/app.sh
USER nextjs
EXPOSE 3000
# The health check is in docker-compose.yml.
CMD ["sh", "docker/app.sh"]
