# bananasplit

Split expenses with friends, family and flatmates. Bananasplit has [Spliit](https://github.com/spliit-app/spliit)'s
features on a [PocketBase](https://pocketbase.io) backend with a SvelteKit single-page app, and
adds real accounts with email verification, group invite links, and an app that keeps working
offline. It is self-hosted, one container, and ships no analytics or tracking.

## Screenshots

|                                               | Light                                                                                                                     | Dark                                                                                                                    |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Groups, with what you owe or are owed in each | <img src="docs/screenshots/groups-light.png" width="220" alt="Groups, with what you owe or are owed in each, light mode"> | <img src="docs/screenshots/groups-dark.png" width="220" alt="Groups, with what you owe or are owed in each, dark mode"> |
| A group's expenses                            | <img src="docs/screenshots/expenses-light.png" width="220" alt="A group's expenses, light mode">                          | <img src="docs/screenshots/expenses-dark.png" width="220" alt="A group's expenses, dark mode">                          |
| An expense and its edit history               | <img src="docs/screenshots/expense-history-light.png" width="220" alt="An expense and its edit history, light mode">      | <img src="docs/screenshots/expense-history-dark.png" width="220" alt="An expense and its edit history, dark mode">      |
| Adding an expense                             | <img src="docs/screenshots/add-expense-light.png" width="220" alt="Adding an expense, light mode">                        | <img src="docs/screenshots/add-expense-dark.png" width="220" alt="Adding an expense, dark mode">                        |
| Balances and suggested reimbursements         | <img src="docs/screenshots/balances-light.png" width="220" alt="Balances and suggested reimbursements, light mode">       | <img src="docs/screenshots/balances-dark.png" width="220" alt="Balances and suggested reimbursements, dark mode">       |
| Statistics                                    | <img src="docs/screenshots/stats-light.png" width="220" alt="Statistics, light mode">                                     | <img src="docs/screenshots/stats-dark.png" width="220" alt="Statistics, dark mode">                                     |

Retake them with `npm run screenshots` (needs Docker; see [CLAUDE.md](CLAUDE.md)).

## Features

- **Groups** with participants, invite links and QR codes, member management, ownership transfer,
  an information page for notes, and scheduled group deletion with a grace period (opt-in).
- **Expenses** with four split modes (evenly, by shares, by percentage, by amount), reimbursements,
  categories (suggested from what the group filed under similar titles before, on the device), notes,
  and search. Amounts are integer minor units, and the split is exact and
  fair: see [docs/splits.md](docs/splits.md) for the guarantees and how they are tested.
- **Recurring expenses**: daily, weekly, monthly or yearly, with active, paused and ended series. A
  server job creates the occurrences; resuming a paused series can skip the missed periods or
  back-fill them.
- **Multi-currency**: spend in another currency at the day's exchange rate (looked up by the server
  from [Frankfurter](https://frankfurter.dev), editable, or typed by hand) and settle in another
  currency. The server caches the rates and browsers never call Frankfurter themselves;
  `RATES_API_BASE_URL` points it at a self-hosted instance instead.
- **Receipt photos and PDFs** on expenses (opt-in), photos scaled down on the device before they are uploaded, and
  optionally **create an expense from a receipt photo** through an OpenAI-compatible provider
  (opt-in, online only; the picture leaves your server only when someone asks for it).
- **Balances** and suggested reimbursements, a **global balance** card on the groups page (per
  currency, never added across currencies), **statistics** (totals, categories, spending over time)
  and an **activity log**.
- **Live updates**: the group on screen follows what other people do in it, with an optional
  notice (a setting of the device); a minute-by-minute check takes over when the live stream is
  blocked.
- **Import from Spliit**: a group's JSON export becomes a group here, with Spliit's own owed
  amounts so the balances match to the cent: [docs/import.md](docs/import.md).
- **Export** to CSV or JSON from the group settings, offline too: [docs/export.md](docs/export.md).
- **Offline first**: read everything and add, edit and delete expenses without a connection;
  changes sync when you are back, with conflict resolution. See [docs/offline.md](docs/offline.md).
- **38 languages** ported from Spliit, right-to-left layouts, and a regional format (dates,
  numbers, currency display) you choose separately from the language.
- An installable **PWA** and a public landing page at `/landing`.
- An HTTP API for scripts and importers: names and decimal amounts, idempotent creates by external
  id, an OpenAPI spec and runnable examples (curl, Node, Python, CSV importer):
  [docs/api.md](docs/api.md), [docs/openapi.yaml](docs/openapi.yaml), [examples/](examples/README.md).

Planned and not built yet: AI category suggestions through an OpenAI-compatible provider. The board is the source of truth.

## Quick start

You need Docker. Email must work for people to be able to verify their accounts, so decide on an
SMTP account first (the [deployment guide](docs/deployment.md#email) explains why and what to do
without one).

```sh
git clone https://github.com/justcallmelarry/bananasplit.git
cd bananasplit
cp .env.example .env
```

Optionally edit `.env`: `SUPERUSER_EMAIL` with `SUPERUSER_PASSWORD` creates the administrator on the
first start. Then:

```sh
docker compose up
```

The app is at <http://localhost:8090> and the administration UI at <http://localhost:8090/_/>.

**Creating the administrator.** If you left `SUPERUSER_EMAIL` and `SUPERUSER_PASSWORD` out, the
first start prints a link in the log (`docker compose logs bananasplit`), something like
`http://localhost:8090/_/#/pbinstall/<token>`. Open it and choose an email and password. It expires
after about 30 minutes; restarting the container prints a new one. The link is the only way in
because it proves you run the server, so nothing in the app hands it out. Until an administrator
exists, the landing and sign-in pages say so.

Sign in at `/_/` with the administrator and set the application URL (Settings, Application) and your
SMTP account and sender (Settings, Mail settings); the links in emails come from them. Then
register, follow the link in the verification email, and create a group. For a server with a
domain, HTTPS and backups, follow the [deployment guide](docs/deployment.md).

The compose file pulls the prebuilt multi-arch images (amd64, arm64) that are published to GitHub
Container Registry for every release tag: `ghcr.io/justcallmelarry/bananasplit`, and
`ghcr.io/justcallmelarry/bananasplit-push` for the optional notifications helper. Set
`BANANASPLIT_VERSION=X.Y.Z` in `.env` to pin a release instead of `latest`. To build from your
checkout instead, for development: `docker compose -f compose.yml -f compose.build.yml up --build`.
The image also runs without compose:

```sh
docker run -p 8090:8090 -v bananasplit-data:/pb/pb_data ghcr.io/justcallmelarry/bananasplit:latest
```

## Documentation

| Document                                                         | What is in it                                                                          |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [docs/deployment.md](docs/deployment.md)                         | Compose for a server, email, reverse proxy, backups, upgrading, health                 |
| [docs/configuration.md](docs/configuration.md)                   | Every environment variable, with defaults                                              |
| [docs/hardening.md](docs/hardening.md)                           | Rate limits, headers, the admin UI, backups and restore, the container                 |
| [docs/offline.md](docs/offline.md)                               | What works offline, installing, conflicts, storage                                     |
| [docs/api.md](docs/api.md)                                       | The routes under `/api/bananasplit/`, including external ids                           |
| [docs/import.md](docs/import.md)                                 | Moving a group over from Spliit: what comes across, matching numbers, running it again |
| [docs/export.md](docs/export.md)                                 | The CSV and JSON export: columns, shape, how spreadsheets are protected                |
| [docs/openapi.yaml](docs/openapi.yaml)                           | The integration routes as an OpenAPI 3.1 document, tested against the server           |
| [examples/](examples/README.md)                                  | Scripts that add expenses and import a CSV through the API                             |
| [docs/splits.md](docs/splits.md)                                 | How an expense is split, and why the cents always add up                               |
| [docs/design.md](docs/design.md)                                 | Colour tokens and interface patterns                                                   |
| [docs/offline-test-checklist.md](docs/offline-test-checklist.md) | The real-device checklist to run before a release                                      |
| [ARCHITECTURE.md](ARCHITECTURE.md)                               | The decisions, the data model, the offline design; read it before changing anything    |

## Stack

PocketBase (SQLite, auth, the collection API, JavaScript hooks for the custom routes and jobs) and
a SvelteKit 3 single-page app with Svelte 5, Tailwind 4 and TypeScript. The app keeps a per-user
IndexedDB mirror with Dexie. In production PocketBase serves the built app and the API from one
container on one origin. Versions are recorded in [ARCHITECTURE.md](ARCHITECTURE.md#resolved-versions-2026-12-09).

## Development

Node 26 and a shell. The pinned PocketBase binary is downloaded on first use.

```sh
npm install
scripts/dev.sh          # PocketBase on :8090, the app on :5173, mail in MailCrab on :1080
```

Open <http://localhost:5173>. Create a superuser for the admin UI with
`pocketbase/bin/$(cat .pb-version)/pocketbase superuser upsert EMAIL PASSWORD --dir=pocketbase/pb_data`.
With Docker running, `scripts/dev.sh` starts [MailCrab](https://github.com/tweedegolf/mailcrab) and
sends all mail there: read it, links included, at <http://localhost:1080>. `--no-mail` skips it, and
an `SMTP_HOST` in the shell is used instead. Without either, verification mail cannot be sent; set
`REQUIRE_EMAIL_VERIFICATION=false`, or mark the user `verified` in the admin UI.

Demo data: with a superuser (`SUPERUSER_EMAIL` and `SUPERUSER_PASSWORD`, in `.env` or the shell) and
the app running, `npm run seed` adds `alice@example.com`, `bob@example.com` and
`carol@example.com` (password `demo-password-123`) with five groups of 2, 3, 7 and 20 people, about
sixty expenses in every split mode, reimbursements, a second currency, recurring series that are
active, paused and ended, and a group waiting for deletion. Run it again and nothing is duplicated;
`npm run seed:reset` removes only the demo users and their groups; `npm run seed -- --large` adds a
group with 600 expenses. `PB_URL` points it elsewhere than `http://127.0.0.1:8090`, for example at
`docker compose up`.

| Command                     | What it does                                                                                        |
| --------------------------- | --------------------------------------------------------------------------------------------------- |
| `npm run build`             | Static app into `build/`                                                                            |
| `npm run check`             | Type checks (svelte-check)                                                                          |
| `npm run prettier`          | Formatting check (`npm run format` fixes it)                                                        |
| `npm test`                  | Unit tests                                                                                          |
| `npm run test:integration`  | Tests against the pinned PocketBase, one instance per file                                          |
| `npm run e2e`               | Playwright against the production image (needs Docker; Chrome or `npx playwright install chromium`) |
| `npm run i18n:check`        | Message keys, ICU syntax and arguments                                                              |
| `npm run check:contrast`    | WCAG contrast of every colour token pair                                                            |
| `npm run build:hooks`       | Rebuild the bundles shared by the app and the PocketBase hooks                                      |
| `npm run seed`              | Demo users, groups and expenses in a running app (`seed:reset` removes them)                        |
| `scripts/check-env-docs.sh` | Every environment variable the code reads is documented                                             |

[CLAUDE.md](CLAUDE.md#commands) has the full list with the details, and
[ARCHITECTURE.md](ARCHITECTURE.md#tests) describes the test layers. On Windows, check out the
repository with LF line endings (`git config core.autocrlf false`); the shell scripts and the
entrypoint fail with CRLF.

## Layout

| Path                 | What is there                                                                   |
| -------------------- | ------------------------------------------------------------------------------- |
| `src/routes/`        | SvelteKit pages: `(public)` for sign-in and landing, `(app)` for the app        |
| `src/lib/`           | Components, the mirror and repositories, the outbox, the split engine, i18n     |
| `hooks/`             | PocketBase JavaScript hooks: custom routes, jobs, settings from the environment |
| `migrations/`        | The database schema, as PocketBase migrations                                   |
| `tests/integration/` | Integration tests, including the permission matrix                              |
| `e2e/`               | Playwright tests, with an `offline/` project                                    |
| `scripts/`           | Dev, backup, build and check scripts                                            |
| `docs/`              | The documents above                                                             |

## How it is built

Almost all of Bananasplit's code was written by AI coding agents, and that is a deliberate choice.
Software development is changing quickly: more and more of the work is moving from typing code to
describing what should exist, setting the boundaries it has to respect, and judging whether the
result is right. Whatever one thinks of that shift, it is where the industry is currently heading, and as a
developer I need to understand these tools. Learning to work with them well is no longer optional, whether I personally like it or not.

So this project is also an experiment in how far that approach goes when it is taken seriously. I
decide what gets built, review what comes back and steer the design; the agents do most of the
writing.

That is also why the foundations are deliberately conventional. Instead of having agents invent
the parts that are hardest to get right, Bananasplit stands on established, widely used open-source
projects: [PocketBase](https://pocketbase.io) for the database, authentication, API and admin
interface, and [SvelteKit](https://svelte.dev/docs/kit) for the app. Accounts, passwords, email
verification and storage are handled by code that many others already run and rely on; the agents
build the application on top of it, not the ground it stands on.

What keeps it honest is the same as in any project: written-down decisions in
[ARCHITECTURE.md](ARCHITECTURE.md) and [CLAUDE.md](CLAUDE.md), and a test suite (unit, integration,
permission matrix, end-to-end and offline) that has to pass before anything lands.

## Credits and licence

Bananasplit is built on the ideas, rules and translations of [Spliit](https://github.com/spliit-app/spliit)
by Sebastien Castiel, which is MIT licensed; its notice is in [LICENSE-SPLIIT](LICENSE-SPLIIT).
Bananasplit itself is MIT licensed too; see [LICENCE.md](LICENCE.md).

Exchange rates come from [Frankfurter](https://frankfurter.dev), a free, open-source API for
reference rates published by central banks.
