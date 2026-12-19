# Operations guide

## First start

1. `cp .env.example .env` and set `PUBLIC_URL` (the address people use) and `SITE_ADDRESS` (a host name for automatic HTTPS, or `http://localhost` for a local trial).
2. `./scripts/init-secrets.sh` creates the files in `./secrets`: database password, database URL, the master encryption key and an empty OIDC client secret.
3. `docker compose up -d --build`. Order is handled for you: the database starts, `migrate` applies migrations and exits, then `api` and `worker` start, then the proxy.
4. Check `docker compose ps` (everything healthy) and open `PUBLIC_URL`. The overview page shows API, database and migration status.

**Back up `secrets/master_key` somewhere separate from the database backups.** It encrypts the stored provider tokens. Losing it means re-entering every token.

## Signing in for the first time

1. Set up an OpenID Connect provider (Gitea 28 can act as one; Keycloak, Authentik and others work too). Register the redirect URI `<PUBLIC_URL>/api/v1/auth/oidc/default/callback`.
2. Put the issuer URL and client ID in `.env` (`OIDC_ISSUER`, `OIDC_CLIENT_ID`), the client secret in `secrets/oidc_client_secret`, and your own email in `BOOTSTRAP_ADMIN_EMAIL`.
3. `docker compose up -d`. On first start the API creates a provider called "Single sign-on" from those values.
4. Open `PUBLIC_URL` and sign in. The bootstrap email becomes **Org Admin** on its first verified sign-in. Everyone else who signs in becomes a **Member** (change this default role in settings later).
5. In **Administration → Sign-in providers** you can add more providers, test a connection, or switch providers. After that the `OIDC_*` variables are ignored.

If you are locked out, run this on the server (the person must have signed in once):

```sh
docker compose run --rm api node dist/admin-cli.js grant-admin someone@example.com
```

There is no password back door.

## Services

| Service | Purpose                                                                             |
| ------- | ----------------------------------------------------------------------------------- |
| proxy   | Caddy. TLS, and one origin: `/` to web, `/api` to api, `/webhooks` to api           |
| web     | nginx serving the built app; writes runtime settings from `DEFAULT_LOCALE` at start |
| api     | HTTP API, server-sent events, webhook ingress (`ROLE=api`)                          |
| worker  | Background jobs (`ROLE=worker`). Has no HTTP port                                   |
| migrate | One-shot: applies database migrations, then exits. api and worker wait for it       |
| db      | PostgreSQL 17, data in the `pgdata` volume, reachable only on the internal network  |
| backup  | Dumps the database about every 24 hours                                             |

## Configuration

Set in `.env`; secrets come from files (`*_FILE` variables) and are never plain environment values. The API validates everything at start and refuses to run on invalid values, printing each problem.

| Variable                                      | Notes                                                                                                                                                               |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_URL`                                  | Required. Used for cookies, redirects and webhook URLs                                                                                                              |
| `DEFAULT_LOCALE`                              | `en` or `ja`. First-run default; people can still choose                                                                                                            |
| `ORG_TIMEZONE`                                | IANA name, default `UTC`. SLA deadlines show this zone                                                                                                              |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`               | Bootstrap values for the first identity provider; more are managed in Admin. The client secret goes in `secrets/oidc_client_secret`. All three must be set together |
| `BOOTSTRAP_ADMIN_EMAIL`                       | This email becomes Org Admin on first sign-in                                                                                                                       |
| `SESSION_IDLE_HOURS`, `SESSION_ABSOLUTE_DAYS` | Sign-out after this much inactivity (default 8 hours) or this long in total (default 7 days). Disabling a person ends their sessions immediately                    |
| `LOG_LEVEL`                                   | `fatal` to `trace`, or `silent`. JSON logs go to stdout                                                                                                             |

### Identity provider

Any OIDC provider works. Register the redirect URI `<PUBLIC_URL>/api/v1/auth/oidc/<provider id>/callback`. The issuer URL must be exactly the address browsers see: do not use a container-internal host name.

### Private certificate authority

If Gitea or your identity provider uses a private CA, mount the CA bundle into `api` and `worker` and set `NODE_EXTRA_CA_CERTS` to its path.

### Reaching Gitea and GitHub

`api` and `worker` need outbound access to your Gitea URL and to the GitHub API (network `egress`). For webhooks, Gitea must reach the proxy. Gitea blocks webhooks to internal addresses by default: check its webhook allowed-hosts setting for your version. If webhooks are not possible, polling covers everything with a longer delay.

## Upgrade

```sh
git pull
docker compose up -d --build
```

`migrate` runs first. Migrations only move forward and are written so the previous version keeps working during a rollout. To roll back, deploy the previous images; if a migration cannot be undone, restore from backup.

## Backups

The `backup` service writes custom-format dumps to `./backups` (`BACKUP_DIR`): 14 daily and 8 weekly (Sunday) by default.

Restore into an empty database:

```sh
docker compose stop api worker
docker compose exec -T db dropdb -U mastermind mastermind
docker compose exec -T db createdb -U mastermind mastermind
docker compose exec -T db pg_restore -U mastermind -d mastermind --no-owner < backups/daily/mastermind-YYYYMMDDTHHMMSSZ.dump
docker compose up -d
```

Practise a restore before you need one.

## Troubleshooting

| Symptom                                            | Check                                                                                                                                                            |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview shows "The API did not respond"           | `docker compose logs api`; usually invalid configuration, printed at start                                                                                       |
| Database shows running, migrations "Pending"       | `docker compose logs migrate`; the api reports not ready until every migration is applied                                                                        |
| `api` exits immediately                            | A required variable or secret is missing or malformed; the log lists each one                                                                                    |
| Sign-in redirects back with "email already exists" | The same address signed in through a different provider. Linking by verified email is off by default; turn it on for that provider only if it verifies addresses |
| Sign-in fails with an issuer error                 | `OIDC_ISSUER` does not match the issuer the provider reports, or a private CA is not trusted                                                                     |
