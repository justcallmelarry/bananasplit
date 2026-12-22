# Bananasplit

Expense splitting: Spliit's features on PocketBase + a SvelteKit SPA, with real accounts and
invite links. **Read [ARCHITECTURE.md](ARCHITECTURE.md) before starting any task.** It holds the
settled decisions, dependency policy, split design, offline architecture and data model. Keep it
current when your task changes any of them.

## Workflow (kanzo)

- Work comes from the kanzo board (project `bananasplit`). Pick tasks with `next_task`, comment
  progress on the ticket, and move it to `review` when done (with how to resume) or when stuck.
- **Never start a task whose `waits_on` tasks are not all done**, even if `next_task` returns it.
  If a dependency looks wrong, comment on the ticket instead of working around it.
- Priorities are aligned so no P0 waits on a lower priority. If you find a new inversion, raise the
  dependency's priority and comment.
- Branches: work for the coming release goes on `next/vX.Y.Z` (the version it will ship as), cut from
  `main`; every ticket of that release lands there. When the release is ready it becomes one PR into
  `main`, merged once CI passes, and `scripts/release.sh` then makes its own `release/vX.Y.Z`
  branch for the version bump and tag. Don't commit to `main` directly. The release PR's body
  follows `.github/PULL_REQUEST_TEMPLATE/next.md` (`gh pr create --template next.md`);
  `release.sh` fills its own from `release.md` there.
- No `Co-Authored-By` line crediting Claude in commits or PRs. The git hooks in `.githooks/`
  (`npm install` points `core.hooksPath` there) reject such a commit and refuse to push one.
- Any ticket that adds a custom route or a collection must also add its row to the permission
  matrix in `tests/integration/permissions.test.ts` (bananasplit#35); its meta-test fails
  otherwise.

## Dependencies

- Always use the latest stable versions. Resolve them with `npm view <pkg> version`, never from
  memory, and record them in ARCHITECTURE.md's version table.
- PocketBase is pinned in `.pb-version` and downloads from ganigeorgiev.com, not GitHub.
- Check PocketBase JSVM/API names against the current docs before using them.

## Code style

- Prettier: `singleQuote`, `trailingComma: 'none'`, `printWidth: 100`, svelte + tailwind plugins.
- Svelte 5 runes, Tailwind 4 CSS-first config, TypeScript.
- Money is integer minor units, never floats. Dates are `YYYY-MM-DD`.
- Money becomes text only via `formatMoney` / `<Money>` and is parsed only via
  `parseMoneyInput` (`#lib/money.ts`); a guard test enforces it.
- Colours only from the tokens in `src/app.css` (no hex, `rgb()`, `oklch()` or Tailwind palette
  classes; a guard test enforces it). Follow `docs/design.md` and reuse the patterns in
  `src/lib/components/app/`; the live reference is `/dev/styleguide` in `npm run dev`.
- UI reads/writes of synced data go through `src/lib/repo`, never `pb.collection(...)` directly.
- User-facing text goes through `m('Scope.key', args)` from `#lib/i18n/index.svelte.js` with the
  English in `src/lib/i18n/messages/en-US.json`; no plain-English strings in components and no
  per-page `t` objects. Plurals are ICU in the message. Layout uses logical classes (`ms-`, `pe-`,
  `start-`, `text-start`), never `ml-`, `pr-`, `left-` or `text-left` (a guard test enforces it). See ARCHITECTURE.md
  "Internationalisation".
- No superfluous or narrational comments; comment only non-obvious reasoning.
- Every file ends with a newline.

## Commands

- `scripts/dev.sh`: download the pinned PocketBase (cached in `pocketbase/bin/<version>/`), run it
  on :8090 with `hooks/`, `migrations/` and data in `pocketbase/pb_data`, plus `npm run dev` on
  :5173 (proxies `/api` and `/_` to PocketBase). `scripts/dev.sh --pb-only` runs just PocketBase.
  With Docker it also runs MailCrab (pinned in the script) and points SMTP at it, so every mail
  shows at http://localhost:1080 and `APP_URL` defaults to the dev server; `--no-mail` or an
  `SMTP_HOST` in the shell skips it.
  Documents on expenses and group deletion are on (`ENABLE_EXPENSE_DOCUMENTS=true`,
  `ENABLE_GROUP_DELETION=true`, unless the shell sets them).
  Web push is on too: the helper in `push/` runs on :8091 (Go, or Docker without it) with a key
  pair and secret made once into `pocketbase/push-dev.env`; `--no-push` or a `PUSH_SERVICE_URL` in
  the shell skips it. The settings show under `npm run dev`, but notifications only arrive from a
  build (`npm run build`, then `scripts/dev.sh --pb-only` on :8090), where the service worker runs.
- `npm run build`: static SPA into `build/`.
- `npm run build:hooks`: rebuild the bundles the PocketBase hooks share with the frontend
  (`hooks/lib/splits.js` from `src/lib/splits/`, `hooks/lib/validation.js` from
  `src/lib/validation/`, `hooks/lib/recurrence.js` from `src/lib/groups/recurrence.ts`, `hooks/lib/spliit.js` from
  `src/lib/import/spliit.ts`, `hooks/lib/money-plain.js` from `src/lib/money-plain.ts`,
  `hooks/lib/money-formats.js` from `Intl` (run it on Node 26 like CI, since the data follows ICU), and
  `hooks/lib/push-messages.js` from the `Push.*` messages of every locale)
  after changing them or `src/lib/rules.ts`; a unit test fails when one is
  stale. Read `docs/splits.md` before touching the split engine.
- `npm run check`: svelte-check (types).
- `npm run check:contrast`: WCAG AA for every colour token pair plus colour-blind-safe charts.
- `npm run i18n:check`: keys used in code exist in `en-US.json`, other locales hold no key `en-US.json`
  lacks, and every message is valid ICU with the same arguments as English.
- `npm run prettier`: check formatting; `npm run format` fixes it.
- `npm test`: unit tests (vitest, `src/**/*.test.ts`, node env). `npm run test:watch` watches.
- `cd push && go test ./...`: the push helper's own tests (`push/`, a small Go service,
  bananasplit#116; decrypts what it sends against a local HTTPS stub). `go vet ./...` and `gofmt -l .`
  must be clean. `docker compose --profile push run --rm push keys` prints a VAPID key pair.
- `scripts/release.sh patch|minor|major|X.Y.Z` (`npm run release`): opens a `release/vX.Y.Z`
  PR bumping the version, waits for its checks, squash-merges it, then tags the merge commit
  `vX.Y.Z` and pushes the tag, which publishes both Docker images. Only when asked to release;
  `--dry-run` shows the plan.
- `npm run test:integration`: integration tests in `tests/integration/**/*.test.ts` against the
  pinned PocketBase (downloaded on demand). Each test file gets its own PocketBase and empty DB,
  started by `tests/integration/setup.ts`. Use the helpers in `tests/integration/harness.ts`:
  `createUser(email?, fields?)` (verified user + signed-in SDK client), `adminClient()`,
  `client()`, `pbUrl()`, `uniqueEmail()`, `waitForMail()` / `tokenFromMail()` (captured mail),
  `restartPocketBase(env)` (fresh instance with extra env vars), `setRateLimitBypass()`.
  `PB_TEST_LOG=1` streams PocketBase output.
  Node-side test files add `/// <reference types="node" />`.
- `npm run test:browser-*` (landing, recurring, format, password-reset, no-verification after `npm run build`;
  parity needs no build): Chromium checks. Where the local Chromium lacks system libraries, run
  them in Microsoft's Playwright image with `scripts/browser-docker.sh [script...]` (all
  `test:browser-*` without arguments; needs Docker, the tag follows the installed Playwright).
- `npm run e2e`: Playwright suite in `e2e/` against the production image (`compose.e2e.yaml`,
  built, started and removed by `scripts/e2e.sh`; needs Docker). Extra arguments go to Playwright
  (`npm run e2e -- auth`); `e2e:up`, `e2e:test` and `e2e:down` keep the app running between runs.
  Locally set `CHROME_PATH` to an installed Chrome, or run `npx playwright install chromium`;
  where that Chromium cannot start, `E2E_DOCKER=1` runs Playwright in Microsoft's Playwright image.
  Tests make their own users and groups through the APIs (`e2e/api.ts`), use the `as(user)`
  fixture for each person, and never sleep. `e2e/offline/` is the offline project (`device`
  fixture, see ARCHITECTURE.md); `npm run e2e -- --project=offline` runs just that.
- `npm run screenshots`: retakes the README pictures in `docs/screenshots/` (light and dark, phone size) through `e2e/screenshots.spec.ts` against the e2e image, always with Playwright in Docker (`E2E_DOCKER=1`); the spec is skipped in `npm run e2e`. Commit the changed PNGs.
- `docker compose -f compose.yml -f compose.build.yml up --build`: production image built from the
  checkout on :8090 (plain `docker compose up` pulls the published image) (SPA at `/`, admin at `/_/`).
- `npm run seed`: demo users (`alice@example.com`, `bob@example.com`, `carol@example.com`, password
  `demo-password-123`), five groups and about sixty expenses through the real routes, for a running
  app (`scripts/dev.sh` or `docker compose up`). Needs `SUPERUSER_EMAIL` and `SUPERUSER_PASSWORD`
  (`.env` is read); `PB_URL` defaults to `http://127.0.0.1:8090`. Idempotent through the keyed create
  (`externalSource: 'seed'`); `npm run seed:reset` removes only the demo users and the groups they
  own; `npm run seed -- --large` adds a 600-expense group. Tested by `tests/integration/seed.test.ts`.
- Superuser for local dev:

  ```sh
  pocketbase/bin/$(cat .pb-version)/pocketbase superuser upsert EMAIL PASSWORD --dir=pocketbase/pb_data
  ```

Imports from `src/lib` use `#lib/...` with a `.js` extension (SvelteKit 3 removed `$lib`).
