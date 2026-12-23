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

## Connecting GitHub and Gitea

Use a **dedicated service account** for each provider, not a person's account, so the connection survives people leaving.

1. **Create a token.**
   - _Gitea:_ sign in as the service account, Settings → Applications → Generate token with read access to repositories, issues and organizations. (Gitea 28 also supports bot accounts.)
   - _GitHub:_ a fine-grained token with read access to metadata, pull requests, issues and commit statuses or checks for the repositories (or organization) you want. Fine-grained tokens expire, so note the date.
2. In Mastermind open **Administration → Git connections → Add connection**. Choose the provider, give the server address (`https://github.com` for GitHub.com), paste the token, and optionally limit it to some organizations.
3. Mastermind checks the token first and shows what the server really supports (for example that Gitea reports CI as commit statuses, not check runs). A rejected token is not saved.
4. Repositories appear in a minute. **Nothing syncs until you assign a repository to a division** (or switch its sync on). Assigning a primary division starts it. Watching divisions see the repository's work too.
5. Pull requests and issues show up in the division's tabs. People only see work from divisions they can see.

How it works: every synced repository is checked every `SYNC_INTERVAL_SECONDS` (default 120). The first sync imports every open item plus items closed in the last `SYNC_BACKFILL_DAYS` (default 90); later syncs fetch only what changed. If a provider limits requests, Mastermind waits for the reset and says so on the connection. A rejected token pauses the connection until you replace it. If a server is unreachable, the last data stays visible and the sync retries with a growing delay.

The server making these calls is your Mastermind API, so it must be able to reach the provider's address.

### Instant updates with webhooks (optional)

Without webhooks, changes show up within about two minutes. With them, within a second or two, and the polling slows to a safety check.

1. On the connection, press **Set up webhook**. Mastermind shows the payload URL, a secret and the list of events, **once**.
2. On GitHub or Gitea, add a webhook (repository or organization level) with that URL and secret, content type JSON, and those events.
3. The connection then shows "Receiving webhooks" with the time of the last one. If webhooks go quiet for ten minutes, polling returns to its normal speed by itself, so nothing is lost. A lost or repeated delivery is harmless: a webhook only tells Mastermind to re-read that repository, and each delivery is recorded once.

The provider must be able to reach your `PUBLIC_URL`. Gitea refuses to call private addresses unless its `[webhook] ALLOWED_HOST_LIST` setting allows them (for example `private` or the exact host). Mastermind rejects deliveries with a bad signature or for an unknown connection with the same answer, so the endpoint reveals nothing.

Once a day each repository gets a **full pass** that re-reads every open item; items that were deleted or moved upstream are hidden from the lists. If something looks wrong, "Sync now" on a repository forces a pass.

### Live updates in the browser

Open pages update by themselves: a small "Live" indicator in the header shows the connection. If it shows "Reconnecting", the lists still refresh every minute. Behind your own reverse proxy, make sure `/api/v1/stream` is not buffered or compressed (the bundled Caddy configuration already handles this).

## Conversations

- **Channels** hold messages (Markdown). Who can read and post follows the division and role rules: posting needs the `channel.post` permission in that channel's division, announcement channels need `announcement.publish`, and admin channels are visible only to people with the matching admin permission. A channel someone cannot see answers "not found", so its existence is not revealed.
- **Discuss** on any pull request or issue opens its one thread (created on first use). The thread starts with a summary card that stays current with the provider, and status changes (merged, closed, reopened, checks failing or passing again) are added as quiet system lines, but only for items someone has started a thread on.
- **Share to channel** puts the same thread into another channel; the conversation is never copied. People in that channel can read and reply, but see the item's details only if they could already see its repository.
- **Resolution and decision marks** are permanent: a marked reply cannot be removed, and a decision is also stored in its own record and audit log.
- **Escalate** needs a reason, an owner and a next action.
- **Request review and Assign** call GitHub or Gitea with the connection's **write token** (Git connections → edit → write token). Without one, the buttons are disabled and say why. The write token should belong to a service account allowed to request reviewers and edit assignees; the action is performed as that account and recorded in the audit log under the person who pressed the button. Mastermind asks for a person's username on the provider, since people do not yet have their provider logins linked.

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

| Variable                                                                                      | Notes                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_URL`                                                                                  | Required. Used for cookies, redirects and webhook URLs                                                                                                                                         |
| `DEFAULT_LOCALE`                                                                              | `en` or `ja`. First-run default; people can still choose                                                                                                                                       |
| `ORG_TIMEZONE`                                                                                | IANA name, default `UTC`. SLA deadlines show this zone                                                                                                                                         |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`                                                               | Bootstrap values for the first identity provider; more are managed in Admin. The client secret goes in `secrets/oidc_client_secret`. All three must be set together                            |
| `BOOTSTRAP_ADMIN_EMAIL`                                                                       | This email becomes Org Admin on first sign-in                                                                                                                                                  |
| `SYNC_INTERVAL_SECONDS`, `SYNC_SAFETY_INTERVAL_SECONDS`, `SYNC_BACKFILL_DAYS`, `SYNC_ENABLED` | How often repositories are checked (default 120 s, or 900 s while webhooks are arriving), how far back to import closed items (default 90 days), and a switch to turn the sync off on a worker |
| `SESSION_IDLE_HOURS`, `SESSION_ABSOLUTE_DAYS`                                                 | Sign-out after this much inactivity (default 8 hours) or this long in total (default 7 days). Disabling a person ends their sessions immediately                                               |
| `LOG_LEVEL`                                                                                   | `fatal` to `trace`, or `silent`. JSON logs go to stdout                                                                                                                                        |

### Identity provider

Any OIDC provider works. Register the redirect URI `<PUBLIC_URL>/api/v1/auth/oidc/<provider id>/callback`. The issuer URL must be exactly the address browsers see: do not use a container-internal host name.

### Identity provider on plain http

Production refuses `http://` identity providers, with the log line "only requests to HTTPS are allowed". The better fix is to serve the provider over HTTPS. If that is impossible and the network between Mastermind and the provider is one you fully control, set `OIDC_ALLOW_INSECURE_HTTP=true` in `.env` and recreate `api` and `worker`. The API then logs a warning at every start.

Be aware of what this gives up: the client secret and sign-in responses travel unencrypted, and anyone who can intercept traffic between Mastermind and the provider could substitute their own signing keys and sign in as any user, including an admin. Do not use it across the internet or a shared network.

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

| Symptom                                            | Check                                                                                                                                                                                               |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview shows "The API did not respond"           | `docker compose logs api`; usually invalid configuration, printed at start                                                                                                                          |
| Database shows running, migrations "Pending"       | `docker compose logs migrate`; the api reports not ready until every migration is applied                                                                                                           |
| `api` exits immediately                            | A required variable or secret is missing or malformed; the log lists each one                                                                                                                       |
| A connection shows "Token rejected"                | The token expired or lost access. Edit the connection and paste a new one; syncing resumes at once                                                                                                  |
| A card says "This connection has no write token"   | Add a write token on the connection. Review requests and assignments are the only actions that need it                                                                                              |
| A review request is "refused by the provider"      | The provider said no: for example the person is the author, or has no access to the repository. The message is the provider's own                                                                   |
| A webhook shows "Waiting for the first webhook"    | The provider cannot reach `PUBLIC_URL`, the secret differs, or (Gitea) its allowed-hosts setting blocks the address. Check the webhook's delivery log on the provider; a bad signature shows as 401 |
| The header shows "Reconnecting"                    | The browser lost the live stream. Usually a proxy is buffering `/api/v1/stream` or timing out idle connections                                                                                      |
| A repository is listed but nothing syncs           | It has no primary division yet. Assign one under Git connections                                                                                                                                    |
| Sign-in redirects back with "email already exists" | The same address signed in through a different provider. Linking by verified email is off by default; turn it on for that provider only if it verifies addresses                                    |
| Sign-in fails with an issuer error                 | `OIDC_ISSUER` does not match the issuer the provider reports, or a private CA is not trusted                                                                                                        |
