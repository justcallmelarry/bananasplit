# bananasplit

Split expenses with friends: [Spliit](https://github.com/spliit-app/spliit)'s features on a
[PocketBase](https://pocketbase.io) backend with a SvelteKit single-page app, plus real accounts,
email verification and group invite links.

## Running it

```sh
cp .env.example .env   # adjust as needed
docker compose up --build
```

The app is served at <http://localhost:8090>, the PocketBase admin UI at <http://localhost:8090/_/>.
On first start, create the admin (superuser) with the link PocketBase prints in the logs, or set
`SUPERUSER_EMAIL` and `SUPERUSER_PASSWORD` to have one created.

Prebuilt multi-arch images (amd64, arm64) are published to GitHub Container Registry for every
release tag:

```sh
docker run -p 8090:8090 -v bananasplit-data:/pb/pb_data ghcr.io/justcallmelarry/bananasplit:latest
```

To publish one, push a tag `vX.Y.Z`: the `Docker image` workflow builds both architectures,
smoke-tests the image (`/api/health`, the SPA and the config route) and pushes `X.Y.Z`, `X.Y` and
`latest`. Pull requests build and smoke-test without pushing.

## Configuration

All configuration is through environment variables, listed with comments in
[`.env.example`](.env.example) and passed through by [`compose.yml`](compose.yml):

- `APP_URL`, `SMTP_*`, `MAIL_SENDER_*`, `AUTH_TOKEN_DAYS`: applied to PocketBase's settings on
  every start; unset or blank leaves the stored setting alone.
- `ENABLE_*`, `DEFAULT_CURRENCY_CODE`: served to the app at `/api/bananasplit/config`.

Details: [ARCHITECTURE.md](ARCHITECTURE.md#deployment-config-env-vars). For a public deployment
(reverse proxy, rate limits, backups, the admin UI) read [docs/hardening.md](docs/hardening.md).

## Development

See [CLAUDE.md](CLAUDE.md#commands) for the commands and [ARCHITECTURE.md](ARCHITECTURE.md) for
the design.
