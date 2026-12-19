# syntax=docker/dockerfile:1
# Build context: the repository root.
ARG NODE_IMAGE=node:24-slim
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:stable-alpine

FROM ${NODE_IMAGE} AS build
ARG PNPM_VERSION=12.29.0
ENV PNPM_HOME=/pnpm
ENV PATH=/pnpm:$PATH
RUN npm install -g pnpm@${PNPM_VERSION}
WORKDIR /repo
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/contracts/package.json packages/contracts/
COPY server/package.json server/
COPY web/package.json web/
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile --filter mastermind-web...
COPY packages/contracts packages/contracts
COPY web web
RUN pnpm --filter mastermind-web build-only

FROM ${NGINX_IMAGE} AS runtime
COPY docker/web/nginx.conf /etc/nginx/conf.d/default.conf
# Runs at container start: writes /tmp/config.json from environment variables.
COPY --chmod=755 docker/web/entrypoint.sh /docker-entrypoint.d/40-runtime-config.sh
COPY --from=build /repo/web/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:8080/ || exit 1
