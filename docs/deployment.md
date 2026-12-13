# Deployment guide

How to run bananasplit for real: one container, one volume, a reverse proxy for HTTPS, and email.
[configuration.md](configuration.md) lists every variable; [hardening.md](hardening.md) explains
what the image already does for security and what is left to you.

## What you need

- A host with Docker and Docker Compose.
- A domain and a reverse proxy that terminates HTTPS. The app is a PWA, and browsers only install it
  and run its service worker over HTTPS (plain `http://localhost` works for trying it out).
- **An SMTP account.** Without it nobody can verify an email address and so nobody can use the app,
  unless you turn verification off (see [Email](#email)).

## Compose

The repository's `compose.yml` builds the image from source and mounts `hooks/` and `migrations/`
from the checkout, which is what you want for development. For a server, use the published image
and one volume:

```yaml
services:
  bananasplit:
    image: ghcr.io/justcallmelarry/bananasplit:latest # or pin X.Y.Z
    env_file: .env
    environment:
      HIDE_ADMIN_CONTROLS: ${HIDE_ADMIN_CONTROLS:-true}
    ports:
      - '127.0.0.1:8090:8090'
    volumes:
      - bananasplit-data:/pb/pb_data
    healthcheck:
      test: ['CMD', 'wget', '--spider', '-q', 'http://localhost:8090/api/health']
      interval: 30s
      timeout: 5s
      retries: 3
    restart: unless-stopped
    security_opt:
      - no-new-privileges:true

volumes:
  bananasplit-data:
```

`env_file` passes every variable in `.env` through, so you do not have to list them as
`compose.yml` does. A minimal `.env`:

```sh
TZ=Europe/Helsinki
FORCE_HSTS=true
SUPERUSER_EMAIL=you@example.com
SUPERUSER_PASSWORD=a-long-passphrase
```

Start it and check:

```sh
docker compose up -d
docker compose ps          # "healthy" after a few seconds
curl -s http://127.0.0.1:8090/api/health
```

The app is at the root, the PocketBase admin UI at `/_/`. The first start creates the database and
runs the migrations. Once the administrator exists, remove `SUPERUSER_PASSWORD` from `.env`. Without those two variables,
the first start prints an installer link in the log (`docker compose logs`) that creates the
administrator; it expires after about 30 minutes, and a restart prints a new one until an
administrator exists. Until then the landing and sign-in pages tell visitors that setup is not
finished (they cannot do anything about it without the link).

Then sign in to `/_/` and set what lives in PocketBase's own settings (listed in
[configuration](configuration.md#settings-that-live-in-the-admin-ui)): the application URL, the
mail server and sender, the proxy header for the client IP and the backup schedule. Each can also
be set with an environment variable instead (`APP_URL`, `SMTP_*`, `MAIL_SENDER_*`,
`TRUSTED_PROXY_HEADERS`, `BACKUP_*`, `LOGS_MAX_DAYS`), which then overwrites the stored value at
every start; use one or the other.

Building from source instead: `docker compose up --build` in a checkout, which builds the image
and reads `.env` through `compose.yml`. Remove the `./hooks` and `./migrations` mounts there before
using it in production, so the image's own copies are used.

## Web push (optional)

Notifications need the push helper next to the app, as its own container from the published image
`ghcr.io/justcallmelarry/bananasplit-push`. It is released together with the app, so it carries
the same version tags: pin both to the same `X.Y.Z`. Add to the compose file above:

```yaml
push:
  image: ghcr.io/justcallmelarry/bananasplit-push:latest # same tag as the app
  environment:
    PUSH_SERVICE_SECRET: ${PUSH_SERVICE_SECRET}
    VAPID_PUBLIC_KEY: ${VAPID_PUBLIC_KEY}
    VAPID_PRIVATE_KEY: ${VAPID_PRIVATE_KEY}
    VAPID_SUBJECT: ${VAPID_SUBJECT}
  restart: unless-stopped
  security_opt:
    - no-new-privileges:true
```

and set `PUSH_SERVICE_URL=http://push:8080` in `.env`, together with the secret and the key pair.
Make the key pair with `docker run --rm ghcr.io/justcallmelarry/bananasplit-push keys`. The helper
has no published port: only the app talks to it. [configuration](configuration.md#web-push-optional)
has the rest.

## Email

Bananasplit has real accounts. After registering, a person gets an email with a link and must
follow it before the app shows them anything; an unverified account can sign in but sees and
changes nothing. Password resets and email changes use mail too.

1. In the admin UI, Settings, Mail settings: turn on the SMTP server and fill in host, port,
   user and password (TLS for port 465), and the sender name and address. Use a sender your SMTP
   provider is allowed to send as, or the mail is rejected or lands in spam. "Send test email"
   checks it.
2. In Settings, Application, set the application URL to the public address. The links in the mail
   are built from it.
3. Register an account and check that the mail arrives. (With the `SMTP_*` and `APP_URL`
   variables instead, restart after setting them.)

If no SMTP is configured, PocketBase falls back to the server's `sendmail`, which a container does
not have; the failure is logged and the user never gets the link. To let people in without
mail (a private instance, or while SMTP is being sorted out), set `REQUIRE_EMAIL_VERIFICATION=false`:
new accounts start verified, and the ones waiting are verified at the next start. Anyone who can
reach the server can then sign up with an address they do not own, so use it where that is fine.
Password reset and email change still need SMTP. For one person only, you can instead open the admin
UI at `/_/`, the `users` collection, and tick `verified` on their record.

## Reverse proxy

Terminate TLS at the proxy and forward everything to port 8090. Five things matter:

- **The client address.** Set the proxy header (Settings, Application, "User IP proxy headers", or
  `TRUSTED_PROXY_HEADERS`) to the header your proxy sets, or every user shares one rate-limit
  bucket. See [hardening](hardening.md#behind-a-reverse-proxy).
- **Upload size.** Receipt photos can be up to 10 MB and the app sends them as multipart forms.
  nginx's default limit is 1 MB, so raise it (`client_max_body_size 12m`).
- **The admin UI.** Restrict `/_/` and `/api/collections/_superusers/` to your own network.
- **Long requests.** Importing a big Spliit export is one request that can take half a minute
  (up to 10,000 expenses). Keep the proxy's read timeout above a minute (nginx's default is 60
  seconds, so raise `proxy_read_timeout`; the live updates below need it anyway).
- **Live updates.** The group on screen follows other people's changes over one long-lived
  server-sent events request (`GET /api/realtime`). Caddy streams it as it is; nginx needs
  `proxy_buffering off` (below) and a read timeout longer than a minute. If something in between
  blocks or buffers it, nothing breaks: the app checks the open group every minute instead.

Caddy:

```
split.example.com {
	@admin {
		path /_/* /api/collections/_superusers/*
		not remote_ip 192.168.0.0/16 10.0.0.0/8
	}
	respond @admin 403
	reverse_proxy 127.0.0.1:8090
}
```

Caddy sets `X-Forwarded-For` itself, so `TRUSTED_PROXY_HEADERS=X-Forwarded-For` is right.

nginx:

```
server {
	listen 443 ssl;
	server_name split.example.com;
	# ssl_certificate ... (certbot or similar)

	client_max_body_size 12m;

	location ~ ^/(_/|api/collections/_superusers/) {
		allow 192.168.0.0/16;
		deny all;
		proxy_pass http://127.0.0.1:8090;
	}

	location / {
		proxy_pass http://127.0.0.1:8090;
		proxy_buffering off;
		proxy_read_timeout 360s;
		proxy_set_header Host $host;
		proxy_set_header X-Real-IP $remote_addr;
		proxy_set_header X-Forwarded-For $remote_addr;
		proxy_set_header X-Forwarded-Proto $scheme;
	}
}
```

Here the proxy overwrites `X-Forwarded-For`, so a client cannot invent one; use
`TRUSTED_PROXY_HEADERS=X-Real-IP` or `X-Forwarded-For`.

Leave compression and caching of `/api/` to the defaults; the app's service worker handles its own
caching.

## Data, backups and restoring

Everything that matters is in the volume mounted at `/pb/pb_data`: `data.db` (records),
`auxiliary.db` (logs), `storage/` (receipt photos) and `backups/`. The hooks and migrations are in
the image.

Set a backup schedule (Settings, Backups, for example `0 3 * * *`, or `BACKUP_CRON`) to have
PocketBase write a zip of the whole data directory, and an S3 bucket there (or `BACKUP_S3_*`) to
send them to a bucket instead of the same disk. A
backup on the disk it protects does not survive losing the disk. Manual backups and the restore
procedure are in [hardening](hardening.md#backups).

## Upgrading

```sh
docker compose pull
docker compose up -d
```

- Take a backup first (`scripts/backup.sh`, see hardening) if the data matters to you.
- Migrations run on start. They only move forward; to go back, restore a backup made before the
  upgrade and run the older image.
- The image pins its PocketBase version (`.pb-version`); upgrading the image upgrades PocketBase.
- Pin a version tag (`X.Y.Z`) rather than `latest` if you would rather upgrade on purpose.
- Open tabs and installed apps pick up the new version themselves: the service worker fetches it,
  and the app offers a reload.

## Health and monitoring

`GET /api/health` answers `{"code":200,...}` when PocketBase is up. The image's `HEALTHCHECK`, the
compose healthcheck and the app's own online indicator all use it. Request logs are kept for
`LOGS_MAX_DAYS` days (7 by default) and visible in the admin UI under Logs; the container's stdout
carries PocketBase's own output.

## Troubleshooting

- **Nobody receives the verification mail**: check `docker compose logs bananasplit` for SMTP
  errors, the sender address, and the application URL. Then see [Email](#email).
- **Everyone is rate limited at once**: the proxy header setting is missing, so the proxy's address
  is the only one PocketBase sees.
- **Photos fail to upload behind nginx**: `client_max_body_size`.
- **The app shows the sign-in page after every restart of the container**: the volume is missing or
  not persistent, so the database starts empty.
- **A schema change made in the admin UI is gone after an upgrade**: schema changes belong in
  `migrations/` (`HIDE_ADMIN_CONTROLS=true` hides the editor for that reason).
