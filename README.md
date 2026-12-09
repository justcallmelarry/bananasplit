# bananasplit

Split expenses with friends: [Spliit](https://github.com/spliit-app/spliit)'s features on a
[PocketBase](https://pocketbase.io) backend with a SvelteKit single-page app, plus real accounts,
email verification and group invite links. Works offline as an installable PWA.

## Running it

```sh
cp .env.example .env   # adjust as needed
docker compose up --build
```

The app is served at <http://localhost:8090>, the PocketBase admin UI at <http://localhost:8090/_/>.
On first start, create the admin (superuser) with the link PocketBase prints in the logs.

## Configuration

All configuration is through environment variables, listed with comments in
[`.env.example`](.env.example) and passed through by [`compose.yml`](compose.yml):

- `APP_URL`, `SMTP_*`, `MAIL_SENDER_*`, `AUTH_TOKEN_DAYS`: applied to PocketBase's settings on
  every start; unset or blank leaves the stored setting alone.
- `ENABLE_*`, `DEFAULT_CURRENCY_CODE`, `ANALYTICS_PROVIDER`, `PLAUSIBLE_*`, `UMAMI_*`: served to
  the app at `/api/bananasplit/config`.

Details: [ARCHITECTURE.md](ARCHITECTURE.md#deployment-config-env-vars).

## Development

See [CLAUDE.md](CLAUDE.md#commands) for the commands and [ARCHITECTURE.md](ARCHITECTURE.md) for
the design.
