# Production hardening

What a public deployment of bananasplit should have in place (bananasplit#48), what the image
already does, and where each item is checked. Settings come from environment variables
(`.env.example`, applied by `hooks/settings.pb.js` on every boot) or from migrations; none of it
needs the admin UI.

## Checklist

| Item                                                                                   | Where                                                   | Verified by                                                |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------- |
| Rate limits on auth, password reset, verification, e-mail change, sign-up              | `migrations/1796824000_users_setup.js`                  | `hardening.test.ts` (password reset, verification)         |
| Rate limit on invite preview and join                                                  | `migrations/1796900000_invite_rate_limit.js`            | `invite.test.ts` ("invite rate limit")                     |
| Rate limit on document uploads                                                         | `migrations/1796950000_hardening.js`                    | `hardening.test.ts` ("applies the upload rule")            |
| Rate limit on AI routes                                                                | `migrations/1797400000_ai_rate_limit.js`                | `receipt.test.ts` ("rate limit")                           |
| Request bodies of the app's own routes limited to 1 MiB (24 MiB for the Spliit import) | `hooks/security.pb.js`, `hooks/lib/security-headers.js` | `hardening.test.ts` ("request body limit"), unit tests     |
| Client IP from a trusted proxy header (`TRUSTED_PROXY_HEADERS`)                        | `hooks/settings.pb.js`                                  | `hardening.test.ts` ("trusted proxy headers")              |
| No cross-origin API access by default (`CORS_ORIGINS`)                                 | `docker-entrypoint.sh`                                  | image smoke test in `.github/workflows/docker.yml`         |
| Security headers and a Content-Security-Policy                                         | `hooks/security.pb.js`                                  | `hardening.test.ts`, unit tests, SPA run in Chrome         |
| HSTS when served over HTTPS (`FORCE_HSTS`)                                             | `hooks/security.pb.js`                                  | `hardening.test.ts` ("FORCE_HSTS")                         |
| Admin UI restricted at the proxy, controls hidden (`HIDE_ADMIN_CONTROLS`)              | this document, `hooks/settings.pb.js`                   | `hardening.test.ts` (settings from the environment)        |
| First superuser from the environment (`SUPERUSER_EMAIL`, `SUPERUSER_PASSWORD`)         | `hooks/settings.pb.js`                                  | `hardening.test.ts` ("first-run superuser")                |
| Scheduled backups, optional S3 (`BACKUP_*`), manual backup, restore                    | `hooks/settings.pb.js`, `scripts/backup.sh`             | `hardening.test.ts`; restore run by hand against the image |
| Log retention (`LOGS_MAX_DAYS`, default 7), batch API off                              | `migrations/1796950000_hardening.js`                    | `hardening.test.ts` ("deliberate defaults")                |
| Container runs as a non-root user, volume ownership handled                            | `Dockerfile`, `docker-entrypoint.sh`                    | image smoke test, run by hand with a root-owned bind mount |
| Health check, restart policy, `no-new-privileges`, optional read-only rootfs           | `Dockerfile`, `compose.yml`                             | image smoke test; read-only run by hand                    |
| Production dependency audit, image vulnerability scan                                  | `.github/workflows/ci.yml`, `nightly.yml`, `docker.yml` | CI                                                         |

## Behind a reverse proxy

TLS, compression and public exposure belong to the proxy. Two things must be configured:

1. **The client IP.** PocketBase takes it from the connection, so behind a proxy every request
   comes from the proxy and **all users share one rate-limit bucket**. Set the proxy header in the
   admin UI (Settings, Application) or with `TRUSTED_PROXY_HEADERS` to the header your proxy sets (`X-Forwarded-For`, `X-Real-IP`,
   `CF-Connecting-IP`, comma-separated). Only do so if the proxy overwrites that header on every
   request; otherwise a client can invent its own address and dodge every limit.
2. **HTTPS.** Set the application URL (admin UI, or `APP_URL`) to the public `https://` URL and `FORCE_HSTS=true`. HSTS is one year
   without `includeSubDomains` or `preload`; add those at the proxy if you want them.

Restrict the admin UI and its API to your own network at the proxy. Caddy:

```
example.com {
	@admin {
		path /_/* /api/collections/_superusers/*
		not remote_ip 192.168.0.0/16 10.0.0.0/8
	}
	respond @admin 403
	reverse_proxy bananasplit:8090
}
```

nginx:

```
location ~ ^/(_/|api/collections/_superusers/) {
	allow 192.168.0.0/16;
	deny all;
	proxy_pass http://bananasplit:8090;
}
```

PocketBase can do the same itself: "Superuser IPs" in the admin UI's settings
(`settings.superuserIPs`) refuses superuser sign-in from other addresses. It is not set from the
environment because a wrong value locks you out.

## First run and the admin UI

- Set `SUPERUSER_EMAIL` and `SUPERUSER_PASSWORD` for the first start. They create a superuser only
  when the database has none, and never change an existing account, so remove the password from
  the environment afterwards. Without them, create one with the link PocketBase prints in the
  logs, or `docker compose exec bananasplit /pb/pocketbase superuser upsert EMAIL PASSWORD --dir=/pb/pb_data`.
- `HIDE_ADMIN_CONTROLS=true` (compose default) hides the collection editor. The image runs without
  automigrate, so a schema change made in the admin UI is not in `migrations/` and a fresh deploy
  would not have it. Set it to `false` to use the editor for a one-off look.

## Rate limits

PocketBase limits per IP, and the first matching rule applies, so specific rules come first.

| Rule                                                                      | Limit              |
| ------------------------------------------------------------------------- | ------------------ |
| `*:auth` (every sign-in method)                                           | 10 per minute      |
| `*:authRefresh`                                                           | 30 per minute      |
| `*:requestVerification`, `*:requestPasswordReset`, `*:requestEmailChange` | 5 per 10 minutes   |
| `*:confirmVerification`, `*:confirmPasswordReset`, `*:confirmEmailChange` | 20 per 10 minutes  |
| `users:create` (sign-up, guests)                                          | 10 per hour        |
| `/api/bananasplit/ai/` (AI routes)                                        | 10 per 10 minutes  |
| `/api/bananasplit/invite/` (preview and join)                             | 30 per minute      |
| `expense_documents:create` (receipt uploads)                              | 60 per 10 minutes  |
| `*:create` (every other create)                                           | 20 per 5 seconds   |
| `/api/batch`                                                              | 3 per second       |
| `/api/` (everything else)                                                 | 300 per 10 seconds |

Superusers are never limited. The `/api/batch` endpoint is switched off (the app does not use it).

**AI routes.** The routes under `/api/bananasplit/ai/` (receipt reading today, bananasplit#90
next) call a paid service, so they share one rule, placed **before** `/api/`
(`1797400000_ai_rate_limit.js`). A new AI route lives under that path and needs no migration of
its own. The routes also refuse unverified accounts and anyone who cannot change the group.

## Request size

- The app's own JSON routes (`/api/bananasplit/...`, POST/PUT/PATCH) accept at most 1 MiB and need
  a `Content-Length`: 413 and 411 otherwise. Real bodies are a few kilobytes. The one exception is
  the Spliit import (`/api/bananasplit/groups/import`), which takes a whole export: 24 MiB.
- Receipts go through the collection API, which limits them per field (10 MiB per image).
- Other PocketBase endpoints keep their own limits.

## Cross-origin requests

The app and its API share an origin, so nothing needs CORS. PocketBase answers every origin by
default; the image's entrypoint starts it with an origin that cannot exist instead. To let another
site call the API (an integration running in a browser), set `CORS_ORIGINS` to a comma-separated
list of origins.

## Headers

Every response carries `X-Content-Type-Options: nosniff`, `Referrer-Policy:
strict-origin-when-cross-origin`, `Permissions-Policy` (camera for this origin only, for receipt
capture; microphone, geolocation and payment off) and `X-Frame-Options: DENY`.

The app's pages get a Content-Security-Policy (`hooks/lib/security-headers.js`): everything from
this origin, images also from `blob:` and `data:`, no plugins, no framing, no base-tag or form
hijacking. SvelteKit starts the app from an inline script whose text changes with each build; the
hook hashes the inline scripts of every `.html` file at the top of the public directory (the shell, `offline.html`, the prerendered `landing.html`) and names the hashes, so
`script-src` never needs `'unsafe-inline'`. Inline **styles** are allowed because the UI library
positions popovers with style attributes. API responses get `default-src 'none'`. The admin UI
under `/_/` keeps PocketBase's own policy, and uploaded files (`/api/files/`) get PocketBase's file policy (`default-src 'none'; ... sandbox`), so a receipt opened directly cannot run anything.

zod is told not to probe for `eval` (`src/lib/zod-config.ts`), which the policy forbids and which
would be reported as a violation on every page load. After changing the front end, load the built
app with `npm run build` and PocketBase's `--publicDir=build` and watch the browser console for
"Refused to ..." messages.

## Backups

Scheduled backups are PocketBase's own. Set the schedule (Settings, Backups, or `BACKUP_CRON`,
for example `0 3 * * *`) and how many to keep (`BACKUP_MAX_KEEP`); they are zip files of the whole data directory in `pb_data/backups`, or in an
S3 bucket when `BACKUP_S3_BUCKET`, `BACKUP_S3_REGION`, `BACKUP_S3_ENDPOINT`,
`BACKUP_S3_ACCESS_KEY` and `BACKUP_S3_SECRET` are set (`BACKUP_S3_FORCE_PATH_STYLE=true` for MinIO
and similar). A backup on the same disk as the data does not survive losing the disk: copy them
off the machine or use S3.

**Volume layout.** Everything that matters is in the one volume mounted at `/pb/pb_data`:
`data.db` (records), `auxiliary.db` (logs), `storage/` (uploaded receipts), `backups/`. Hooks and
migrations are in the image (`/pb/pb_hooks`, `/pb/pb_migrations`).

**Manual backup** of a running compose deployment:

```sh
PB_SUPERUSER_EMAIL=you@example.com PB_SUPERUSER_PASSWORD=... scripts/backup.sh
docker compose cp bananasplit:/pb/pb_data/backups/<printed name> .
```

**Restore.** Stop the app, put the backup's contents in an empty data directory, start it:

```sh
docker compose down
mv pocketbase/pb_data pocketbase/pb_data.old
mkdir pocketbase/pb_data && unzip backup.zip -d pocketbase/pb_data
docker compose up -d
```

With a named volume, run `unzip` in a throwaway container that mounts it. The entrypoint fixes the
ownership of the directory on start. Migrations newer than the backup are applied on boot.

## The container

- Runs PocketBase as the user `pocketbase` (uid 10001). Started as root, the entrypoint hands
  `/pb/pb_data` to that user and drops privileges (`su-exec`), which makes a bind mount that
  Docker created as root work. Started as another user (`user:` in compose, Kubernetes
  `runAsUser`), it runs as that user and the volume must already be writable by it. On a Linux
  host the first start therefore changes the owner of an existing `pocketbase/pb_data` directory.
- `HEALTHCHECK` asks `/api/health`; compose restarts the container unless it was stopped
  (`restart: unless-stopped`) and sets `no-new-privileges`.
- **Read-only root filesystem.** PocketBase writes only to `/pb/pb_data` and the temp directory, so
  `read_only: true` with `tmpfs: [/tmp]` works (the lines are commented in `compose.yml`).
- Mounting `./hooks` and `./migrations` from the checkout is for development only, and lives in
  `compose.build.yml`. `compose.yml` uses the image's own copies.

## Logs

Request and application logs are kept in `auxiliary.db` for `LOGS_MAX_DAYS` days (default 7).
They contain IP addresses (PocketBase's `logIP`); shorten the retention if that matters to you.

## Dependencies

- `npm audit --omit=dev` runs in CI on every push and nightly; a finding fails the build.
- The Docker workflow scans the built image with Trivy (HIGH and CRITICAL, fixed vulnerabilities
  only) before it is published. A finding in the PocketBase binary is fixed by bumping
  `.pb-version` (the `pocketbase-bump` workflow proposes it). When no PocketBase release has the
  fix yet, the finding goes in `.trivyignore` with an `exp:` date a few weeks out, so the scan fails
  again if it is still there.
