# Mastermind

A Teams-style workspace for an IT organization: division hubs, channels and threads around pull requests, issues, security alerts and metrics from GitHub and Gitea. English and Japanese.

The full design is in the design specification document. This repository contains **Phase 0 (foundation)**, **Phase 1 (sign-in, access and organization)** and **Phase 2 (Git connections)** and **Phase 3 (webhooks and live updates)** and **Phase 4 (conversations)**: OIDC sign-in with cookie sessions, roles and permissions, configurable divisions and channels seeded with defaults, the app shell with command palette, and the admin screens for them. Phase 2 adds GitHub and Gitea connections with a token vault and capability probing, polling sync, and real pull request and issue lists per division. Phase 3 adds optional webhooks (a verified delivery makes the worker re-read that repository within seconds), a daily full reconciliation, and live updates in the browser over server-sent events. Phase 4 adds channel messages, one thread per pull request or issue with a live summary card, sharing a thread into other channels, permanent decision and resolution marks, escalation, and request-review and assign actions that call the provider. Dashboards and metrics, signals, and notifications come in later phases.

## Layout

| Path                  | What it is                                                                                          |
| --------------------- | --------------------------------------------------------------------------------------------------- |
| `web/`                | Vue 3 + TypeScript + Vite + Tailwind v4 app (`mastermind-web`)                                      |
| `server/`             | Hono + PostgreSQL API, worker and migration job (`mastermind-api`)                                  |
| `packages/contracts/` | Zod schemas and types shared by both: normalized entities, entity IDs, capability flags, API errors |
| `docker/`             | Dockerfiles, nginx and Caddy config, backup script                                                  |
| `compose.yaml`        | Production stack. `compose.dev.yaml`: database (and optional Keycloak) for development              |
| `.github/`, `.gitea/` | CI for GitHub and Gitea Actions, reviewer checklists, issue and PR templates                        |
| `docs/operations.md`  | Deploying, configuring, upgrading, backing up                                                       |

## Develop

Requirements: Node 22.18+ or 24.12+, pnpm 12, Docker (for the database).

```sh
pnpm install
cp .env.example .env            # then set DATABASE_URL and MASTER_KEY, see below
docker compose -f compose.dev.yaml up -d db
pnpm --filter mastermind-api migrate
pnpm dev:api                    # http://localhost:3000/api/v1/health
pnpm dev:web                    # proxies /api to the API
```

Development values for `.env`:

```sh
PUBLIC_URL=http://localhost:5173
DATABASE_URL=postgres://mastermind:mastermind@localhost:5432/mastermind
MASTER_KEY=$(openssl rand -base64 32)
```

Run the database-backed tests too by pointing at any PostgreSQL where you can create databases (each test file makes and drops its own):

```sh
TEST_DATABASE_URL=postgres://mastermind:mastermind@localhost:5432/postgres pnpm test
```

Without `TEST_DATABASE_URL` those tests are skipped. Tests against a real Gitea also run when `TEST_GITEA_URL` and `TEST_GITEA_TOKEN` are set; `scripts/seed-test-gitea.sh` prepares a fresh Gitea with the data they expect. Sign-in is tested against a built-in mock identity provider that signs real ID tokens.

Checks (also run in CI):

```sh
pnpm type-check && pnpm test && pnpm build
```

## Deploy

```sh
cp .env.example .env            # set PUBLIC_URL and SITE_ADDRESS
./scripts/init-secrets.sh
docker compose up -d --build
```

See `docs/operations.md`.

## Conventions

- **Server code uses erasable TypeScript only** (no enums, namespaces or constructor parameter properties) because development runs through Node's native type stripping. Relative imports include the `.ts` extension.
- **Everything visual is a token** in `web/src/styles/tokens.css`. Custom CSS can rely only on those variables, the `data-mm`, `data-theme`, `data-density`, `data-division` and `data-severity` attributes, and `mm-` class names.
- **Every user-facing string exists in `en` and `ja`.** `web/src/locales/__tests__/parity.spec.ts` fails the build if a key or placeholder is missing.
- **Entity IDs are `provider:repoId:number`** and are only created through `makeEntityId` in the contracts package.

## CI

`.github/workflows` (GitHub) runs type-checks, tests (with PostgreSQL), lint, dependency and architecture policy, a dependency audit, migrations applied twice against a real database, and Docker image builds, then posts a reviewer checklist on pull requests. `.gitea/workflows/ci.yaml` runs the same core checks on Gitea Actions. Locally: `pnpm lint`, `pnpm check:architecture`, `pnpm check:dependencies`.
