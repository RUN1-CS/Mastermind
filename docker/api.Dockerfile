# syntax=docker/dockerfile:1
# Build context: the repository root (the contracts package is bundled into the API).
# One image serves three roles: api, worker and the one-shot migrate job (see compose.yaml).
ARG NODE_IMAGE=node:24-slim

FROM ${NODE_IMAGE} AS base
ARG PNPM_VERSION=12.29.0
ENV PNPM_HOME=/pnpm
ENV PATH=/pnpm:$PATH
RUN npm install -g pnpm@${PNPM_VERSION}
WORKDIR /repo

# Workspace manifests first, so dependency layers are cached until a manifest changes.
FROM base AS manifests
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/contracts/package.json packages/contracts/
COPY server/package.json server/
COPY web/package.json web/

FROM manifests AS build-deps
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile --filter mastermind-api...

FROM build-deps AS build
COPY packages/contracts packages/contracts
COPY server server
RUN pnpm --filter mastermind-api build-only

# Production dependencies only. The contracts package is a devDependency because it is bundled.
FROM manifests AS prod-deps
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile --prod --filter mastermind-api...

FROM ${NODE_IMAGE} AS runtime
ARG APP_VERSION=0.0.0-dev
ENV NODE_ENV=production \
    APP_VERSION=${APP_VERSION} \
    ROLE=api \
    PORT=3000
WORKDIR /repo/server
COPY --from=prod-deps --chown=node:node /repo/node_modules /repo/node_modules
COPY --from=prod-deps --chown=node:node /repo/server/node_modules ./node_modules
COPY --from=build --chown=node:node /repo/server/dist ./dist
COPY --chown=node:node server/migrations ./migrations
COPY --chown=node:node server/package.json ./package.json
USER node
EXPOSE 3000
# Liveness only: readiness (database and migrations) is /api/v1/ready. The worker role has no HTTP port.
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]
