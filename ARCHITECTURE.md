# Bananasplit architecture

Bananasplit is an expense-splitting app. It rebuilds the features of
[Spliit](https://github.com/spliit-app/spliit) (Next.js + Prisma + tRPC, no accounts) on a
**PocketBase** backend with a **SvelteKit SPA** frontend, and adds real user accounts, email
verification, password reset and group invite links (patterns from the author's `edh-stats`
project, SvelteKit + PocketBase).

This document records decisions that every ticket assumes. Decisions marked as user decisions are
settled; change them only when the user asks. Later tickets keep this file current.

## Dependency policy

Use the **latest stable release** of PocketBase, Svelte, SvelteKit and every other dependency.
edh-stats is a pattern reference only: its versions (PocketBase 0.25, Tailwind 3, bits-ui 1, ...)
and its component code, hooks and migrations target old APIs and must be adapted, not copied.

- Resolve versions with `npm view <pkg> version` at implementation time, never from memory.
  Install with caret ranges and commit the lockfile.
- If the newest major of a tool is not supported by the rest of the toolchain, use the newest
  compatible version and record the blocker below. The CI ticket (bananasplit#25) revisits them.
- PocketBase is pinned to an exact version in a single `.pb-version` file, read by the Dockerfile,
  the dev script, the test harness and CI.

### PocketBase moved off GitHub

`github.com/pocketbase/pocketbase` is archived (last release there: v0.40.6). Any github.com
download URL is stale, and Dependabot/Renovate will not see new versions.

- Releases: `https://ganigeorgiev.com/pocketbase/pocketbase/releases` (JS-rendered page)
- Binaries:
  `https://ganigeorgiev.com/meta/pocketbase/pocketbase/download/v{VERSION}/pocketbase_{VERSION}_{os}_{arch}.zip`
  (os: `linux` | `darwin` | `windows`, arch: `amd64` | `arm64`)
- JS SDK: `https://ganigeorgiev.com/pocketbase/js-sdk`; the npm package is still `pocketbase`.
- To find the newest version, probe the download URL for the next patch/minor (the releases page
  needs JavaScript).

### PocketBase API drift

The JSVM and Web APIs changed a lot since 0.25 (for example, since v0.27 all CRUD API rules are
checked **before** the `*Request` hooks fire). Before writing hooks or migrations, read the current
docs (pocketbase.io/jsvm, /docs/js-overview, /docs/js-migrations) and the changelog from 0.25 to
the pinned version. Names used in tickets (`routerAdd`, `cronAdd`, `onRecord*Request`,
`$app.runInTransaction`, `$http.send`, `$os.getenv`, `$filesystem`, settings and rate-limit field
names, `Collection`/`Field` constructors) describe intent; verify each against the real docs.

Verified facts about 0.43.1 (add to this list as you learn more):

- The generated `pocketbase/pb_data/types.d.ts` (written by `scripts/dev.sh`) is the most reliable
  API reference. Hooks and migrations reference it with `/// <reference path=...>`.
- Global hook functions include `onBootstrap`, `onRecord*Request`, `onMailer*`, `onTerminate`;
  there is **no global `onServe`**.
- `pocketbase serve` applies pending migrations **after** `onBootstrap`. On a fresh DB a
  migration therefore overwrites values a bootstrap hook set; migrations touching env-controlled
  settings must read the same env vars.
- Password fields accept `max` up to **71**.
- Rate-limit labels: `*:auth` (all auth methods), `*:authRefresh`, `*:authWithPassword`,
  `*:requestVerification`, `*:confirmVerification`, `*:requestPasswordReset`,
  `*:confirmPasswordReset`, `*:requestEmailChange`, `*:confirmEmailChange`, `*:requestOTP`,
  `*:list|view|create|update|delete|file`, `<collection>:<tag>`, paths (`/api/`, `POST /a/b`).
  Limits are per IP; audience `''`, `@guest` or `@auth`; superusers are never limited.

### Resolved versions (2026-12-09)

| Package                        | Version | Notes                                                     |
| ------------------------------ | ------- | --------------------------------------------------------- |
| PocketBase server              | 0.43.1  | exact pin in `.pb-version`                                |
| Node (Docker build stage)      | 26.x    | current LTS ("Lithium"), 26.15.0                          |
| `pocketbase` (JS SDK)          | 0.29.0  |                                                           |
| `svelte`                       | 5.60.2  |                                                           |
| `@sveltejs/kit`                | 3.5.2   |                                                           |
| `@sveltejs/adapter-static`     | 4.0.1   |                                                           |
| `@sveltejs/vite-plugin-svelte` | 7.3.3   |                                                           |
| `vite`                         | 8.4.2   |                                                           |
| `tailwindcss`                  | 4.3.5   | with `@tailwindcss/vite` 4.3.5                            |
| `@tailwindcss/typography`      | 0.5.20  | loaded via `@plugin` in CSS                               |
| `@tailwindcss/forms`           | 0.5.11  | loaded via `@plugin` in CSS                               |
| `bits-ui`                      | 2.24.0  |                                                           |
| `shadcn-svelte` (CLI)          | 1.8.2   |                                                           |
| `layerchart`                   | 2.16.0  |                                                           |
| `svelte-sonner`                | 1.2.3   |                                                           |
| `@lucide/svelte`               | 1.89.0  | `lucide-svelte` is deprecated in favour of this package   |
| `mode-watcher`                 | 1.1.0   |                                                           |
| `@tanstack/table-core`         | 9.3.1   |                                                           |
| `svelte-i18n`                  | 4.0.1   |                                                           |
| `zod`                          | 4.6.7   |                                                           |
| `vitest`                       | 5.1.2   |                                                           |
| `@playwright/test`             | 1.65.2  |                                                           |
| `prettier`                     | 3.10.2  |                                                           |
| `prettier-plugin-svelte`       | 4.2.0   |                                                           |
| `prettier-plugin-tailwindcss`  | 0.8.1   |                                                           |
| `svelte-check`                 | 4.7.9   |                                                           |
| `typescript`                   | 6.0.3   | **blocked from 7.x**, see below                           |
| `@types/node`                  | 26.6.11 | referenced only from Node-side test files                 |
| `@fontsource-variable/inter`   | 5.3.1   | shadcn `vega` preset font, self-hosted; may change in #62 |
| `tailwind-variants`            | 3.3.1   | **held at 3.x** by the shadcn-svelte registry, see below  |
| `tw-animate-css`               | 1.4.0   | added by shadcn-svelte                                    |
| `cn`                           | 0.5.2   | class merging for `cn()` in `#lib/utils.ts`               |
| `sv` (scaffolding CLI)         | 1.8.0   | used once to create the app                               |

Known blockers:

- **TypeScript 7.0**: `svelte-check` 4.7.9 peers on `typescript ^5 || ^6`, and `@sveltejs/kit`
  3.5.2 peers on `^6.0.0 || ^7.1.0` (7.0.x is excluded). Use 6.0.x until `svelte-check` supports 7
  and 7.1 is released.

- **tailwind-variants 4**: `shadcn-svelte add` installs `tailwind-variants@^3` for its
  components and would downgrade 4.x on every component add. Stay on 3.x while the registry
  requires it.
- **`postcss-selector-parser`**: `@tailwindcss/typography` 0.5.20 pins 6.0.10, which has a
  moderate advisory (GHSA-rj75-hqrm-r3gf). `package.json` `overrides` forces `^6.1.6`
  (same major). Drop the override when typography ships a fixed range.

Update this table when a ticket installs a package or bumps a version.

## Stack (user decisions)

### Backend

- **PocketBase**, latest release. Custom logic lives in JSVM hooks (`hooks/*.pb.js`, goja
  runtime). There is no npm in hooks; `require()` loads only local CommonJS files, e.g.
  ``require(`${__hooks}/lib/x.js`)``.
- Schema is defined by JS migrations in `migrations/`.
- Custom routes live under `/api/bananasplit/...`.

### Frontend

- **Svelte 5** (runes) + **SvelteKit** (latest major), `adapter-static` with
  `fallback: 'index.html'` (SPA) and `ssr = false`, except the prerendered `/landing`.
- **Tailwind CSS 4**, CSS-first config: `@import 'tailwindcss'` and the `@tailwindcss/vite`
  plugin, no `tailwind.config.*`; plugins via `@plugin` in CSS.
- shadcn-svelte (current CLI, bits-ui 2, Tailwind 4 flavour), `@lucide/svelte`, svelte-sonner,
  mode-watcher, layerchart 2, the `pocketbase` JS SDK, `@tanstack/table-core`, zod, svelte-i18n.
- SvelteKit 3 has no `svelte.config.js`: Kit options (adapter, compiler options) live in the
  `sveltekit()` plugin call in `vite.config.ts`.
- `src/lib` is imported through the package.json subpath import `#lib/*` (SvelteKit 3's
  replacement for `$lib`), **with the `.js` extension**, e.g. `import { pb } from '#lib/pocketbase.js'`.
  shadcn-svelte is configured with the same aliases (`components.json`).
- shadcn-svelte was initialised with the `vega` preset (neutral base, lucide icons, Inter). The
  bananasplit identity replaces its theme variables in bananasplit#62.

### Deployment: single container

- Multi-stage Dockerfile: a Node (current LTS) stage builds the SPA into `/pb/pb_public`; the final
  alpine image has the PocketBase binary (downloaded from the new host, amd64 + arm64),
  `migrations/` copied to `/pb/pb_migrations` and `hooks/` to `/pb/pb_hooks`.
- `compose.yml` mounts `./pocketbase/pb_data`, plus `hooks/` and `migrations/` so they can be
  edited without rebuilding.
- The Dockerfile reads the PocketBase version from `.pb-version` (override with
  `--build-arg PB_VERSION=x.y.z`) and downloads the binary for `TARGETARCH`.
- First run: create the superuser from the installer link PocketBase prints in the logs, or run
  `/pb/pocketbase superuser upsert EMAIL PASSWORD --dir=/pb/pb_data` in the container.
- Same origin: in production the SDK base URL is `window.location.origin` (no build-time URL). In
  dev, Vite proxies `/api` and `/_` to `http://localhost:8090`.

### Runtime config

A static build cannot contain feature flags, the analytics provider or the default currency, so the
SPA fetches `GET /api/bananasplit/config` at startup and caches it for offline use. The route reads
env vars with `$os.getenv`. See bananasplit#4.

### Deployment config (env vars)

Applied by `hooks/settings.pb.js` on every boot; env wins over the admin UI, unset or empty vars
leave the stored setting alone. `compose.yml` passes them through and `.env.example` lists them.

| Var                                       | Effect                                                          |
| ----------------------------------------- | --------------------------------------------------------------- |
| `APP_URL`                                 | `meta.appURL`, the base of links in emails (`{APP_URL}`)        |
| `SMTP_HOST`                               | enables SMTP with this host                                     |
| `SMTP_PORT`                               | default 587                                                     |
| `SMTP_USERNAME`, `SMTP_PASSWORD`          | SMTP auth                                                       |
| `SMTP_TLS`                                | `true` for implicit TLS                                         |
| `MAIL_SENDER_ADDRESS`, `MAIL_SENDER_NAME` | `meta.senderAddress`, `meta.senderName` (default `bananasplit`) |
| `AUTH_TOKEN_DAYS`                         | `users` auth token lifetime in days (default 30)                |

Without SMTP, PocketBase falls back to the local `sendmail` and logs failures, which is fine in dev.
The runtime-config route (bananasplit#4) adds feature-flag vars.

### Money and dates

- Money is stored as **integer minor units** (cents) everywhere: `number` fields with
  `onlyInt: true`. Never use floats for amounts or balances.
- Dates are date-only `YYYY-MM-DD`.

## Split calculation

User priority: very robust for 2-20 people, with a robust test suite.

Spliit's approach is the baseline: integer minor units, **largest-remainder (Hamilton)
apportionment** so shares always sum to exactly the amount and each share is the floor or ceil of
its exact quota, with rows sorted by participant id so row order never matters. Its weaknesses:

1. Shares are recomputed on every read, so a later algorithm change silently rewrites historical
   balances.
2. `amount * share` can exceed 2^53 in BY_AMOUNT mode at the maximum amount, losing precision.
3. The tie-break rotates by position index modulo participant count, so the winner of a leftover
   unit changes whenever the participant set changes.

Decisions:

- The **server computes each participant's owed amount at write time and stores it** in
  `expense_paid_for.amount`, the authoritative snapshot. `shares` stays as the input weight.
- Balances, stats, exports and the global balance **sum stored amounts and never recompute
  shares**.
- **One split engine**: a single TypeScript source, compiled to a CommonJS file used by the
  PocketBase hooks and imported by the frontend (previews, offline). Integer-only, with asserted
  input bounds so every intermediate stays below 2^53. A BigInt oracle exists in tests only.
- The tie-break is decided by measurement in the engine ADR (`docs/splits.md`, bananasplit#12),
  with a per-participant hash tie-break as the default proposal.
- Testing (bananasplit#12, #52, #59): exhaustive small cases, property tests for n = 2..20, oracle
  differential tests, golden fixtures, cross-runtime parity, mutation testing, fairness simulation
  and a live integrity check.

## Offline-first

User priority: the PWA must really work offline. Spliit's service worker only caches static assets,
so it needs a connection. Bananasplit has:

- an app shell that loads with no network (bananasplit#24);
- a **per-user IndexedDB mirror** of everything the user can see, behind a repository API
  (bananasplit#54);
- an **outbox** of queued writes replayed on reconnect, with conflict resolution UI
  (bananasplit#58);
- a **sync protocol**: change feed, tombstones, idempotent client-generated ids, optimistic
  concurrency with `rev`/`baseRev` (bananasplit#55);
- an offline-safe session and a connectivity indicator (bananasplit#56);
- tests on the production build (bananasplit#61).

Scope (decision, can be widened later):

- **Offline**: read everything you can see; create, edit and delete expenses (including
  reimbursements); personal prefs.
- **Online only**: create group, group settings, members and invites, group deletion and restore,
  account, recurring-series management (pause/resume/stop), AI features, fetching new exchange
  rates. These controls are disabled with an explanation when offline.

Rules:

- All UI reads and writes of synced data go through `src/lib/repo`. Components never call
  `pb.collection(...)` directly.
- Recurring occurrences are created by the server cron, so they appear on the next sync.

## Data model

Collections, created by the schema tickets (bananasplit#5, #6, #7, #11):

- **`users`** (PocketBase auth collection, bananasplit#5): email + password only (no username),
  password 8-71 chars, auth token 30 days (`AUTH_TOKEN_DAYS`). Extra fields: `name` (required,
  max 50, defaults to the email local part on create), `locale`, `format_locale` (BCP-47-ish
  pattern, empty = auto), `currency_display` (`symbol` | `code`, defaults to `symbol`), plus
  PocketBase's default `avatar`. Rules: public create, self-only list/view/update/delete;
  `emailVisibility` is forced off. Verification, password-reset and email-change mails link to
  the SPA routes `/confirm-verification/{TOKEN}`, `/confirm-password-reset/{TOKEN}` and
  `/confirm-email-change/{TOKEN}`. Email verification is required before using the app. Rate
  limiting is enabled with per-IP limits on auth, request/confirm and guest sign-up endpoints.
- **`groups`** (bananasplit#6): `name` (2-50), `information` (text, max 10000), `currency`
  (symbol, 1-5 chars, defaults to `# Bananasplit architecture

Bananasplit is an expense-splitting app. It rebuilds the features of
[Spliit](https://github.com/spliit-app/spliit) (Next.js + Prisma + tRPC, no accounts) on a
**PocketBase** backend with a **SvelteKit SPA** frontend, and adds real user accounts, email
verification, password reset and group invite links (patterns from the author's `edh-stats`
project, SvelteKit + PocketBase).

This document records decisions that every ticket assumes. Decisions marked as user decisions are
settled; change them only when the user asks. Later tickets keep this file current.

## Dependency policy

Use the **latest stable release** of PocketBase, Svelte, SvelteKit and every other dependency.
edh-stats is a pattern reference only: its versions (PocketBase 0.25, Tailwind 3, bits-ui 1, ...)
and its component code, hooks and migrations target old APIs and must be adapted, not copied.

- Resolve versions with `npm view <pkg> version` at implementation time, never from memory.
  Install with caret ranges and commit the lockfile.
- If the newest major of a tool is not supported by the rest of the toolchain, use the newest
  compatible version and record the blocker below. The CI ticket (bananasplit#25) revisits them.
- PocketBase is pinned to an exact version in a single `.pb-version` file, read by the Dockerfile,
  the dev script, the test harness and CI.

### PocketBase moved off GitHub

`github.com/pocketbase/pocketbase` is archived (last release there: v0.40.6). Any github.com
download URL is stale, and Dependabot/Renovate will not see new versions.

- Releases: `https://ganigeorgiev.com/pocketbase/pocketbase/releases` (JS-rendered page)
- Binaries:
  `https://ganigeorgiev.com/meta/pocketbase/pocketbase/download/v{VERSION}/pocketbase_{VERSION}_{os}_{arch}.zip`
  (os: `linux` | `darwin` | `windows`, arch: `amd64` | `arm64`)
- JS SDK: `https://ganigeorgiev.com/pocketbase/js-sdk`; the npm package is still `pocketbase`.
- To find the newest version, probe the download URL for the next patch/minor (the releases page
  needs JavaScript).

### PocketBase API drift

The JSVM and Web APIs changed a lot since 0.25 (for example, since v0.27 all CRUD API rules are
checked **before** the `*Request` hooks fire). Before writing hooks or migrations, read the current
docs (pocketbase.io/jsvm, /docs/js-overview, /docs/js-migrations) and the changelog from 0.25 to
the pinned version. Names used in tickets (`routerAdd`, `cronAdd`, `onRecord*Request`,
`$app.runInTransaction`, `$http.send`, `$os.getenv`, `$filesystem`, settings and rate-limit field
names, `Collection`/`Field` constructors) describe intent; verify each against the real docs.

Verified facts about 0.43.1 (add to this list as you learn more):

- The generated `pocketbase/pb_data/types.d.ts` (written by `scripts/dev.sh`) is the most reliable
  API reference. Hooks and migrations reference it with `/// <reference path=...>`.
- Global hook functions include `onBootstrap`, `onRecord*Request`, `onMailer*`, `onTerminate`;
  there is **no global `onServe`**.
- `pocketbase serve` applies pending migrations **after** `onBootstrap`. On a fresh DB a
  migration therefore overwrites values a bootstrap hook set; migrations touching env-controlled
  settings must read the same env vars.
- Password fields accept `max` up to **71**.
- Rate-limit labels: `*:auth` (all auth methods), `*:authRefresh`, `*:authWithPassword`,
  `*:requestVerification`, `*:confirmVerification`, `*:requestPasswordReset`,
  `*:confirmPasswordReset`, `*:requestEmailChange`, `*:confirmEmailChange`, `*:requestOTP`,
  `*:list|view|create|update|delete|file`, `<collection>:<tag>`, paths (`/api/`, `POST /a/b`).
  Limits are per IP; audience `''`, `@guest` or `@auth`; superusers are never limited.

### Resolved versions (2026-12-09)

| Package                        | Version | Notes                                                     |
| ------------------------------ | ------- | --------------------------------------------------------- |
| PocketBase server              | 0.43.1  | exact pin in `.pb-version`                                |
| Node (Docker build stage)      | 26.x    | current LTS ("Lithium"), 26.15.0                          |
| `pocketbase` (JS SDK)          | 0.29.0  |                                                           |
| `svelte`                       | 5.60.2  |                                                           |
| `@sveltejs/kit`                | 3.5.2   |                                                           |
| `@sveltejs/adapter-static`     | 4.0.1   |                                                           |
| `@sveltejs/vite-plugin-svelte` | 7.3.3   |                                                           |
| `vite`                         | 8.4.2   |                                                           |
| `tailwindcss`                  | 4.3.5   | with `@tailwindcss/vite` 4.3.5                            |
| `@tailwindcss/typography`      | 0.5.20  | loaded via `@plugin` in CSS                               |
| `@tailwindcss/forms`           | 0.5.11  | loaded via `@plugin` in CSS                               |
| `bits-ui`                      | 2.24.0  |                                                           |
| `shadcn-svelte` (CLI)          | 1.8.2   |                                                           |
| `layerchart`                   | 2.16.0  |                                                           |
| `svelte-sonner`                | 1.2.3   |                                                           |
| `@lucide/svelte`               | 1.89.0  | `lucide-svelte` is deprecated in favour of this package   |
| `mode-watcher`                 | 1.1.0   |                                                           |
| `@tanstack/table-core`         | 9.3.1   |                                                           |
| `svelte-i18n`                  | 4.0.1   |                                                           |
| `zod`                          | 4.6.7   |                                                           |
| `vitest`                       | 5.1.2   |                                                           |
| `@playwright/test`             | 1.65.2  |                                                           |
| `prettier`                     | 3.10.2  |                                                           |
| `prettier-plugin-svelte`       | 4.2.0   |                                                           |
| `prettier-plugin-tailwindcss`  | 0.8.1   |                                                           |
| `svelte-check`                 | 4.7.9   |                                                           |
| `typescript`                   | 6.0.3   | **blocked from 7.x**, see below                           |
| `@types/node`                  | 26.6.11 | referenced only from Node-side test files                 |
| `@fontsource-variable/inter`   | 5.3.1   | shadcn `vega` preset font, self-hosted; may change in #62 |
| `tailwind-variants`            | 3.3.1   | **held at 3.x** by the shadcn-svelte registry, see below  |
| `tw-animate-css`               | 1.4.0   | added by shadcn-svelte                                    |
| `cn`                           | 0.5.2   | class merging for `cn()` in `#lib/utils.ts`               |
| `sv` (scaffolding CLI)         | 1.8.0   | used once to create the app                               |

Known blockers:

- **TypeScript 7.0**: `svelte-check` 4.7.9 peers on `typescript ^5 || ^6`, and `@sveltejs/kit`
  3.5.2 peers on `^6.0.0 || ^7.1.0` (7.0.x is excluded). Use 6.0.x until `svelte-check` supports 7
  and 7.1 is released.

- **tailwind-variants 4**: `shadcn-svelte add` installs `tailwind-variants@^3` for its
  components and would downgrade 4.x on every component add. Stay on 3.x while the registry
  requires it.
- **`postcss-selector-parser`**: `@tailwindcss/typography` 0.5.20 pins 6.0.10, which has a
  moderate advisory (GHSA-rj75-hqrm-r3gf). `package.json` `overrides` forces `^6.1.6`
  (same major). Drop the override when typography ships a fixed range.

Update this table when a ticket installs a package or bumps a version.

## Stack (user decisions)

### Backend

- **PocketBase**, latest release. Custom logic lives in JSVM hooks (`hooks/*.pb.js`, goja
  runtime). There is no npm in hooks; `require()` loads only local CommonJS files, e.g.
  ``require(`${__hooks}/lib/x.js`)``.
- Schema is defined by JS migrations in `migrations/`.
- Custom routes live under `/api/bananasplit/...`.

### Frontend

- **Svelte 5** (runes) + **SvelteKit** (latest major), `adapter-static` with
  `fallback: 'index.html'` (SPA) and `ssr = false`, except the prerendered `/landing`.
- **Tailwind CSS 4**, CSS-first config: `@import 'tailwindcss'` and the `@tailwindcss/vite`
  plugin, no `tailwind.config.*`; plugins via `@plugin` in CSS.
- shadcn-svelte (current CLI, bits-ui 2, Tailwind 4 flavour), `@lucide/svelte`, svelte-sonner,
  mode-watcher, layerchart 2, the `pocketbase` JS SDK, `@tanstack/table-core`, zod, svelte-i18n.
- SvelteKit 3 has no `svelte.config.js`: Kit options (adapter, compiler options) live in the
  `sveltekit()` plugin call in `vite.config.ts`.
- `src/lib` is imported through the package.json subpath import `#lib/*` (SvelteKit 3's
  replacement for `$lib`), **with the `.js` extension**, e.g. `import { pb } from '#lib/pocketbase.js'`.
  shadcn-svelte is configured with the same aliases (`components.json`).
- shadcn-svelte was initialised with the `vega` preset (neutral base, lucide icons, Inter). The
  bananasplit identity replaces its theme variables in bananasplit#62.

### Deployment: single container

- Multi-stage Dockerfile: a Node (current LTS) stage builds the SPA into `/pb/pb_public`; the final
  alpine image has the PocketBase binary (downloaded from the new host, amd64 + arm64),
  `migrations/` copied to `/pb/pb_migrations` and `hooks/` to `/pb/pb_hooks`.
- `compose.yml` mounts `./pocketbase/pb_data`, plus `hooks/` and `migrations/` so they can be
  edited without rebuilding.
- The Dockerfile reads the PocketBase version from `.pb-version` (override with
  `--build-arg PB_VERSION=x.y.z`) and downloads the binary for `TARGETARCH`.
- First run: create the superuser from the installer link PocketBase prints in the logs, or run
  `/pb/pocketbase superuser upsert EMAIL PASSWORD --dir=/pb/pb_data` in the container.
- Same origin: in production the SDK base URL is `window.location.origin` (no build-time URL). In
  dev, Vite proxies `/api` and `/_` to `http://localhost:8090`.

### Runtime config

A static build cannot contain feature flags, the analytics provider or the default currency, so the
SPA fetches `GET /api/bananasplit/config` at startup and caches it for offline use. The route reads
env vars with `$os.getenv`. See bananasplit#4.

### Deployment config (env vars)

Applied by `hooks/settings.pb.js` on every boot; env wins over the admin UI, unset or empty vars
leave the stored setting alone. `compose.yml` passes them through and `.env.example` lists them.

| Var                                       | Effect                                                          |
| ----------------------------------------- | --------------------------------------------------------------- |
| `APP_URL`                                 | `meta.appURL`, the base of links in emails (`{APP_URL}`)        |
| `SMTP_HOST`                               | enables SMTP with this host                                     |
| `SMTP_PORT`                               | default 587                                                     |
| `SMTP_USERNAME`, `SMTP_PASSWORD`          | SMTP auth                                                       |
| `SMTP_TLS`                                | `true` for implicit TLS                                         |
| `MAIL_SENDER_ADDRESS`, `MAIL_SENDER_NAME` | `meta.senderAddress`, `meta.senderName` (default `bananasplit`) |
| `AUTH_TOKEN_DAYS`                         | `users` auth token lifetime in days (default 30)                |

Without SMTP, PocketBase falls back to the local `sendmail` and logs failures, which is fine in dev.
The runtime-config route (bananasplit#4) adds feature-flag vars.

### Money and dates

- Money is stored as **integer minor units** (cents) everywhere: `number` fields with
  `onlyInt: true`. Never use floats for amounts or balances.
- Dates are date-only `YYYY-MM-DD`.

## Split calculation

User priority: very robust for 2-20 people, with a robust test suite.

Spliit's approach is the baseline: integer minor units, **largest-remainder (Hamilton)
apportionment** so shares always sum to exactly the amount and each share is the floor or ceil of
its exact quota, with rows sorted by participant id so row order never matters. Its weaknesses:

1. Shares are recomputed on every read, so a later algorithm change silently rewrites historical
   balances.
2. `amount * share` can exceed 2^53 in BY_AMOUNT mode at the maximum amount, losing precision.
3. The tie-break rotates by position index modulo participant count, so the winner of a leftover
   unit changes whenever the participant set changes.

Decisions:

- The **server computes each participant's owed amount at write time and stores it** in
  `expense_paid_for.amount`, the authoritative snapshot. `shares` stays as the input weight.
- Balances, stats, exports and the global balance **sum stored amounts and never recompute
  shares**.
- **One split engine**: a single TypeScript source, compiled to a CommonJS file used by the
  PocketBase hooks and imported by the frontend (previews, offline). Integer-only, with asserted
  input bounds so every intermediate stays below 2^53. A BigInt oracle exists in tests only.
- The tie-break is decided by measurement in the engine ADR (`docs/splits.md`, bananasplit#12),
  with a per-participant hash tie-break as the default proposal.
- Testing (bananasplit#12, #52, #59): exhaustive small cases, property tests for n = 2..20, oracle
  differential tests, golden fixtures, cross-runtime parity, mutation testing, fairness simulation
  and a live integrity check.

## Offline-first

User priority: the PWA must really work offline. Spliit's service worker only caches static assets,
so it needs a connection. Bananasplit has:

- an app shell that loads with no network (bananasplit#24);
- a **per-user IndexedDB mirror** of everything the user can see, behind a repository API
  (bananasplit#54);
- an **outbox** of queued writes replayed on reconnect, with conflict resolution UI
  (bananasplit#58);
- a **sync protocol**: change feed, tombstones, idempotent client-generated ids, optimistic
  concurrency with `rev`/`baseRev` (bananasplit#55);
- an offline-safe session and a connectivity indicator (bananasplit#56);
- tests on the production build (bananasplit#61).

Scope (decision, can be widened later):

- **Offline**: read everything you can see; create, edit and delete expenses (including
  reimbursements); personal prefs.
- **Online only**: create group, group settings, members and invites, group deletion and restore,
  account, recurring-series management (pause/resume/stop), AI features, fetching new exchange
  rates. These controls are disabled with an explanation when offline.

Rules:

- All UI reads and writes of synced data go through `src/lib/repo`. Components never call
  `pb.collection(...)` directly.
- Recurring occurrences are created by the server cron, so they appear on the next sync.

## Data model

Collections, created by the schema tickets (bananasplit#5, #6, #7, #11):

- **`users`** (PocketBase auth collection, bananasplit#5): email + password only (no username),
  password 8-71 chars, auth token 30 days (`AUTH_TOKEN_DAYS`). Extra fields: `name` (required,
  max 50, defaults to the email local part on create), `locale`, `format_locale` (BCP-47-ish
  pattern, empty = auto), `currency_display` (`symbol` | `code`, defaults to `symbol`), plus
  PocketBase's default `avatar`. Rules: public create, self-only list/view/update/delete;
  `emailVisibility` is forced off. Verification, password-reset and email-change mails link to
  the SPA routes `/confirm-verification/{TOKEN}`, `/confirm-password-reset/{TOKEN}` and
  `/confirm-email-change/{TOKEN}`. Email verification is required before using the app. Rate
  limiting is enabled with per-IP limits on auth, request/confirm and guest sign-up endpoints.
  via `hooks/groups.pb.js`), `currency_code` (`^[A-Z]{3}# Bananasplit architecture

Bananasplit is an expense-splitting app. It rebuilds the features of
[Spliit](https://github.com/spliit-app/spliit) (Next.js + Prisma + tRPC, no accounts) on a
**PocketBase** backend with a **SvelteKit SPA** frontend, and adds real user accounts, email
verification, password reset and group invite links (patterns from the author's `edh-stats`
project, SvelteKit + PocketBase).

This document records decisions that every ticket assumes. Decisions marked as user decisions are
settled; change them only when the user asks. Later tickets keep this file current.

## Dependency policy

Use the **latest stable release** of PocketBase, Svelte, SvelteKit and every other dependency.
edh-stats is a pattern reference only: its versions (PocketBase 0.25, Tailwind 3, bits-ui 1, ...)
and its component code, hooks and migrations target old APIs and must be adapted, not copied.

- Resolve versions with `npm view <pkg> version` at implementation time, never from memory.
  Install with caret ranges and commit the lockfile.
- If the newest major of a tool is not supported by the rest of the toolchain, use the newest
  compatible version and record the blocker below. The CI ticket (bananasplit#25) revisits them.
- PocketBase is pinned to an exact version in a single `.pb-version` file, read by the Dockerfile,
  the dev script, the test harness and CI.

### PocketBase moved off GitHub

`github.com/pocketbase/pocketbase` is archived (last release there: v0.40.6). Any github.com
download URL is stale, and Dependabot/Renovate will not see new versions.

- Releases: `https://ganigeorgiev.com/pocketbase/pocketbase/releases` (JS-rendered page)
- Binaries:
  `https://ganigeorgiev.com/meta/pocketbase/pocketbase/download/v{VERSION}/pocketbase_{VERSION}_{os}_{arch}.zip`
  (os: `linux` | `darwin` | `windows`, arch: `amd64` | `arm64`)
- JS SDK: `https://ganigeorgiev.com/pocketbase/js-sdk`; the npm package is still `pocketbase`.
- To find the newest version, probe the download URL for the next patch/minor (the releases page
  needs JavaScript).

### PocketBase API drift

The JSVM and Web APIs changed a lot since 0.25 (for example, since v0.27 all CRUD API rules are
checked **before** the `*Request` hooks fire). Before writing hooks or migrations, read the current
docs (pocketbase.io/jsvm, /docs/js-overview, /docs/js-migrations) and the changelog from 0.25 to
the pinned version. Names used in tickets (`routerAdd`, `cronAdd`, `onRecord*Request`,
`$app.runInTransaction`, `$http.send`, `$os.getenv`, `$filesystem`, settings and rate-limit field
names, `Collection`/`Field` constructors) describe intent; verify each against the real docs.

Verified facts about 0.43.1 (add to this list as you learn more):

- The generated `pocketbase/pb_data/types.d.ts` (written by `scripts/dev.sh`) is the most reliable
  API reference. Hooks and migrations reference it with `/// <reference path=...>`.
- Global hook functions include `onBootstrap`, `onRecord*Request`, `onMailer*`, `onTerminate`;
  there is **no global `onServe`**.
- `pocketbase serve` applies pending migrations **after** `onBootstrap`. On a fresh DB a
  migration therefore overwrites values a bootstrap hook set; migrations touching env-controlled
  settings must read the same env vars.
- Password fields accept `max` up to **71**.
- Rate-limit labels: `*:auth` (all auth methods), `*:authRefresh`, `*:authWithPassword`,
  `*:requestVerification`, `*:confirmVerification`, `*:requestPasswordReset`,
  `*:confirmPasswordReset`, `*:requestEmailChange`, `*:confirmEmailChange`, `*:requestOTP`,
  `*:list|view|create|update|delete|file`, `<collection>:<tag>`, paths (`/api/`, `POST /a/b`).
  Limits are per IP; audience `''`, `@guest` or `@auth`; superusers are never limited.

### Resolved versions (2026-12-09)

| Package                        | Version | Notes                                                     |
| ------------------------------ | ------- | --------------------------------------------------------- |
| PocketBase server              | 0.43.1  | exact pin in `.pb-version`                                |
| Node (Docker build stage)      | 26.x    | current LTS ("Lithium"), 26.15.0                          |
| `pocketbase` (JS SDK)          | 0.29.0  |                                                           |
| `svelte`                       | 5.60.2  |                                                           |
| `@sveltejs/kit`                | 3.5.2   |                                                           |
| `@sveltejs/adapter-static`     | 4.0.1   |                                                           |
| `@sveltejs/vite-plugin-svelte` | 7.3.3   |                                                           |
| `vite`                         | 8.4.2   |                                                           |
| `tailwindcss`                  | 4.3.5   | with `@tailwindcss/vite` 4.3.5                            |
| `@tailwindcss/typography`      | 0.5.20  | loaded via `@plugin` in CSS                               |
| `@tailwindcss/forms`           | 0.5.11  | loaded via `@plugin` in CSS                               |
| `bits-ui`                      | 2.24.0  |                                                           |
| `shadcn-svelte` (CLI)          | 1.8.2   |                                                           |
| `layerchart`                   | 2.16.0  |                                                           |
| `svelte-sonner`                | 1.2.3   |                                                           |
| `@lucide/svelte`               | 1.89.0  | `lucide-svelte` is deprecated in favour of this package   |
| `mode-watcher`                 | 1.1.0   |                                                           |
| `@tanstack/table-core`         | 9.3.1   |                                                           |
| `svelte-i18n`                  | 4.0.1   |                                                           |
| `zod`                          | 4.6.7   |                                                           |
| `vitest`                       | 5.1.2   |                                                           |
| `@playwright/test`             | 1.65.2  |                                                           |
| `prettier`                     | 3.10.2  |                                                           |
| `prettier-plugin-svelte`       | 4.2.0   |                                                           |
| `prettier-plugin-tailwindcss`  | 0.8.1   |                                                           |
| `svelte-check`                 | 4.7.9   |                                                           |
| `typescript`                   | 6.0.3   | **blocked from 7.x**, see below                           |
| `@types/node`                  | 26.6.11 | referenced only from Node-side test files                 |
| `@fontsource-variable/inter`   | 5.3.1   | shadcn `vega` preset font, self-hosted; may change in #62 |
| `tailwind-variants`            | 3.3.1   | **held at 3.x** by the shadcn-svelte registry, see below  |
| `tw-animate-css`               | 1.4.0   | added by shadcn-svelte                                    |
| `cn`                           | 0.5.2   | class merging for `cn()` in `#lib/utils.ts`               |
| `sv` (scaffolding CLI)         | 1.8.0   | used once to create the app                               |

Known blockers:

- **TypeScript 7.0**: `svelte-check` 4.7.9 peers on `typescript ^5 || ^6`, and `@sveltejs/kit`
  3.5.2 peers on `^6.0.0 || ^7.1.0` (7.0.x is excluded). Use 6.0.x until `svelte-check` supports 7
  and 7.1 is released.

- **tailwind-variants 4**: `shadcn-svelte add` installs `tailwind-variants@^3` for its
  components and would downgrade 4.x on every component add. Stay on 3.x while the registry
  requires it.
- **`postcss-selector-parser`**: `@tailwindcss/typography` 0.5.20 pins 6.0.10, which has a
  moderate advisory (GHSA-rj75-hqrm-r3gf). `package.json` `overrides` forces `^6.1.6`
  (same major). Drop the override when typography ships a fixed range.

Update this table when a ticket installs a package or bumps a version.

## Stack (user decisions)

### Backend

- **PocketBase**, latest release. Custom logic lives in JSVM hooks (`hooks/*.pb.js`, goja
  runtime). There is no npm in hooks; `require()` loads only local CommonJS files, e.g.
  ``require(`${__hooks}/lib/x.js`)``.
- Schema is defined by JS migrations in `migrations/`.
- Custom routes live under `/api/bananasplit/...`.

### Frontend

- **Svelte 5** (runes) + **SvelteKit** (latest major), `adapter-static` with
  `fallback: 'index.html'` (SPA) and `ssr = false`, except the prerendered `/landing`.
- **Tailwind CSS 4**, CSS-first config: `@import 'tailwindcss'` and the `@tailwindcss/vite`
  plugin, no `tailwind.config.*`; plugins via `@plugin` in CSS.
- shadcn-svelte (current CLI, bits-ui 2, Tailwind 4 flavour), `@lucide/svelte`, svelte-sonner,
  mode-watcher, layerchart 2, the `pocketbase` JS SDK, `@tanstack/table-core`, zod, svelte-i18n.
- SvelteKit 3 has no `svelte.config.js`: Kit options (adapter, compiler options) live in the
  `sveltekit()` plugin call in `vite.config.ts`.
- `src/lib` is imported through the package.json subpath import `#lib/*` (SvelteKit 3's
  replacement for `$lib`), **with the `.js` extension**, e.g. `import { pb } from '#lib/pocketbase.js'`.
  shadcn-svelte is configured with the same aliases (`components.json`).
- shadcn-svelte was initialised with the `vega` preset (neutral base, lucide icons, Inter). The
  bananasplit identity replaces its theme variables in bananasplit#62.

### Deployment: single container

- Multi-stage Dockerfile: a Node (current LTS) stage builds the SPA into `/pb/pb_public`; the final
  alpine image has the PocketBase binary (downloaded from the new host, amd64 + arm64),
  `migrations/` copied to `/pb/pb_migrations` and `hooks/` to `/pb/pb_hooks`.
- `compose.yml` mounts `./pocketbase/pb_data`, plus `hooks/` and `migrations/` so they can be
  edited without rebuilding.
- The Dockerfile reads the PocketBase version from `.pb-version` (override with
  `--build-arg PB_VERSION=x.y.z`) and downloads the binary for `TARGETARCH`.
- First run: create the superuser from the installer link PocketBase prints in the logs, or run
  `/pb/pocketbase superuser upsert EMAIL PASSWORD --dir=/pb/pb_data` in the container.
- Same origin: in production the SDK base URL is `window.location.origin` (no build-time URL). In
  dev, Vite proxies `/api` and `/_` to `http://localhost:8090`.

### Runtime config

A static build cannot contain feature flags, the analytics provider or the default currency, so the
SPA fetches `GET /api/bananasplit/config` at startup and caches it for offline use. The route reads
env vars with `$os.getenv`. See bananasplit#4.

### Deployment config (env vars)

Applied by `hooks/settings.pb.js` on every boot; env wins over the admin UI, unset or empty vars
leave the stored setting alone. `compose.yml` passes them through and `.env.example` lists them.

| Var                                       | Effect                                                          |
| ----------------------------------------- | --------------------------------------------------------------- |
| `APP_URL`                                 | `meta.appURL`, the base of links in emails (`{APP_URL}`)        |
| `SMTP_HOST`                               | enables SMTP with this host                                     |
| `SMTP_PORT`                               | default 587                                                     |
| `SMTP_USERNAME`, `SMTP_PASSWORD`          | SMTP auth                                                       |
| `SMTP_TLS`                                | `true` for implicit TLS                                         |
| `MAIL_SENDER_ADDRESS`, `MAIL_SENDER_NAME` | `meta.senderAddress`, `meta.senderName` (default `bananasplit`) |
| `AUTH_TOKEN_DAYS`                         | `users` auth token lifetime in days (default 30)                |

Without SMTP, PocketBase falls back to the local `sendmail` and logs failures, which is fine in dev.
The runtime-config route (bananasplit#4) adds feature-flag vars.

### Money and dates

- Money is stored as **integer minor units** (cents) everywhere: `number` fields with
  `onlyInt: true`. Never use floats for amounts or balances.
- Dates are date-only `YYYY-MM-DD`.

## Split calculation

User priority: very robust for 2-20 people, with a robust test suite.

Spliit's approach is the baseline: integer minor units, **largest-remainder (Hamilton)
apportionment** so shares always sum to exactly the amount and each share is the floor or ceil of
its exact quota, with rows sorted by participant id so row order never matters. Its weaknesses:

1. Shares are recomputed on every read, so a later algorithm change silently rewrites historical
   balances.
2. `amount * share` can exceed 2^53 in BY_AMOUNT mode at the maximum amount, losing precision.
3. The tie-break rotates by position index modulo participant count, so the winner of a leftover
   unit changes whenever the participant set changes.

Decisions:

- The **server computes each participant's owed amount at write time and stores it** in
  `expense_paid_for.amount`, the authoritative snapshot. `shares` stays as the input weight.
- Balances, stats, exports and the global balance **sum stored amounts and never recompute
  shares**.
- **One split engine**: a single TypeScript source, compiled to a CommonJS file used by the
  PocketBase hooks and imported by the frontend (previews, offline). Integer-only, with asserted
  input bounds so every intermediate stays below 2^53. A BigInt oracle exists in tests only.
- The tie-break is decided by measurement in the engine ADR (`docs/splits.md`, bananasplit#12),
  with a per-participant hash tie-break as the default proposal.
- Testing (bananasplit#12, #52, #59): exhaustive small cases, property tests for n = 2..20, oracle
  differential tests, golden fixtures, cross-runtime parity, mutation testing, fairness simulation
  and a live integrity check.

## Offline-first

User priority: the PWA must really work offline. Spliit's service worker only caches static assets,
so it needs a connection. Bananasplit has:

- an app shell that loads with no network (bananasplit#24);
- a **per-user IndexedDB mirror** of everything the user can see, behind a repository API
  (bananasplit#54);
- an **outbox** of queued writes replayed on reconnect, with conflict resolution UI
  (bananasplit#58);
- a **sync protocol**: change feed, tombstones, idempotent client-generated ids, optimistic
  concurrency with `rev`/`baseRev` (bananasplit#55);
- an offline-safe session and a connectivity indicator (bananasplit#56);
- tests on the production build (bananasplit#61).

Scope (decision, can be widened later):

- **Offline**: read everything you can see; create, edit and delete expenses (including
  reimbursements); personal prefs.
- **Online only**: create group, group settings, members and invites, group deletion and restore,
  account, recurring-series management (pause/resume/stop), AI features, fetching new exchange
  rates. These controls are disabled with an explanation when offline.

Rules:

- All UI reads and writes of synced data go through `src/lib/repo`. Components never call
  `pb.collection(...)` directly.
- Recurring occurrences are created by the server cron, so they appear on the next sync.

## Data model

Collections, created by the schema tickets (bananasplit#5, #6, #7, #11):

- **`users`** (PocketBase auth collection, bananasplit#5): email + password only (no username),
  password 8-71 chars, auth token 30 days (`AUTH_TOKEN_DAYS`). Extra fields: `name` (required,
  max 50, defaults to the email local part on create), `locale`, `format_locale` (BCP-47-ish
  pattern, empty = auto), `currency_display` (`symbol` | `code`, defaults to `symbol`), plus
  PocketBase's default `avatar`. Rules: public create, self-only list/view/update/delete;
  `emailVisibility` is forced off. Verification, password-reset and email-change mails link to
  the SPA routes `/confirm-verification/{TOKEN}`, `/confirm-password-reset/{TOKEN}` and
  `/confirm-email-change/{TOKEN}`. Email verification is required before using the app. Rate
  limiting is enabled with per-IP limits on auth, request/confirm and guest sign-up endpoints.

  or empty), `owner` (rel users), `members` (rel users, multiple), `invite_key` (32 chars,
  autogenerated `[a-z0-9]{32}`, unique), `delete_at` (date, empty = not scheduled), `rev` (int,
  starts at 0), `created`, `updated`.
  - Rules: list/view for verified members. Create: verified user, `owner` = self and `members` =
    exactly [self], no `invite_key`/`delete_at`/`rev`. Update: the owner, without touching
    `members`, `owner`, `invite_key`, `delete_at` or `rev` (that includes the `members+`/
    `members-` modifiers). Delete: nobody (scheduled-deletion flow, bananasplit#29).

- **`participants`** (bananasplit#6): `group` (rel, cascade delete), `name` (2-50, unique per
  group case-insensitively), `user` (rel users, optional; unique per (group, user) when set),
  `rev`, `created`, `updated`. A participant is either linked to a user (a member) or a
  **guest** (name only). Joining via invite claims an unlinked guest or creates a new participant.
  - Rules: list/view for verified members of the group. Create/update/delete: none; custom routes
    (create group, join, group settings) write participants because they must keep names unique,
    claim guests and log activity.
- **`categories`** (bananasplit#7): `key`, `grouping`, `name`, `sort_order`, `spliit_id`. Seeded
  by migration with Spliit's 44 categories (7 groupings incl. `Life/Donation`), readable by any
  signed-in user, no client writes.
  - **Key scheme**: `<grouping slug>.<name slug>`, where a slug is the lower-cased text with runs
    of non-alphanumerics replaced by `-` (e.g. `food-and-drink.dining-out`,
    `transportation.bus-train`, `utilities.tv-phone-internet`). Keys are stable and unique; the
    frontend maps them to i18n strings and icons. Record ids differ per instance, so code refers to
    categories by key.
  - `uncategorized.general` (`sort_order` 0) is the default: an expense without a category falls
    back to it via `defaultCategoryId(app)` in `hooks/lib/categories.js`.
  - `sort_order` and `spliit_id` are Spliit's numeric ids (0-43), so the Spliit import
    (bananasplit#45) can map `categoryId` directly.
  - The seed (`migrations/1796826001_categories_seed.js`) upserts by key, so re-running it never
    duplicates. Add new categories in a new migration that upserts by key the same way.
- **`expenses`**: `group`, `expense_date`, `title`, `category`, `amount`, `original_amount`,
  `original_currency`, `conversion_rate`, `paid_by` (rel participants), `is_reimbursement`,
  `split_mode` (`EVENLY` | `BY_SHARES` | `BY_PERCENTAGE` | `BY_AMOUNT`), `notes`,
  `recurrence_rule` (`NONE` | `DAILY` | `WEEKLY` | `MONTHLY` | `YEARLY`), `series` (rel
  recurring_series, optional, set on every occurrence), `created_by` (rel users),
  `external_source` (text, max 64, default `''`), `external_id` (text, max 128), `rev`,
  `created`, `updated`.
  - `(group, external_source, external_id)` is unique per group when `external_id` is non-empty,
    so integrations can re-run batches without duplicates and look up earlier creations, also after
    deletion (tombstones keep the external key, with longer retention). This is distinct from the
    client-generated record `id` used for offline replay. See bananasplit#64.
- **`expense_paid_for`**: `expense` (cascade), `participant` (cascade), `shares` (int input
  weight: EVENLY = 100 each, BY_SHARES = shares × 100, BY_PERCENTAGE = percent × 100 summing to
  10000, BY_AMOUNT = minor units), `amount` (int minor units, the stored owed amount computed by
  the split engine). Σ `amount` per expense == `expense.amount`, enforced on write and by the
  integrity check.
- **`expense_documents`**: `group`, `expense` (optional until attached), `file`, `width`,
  `height`.
- **`recurring_series`** (replaces Spliit's `RecurringExpenseLink`): `group`, `rule`,
  `anchor_day` (nullable, MONTHLY/YEARLY only), `next_date` (nullable when not active), `status`
  (`active` | `paused` | `ended`), `last_expense` (rel expenses: the latest occurrence, the
  template for future ones), `occurrences` (int), `created_by`, `ended_at`, `rev`. Drives the
  recurring list UI and the server cron.
- **`activities`**: `group`, `user` (nullable for system actions), `time`, `activity_type`
  (`UPDATE_GROUP` | `CREATE_EXPENSE` | `UPDATE_EXPENSE` | `DELETE_EXPENSE` |
  `SCHEDULE_GROUP_DELETION` | `RESTORE_GROUP` | `RECURRING_CREATED` | `RECURRING_OCCURRENCE` |
  `RECURRING_UPDATED` | `RECURRING_PAUSED` | `RECURRING_RESUMED` | `RECURRING_ENDED` + member
  events), `participant`, `expense`, `data`. Written server-side only.
- **`user_group_prefs`**: `user`, `group`, `favorite` (bool), `default_splitting` (json).
  Replaces Spliit's localStorage favorites and saved splitting options.
- **`tombstones`**: `collection`, `record_id`, `group`, `deleted_at`, `rev`. Written by delete
  hooks; feeds offline sync.

## Access rules and API

- Everything under a group is readable by **verified** members only:
  `@request.auth.verified = true && group.members.id ?= @request.auth.id` (or the equivalent
  relation chain). Unverified accounts can sign in but see and create nothing.
- Migrations keep rules in named constants (see `migrations/1796825000_groups_participants.js`).
  `tests/integration/migrations.test.ts` checks that all migrations apply, roll back and re-apply.
- `expenses`, `expense_paid_for`, `recurring_series` and `activities` have **no direct client write
  rules**. Writes go through custom routes under `/api/bananasplit/...` that validate input and use
  `$app.runInTransaction`.
- Never expose other users' emails. Participants carry their own display name.
- Every custom route and every collection has a row in the permission matrix in
  `tests/integration/permissions.test.ts` (bananasplit#35); its meta-test fails otherwise.
- Integration API (external ids, idempotent create, lookup, batch, OpenAPI spec): bananasplit#64
  and #65.

## Routing

- `/` has no UI. Signed-in users (stored session) go straight to `/groups`; everyone else goes to
  the public, prerendered `/landing`.
- `/landing` stays reachable for signed-in users too (bananasplit#53).

## UI requirements

- A **list of recurring expenses** with Active / Paused / Ended status (bananasplit#57). Recurring
  activity (series created, changed, paused, resumed, ended, and every automatic occurrence) appears
  in the activity log.
- In the new/edit expense form, **recurrence sits behind an "Advanced" disclosure**, collapsed by
  default. It auto-expands when editing an expense that already recurs or when that section has a
  validation error.

## Design

User decision: Spliit's structure and flows with a new bananasplit visual identity (yellow-forward
palette, original banana logo, self-hosted fonts). Settled in bananasplit#62, which has a sign-off
gate: the agent proposes 2-3 palettes and waits for the user to choose. The design system and UI
guide live in `docs/design.md` (created by that ticket).

## Code style

- Prettier is the formatter, using edh-stats' style: `singleQuote: true`, `trailingComma: 'none'`,
  `printWidth: 100`, plugins `prettier-plugin-svelte` + `prettier-plugin-tailwindcss`, with the
  `tailwindStylesheet` option pointing at the app CSS (Tailwind 4).
- No superfluous or narrational comments; comment only non-obvious reasoning.
- Every file ends with a newline.

## Tests

- **vitest** for pure TS libs, with Spliit's `*.test.ts` ported alongside each lib.
- **Integration tests** in `tests/integration/` against a real PocketBase binary at the pinned
  version. The global setup fetches the binary via `scripts/pocketbase-bin.sh`; `setup.ts` starts
  **one PocketBase per test file** with a fresh temp data dir, the repo's `hooks/` and
  `migrations/` and a free port, so files are isolated and run in parallel. Superuser and users
  are created through the API (users pre-verified). Each instance sends mail to an in-process SMTP
  catcher (`tests/integration/smtp.ts`) through the `SMTP_*` env vars, so tests can read mailed
  links and tokens, and 127.0.0.1 is excluded from rate limiting (tests turn this off to test
  limits).
- **Playwright** e2e suites (bananasplit#46, #47, #61).

## Source references

Spliit and edh-stats may not exist locally. Each ticket summarises the behaviour it needs. A cited
Spliit path such as `src/lib/balances.ts` refers to that file in github.com/spliit-app/spliit.
