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
- `routerUse` middleware runs before the route handler, so it sets response headers that a handler
  or PocketBase's own file route may still overwrite; `hooks/security.pb.js` uses it for security
  headers and for refusing oversized or length-less bodies on the app's own routes.
- A `*.pb.js` handler cannot read top-level `const`s, but a `require()`d lib keeps module state per
  runtime (the CSP script-hash cache in `hooks/lib/security-headers.js` relies on it).
- PocketBase serves every origin through CORS unless `--origins` lists some (an empty value still
  means `*`).
- Backups: the cron job is `__pbAutoBackup__`; `POST /api/backups {name}` makes one and a restore is
  an unzip into an empty data dir.
- Path rate-limit labels match by prefix, and **the first matching rule in the list applies**, not
  the most specific: a `/api/bananasplit/invite/` rule placed after `/api/` never fires (checked by
  `tests/integration/invite.test.ts`). Insert specific path rules before `/api/`.

### Resolved versions (2026-12-09)

| Package                          | Version | Notes                                                                                              |
| -------------------------------- | ------- | -------------------------------------------------------------------------------------------------- |
| PocketBase server                | 0.43.1  | exact pin in `.pb-version`                                                                         |
| Node (Docker build stage)        | 26.x    | current LTS ("Lithium"), 26.15.0                                                                   |
| Go (push helper build stage)     | 1.27.5  | `push/go.mod` and its Dockerfile; the helper is the only Go code                                   |
| `webpush-go`                     | 1.4.0   | push helper (bananasplit#116); its `golang-jwt/jwt/v5` is bumped to 5.4.0 and `x/crypto` to 0.61.0 |
| `pocketbase` (JS SDK)            | 0.29.0  |                                                                                                    |
| `svelte`                         | 5.60.2  |                                                                                                    |
| `@sveltejs/kit`                  | 3.5.2   |                                                                                                    |
| `@sveltejs/adapter-static`       | 4.0.1   |                                                                                                    |
| `@sveltejs/vite-plugin-svelte`   | 7.3.3   |                                                                                                    |
| `vite`                           | 8.4.2   |                                                                                                    |
| `tailwindcss`                    | 4.3.5   | with `@tailwindcss/vite` 4.3.5                                                                     |
| `@tailwindcss/typography`        | 0.5.20  | loaded via `@plugin` in CSS                                                                        |
| `@tailwindcss/forms`             | 0.5.11  | loaded via `@plugin` in CSS                                                                        |
| `bits-ui`                        | 2.24.0  |                                                                                                    |
| `shadcn-svelte` (CLI)            | 1.8.2   |                                                                                                    |
| `layerchart`                     | 2.16.0  |                                                                                                    |
| `svelte-sonner`                  | 1.2.3   |                                                                                                    |
| `@lucide/svelte`                 | 1.89.0  | `lucide-svelte` is deprecated in favour of this package                                            |
| `mode-watcher`                   | 1.1.0   |                                                                                                    |
| `@tanstack/table-core`           | 9.3.1   |                                                                                                    |
| `intl-messageformat`             | 12.2.1  | ICU messages (plural, select, selectordinal); replaces svelte-i18n                                 |
| `@formatjs/intl-localematcher`   | 0.10.4  | matches `navigator.languages` to the 38 supported locales                                          |
| `zod`                            | 4.6.7   |                                                                                                    |
| `vitest`                         | 5.1.2   |                                                                                                    |
| `@apidevtools/swagger-parser`    | 13.1.0  | validates `docs/openapi.yaml` (dev only)                                                           |
| `ajv`                            | 8.20.0  | checks the API's answers against the spec's schemas in tests (dev only)                            |
| `yaml`                           | 2.9.1   | reads the spec in tests (dev only)                                                                 |
| `fast-check`                     | 4.11.0  | property tests of the split engine                                                                 |
| `esbuild`                        | 0.28.2  | builds the `hooks/lib/` bundles (`npm run build:hooks`)                                            |
| `@playwright/test`               | 1.66.0  | the end-to-end suite in `e2e/` (`npm run e2e`)                                                     |
| `@axe-core/playwright`           | 4.14.1  | the accessibility audit in `e2e/a11y.spec.ts`                                                      |
| `playwright-core`                | 1.66.0  | runs the split parity corpus in Chromium (`npm run test:browser-parity`)                           |
| `@stryker-mutator/core`          | 10.1.1  | mutation testing of the splits, shares and balances modules                                        |
| `@stryker-mutator/vitest-runner` | 10.1.1  |                                                                                                    |
| `prettier`                       | 3.10.2  |                                                                                                    |
| `prettier-plugin-svelte`         | 4.2.0   |                                                                                                    |
| `prettier-plugin-tailwindcss`    | 0.8.1   |                                                                                                    |
| `svelte-check`                   | 4.7.9   |                                                                                                    |
| `typescript`                     | 6.0.3   | **blocked from 7.x**, see below                                                                    |
| `@types/node`                    | 26.6.11 | referenced only from Node-side test files                                                          |
| `@fontsource-variable/outfit`    | 5.3.1   | the UI and wordmark font, self-hosted (bananasplit#62)                                             |
| `tailwind-variants`              | 3.3.1   | **held at 3.x** by the shadcn-svelte registry, see below                                           |
| `tw-animate-css`                 | 1.4.0   | added by shadcn-svelte                                                                             |
| `cn`                             | 0.5.2   | class merging for `cn()` in `#lib/utils.ts`                                                        |
| `sv` (scaffolding CLI)           | 1.8.0   | used once to create the app                                                                        |
| `embla-carousel-svelte`          | 8.6.0   | carousel                                                                                           |
| `@internationalized/date`        | 3.12.4  | calendar                                                                                           |
| `dexie`                          | 4.4.7   | IndexedDB mirror and live queries (bananasplit#54)                                                 |
| `fake-indexeddb`                 | 6.2.9   | IndexedDB in the unit tests                                                                        |
| `dayjs`                          | 1.11.23 | date maths in the stats and date-group libs (bananasplit#13)                                       |
| `qrcode`                         | 1.5.4   | invite QR code, loaded on demand (bananasplit#26)                                                  |
| `@types/qrcode`                  | 1.5.6   |                                                                                                    |
| MailCrab (Docker image)          | 1.11.0  | `marlonb/mailcrab`, the dev mail catcher `scripts/dev.sh` starts (bananasplit#147)                 |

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
  mode-watcher, layerchart 2, the `pocketbase` JS SDK, `@tanstack/table-core`, zod, intl-messageformat.
- SvelteKit 3 has no `svelte.config.js`: Kit options (adapter, compiler options) live in the
  `sveltekit()` plugin call in `vite.config.ts`.
- `src/lib` is imported through the package.json subpath import `#lib/*` (SvelteKit 3's
  replacement for `$lib`), **with the `.js` extension**, e.g. `import { pb } from '#lib/pocketbase.js'`.
  shadcn-svelte is configured with the same aliases (`components.json`).
- shadcn-svelte was initialised with the `vega` preset (neutral base, lucide icons, Inter). The
  bananasplit identity replaces its theme variables in bananasplit#62.

### Frontend structure (bananasplit#8)

- `src/routes/(app)/` holds pages that need a verified session; its layout wraps them in
  `AuthGuard` and the `Navbar`. `/invite/[inviteCode]` is one of them, so the guard sends visitors
  through sign-in or verification and back with `next`. `src/routes/(public)/` holds sign-in,
  register, the email flows, landing and 404 with a minimal header. `/` is redirect-only (`+page.ts`): stored session to `/groups`, else
  `/landing`. `+error.svelte` renders not-found and error states.
- Auth state is a runes singleton, `auth` in `#lib/auth.svelte.js` (`user`, `token`,
  `hasSession`, `verified`, `refresh()`, `signOut()`), kept in sync with `pb.authStore`. It
  replaces edh-stats' context stores.
- `AuthGuard` renders immediately from the stored session (works offline) and redirects to
  `signInUrl(path)` = `/sign-in?next=<path>` when there is no session or `auth.refresh()` finds the
  account gone (404), and to `verifyEmailUrl(email, path)` = `/verify-email?email=…&next=<path>`
  when the session is unverified. Network, 5xx and 429 failures keep the session, and so does a
  401/403: that only marks it for re-authentication (see
  [Offline-safe session](#offline-safe-session-and-connectivity-bananasplit56)). It refreshes on
  mount and again when the tab becomes visible if the session has not reached the server for 15
  minutes (`refreshDue` in `#lib/session.ts`); a 404 shows a "session expired" toast. Always
  pass `next` through `safeNext()` from `#lib/navigation.js`: it resolves the path the way the
  browser does, so `//host`, `/\host` and `/<tab>/host` cannot become open redirects.
- Sign-in (bananasplit#15): `/sign-in` shows one generic "Invalid email or password" for any 400
  so it does not reveal which accounts exist, sends unverified accounts to `/verify-email`
  (remembering `next`) and follows `safeNext(next)` otherwise. `/sign-out` clears the session on
  mount, after the `(app)` guard has unmounted, so the guard cannot mistake it for an expiry.
- Registration (bananasplit#14): `/register` creates the account, signs it in and mails the
  link, then goes to `/verify-email` (resend with a 60 s per-address cooldown persisted in
  localStorage by `Cooldown`, plus "I've confirmed" which refreshes the session). The mailed
  `/confirm-verification/{TOKEN}` cannot carry `next`, so register stores it with
  `rememberNext()` and the confirm page reads it with `takeNext()` (same device only; on another
  device it offers sign-in). Re-confirming an already verified account succeeds (PocketBase is
  idempotent). Form validation uses the zod schemas in `#lib/auth-schemas.js` with limits from
  `#lib/rules.js`; PocketBase errors are classified by `#lib/pb-errors.js`.
- Account page (bananasplit#17): `/account` has Profile (name and the language, the shared
  `LocaleSwitcher`, see "Internationalisation"), the regional format (#63),
  Email, Password, Sessions and Delete account, as components in `#lib/components/account/`. All of
  it needs a connection (`OnlineOnly`). Changing the **password** or confirming an **email
  change** makes PocketBase end every session including the caller's, so the client signs in
  again at once with `auth.reauthenticate(password, email?)`, which keeps the mirror and the
  outbox. For the same reason `confirmEmailChange` posts by hand: the SDK's own method clears the
  stored session when the token is the signed-in user's, and with it the local data. The mailed
  `/confirm-email-change/{TOKEN}` asks for the password (PocketBase requires it), works signed in
  or out, and shows "Sign in with your new address" where no session of that account is stored.
  "Sign out everywhere" and "Delete account" ask for the password in `PasswordConfirmDialog`;
  deleting names the groups that go with the account (those with one member) and the removal date
  (the grace period, #103), and ends on `/landing` with the local data wiped. A scheduled account
  cannot sign in: the sign-in page shows its date with a "Restore my account" button (restores with
  the typed email and password, then signs in), and the mailed `/restore-account/{TOKEN}` asks for
  one click (a button, so a mail scanner opening the link restores nothing).
- Password reset (bananasplit#16): `/forgot-password` (linked from sign-in, which passes the typed
  address) asks for the link and always shows the same "if there is an account" message, so
  it does not reveal which addresses are registered (PocketBase answers 204 either way); resend
  has the same per-address `Cooldown`. The mailed `/confirm-password-reset/{TOKEN}` takes a new
  password (8 to 71 characters, the bcrypt limit PocketBase enforces) and confirmation, then goes
  to `/sign-in` with a toast; a rejected token shows "This link has expired" with a link back. A
  reset ends every existing session server-side; a device that still holds one finds out on its
  next refresh and shows the re-authentication dialog (#56) instead of discarding local data.
  The request is posted by hand (bananasplit#72), because the SDK's `confirmPasswordReset` clears
  the stored session when the token is the signed-in user's, and with it the mirror and the
  outbox. When the device is signed in as the account the token belongs to, the page signs in
  again at once with the new password and goes to `/groups`, so nothing is lost and no dialog
  shows (`e2e/offline/session.spec.ts`).
  `npm run test:browser-password-reset` runs the whole flow in Chromium against a mail sink.
- Information page (bananasplit#28): `/groups/[groupId]/information` shows `group.information`
  from the mirror (so it works offline) in `LinkedText`. Nothing is ever rendered with `{@html}`:
  `linkify` (`#lib/linkify.ts`) splits the text into plain parts and links, and Svelte escapes both.
  Only `http(s)://` and `www.` addresses become links, each parsed with `URL` and kept only when
  the protocol is http or https; links open in a new tab with `rel="noopener noreferrer nofollow"`.
  Line breaks are kept (`whitespace-pre-wrap`) and long unbroken text wraps. There is no markdown:
  the field is plain text, as in Spliit, so no sanitiser dependency is needed. An empty field shows
  an empty state that links to Settings, which owns editing; the settings form shows a live
  `n of 10,000 characters` count.
- Group shell (bananasplit#21): `/groups/[groupId]` has a layout that reads `repo.group(id)` and
  renders from the mirror at once; the route `/groups/[groupId]` redirects to `expenses`. Tabs
  (Expenses, Balances, Stats, Activity, Information, Settings) are real links under
  `/groups/[groupId]/<tab>`; the active one comes from the URL (`activeTab` in
  `#lib/groups/shell.ts`), so deep links and reloads highlight correctly and deeper paths such as
  `expenses/new` keep their tab. `shellState` decides what to show: a group in the mirror is
  always rendered, and `/404` happens only after a **successful** sync that does not contain the
  group (the server answers 404 or 403, or the user was removed), never because the network is
  down; with no mirror copy and no network the shell says the group is not available offline.
  The live view trails a finished sync by a moment, so before redirecting the layout confirms
  "missing" against the database (`GroupStore.isInMirror`); a deep link on an empty mirror used to
  land on `/404` intermittently without that (bananasplit#70, `e2e/offline/deep-link.spec.ts`).
  The group list mirrors only the group, its members and prefs, not its expenses; the group's own
  cursor in `meta` says its data was pulled (`GroupStore.synced`). Until then, and while a sync can
  still run, the shell stays `loading`, so a form opened by link (`?duplicate=`, an edit URL) never
  builds from an empty store; offline or after a failed sync it renders what the mirror has
  (bananasplit#85, `e2e/expenses.spec.ts`).
  Pages read `getGroupContext()` (`#lib/groups/group-context.svelte.ts`): `store` (the shared
  `GroupStore`, so switching tabs refetches nothing), `group`, `participants` and
  `activeParticipant`, the participant whose `user` is the signed-in user. A member may have no
  participant (bananasplit#205; an account kept for the API, say), and every page treats
  `activeParticipant` as optional. Such a member gets a "Who are you in this group?" dialog that
  claims or creates one through the invite join route. It can be closed ("Not now" or Escape),
  and once closed it no longer opens by itself in that group on that device
  (`#lib/groups/participant-prompt.svelte.ts`, localStorage per user and group). Joining without
  a participant closes it up front, and "Change who I am" lets it open again.
- Expense list (bananasplit#30): `/groups/[groupId]/expenses` reads the shared `GroupStore`, so it
  and its search work offline. **Windowing, not server pages**: the whole group is already in the
  mirror, so the list sorts once (`compareExpenses`), filters in memory and reveals `PAGE_SIZE`
  (30) rows at a time as an `IntersectionObserver` sentinel nears the viewport. The DOM only grows
  as far as the user scrolls and 1,200 expenses open in about 200 ms. Because the order is newest
  first, the date-group headings (`getGroupedExpensesByDate`, week start from the format locale)
  are computed on the visible prefix. Search matches the title, ignoring case and accents
  (`searchExpenses`), debounced 300 ms, and starts again from the first page. Cards show the
  category icon (`#lib/groups/category-icons.ts`, keyed by `categories.key`; a test requires
  an icon for every seeded category), "Paid by X for Y, Z" ("everyone" from four participants
  when all are included, "Received by" for an income), the signed-in participant's balance on that
  expense, a "Recurring" chip when the expense belongs to a series, and on the right the amount,
  then the number and date, then the original amount beside the document count (bananasplit#197). Reimbursements are italic. The banner above the list is the participant's total from
  `store.balances`. A waiting change shows a "Not synced" chip (a failed one "Needs attention", a
  conflicted one "Conflict"). `?series=<id>` limits the list to one series' occurrences, with a
  banner that clears it. The occurrence's "Recurring" chip is inside the row link, so the way back
  to the series is on the expense's page and the edit page ("Manage the recurring expense").
- Expense page (bananasplit#160): a row opens `/groups/[groupId]/expenses/[expenseId]`
  (`expensePath`), a read-only view from the mirror, so it works offline: amount (and the original
  one), category, date, payer, the signed-in participant's balance, every person's share (with
  the typed shares or percentage, `shareLines` in `#lib/groups/expense-view.ts`), notes, documents
  in the viewer, the series' cadence with links to its occurrences and the recurring list, the
  external reference and the expense's history: the log entries the device holds, joined online
  with all of the expense's entries (`GroupStore.loadExpenseHistory`, held in memory like older
  pages). Edit sits in the header with a menu beside it holding Duplicate and Delete, so they stay
  at the top however long the history grows; all three are hidden while the group is scheduled for deletion.
  A deleted expense (bananasplit#177) shows a notice with its removal date and offers Duplicate and
  Restore instead; deleting from the page or the form toasts with Undo (a restore).
  Duplicate (`create?duplicate=`, bananasplit#163) prefills a new expense dated today that does not
  repeat (copying the rule would start a second series), without the documents or external
  reference, its rate left empty so the form looks it up for the new date. The pencil beside each row opens the form straight from the list (`expenseEditPath(…, 'list')`,
  `?from=list`), and the form goes back to wherever it came from: the list for the pencil, the
  expense's page otherwise; delete always lands on the list. Activity titles link to the page;
  the sync sheet's Fix, the conflict dialog and the recurring list's Edit still open the form.
- Change history (bananasplit#174): no snapshots of expenses. `updateExpenseTx` reads the expense
  before and after the write (`hooks/lib/expense-changes.js`) and stores only the changed fields on
  the `UPDATE_EXPENSE` activity as `changes`, computed where the server saves, so an edit replayed
  from the outbox records what really changed. Values stay raw (minor units, rule and mode names),
  so `changeLines` (`#lib/groups/expense-changes.ts`) words them in the reader's language, date
  format and currency display. People and categories carry their name as it was, and
  `withLiveNames` puts in the current name while they exist. The split is listed per person (added,
  removed, owed amount changed) unless only the total changed with the same people, shares and
  mode. Notes are only marked as changed (`{ field: 'notes' }`), so the log never keeps text someone
  removed. Documents are counts (their files have no user-given names). `ActivityItem` shows the
  lines under the date and time, so the group feed and the expense page read the same: one change
  inline, more behind a collapsed "N changes" toggle, so every entry keeps the same shape.
- Expense numbers (bananasplit#192, user decision): every expense has a per-group `number` (1, 2,
  3, …) so same-titled expenses can be told apart. **The server assigns it, never a device**:
  `nextExpenseNumber` (`hooks/lib/expense-numbers.js`) raises the group's hidden counter
  `last_expense_number` by SQL inside the create's transaction, in both create paths
  (`createExpenseTx`, which every route, outbox replay, the external API, the Spliit import and
  the seed go through, and the recurring run). SQLite serialises writers, so numbers are unique
  (also a unique index on `(group, number)` where `number > 0`); a failed create rolls the counter
  back; the counter only goes up, so a deleted number is never reused, and the highest stored
  number is a floor in case a stale group record is saved over it. SQL rather than a save keeps the
  group's `rev`/`updated` still, so devices are not sent the group on every new expense. An expense
  made offline has no number (0) until its create syncs, so numbers follow sync order, not the
  order expenses were made; the list, the expense page and the log just leave the number out
  meanwhile. The Spliit import creates oldest first. Migration `1799300000` numbered existing
  expenses per group by `created`; since that changed no `rev`, mirror version 6 drops the group
  cursors so the next sync is a full snapshot. Shown as "#41" (`expenseNumberLabel`) beside the
  date in the list and before the category on the expense page; the search matches `41`/`#41`;
  CSV `number` (first column) and JSON `number`.
- Activity detail (bananasplit#176, user decision): entries about one expense (create, edit,
  delete, recurring started, occurrence) show its number before the title ("created the expense
  #41 Groceries"). The number is copied onto the row as `activities.expense_number` when it is
  written (like `actor_name`), so a deleted expense keeps it; the amount and date were rejected as
  too busy, and series-level entries leave the number out since their `expense` is just the
  latest occurrence.
- Recurring list (bananasplit#57, moved by bananasplit#133): the "Recurring expenses" section of
  the Information tab, below the group information (`RecurringSection`), since it is rarely needed
  and cluttered the Expenses tab. `recurringPath` is the Information tab and `seriesPath` adds
  `?series=<id>`, which shows every status, highlights the row and scrolls it into view; the old
  `/groups/[groupId]/recurring` route only redirects there, keeping the query. All logic is in
  `#lib/groups/recurring-list.ts` (rows joined from `store.series` + `store.expenses`, filter
  Active (default) / Paused / Ended / All with counts, sort next occurrence / name / amount,
  cadence in words, `recurringCostSummary` = the summary's normalised monthly and yearly cost
  of active series). A row is the series with its latest occurrence as template: title, amount,
  category, payer and split, last created date, occurrences, created-by, and for a running series
  with an end date "Ends on …" (`RecurringRow.endDate`, bananasplit#164). Actions: Edit (opens the
  latest occurrence; the edit page says changes apply to future occurrences), View expenses,
  Pause, Resume (asks skip or catch up only when `hasMissedPeriods`, otherwise skips), Stop for
  good (confirm; expenses stay; there is no separate "delete series"). Pause/Resume/Stop call
  `#lib/api/series.ts`, are online-only (disabled with a reason offline) and `store.refresh()`
  afterwards; the list itself reads the mirror and works offline.
- Group deletion (bananasplit#29). Deleting a group only schedules it: `delete_at` is set a grace
  period away (`GROUP_DELETION_GRACE_DAYS`, default 30, told to the app as
  `groupDeletionGraceDays`), and the daily cron `purgeDeletedGroups` (03:17) removes groups whose
  date has passed. Logic in `hooks/lib/group-deletion.js`, routes in `hooks/group-deletion.pb.js`.
  - `POST /groups/{groupId}/delete`: owner only (403 otherwise), 403 when `ENABLE_GROUP_DELETION`
    is off. Sets `delete_at`, logs `SCHEDULE_GROUP_DELETION`, answers `{ deleteAt }`. Scheduling
    twice changes nothing. `scheduleGroupDeletion(app, group, user)` is the reusable helper.
  - `POST /groups/{groupId}/restore`: owner only. Clears `delete_at` and logs `RESTORE_GROUP`.
    409 `group: expired` once the date has passed, **even if the purge has not run yet**. It
    works with the feature turned off, so a deletion scheduled earlier is never stuck. Restoring
    a group that is not scheduled changes nothing.
  - **Read-only while scheduled**: the expense, series, group-edit and invite-regenerate routes
    answer 423 `group: scheduledForDeletion` (`writableGroup` in `hooks/lib/expenses.js`), the
    `groups` update rule needs `delete_at = ''`, invites answer 410 and the recurring cron skips
    the group. Reading, member changes (leave, remove, transfer, link) and favourites still work.
    The outbox treats a 423 as "retry later" with the reason shown, so a change made offline goes
    through if the owner restores in time and fails with a 404 once the group is gone.
  - **Purge**: each expired group is deleted in its own transaction (a failure is logged and the
    group stays for the next run, so one bad group never blocks the rest). The relations cascade
    and PocketBase removes the files of deleted records; the tombstones of the group's expenses,
    participants and series are removed, while the `members` ones stay so every member's device
    learns the group is gone (it then drops it from the mirror).
  - UI: the group shell shows a banner with the date and, for the owner, Restore; the groups list
    shows scheduled groups in their own "Scheduled for deletion" section with Restore for owners;
    settings offer Delete group (owner, only when the server has it on; the confirmation names the
    date) and lock the settings form and invite link while scheduled; the expense form is disabled,
    new expenses, settling up and the series actions are hidden. Everything that changes a group's
    deletion state is online-only.
- Soft-deleted expenses (bananasplit#177, user decision). Deleting an expense only marks it:
  `expenses.deleted_at` and `purge_at` (`EXPENSE_DELETION_GRACE_DAYS`, default 30, told to the app
  as `expenseDeletionGraceDays`; migration `1799400000_expense_soft_delete.js`), and the daily cron
  `purgeDeletedExpenses` (03:23, `hooks/lib/expense-deletion.js`) removes it for good afterwards,
  which writes the tombstone. Decisions: shown under a "Deleted (N)" tab beside "Expenses" on the
  expense list, offered only while something is deleted (`DeletedExpenses`, rows link to the
  expense's page; a section below the infinitely scrolling list was out of reach). The tab is
  `?view=deleted` (`deletedExpensesPath`), so a deleted expense's back arrow returns to it;
  **any member** restores (as any member
  deletes), also offline; while deleted it is frozen (no edit, the edit page says so) but
  **Duplicate** works from its page.
  - **Left out of every figure**: balances, stats, search, export, the category suggestion and
    frequent categories, the global balance (device and `GET /balances/me`), the groups summary's
    last expense date and `GET .../expenses`. `GroupStore` splits the overlaid rows once
    (`partitionExpenses`, `#lib/groups/deleted-expenses.ts`): `expenses` is live only, so what
    reads it did not change; `deletedExpenses` feeds the section; `expense(id)` finds either (the
    expense page, the duplicate source, the conflict dialog); `allExpenses` is for what names any
    of them (activity links, participants in use, the currency warning).
  - **Server**: `DELETE` keeps its 204 and replay rules; it runs `onExpenseDeleting` (the series
    template moves to the newest **live** occurrence), sets the dates and bumps `rev`.
    `POST .../expenses/{id}/restore` (any member, 423 while the group is scheduled) clears them,
    bumps `rev`, logs `RESTORE_EXPENSE` (pushed like an edit) and hands the series back when the
    restored occurrence is newer than its template (an ended series stays ended); 409
    `expense: expired` past `purge_at`, even before the purge ran. An edit with `baseRev` is 409
    `expense: deleted` with `current`; without `baseRev` a 404 as before. A create with the id is
    409 `id: deleted`. External ids treat it as deleted (410), and `recreateDeleted` purges it first
    to free the key. A participant it names cannot be removed until it is purged. A delete push
    now opens the expense's page.
  - **Sync and offline**: the feed carries the row with its dates (no tombstone until the purge),
    so there is no protocol change and no mirror version. A queued delete shows the row as deleted
    at once (`overlayExpenses`; `purge_at` stays empty until the server's copy arrives and the UI
    estimates the date from the grace period); a sent delete marks the mirror row the same way
    (the route answers with no body) and the next pull brings the server's. `restore` is an
    outbox op type: delete + restore and restore + delete cancel out, and an edit queued behind a
    restore takes its revision from the mirror when its turn comes (restoring bumps it). A restore
    that is too late fails as `access` (`Errors.restoreExpired`, discard only). An offline edit of
    an expense someone soft-deleted is a `deleted` conflict carrying `theirs`; besides _Restore as
    new expense_ and _Discard_ the dialog then offers _Restore with my changes_
    (`restore-and-keep-mine`: the op becomes a restore and the edit is queued again behind it).
- Group archive (bananasplit#113). The owner archives a group that is over (a trip) to keep it
  without deleting it. `groups.archived_at` (date, empty = active; migration
  `1797900000_group_archive.js`) is shared by all members, set and cleared only by the owner's
  routes in `hooks/group-archive.pb.js` (logic in `hooks/lib/group-archive.js`); the groups create
  and update rules refuse a body with it.
  - `POST /groups/{groupId}/archive`: owner only (403 for a member, 404 for a stranger, 423 while
    the group is scheduled for deletion). Sets `archived_at`, logs `ARCHIVE_GROUP`, answers
    `{ archivedAt }`. Archiving twice keeps the first date and logs once.
  - `DELETE /groups/{groupId}/archive`: owner only, same errors. Clears it, logs `UNARCHIVE_GROUP`,
    answers 204; an active group is left alone. Recurring expenses that came due while archived
    are **skipped, not made**: `skipMissedOccurrences` (`hooks/lib/series.js`) moves each active
    series to its first occurrence on or after today, so a finished trip never comes back with a
    backlog of rent.
  - **What archiving changes**: nothing about editing, the group stays fully writable (people settle
    up after a trip). The total balance leaves it out (`buildGlobalBalance`, and
    `GET /balances/me`), the groups list moves it to a collapsed "Archived" section below the
    active groups (`buildArchivedGroups`; a favourite is listed only there; a group also scheduled
    for deletion is listed as that), and the recurring cron skips it (`materializeSeriesTx`).
  - UI: settings offer Archive group (owner; the confirmation says when balances are unsettled,
    since archiving settles nothing) or Unarchive; every page of an archived group shows a banner,
    with Unarchive for the owner; the Archived section has Unarchive for owners. Archiving and
    unarchiving are online-only; reading the state uses the mirror.
- Groups list (bananasplit#20): `/groups` reads `repo.groups.cards`, built by `buildGroupCards`
  (`#lib/groups/group-list.ts`) from the mirror, so it works offline. Order: favourites first, then
  the day of the latest expense, falling back to the day the group was created (ties by name, then
  id, so the list never jumps). The last expense date is the newer of the server's figure and the
  newest expense the mirror holds, so an expense queued offline moves its group up at once.
  Groups with `delete_at` set are left out of the list and shown in the "Scheduled for deletion"
  section below it (`buildScheduledGroups`); archived ones are left out too and listed in the
  collapsed "Archived" section (`buildArchivedGroups`, see "Group archive"). The server's figure comes from `GET /api/bananasplit/groups/summary`, fetched with
  the overview refresh and kept in the mirror's `summaries` table (schema version 3), so the whole
  list costs a fixed number of requests (six) whatever the group count. The participant count is
  counted from the mirrored participants. **Favourites are offline-capable**: `setFavorite` writes
  the choice to the mirror's `pending_prefs` table (the latest intent per group), shows it at
  once and sends it through `PocketBaseRemote.savePrefs`; the overview refresh sends what is
  waiting first. `savePrefs` looks up an existing `user_group_prefs` row on the server before
  creating one, so two devices never create two rows (the unique index would refuse the second). A
  400/403/404 on sending drops the waiting change; anything else keeps it. The card menu offers
  "Copy invite link" (`/invite/<invite_key>`, built on the client from the mirrored group) and
  "Leave group" (disabled while offline); the owner gets the toast "You
  cannot leave groups you have created." and no request. Leave calls
  `POST /api/bananasplit/groups/{id}/leave` (bananasplit#27).
- Global balance card (bananasplit#38): above the list, `GlobalBalanceCard` shows what the user owes
  or is owed, **one line per currency, never added across currencies** (key: the ISO code, or
  `custom:<symbol>` for a custom currency), each opening to the groups behind it with a link to
  that group's balances. Direction is carried by the label, an icon and the signed amount, not the
  colour alone. Groups scheduled for deletion, archived groups, groups where the user has no participant and
  settled groups are left out; no balance at all hides the card. `buildGlobalBalance`
  (`#lib/groups/global-balance.ts`) takes a group's figure from the device when the mirror holds
  that group's data (the group's cursor in `meta`), computed in the overview live query by the
  same `getBalances` the group page uses over the mirrored expenses with the outbox applied, so a
  waiting change moves it at once and offline works; otherwise it falls back to the server's figure
  from `GET /api/bananasplit/balances/me`, fetched with the overview refresh and kept as
  `SummaryRow.balance` (optional: a mirror from before this has none, and such a group is simply
  not counted until the next refresh). The route sums stored amounts only
  (`hooks/lib/balances-me.js`: paid minus `expense_paid_for.amount` of the user's participant);
  `tests/integration/balances-me.test.ts` checks it equals `getBalances` per group, currencies
  separate.
- Group settings (bananasplit#26, #105): `/groups/[groupId]/settings` has the group form
  (`GroupForm` with `withParticipants={false}`: name, currency, information) filled from the
  mirror, the participants (`ParticipantsSection`) and the members (`MembersSection`) as two
  cards under one People heading, and the invite section right after them. Saving the
  details is online-only (`OnlineOnly` inside the form) and calls `PUT /api/bananasplit/groups/{id}`
  through `updateGroup` (`#lib/api/groups.ts`), then refreshes the group store. Participants are
  changed one request at a time (`addParticipant`, `renameParticipant`, `removeParticipant`), so
  two people editing at once keep each other's work; each action refreshes the store. Each
  participant shows a chip (You, Member, Guest, plus Inactive) and the reason it cannot be removed, computed from
  the mirror by `participantNote` (`#lib/groups/group-settings.ts`): linked to an account, or
  named by an expense. The server enforces the same rules (409), so a stale mirror only gets the
  error later, in the confirmation dialog. A guest can be **deactivated** (bananasplit#151, online only,
  `deactivateParticipant`/`activateParticipant`): the new-expense form, its saved default split, a
  duplicate and a receipt draft leave them out (`selectableParticipants`, `#lib/groups/group-settings.ts`),
  while editing an expense still offers the inactive people it names and settle-up still pays them.
  Balances, stats and history are unchanged. Changing the
  currency of a group with expenses shows a warning that amounts are not converted. The invite
  section (`InviteLink`) copies the link, shows a QR code, offers `navigator.share` where the
  browser has it, and for the owner makes a new link behind a confirmation. Copy and QR work
  offline: the link is built from the mirrored `invite_key` and `location.origin`
  (`inviteUrl`). The QR image is a PNG data URL from `qrcode` with its default colours (dark on
  white in both themes, so it scans), imported on demand by `inviteQrDataUrl`. When the server can
  send mail (`enableInviteEmail`, which is `settings.smtp.enabled`) the section also has an email
  field and Send invitation (online only; see "Invitations by email").
- Members (bananasplit#27): the settings page has a Members section (`MembersSection`) and a
  "Leave group" row in the Danger zone (below). Rows come from `buildMemberRows`
  (`#lib/groups/members.ts`): the owner first, then members by name, then members without a participant. A member's name is their
  participant's name, because accounts of other users are not readable (never their email). What a
  row offers comes from `memberActions`: the owner can make another member the owner, remove them,
  and link or unlink their participant; anyone can change their own link ("Change who I am" is an
  unlink, after which the shell's "Who are you?" dialog opens by itself; closing it leaves the
  member without a participant). Every action sits behind
  a confirmation that says expenses are kept, is disabled offline, and shows the server's reason on
  failure (`memberErrorMessage`). The owner's "Leave group" button is disabled with an
  explanation; a successful leave navigates to `/groups` first and only then refreshes the
  overview, because refreshing removes the group the layout is showing. Someone removed on
  another device finds out through the feed (403) and lands on `/404`. Rows carry no "last
  active" time (bananasplit#94 added one, bananasplit#202 removed it): the activity log only
  records expense changes, so it said little about whether someone was around.
- Danger zone (bananasplit#193): the settings page ends with one "Danger zone" card holding Leave
  group, then for the owner Archive group (or Unarchive) and Delete group, one row each
  (`DangerZoneRow`: title on the start side, button on the end side). The rows carry no
  descriptions; the confirmation dialogs explain what happens (the deletion date included). The
  only note is the owner's on Leave, which says why its button is disabled. Offline, the buttons
  show their reason on hover and the card shows one "You're offline" line for all of them.
  The account page ends the same way (bananasplit#195): one Danger zone card with "Sign out all
  other sessions" and "Delete account". Both pages use `DangerZone`: the rows share one grid
  (subgrid), so the buttons are as wide as the widest, and the button labels are short ("Leave",
  "Delete") with the row title as their `aria-describedby`.
- `Navbar` takes a `status` snippet; the `(app)` layout passes `ConnectivityStatus` (bananasplit#56).
- App-level components live in `#lib/components/app/`: `auth-guard`, `navbar`, `public-header`,
  `logo`, `light-switch`, `empty-state`, `error-state`, `shimmer`, `not-found` and a `money`
  placeholder (bananasplit#9). Use shadcn's `spinner`, `empty`, `field` and `skeleton` from
  `#lib/components/ui/` rather than adding parallel components.
- Feature components live next to each other by area, e.g. `#lib/components/groups/`:
  `group-form` (create and edit), `participants-editor` (rows keep a stable key, so errors and
  "this is me" follow reordering) and `currency-select` (searchable, with a "Custom" symbol).
- shadcn-svelte components are generated with `npx shadcn-svelte@<version> add -y -o <names>`.
  Installed: alert, alert-dialog, avatar, badge, button, calendar, card, carousel, checkbox,
  collapsible, command, dialog, dropdown-menu, empty, field, input, input-group, label,
  pagination, popover, progress, radio-group, scroll-area, select, separator, sheet, skeleton,
  sonner, spinner, switch, table, tabs, textarea, tooltip. A date picker is popover + calendar.
  There is no drawer: it needs `vaul-svelte`, whose only Svelte 5 build is the prerelease
  `1.0.0-next.7` (npm `latest`, 0.3.2, is Svelte 4 only), and nothing in the app used it, since
  mobile panels are sheets and dialogs (bananasplit#96). Add it back only when a stable release
  exists.
- Dark mode: `mode-watcher` (`ModeWatcher` in the root layout, persisted in localStorage) and the
  `LightSwitch` button. Toasts: `Toaster` from `#lib/components/ui/sonner` and `toast` from
  `svelte-sonner`.

### Deployment: single container

Production hardening (rate limits, headers and CSP, body limits, proxy, backups, non-root
container) is described and checked off in [docs/hardening.md](docs/hardening.md).

- Multi-stage Dockerfile: a Node (current LTS) stage builds the SPA into `/pb/pb_public`; the final
  alpine image has the PocketBase binary (downloaded from the new host, amd64 + arm64),
  `migrations/` copied to `/pb/pb_migrations` and `hooks/` to `/pb/pb_hooks`.
- `compose.yml` runs the published images with a named volume for `pb_data`; `compose.build.yml`
  (`-f compose.yml -f compose.build.yml`) builds from the checkout and mounts `./pocketbase/pb_data`,
  `hooks/` and `migrations/` so they can be edited without rebuilding.
- The Dockerfile reads the PocketBase version from `.pb-version` (override with
  `--build-arg PB_VERSION=x.y.z`) and downloads the binary for `TARGETARCH`.
- First run: create the superuser from the installer link PocketBase prints in the logs, or run
  `/pb/pocketbase superuser upsert EMAIL PASSWORD --dir=/pb/pb_data` in the container.
- The image runs PocketBase as the non-root user `pocketbase` (uid 10001) through
  `docker-entrypoint.sh`, which fixes the ownership of `/pb/pb_data` when started as root and sets
  `--origins` (no cross-origin access unless `CORS_ORIGINS` says so); it has a `HEALTHCHECK`.
- Schema changes only through `migrations/`. The image runs `serve --automigrate=false`, so
  collection edits in a deployed admin UI (`/_/`) change the database but write no migration file;
  they are not in the repo and a fresh deploy will not have them. Make schema changes locally with
  `scripts/dev.sh` (automigrate on there), which writes the migration into `migrations/` to
  commit.
- Same origin: in production the SDK base URL is `window.location.origin` (no build-time URL). In
  dev, Vite proxies `/api` and `/_` to `http://localhost:8090`.

### Runtime config

A static build cannot contain feature flags or the default currency, so `hooks/config.pb.js`
serves them at the public `GET /api/bananasplit/config` (never secrets):
`{ enableExpenseDocuments, enableReceiptExtract, enableCategoryExtract, enableGroupDeletion,
groupDeletionGraceDays, expenseDeletionGraceDays, enableInviteEmail, pushPublicKey, requireEmailVerification,
defaultCurrencyCode }`.

- Hooks read env through `hooks/lib/env.js`: `getEnv` (trimmed, blank = unset) and `parseBool`
  (Spliit's `true|yes|1|on`, case-insensitive). JSVM handlers run in separate runtimes, so `require()` helpers inside the handler.
- The SPA uses `config` from `#lib/config.svelte.js` (`config.current.enableReceiptExtract`, a
  runes class rather than a Svelte store). It starts from the last successful response cached in
  localStorage (`bananasplit:config`), refreshes in the background from the root `+layout.ts`,
  validates the response field by field (invalid fields fall back to defaults) and uses safe
  defaults (all flags off, USD) only when nothing was ever cached.

### Deployment config (env vars)

Applied by `hooks/settings.pb.js` on every boot; env wins over the admin UI, unset or empty vars
leave the stored setting alone. `compose.yml` passes them through and `.env.example` lists them.

| Var                                                           | Effect                                                                                                                                                 |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `TZ`                                                          | server timezone (IANA name; empty = UTC): "today" for dates                                                                                            |
| `APP_URL`                                                     | `meta.appURL`, the base of links in emails (`{APP_URL}`)                                                                                               |
| `SMTP_HOST`                                                   | enables SMTP with this host                                                                                                                            |
| `SMTP_PORT`                                                   | default 587                                                                                                                                            |
| `SMTP_USERNAME`, `SMTP_PASSWORD`                              | SMTP auth                                                                                                                                              |
| `SMTP_TLS`                                                    | `true` for implicit TLS                                                                                                                                |
| `MAIL_SENDER_ADDRESS`, `MAIL_SENDER_NAME`                     | `meta.senderAddress`, `meta.senderName` (default `bananasplit`)                                                                                        |
| `ENABLE_NEW_SIGNIN_ALERT`                                     | mail a user who signs in from an origin PocketBase has not seen (bananasplit#154); default off                                                         |
| `AUTH_TOKEN_DAYS`                                             | `users` auth token lifetime in days (default 30)                                                                                                       |
| `REQUIRE_EMAIL_VERIFICATION`                                  | `false` starts new accounts verified (bananasplit#115); default on                                                                                     |
| `ENABLE_EXPENSE_DOCUMENTS`                                    | receipts/documents on expenses (bananasplit#41); uploads are refused (403) when off                                                                    |
| `MAX_DOCUMENTS_PER_GROUP`                                     | optional cap on documents per group, 0 or blank for none (bananasplit#41)                                                                              |
| `ENABLE_RECEIPT_EXTRACT`                                      | expense from receipt photo (bananasplit#43); also needs documents on and `OPENAI_API_KEY`                                                              |
| `OPENAI_API_KEY`                                              | key for the OpenAI-compatible provider; without it AI features are off (bananasplit#43)                                                                |
| `OPENAI_BASE_URL`                                             | provider endpoint (default `https://api.openai.com/v1`)                                                                                                |
| `OPENAI_MODEL_RECEIPT_EXTRACT`                                | vision model for receipts (default `gpt-5-nano`)                                                                                                       |
| `ENABLE_CATEGORY_EXTRACT`                                     | category suggestion from title (bananasplit#42)                                                                                                        |
| `ENABLE_GROUP_DELETION`                                       | scheduled group deletion (bananasplit#29)                                                                                                              |
| `GROUP_DELETION_GRACE_DAYS`                                   | days between scheduling and the purge (default 30; a whole number 1 to 3650)                                                                           |
| `EXPENSE_DELETION_GRACE_DAYS`                                 | days a deleted expense stays restorable before the purge (bananasplit#177; default 30, 1 to 3650)                                                      |
| `DEFAULT_CURRENCY_CODE`                                       | currency preselected for new groups (default `USD`)                                                                                                    |
| `RATES_API_BASE_URL`                                          | exchange rate provider, Frankfurter v2 (default `https://api.frankfurter.dev`)                                                                         |
| `PUSH_SERVICE_URL`, `PUSH_SERVICE_SECRET`, `VAPID_PUBLIC_KEY` | web push (bananasplit#116): where the helper in `push/` listens, the secret it expects, and the key browsers subscribe with; all three set turns it on |
| `TOMBSTONE_RETENTION_DAYS`                                    | how long deletions are remembered for sync (default 90)                                                                                                |
| `EXTERNAL_ID_RETENTION_DAYS`                                  | the same for expenses with an external id (default 365, 0 = forever)                                                                                   |
| `TRUSTED_PROXY_HEADERS`                                       | `trustedProxy.headers`, comma-separated; the client IP for rate limits                                                                                 |
| `FORCE_HSTS`                                                  | send `Strict-Transport-Security` (read per request by security.pb.js)                                                                                  |
| `CORS_ORIGINS`                                                | `--origins` of `serve`, set by `docker-entrypoint.sh` (default: none)                                                                                  |
| `HIDE_ADMIN_CONTROLS`                                         | `meta.hideControls` (compose defaults to `true`)                                                                                                       |
| `LOGS_MAX_DAYS`                                               | `logs.maxDays` (default 7)                                                                                                                             |
| `SUPERUSER_EMAIL`, `SUPERUSER_PASSWORD`                       | creates a superuser on boot only if there is none                                                                                                      |
| `BACKUP_CRON`, `BACKUP_MAX_KEEP`                              | `backups.cron`, `backups.cronMaxKeep`                                                                                                                  |
| `BACKUP_S3_*`                                                 | `backups.s3` (`BUCKET`, `REGION`, `ENDPOINT`, `ACCESS_KEY`, `SECRET`, `FORCE_PATH_STYLE`)                                                              |

Without SMTP, PocketBase falls back to the local `sendmail` and logs failures, which is fine in dev.
[docs/configuration.md](docs/configuration.md) is the user-facing reference for these variables
(defaults, effects) and [docs/deployment.md](docs/deployment.md) the deployment guide. A ticket that
reads a new variable adds it to `compose.yml`, `.env.example` and `docs/configuration.md`, except
for settings PocketBase's admin UI also has (application URL, SMTP and sender, proxy header, log
retention, backups): those stay out of `compose.yml` and `.env.example` and are listed in
`docs/configuration.md`, "Settings that live in the admin UI";
`scripts/check-env-docs.sh` (run in CI) fails when the code reads one that is missing from the
reference or from `compose.yml`.
Feature flags and the default currency reach the SPA through the runtime-config route below.

### Money and dates

- Money is stored as **integer minor units** (cents) everywhere: `number` fields with
  `onlyInt: true`. Never use floats for amounts or balances.
- Dates are date-only `YYYY-MM-DD` and are shown as stored, never converted between timezones.
  Where the server picks a date (an expense created without one), it uses its own timezone, `TZ`
  (the image ships `tzdata`; empty = UTC). `#lib/format.ts` has `dateOnlyToLocalDate`/`formatDateOnly`
  (no timezone shift), `formatFileSize` and `normalizeString` (search).
- **Formatting money** (bananasplit#9): `#lib/money.ts` is the only place amounts become text.
  `formatMoney(minor, currency, { formatLocale, display })` uses `Intl.NumberFormat` with
  `style: 'currency'` and the currency's `decimal_digits`, so symbol position, spacing, grouping
  and decimal separator follow the user's **format locale** (regional format, bananasplit#63;
  default the browser's full locale), never the UI language. `display` is `symbol` (default) or
  `code`; there is no narrow-symbol option (user decision). Custom currencies (group with a symbol
  and no ISO code) format as EUR and swap the `currency` part from `formatToParts`. Amounts go to
  `Intl` as exact decimal strings. In Svelte use `<Money amount currency bold colored />`, which
  reads `formatPrefs` (`#lib/format-prefs.svelte.ts`) and never wraps. `colored` uses the
  `text-positive`/`text-negative` tokens (temporary values in `app.css` until bananasplit#62).
- **Regional format preferences** (bananasplit#63): `formatPrefs` (`#lib/format-prefs.svelte.ts`,
  pure parts in `#lib/format-prefs.ts`) is the one source of the format locale and currency
  display. The choice (`formatLocale`, `''` = Auto, and `display`) lives in `localStorage`
  (`bananasplit:format-prefs`), so it works signed out and offline, and follows the account
  (`users.format_locale`, `users.currency_display`, saved with `#lib/api/account.ts`). A change
  carries `pending: { userId }`; `reconcile` decides after sign-in: a change made while that user
  was signed in is pushed (retried on reconnect), one made signed out is pushed only if the
  account has no choice of its own, otherwise the account's values replace the local ones.
  **Auto** is `autoFormatLocale(navigator.languages)`: the first language with a region. Because
  ICU has no patterns of its own for many English-with-a-region locales (`en-FI` writes `€12.30`
  like plain `en`), when the full tag formats like its bare language and the region's own language
  (`und-FI` maximised) is another, left-to-right, Latin-digit language, that locale is used
  (`fi-FI`, `12,30 €`). `en-GB`, `en-US`, `en-ZA` and the like are kept; `en-EG`/`en-IL` too.
  Only `format-prefs.svelte.ts` may read `navigator.language(s)` (`format-guard.test.ts`). The
  settings component `FormatSettings` (regional format select from a curated list plus the stored
  value, currency display radio, live preview of an amount and a date) is mounted on `/account`
  and in the user menu's "Regional format" dialog (moves next to the language switcher with
  bananasplit#23). `npm run test:browser-format` covers it in Chromium.
- **Date formats** (bananasplit#125): the choice also holds `dateShort` and `dateLong`
  (`users.date_short`, `users.date_long`, same storage and sync as the regional format; `''` follows
  the regional format). Both default to `iso` (bananasplit#134): `hooks/users.pb.js` sets it on
  every new account that sends none, and `DEFAULT_CHOICE` uses it signed out and for stored choices
  without dates. Accounts from before keep `''`; `reconcile` still treats `''` dates as untouched,
  so a signed-out choice reaches such an account. _Short_ is digits (`2026-12-13`, `13/12/2026`, `12/13/2026`, `13.12.2026`)
  and is what date fields show; _long_ has the month as a word (`13 Dec 2026`, `Dec 13, 2026`, or
  `2026-12-13`) and is what lists and sentences show. Both are pure functions in `#lib/format.ts`
  (`formatShortDate`, `formatLongDate`, `formatLongDateTime`, `shortDateOrder`, `parseShortDate`);
  components use `formatPrefs.shortDate()` / `longDate()` / `dateFormat`, never `toLocaleString`
  with `dateStyle`. A native `<input type="date">` always follows the browser, so date fields use
  `DateInput` (`#lib/components/app/date-input.svelte`): a text field in the short format with a
  calendar popover, whose value is `YYYY-MM-DD`; a year first is always read as year-month-day.
- Inputs: `parseMoneyInput(text, currency, { formatLocale })` returns minor units or an error
  (`empty`, `invalid`, `too-precise`, `too-large`). It accepts `,` or `.` as decimal separator,
  locale grouping (incl. U+00A0, U+202F, apostrophes), ASCII or U+2212 minus, and pasted currency
  symbols/codes; more fraction digits than the currency has is an error, never a rounding. Input
  adornments come from `getCurrencyAdornment()` (`prefix`/`suffix`, text, spacer), not hard-coded
  prefixes. `amountAsMinorUnits` works on the number's decimal string (1.005 USD -> 101).
- **Arithmetic in amounts** (bananasplit#140): `parseMoneyInput` also evaluates `+ - * /` (and
  `×`, `÷`, U+2212), parentheses and one sign per operand, with the usual precedence, so every
  caller (form schema, drafts, `normalizeShare`) takes `12.50+3*2` unchanged. A text is arithmetic
  when an operator remains after dropping a leading sign and a trailing minus (`isMoneyExpression`),
  so `-12.30`, `12,30-` and `--1` keep the plain rules. No library: the expression libraries on npm
  compute in floats or are megabytes (mathjs); this is a small recursive-descent parser on exact
  BigInt fractions. Each operand is read by `parseDecimalInput` with the format locale (`12,50+3`
  in de-DE) to 8 decimals, so `1.5*3` works in JPY; the result is rounded **once**, half away from
  zero, to the currency's minor units (`10/3` -> 3.33), the one place an amount input rounds.
  Division by zero, unbalanced parentheses, a dangling operator or over 100 characters are
  `invalid`; past the safe integer range is `too-large`; the schema still checks zero and the cap.
  `MoneyInput` shows `= €27.47` in place of its suffix while an expression is valid and replaces
  the text with the result when focus leaves the field. It keeps `inputmode="decimal"` for the
  number pad, which has no operators, so on touch screens (`pointer-coarse`) a calculator button in
  the field opens a row of keys (`+ − × ÷ ( )`, three per line when the field is narrow, by a
  container query) under it. A key inserts at the caret and cancels its `mousedown` so the input
  keeps focus and the keypad stays up; the row closes and the result settles when focus leaves the
  field and its keys (user decision, option (c) on the ticket).
- **Validation** (bananasplit#10): limits live in `#lib/rules.ts` (dependency-free, for the
  server routes too): group name 2-50, information <= 10000, currency 1-5 chars, currency code
  `^[A-Z]{3}$` or empty, 1-100 participants named 2-50 and unique case-insensitively; expense
  title 2-200, amount non-zero with |amount| <= 10,000,000.00 (`MAX_AMOUNT_MINOR`), conversion
  rate > 0, 1-100 `paidFor` rows with shares > 0, BY_AMOUNT shares summing to the amount,
  BY_PERCENTAGE summing to 10000, notes <= 5000, <= 100 documents. The server validator must
  apply the same rules and report the same i18n keys (`min2`, `max50`, `amountNotZero`,
  `amountSum`, ...; see `#lib/schemas.ts`). Every message is an i18n key: zod's own type and
  enum errors become `invalid` in `fieldErrors()`, and array/record-id limits carry explicit keys
  (`max100`, `invalid`). An expense's `paidFor` participants must be unique
  (`duplicateParticipant`), and title and notes count characters like PocketBase.
- Text limits that a PocketBase field also enforces count characters with `textLength()`
  (`#lib/rules.ts`), as PocketBase does, not UTF-16 units: "🦄" is 1 long.
- **Server validators** live in `src/lib/validation/` without zod and are bundled into
  `hooks/lib/validation.js` (`npm run build:hooks`). Each mirrors its zod schema exactly (same
  keys, same dotted paths such as `participants.2.name`, type errors as `invalid`), enforced by a
  parity test that includes generated input. Routes return them as PocketBase field errors
  (`new ValidationError(key, key)` per path in a `BadRequestError`), so the client reads them with
  `pbFieldCodes()` and maps zod's with `fieldErrors()` (`#lib/form-errors.ts`) into the same shape.
  zod 4 skips cross-field refinements once a value has the wrong type, a transform failed or an
  array is over its maximum (it checks that before the elements); the validators track this as
  `aborted` so they report the same errors. `validateExpenseInput` takes the schema's output shape
  (integers only) and is documented in [docs/api.md](docs/api.md).
- `#lib/schemas.ts`: `groupFormSchema` and `expenseFormSchema({ currency, formatLocale })`. String
  inputs are what the user typed (parsed with the format locale); numbers are already minor units
  or weights. Output amounts are minor units, `paidFor[].shares` are stored weights. Enums
  (`SplitMode`, `RecurrenceRule`, `ActivityType`) are in `#lib/types.ts`.
- **Share weights** come from `normalizeShare(splitMode, input, { currency, formatLocale })` in
  `#lib/shares.ts`, shared by the form schema and the split engine: EVENLY = 100, BY_SHARES =
  count x 100, BY_PERCENTAGE = percent x 100 (sum 10000), all rounded half away from zero on the
  decimal string; BY_AMOUNT = exact minor units.
- `src/lib/money-guard.test.ts` fails on `toFixed`, `Intl.NumberFormat`, `toLocaleString` or a
  symbol glued to an amount anywhere in `src/` outside the allow-listed files.
- Currency data (`#lib/currency-data.json`) is Spliit's en-US entries for its 112 currencies
  (codes, symbols, `decimal_digits`; 16 KB instead of Spliit's 684 KB per-locale file), plus MRU
  (bananasplit#165, symbols and 2 minor units from ICU/ISO 4217). Localized
  names come from `Intl.DisplayNames`. Spliit's `decimal_digits` win over ICU's where they differ
  (AMD, CRC, MUR, RSD, TZS, UZS are 0). Changing a currency's `decimal_digits` would reinterpret
  every stored amount in it, so these stay. A new currency should also be one the rates provider
  (Frankfurter v2) has.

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
- **The engine is specified in [docs/splits.md](docs/splits.md)** (`engine v1`): API, `shares`
  encoding per mode, guarantees, bounds and the measured tie-break decision. In short: Hamilton
  apportionment; equal remainders go to the larger weight, then the lowest
  `tiePriority(expenseId, participantId)` (stable when the participant set changes); incomes mirror
  expenses; BY_AMOUNT shares are positive magnitudes taken as stated (Σ must equal |amount|);
  |amount| <= 1,000,000,000, Σ weight <= 9,000,000, <= 100 participants; out-of-bounds input throws
  `SplitError`.
- Source `src/lib/splits/` (no deps, no `Intl`), imported by the frontend; `npm run build:hooks`
  bundles it into the committed `hooks/lib/splits.js` (a unit test fails when it is stale). goja
  in 0.43.1 runs it unchanged (and has BigInt, which the engine does not use).
- **Balances and settle-up** (bananasplit#52): `#lib/balances.ts` sums the stored owed amounts
  into per-participant `paid` / `paidFor` / `total` (integers only; dev builds assert that every
  expense's owed amounts sum to its amount and that balances sum to 0) and suggests at most n - 1
  transfers with Spliit's id-ordered greedy. Booking any one suggestion leaves the others
  unchanged. With the group's `pairwise_debts` on (bananasplit#170) the suggestions come from
  `getPairwiseReimbursements` over the expenses instead: each pair's debts netted, no
  simplifying; balances are the same either way. `#lib/pb-mappers.ts` maps `expenses` records expanded with
  `expense_paid_for_via_expense` into its input. A minimum-transfer variant was measured and
  rejected because it breaks that stability; see [docs/splits.md](docs/splits.md).
- **Stats** (bananasplit#13): `#lib/totals.ts`, `#lib/monthly-spending.ts`, `#lib/date-groups.ts`
  and `#lib/chart-currency.ts` are framework-free and read `StatsExpense` (a `LedgerExpense` plus
  `title`, `expenseDate` as `YYYY-MM-DD`, `isReimbursement` and a `{ key, grouping, name }`
  category; `expenseRowToStats` in `#lib/pb-mappers.ts` builds it from a mirror row). Per-participant
  figures sum the stored owed amounts, so no stats module computes a split. Reimbursements are left
  out of every spending figure. Categories are identified by `key` (`uncategorized.general` when
  missing), not Spliit's numeric ids. Recurring stats count only series with status `active`;
  `recurringCost(amount, rule, 'perMonth' | 'perYear')` is the shared normalisation (a 365.25-day
  year as exact fractions, rounded half away from zero) for the recurring list (bananasplit#57).
  Week start comes from `Intl.Locale` week info for the format locale (`getWeekStartsOn`), not from
  dayjs' locale plugins, so grouping is deterministic. `formatChartCurrency` goes through
  `formatMoney` (`rounded: true` shows whole units).
- Testing (bananasplit#12, #52, #59): exhaustive small cases, property tests for n = 2..20, oracle
  differential tests, golden fixtures, and the verification layers of bananasplit#59, each of which
  catches a different failure (docs/splits.md has the details):
  - **Parity**: a seeded corpus of 10,000 cases with outputs frozen from the BigInt oracle
    (`corpus.expected.json.gz`), answered identically by Node (vitest), the PocketBase JS runtime
    (integration test through the expense create route, comparing the stored `expense_paid_for.amount`)
    and Chromium (`scripts/splits-browser-parity.mjs`).
  - **Fairness**: a deterministic simulation of who receives leftover units, bounded at 5 sigma.
  - **Server invariants**: 2,000 fuzzed creates and 1,000 fuzzed updates through the write routes,
    plus rejected writes that must leave nothing behind.
  - **Mutation testing**: Stryker over the engine, `shares.ts` and `balances.ts`, score >= 95 %.
  - **Version guard**: `engine-versions.json` registers the digest of the frozen outputs per engine
    version, so outputs cannot change without a new version and a migration note.
  - **Live integrity check**: `GET /api/bananasplit/admin/integrity` and a daily `integrityCheck`
    cron report expenses whose owed amounts do not add up, rows outside their group and groups
    whose balances do not sum to 0 (`hooks/lib/integrity.js`; superusers only, report only).

## Offline-first

User priority: the PWA must really work offline. Spliit's service worker only caches static assets,
so it needs a connection. Bananasplit has:

- an app shell that loads with no network (bananasplit#24, see [App shell](#app-shell-bananasplit24));
- a **per-user IndexedDB mirror** of everything the user can see, behind a repository API
  (bananasplit#54);
- an **outbox** of queued writes replayed on reconnect, with conflict resolution UI
  (bananasplit#58, see [Outbox](#outbox-bananasplit58));
- a **sync protocol**: change feed, tombstones, idempotent client-generated ids, optimistic
  concurrency with `rev`/`baseRev` (bananasplit#55);
- an offline-safe session and a connectivity indicator (bananasplit#56, see
  [Offline-safe session](#offline-safe-session-and-connectivity-bananasplit56));
- tests on the production build (bananasplit#61).

Scope (decision, can be widened later):

- **Offline**: read everything you can see; create, edit, delete and restore expenses (including
  reimbursements); personal prefs; attach receipt photos (queued, see
  [Offline documents and rates](#offline-documents-and-rates-bananasplit60)); use saved exchange
  rates or type one.
- **Online only**: create group, group settings, members and invites, group deletion and restore,
  account, recurring-series management (pause/resume/stop), AI features, fetching an exchange rate
  nobody looked up on this device before. These controls are disabled with an explanation when offline.

### Offline-safe session and connectivity (bananasplit#56)

- **Network is not rejection.** `classifyRefreshFailure` (`#lib/session.ts`) sorts a failed
  `authRefresh`: no response, 5xx and 429 say nothing and keep the session; 401/403 is a
  rejection; 404 means the account is gone (the only case that signs out). A rejection sets
  `auth.rejected` and opens the re-authentication dialog but keeps the stored session, the mirror
  and the outbox. The refresh goes through `pb.send` and checks for a token and a record before
  saving (`refreshStoredSession`), never the SDK's `authRefresh`: when a page is left while the
  refresh is in flight, a 200 can arrive with an unreadable body, which the SDK reads as `{}` and
  saves as an empty session, signing the user out and wiping the mirror's sync markers
  (bananasplit#98: an offline e2e test that reloaded and navigated at once landed on sign-in about
  once in 160 tries, caught with a localStorage write log). A token whose `exp` has passed (`auth.tokenExpired`, re-checked every
  minute) is treated the same, so offline the app opens, reads and queues as normal. Both mean
  `auth.needsReauth`: stores stop syncing (`SyncSignals.canSync`), `SessionBanner` shows "Sign in
  again to sync your changes" and `ReauthDialog` asks for the password of the same user only.
  Success (`auth.reauthenticate`) keeps the mirror (the user id does not change) and runs
  `repo.refreshAll()`. "Use a different account" goes to `/sign-out` after a confirmation that
  counts the unsynced changes.
- **The SDK must not clear the session on 401.** `pb.autoClearAuthStore(false)` (`#lib/pocketbase.ts`):
  by default the SDK clears the auth store on any 401, which signs out and wipes the mirror. And
  PocketBase answers **401 to every request that carries an invalid or expired token**, even
  `/api/health` and a sign-in, not an empty guest view, so a stale session can never look like
  "no groups" and empty the mirror. `reauthenticate` therefore sends its sign-in with an empty
  `Authorization` header. A 401 during a sync (`isAuthRejected`) reaches `auth.reject()` through
  `SyncSignals.authRejected`.
- **`connectivity`** (`#lib/connectivity/`): `online` and `lastSuccessAt`. `navigator.onLine`
  alone lies behind captive portals, so a `Heartbeat` probes `GET /api/health` (5 s timeout; the
  body must be PocketBase's `{code: 200}`) every 60 s while it answers and with exponential backoff
  (2 s doubling to 60 s) while it does not. The `online`/`offline` events and the tab coming back
  only make it probe sooner; a probe in flight is shared. Real requests feed it too: a sync that
  got an answer marks it reachable, one that got none only makes it probe now. One endpoint
  failing while the rest answer must not count as offline, or every later success would be a
  "reconnect" that refreshes everything and resends the outbox at once, in a loop. When the server becomes reachable again,
  `initRepo` refreshes the session (`auth.refresh()`, which also renews the token) and every
  store. The token lifetime is `AUTH_TOKEN_DAYS` (30); it is refreshed on start, on reconnect and
  when the tab returns after 15 minutes.
- **UI.** `ConnectivityStatus` in the navbar is one button: a quiet cloud when everything is
  synced, "Offline", a spinner while syncing, or "N changes waiting"; it opens `SyncSheet`
  (connection state, last synced, the pending and failed changes, "Sync now", a sign-in prompt).
  The list comes from `pendingChanges` (`#lib/pending-changes.svelte.ts`), which the outbox
  keeps current (`repo.outbox`). Signing out with unsynced changes asks first (stay signed in, or
  discard and sign out). `OnlineOnly` wraps controls that need the network: it hands the control
  `disabled`, explains why with a `title` and, with `note`, in text; the group form and the invite
  join button use it, and later tickets (settings, members, invites, account, AI, rates) must too.
  Sign-in and register show an offline message and disable their submit. `/` reads the stored
  session only.

### Outbox (bananasplit#58)

- **Queue.** The `outbox` table of the mirror holds `OutboxOp`s (`#lib/outbox/types.ts`) in the
  order of an auto-increment `seq`: `{opId, type: create|update|delete, group, expense, payload (the
form's output), baseRev, title, createdAt, attempts, lastError, status: pending|syncing|failed|
conflict, failure, conflict}`. `GroupStore.createExpense/updateExpense/deleteExpense` write to the
  queue in one transaction and return at once, so a change is stored before the UI confirms it and
  a crash loses nothing; then they kick the runner.
- **Collapsing** (`planEnqueue`, applied inside the same transaction by `enqueueOp`): create +
  update becomes one create with the final values; create + delete cancels out; update + update
  keeps the last values and the first one's `baseRev`; update + delete becomes a delete on the
  first one's `baseRev`; delete + restore and restore + delete cancel out (bananasplit#177), and an
  update behind a restore is appended with no `baseRev`; anything else after a queued delete is
  ignored. A `syncing` op is never merged
  into (it may already be at the server and a replay is only safe unchanged); the new change
  queues behind it and takes its `baseRev` from the mirror when its turn comes. Editing a failed
  or conflicted op returns it to `pending`; editing over a stale conflict adopts the server's
  `rev` as the base. A property test applies random intents, interrupted sends and crashes to the
  queue and to a plain model and requires the same final state.
- **Optimistic view without touching the mirror.** The mirror only ever holds what the server said.
  `GroupStore` reads the mirror and the group's ops in one transaction and `overlayExpenses`
  (`#lib/outbox/optimistic.ts`) applies the ops on top: created and edited expenses appear with
  owed amounts from the same split engine and the same id (`buildExpenseRow`), deleted ones
  are marked deleted and restored ones live again (bananasplit#177), and every expense with a waiting op gets a `PendingMark` (`store.marks`). So the feed
  can never overwrite a waiting change, balances include it at once, and discarding a change is
  just deleting the op. An edit of an expense the server deleted stays visible, built from the
  edit, until it is resolved.
- **Runner** (`OutboxRunner`, one per signed-in user, `repo.outbox.kick()`): holds a Web Lock
  (`bananasplit:sync:<user>:outbox`, so one tab sends), walks the queue in order and sends each op
  with `PocketBaseRemote` (client-generated id on create, `baseRev` on update and delete). A sent
  op replaces the mirror's row with the server's (the server's owed amounts win) and leaves the
  queue in the same transaction. It is triggered by an enqueue, app start, sign-in, the tab
  becoming visible, the connection coming back (`repo.refreshAll`) and its own retry timer;
  Background Sync is not used (not on iOS Safari). A `kick` that arrives during a run causes one
  more run, so a change queued at the wrong moment is not stranded.
- **Outcomes** (`classifyAttemptError`): no answer, 5xx, 429 -> stop the run, keep the op
  `pending` and retry after `retryDelay` (2 s doubling to 5 min, jittered between half and all of
  each step, back to 2 s once a change gets through); 401 -> pause and hand to the session flow (`SyncSignals.authRejected`, then
  `auth.onRecovered` resumes); 403, and 404 on a create -> `failed` (`access`: only discard);
  400 -> `failed` (`invalid`: "Fix in form" opens the expense, saving it re-queues it; when the
  field errors are `paidBy` or `paidFor.N.participant` the participant was removed by someone
  else, the op records them in `gone` and the message names them from `participantNames`, a
  snapshot of the names taken when the change was queued; the edit page then shows a note, leaves
  those people out of the split and asks for a new payer if the payer is gone); 409 stale
  -> `conflict` carrying the server's expense; 404/409 deleted on an update -> `conflict`
  (`deleted`); a delete of something already gone, or a create of something created and deleted
  since, counts as done. A conflict holds the rest of its group's queue (other groups carry on); a
  failed op holds only later ops on the same expense.
- **Never twice.** The id is minted before the op is queued, the server stores a replayed create
  (same id, caller and payload) as a no-op (docs/api.md), and an op marked `syncing` keeps its
  payload, so a send cut off by a crash is simply sent again.
- **Resolving** (`resolveConflict`, one transaction): _Keep mine_ rebases the op on the server's
  `rev` and requeues it; _Take theirs_ puts the server's expense in the mirror, with the documents the 409 carried
  (`theirsDocuments`, replacing the expense's rows as a set), and drops the op;
  _Edit_ opens the form (saving rebases as above); for a deleted expense _Restore as new expense_
  turns the edit into a create under a new id, and _Discard_ removes the op. The conflict dialog
  (`ConflictDialog`, rows from `conflictRows`) shows both versions side by side with differing
  fields highlighted.
- **UI.** `SyncSheet` lists every op with its state and last error and offers Retry now, Fix in
  form, Resolve and Discard (with confirmation); the navbar badge counts waiting changes;
  `pendingChanges` is bound to the outbox while somebody is signed in (sign-out confirmation reads
  it). Recurring expenses queue as ordinary creates; series management stays online-only.

### App shell (bananasplit#24)

- **Native SvelteKit service worker**, not `@vite-pwa/sveltekit`: `src/service-worker/index.ts` is
  bundled by Kit 3 into `/service-worker.js`. The caching rules are few and exact (an atomic
  precache, shell-first navigation, no data caching), so owning them is simpler than configuring
  Workbox, and it adds no dependency. Kit 3 differs from earlier majors: the build lists come
  from `$app/manifest` (`immutable`, `assets`, `prerendered`; paths are relative), the version from
  `$app/env`, and `self` from `$app/service-worker`. The worker has its own `tsconfig.json`
  (excluded from the root one), which `npm run check` also runs. Registration is manual
  (`serviceWorker: { register: false }` in `vite.config.ts`) so it is production-only and can show
  the update prompt.
- The logic lives in `#lib/pwa/sw-core.ts` (no `$app/*`, tested with fake caches). At install it
  fetches the whole shell, `/` (the SPA fallback; `/index.html` redirects on PocketBase and a
  redirected response cannot answer a navigation), every hashed file, `static/` files and prerendered
  pages, into one cache named `shell-<version>`. It is **all or nothing**: any non-OK, redirected
  or HTML-instead-of-a-script response fails the install and deletes the partial cache, so the
  previous worker and its shell stay in charge. (PocketBase answers a missing file with the SPA
  fallback as a 200, hence the HTML check.) Old shells are deleted on activate only.
- Navigations without a file extension get the cached `/` (or the prerendered page for that
  path), so deep links such as `/groups/<id>/balances` open offline; precached files are
  cache-first; an unknown file path goes to the network and then `offline.html`. `/api/*`, `/_/*`,
  `/_app/version.json` and `?nosw` are not touched by the worker at all, so an offline API call
  fails natively (`TypeError`, status 0 in the SDK), which `isNetworkError` already treats as
  offline. The data layer stays the mirror and outbox.
- **Updates**: a new worker installs and waits; no `skipWaiting()` or `clients.claim()` on its own.
  `pwa` (`#lib/pwa/pwa.svelte.ts`, mounted by `<PwaHost>`) shows a "New version available" toast
  when a waiting worker exists and an older one controls the page (not on first install); "Reload"
  posts `SKIP_WAITING` and reloads once the new worker takes over, with a 10 s guard against reload
  loops. It checks hourly and when the tab becomes visible (at most once a minute). A tab whose
  controller changed without it asking (another tab updated) also offers a reload. The IndexedDB
  mirror and its schema upgrades are independent of the worker, so an update loses no data.
- **Sign-out** posts `CLEAR_RUNTIME_CACHES`: the worker deletes every cache that is not a shell.
  It holds no runtime caches today; the shell has no user data. `?nosw` unregisters the worker and
  deletes all caches, for debugging.
- **Install**: Chromium's `beforeinstallprompt` is captured and offered as "Install app" in the
  user menu; iOS and iPadOS Safari never fire it, so the menu offers "Add to Home Screen" with
  instructions. Installed iOS apps are exempt from Safari's seven-day storage eviction.
- The manifest (`static/manifest.webmanifest`) has one `theme_color` and `background_color` (the
  light tokens; manifests cannot vary by colour scheme, so a dark-mode phone sees a light splash
  while the page's `<meta name="theme-color">` pairs follow the scheme), the three icons from
  `scripts/brand`, and two shortcuts: "Add expense" (`/add-expense`, bananasplit#95) and "Your
  groups". `/add-expense` is a route with only a load function: it reads the group the signed-in
  user last opened on this device (`rememberGroup` in the group layout, `localStorage`
  `bananasplit:last-group:<userId>`) and redirects to its new-expense form, else to the group list,
  so it works offline. Splash images are not shipped: iOS builds one from the manifest's
  background colour and icon. Lighthouse 13 has no PWA category any more; installability is
  Chrome's own `getInstallabilityErrors` (no errors). Run against the production image (Chrome
  headless, desktop preset): `/landing` performance 98, accessibility 100, best practices 100, SEO
  100; `/sign-in` 99, 100, 100 and SEO 54 on purpose (no description, `noindex`). The remaining
  performance findings are unused CSS/JS and render-blocking requests on a single small bundle.
- **Headers** (`hooks/static.pb.js`, `hooks/lib/static-headers.js`): PocketBase sets no
  `Cache-Control` on `pb_public`. The hook sends `no-cache` for everything outside `/api` and `/_`
  (the worker, the manifest, HTML, icons), `immutable` for hashed files under `/_app/immutable/`
  **that exist** (a missing one is the HTML fallback and must not be cached for a year), and
  `application/manifest+json` for the manifest (Go's MIME table lacks `.webmanifest`). It finds the
  public dir from `--publicDir`, else PocketBase's default next to the binary.
- Verified in Chrome against the built app served by PocketBase: cold offline loads of `/`,
  `/landing` and deep links; an unknown file path shows `offline.html`; the update prompt, switch
  and cache cleanup keep localStorage and IndexedDB; Chrome reports no installability errors. The
  permanent Playwright coverage is the `offline` project (bananasplit#61).

### Mirror and repositories (bananasplit#54)

- `src/lib/db/`: a Dexie database **per user** (`bananasplit:<userId>`) with `groups`,
  `participants`, `categories`, `expenses` (paid-for rows embedded, with the stored owed amounts),
  `recurring_series`, `activities` (newest 100 per group), `prefs`, `documents` (metadata only),
  `summaries` (the server's latest expense date per group, bananasplit#20), `pending_prefs`
  (favourites toggled but not yet sent) and `meta`. Rows keep PocketBase's field names. Schema changes append an entry to
  `SCHEMA_VERSIONS` (never edit an earlier one) with an `upgrade` that migrates the rows; the
  `outbox` table was added that way (version 2) by bananasplit#58, `summaries` and `pending_prefs`
  (version 3) by bananasplit#20, `pending_documents` and `rate_cache` (version 4) by bananasplit#60 and
  `document_files` (version 5) by bananasplit#84. Version 6 (bananasplit#192) changes no table and
  deletes the `cursor:*` meta rows, forcing a full snapshot.
- `src/lib/repo/`: `repo` (from `initRepo()` in the root `+layout.ts`) owns the signed-in user's
  mirror and hands out `repo.groups` (groups, participants, prefs, categories),
  `repo.group(id)` (one group: participants, expenses newest first, series, activities, documents,
  prefs and `balances` computed on the mirror) and `repo.health`. Reads come from IndexedDB through
  Dexie live queries (one transaction per store, so a screen never sees half a refresh); each
  store then revalidates from the server and writes the result through, and the live query
  updates the UI. Every store has `sync` (`status`: idle, syncing, offline, error;
  `lastSyncedAt`) and `refresh()`.
- Where data comes from is the small `RemoteSource` interface (`remote.ts`). A group is kept
  current by `syncGroup` (`group-sync.ts`) over the change feed (bananasplit#55): it pulls every
  page after the cursor stored in `meta` (`cursor:<groupId>`), then applies the result to the
  mirror in **one transaction**, so a reader never sees an expense before its participant. With no
  cursor, or when the server answers `resyncRequired`, the pages form a full snapshot and the
  mirror is made equal to it (rows the server no longer has disappear); otherwise rows are merged
  by id and only written when `updated` or `rev` differ, so the feed's re-read boundary wakes
  nobody. A group the server no longer shows (403/404) is removed with its cursor. Activity
  entries are not in the feed and are fetched apart. The overview (groups, participants, prefs,
  categories) is still a plain refetch. `PocketBaseRemote` takes its `PocketBase` client, which is
  how the integration tests run it under Node. Expense writes go through the outbox (below), never
  straight to the server.
- Signing out, or another user signing in, deletes the previous mirror and any other
  `bananasplit:*` database; the user switch follows `pb.authStore`.
- Multi-tab: live queries see other tabs' writes. Each scope (the overview, one group) syncs in
  one tab at a time through a Web Lock (`bananasplit:sync:<user>:<scope>`, `ifAvailable`): a tab
  that does not get the lock skips and relies on the live query.
- Storage health (`repo.health`): `navigator.storage.persist()` is requested after the first
  successful sync, `estimate()` feeds `nearQuota` (80 % used), and a `QuotaExceededError` on a
  mirror write sets `quotaExceeded` instead of failing the user's action. `health.warning` is the
  one thing the user is told, worst first: `unsaved` (a change could not be queued: `GroupStore`
  reports it through `noteQueueFailure` and rethrows, so the form shows its failure too), `full`
  (a write ran out of room; cleared by the next successful sync write) or `near`. `StorageBanner`
  (in the app layout, next to `SessionBanner`) renders it persistently, plus the dismissible
  evicted notice (`repo.dismissNotice()`).
- **Eviction**: after the first sync a small flag per user is set in localStorage. A mirror with no
  `initialized` marker next to that flag means the browser deleted IndexedDB; `repo.notice`
  becomes `'evicted'` and a full resync starts. Safari removes site data after about seven days
  without use unless the app is installed to the home screen, so installing is the real fix;
  `persist()` only helps where the browser grants it.
- **Privacy**: the mirror is plaintext IndexedDB on the device (like the auth token in
  localStorage). It is deleted on sign-out and on a user switch, not when the session merely
  expires offline.
- `src/lib/repo-guard.test.ts` fails when anything outside `src/lib/repo/` and `src/lib/api/` calls
  `.collection(...)` for a collection other than `users`, or the expense routes. It runs with the
  unit tests in CI.

### Expense form (bananasplit#31)

- `/groups/[groupId]/expenses/create` (with `?duplicate=<id>`) and `.../[expenseId]/edit` share
  `components/expenses/expense-form.svelte`. The form edits an `ExpenseDraft`
  (`#lib/groups/expense-draft.ts`, framework-free): the text the user sees, one row per
  participant (`included` plus the typed share), a `foreign` part for the other currency (below) and a `carried` part for what the form has no
  field for yet (document ids), so saving an edit never drops them. `draftInput` turns it into `expenseFormSchema` input; nothing is parsed twice.
- **The preview is the stored result.** The client mints the expense's record id up front
  (`newRecordId()` in `#lib/records.ts`, 15 characters of `[a-z0-9]`), `previewOwed` runs
  `computeOwed` with that id as the seed, and the create route accepts the optional `id`
  (`clientRecordId` in `hooks/lib/expenses.js`; a taken id is a 409 with `id: taken`, which the
  form treats as "an earlier attempt already saved it"). The same id means the same tie-break, so
  the preview equals `expense_paid_for.amount` for every mode and participant count.
- **Category suggestion (bananasplit#42)**: no AI, no server. `#lib/groups/category-suggestion.ts`
  indexes the group's earlier categorised expenses (`history` prop, `store.expenses`; reimbursements
  and uncategorised ones are not evidence) and, 400 ms after the title stops changing, suggests the
  category they used for similar titles. Words are lower-cased and stripped of accents and bare
  numbers; each is weighted by how rare it is in the group's history (`ln(1 + N / df)`, a word never
  used counts for half a word seen once), earlier titles covering at least half of the typed
  title's weight vote for their category, and one wins only with 1.5 times the votes of the next, so
  a store the group files under two categories is left alone. Votes are weighted by recency
  (bananasplit#106): the matching expenses are ordered by `expense_date` then `created`, and each
  step back (every three matches) halves the weight, so a group that changed habit is followed within a
  few expenses while one odd expense does not undo a long habit; history without dates keeps equal
  weights. A match must contain a word of four
  letters or more that is not in over a quarter of a larger history, unless the whole title
  matches, so filler like "for" never decides. The form fills the category and shows "Suggested
  from earlier expenses" only while the user has not chosen one: picking any category (or "No
  category") makes it theirs for good, an expense that already has a category is never touched, and
  a suggestion that stops matching is withdrawn. It runs on the mirror, so it works offline. Each
  member can turn it off per group in settings ("Category help" in the Categories card, `CategoryHelpers`, bananasplit#155;
  `user_group_prefs.category_suggestions_off`, online only like the notification switches, read from the
  mirror); a switched-off form never fills the category in.
  Titles in Chinese, Japanese, Thai and similar scripts are cut into words with `Intl.Segmenter` (bananasplit#107; marks of kana are kept, short words count as distinctive), so a store inside a longer title matches; where the platform has no segmenter such a run is one word. The opt-in OpenAI version is bananasplit#90.
- **Frequently used categories (bananasplit#112)**: the category picker opens with a "Frequently
  used" group, the group's top five from the same `history` as the suggestion (`#lib/groups/frequent-categories.ts`;
  reimbursements and uncategorised expenses do not count). Each expense counts `0.5^(rank / 20)`
  with rank the position newest first, so recent habit outweighs old; ties go to the more used, then
  the more recent category. Hidden below three counted expenses. The categories stay in their own
  groups as well, so the list keeps its shape, and the option shows twice. It runs on the mirror
  (works offline) on create and edit. Its own per-user, per-group switch
  (`user_group_prefs.frequent_categories_off`, same "Category help" switches) leaves the group
  out of the picker.
- **Searching the categories (bananasplit#130)**: the category field is `CategorySelect`
  (`#lib/components/expenses/category-select.svelte`), a popover combobox like `CurrencySelect`
  with a search box that has focus on open. It filters the list itself (`shouldFilter={false}`,
  `normalizeString` substring match on the category's name or its group's name, in the user's
  language) because the built-in fuzzy filter also scored on the item values; the frequently used
  group is hidden while a search is typed, and the search is cleared when the list closes.
- Switching the split mode, or changing who is included, reseeds the typed shares
  (`changeSplitMode`, `setIncluded`): one share each, an exact 100 % (`evenPercentages`), or the
  even split of the amount in BY_AMOUNT. The running "total" or "left to assign" line comes from
  `splitTotals`.
- `PocketBaseRemote` maps the form's output to the route body (`expensePayload`):
  `recurrenceRule` becomes `recurrence: { rule } | null`, `saveDefaultSplittingOptions` is dropped
  and `id` is added on create. "Remember this split" is saved afterwards with
  `repo.groups.savePrefs` as `user_group_prefs.default_splitting`; the new-expense draft applies it
  to the participants that still exist.
- Recurrence and the other-currency block (`ForeignCurrency`) sit in a collapsed "Advanced"
  disclosure that opens for a recurring or foreign expense or an error in those fields and shows a
  dot when something is set and it is collapsed. The "next expense on" line is
  `nextOccurrence` (`#lib/groups/recurrence.ts`), a preview of what the server cron does. The
  Repeat part is `RecurrenceFields`: the rule, then an optional "Last date" (bananasplit#164) and
  what that leaves ("2 more after this one, the last on …", `remainingOccurrences`). The last date
  is filled in only on the latest occurrence of a running series, the only one whose edit changes
  it. It is an optional `DateInput` (`emptyText`): the empty field says "No last date" instead of an
  example date, and a clear button empties it, which saves as no end date.
- Server field errors (a 400 with dotted paths such as `paidFor.1.shares`) are mapped back to the
  fields by `serverFieldErrors`. The documents section (#41, below) sits above Advanced; a marked slot remains for "Suggest category" (#42). Saving queues the change in the outbox, so it
  works offline and the form never sees a network error.

### Multi-currency (bananasplit#40)

- Rates are always "1 original currency = `rate` group currency" (the other currency is the base).
  `original_amount`, `original_currency` and `conversion_rate` are all set or all empty (the form
  schema and the route validator both say so, with `originalAmountRequired`,
  `originalCurrencyRequired` and `conversionRateRequired`), the rate is above 0, and the other
  currency is not the group's (`sameCurrency`; the route checks it against the group, the form
  against its own currency). The group-currency `amount` stays authoritative; balances never read
  the original amount.
- **Rates route** `GET /api/bananasplit/rates?date=&base=&quote=` (`hooks/rates.pb.js`,
  `hooks/lib/rates.js`): verified accounts, 400 field errors for a bad date or code, otherwise
  Frankfurter v2's `[{ date, base, quote, rate }]` through `$http.send` (5 s timeout) from
  `RATES_API_BASE_URL`. A provider 404 is "no rate" (an empty list); a failure or an answer that
  is not a list of rates is a 502 (`rates: ratesUnavailable`), never cached. Answers are cached in
  the server-only `rate_cache` collection (`key` = `date|base|quote`, `body`, `fetched_at`): a
  rate for a past date is kept for good, today, the future and empty answers for an hour; a daily
  cron (`pruneRateCache`, 03:31) drops entries untouched for 90 days. Per-IP limit 60 a minute. The
  browser never calls the provider, so there is no CORS or third-party traffic from it and the
  provider can change in one place.
- **Form** (`foreign-currency.svelte`): a currency picker (in the expense form's Advanced section,
  with the `direct` prop: no checkbox, it starts on the group currency and choosing another one
  turns the conversion on, choosing the group currency again clears it; the Settle up dialog keeps
  the "Pay in another currency" checkbox, which opens the picker without the group's code) and the
  rate. The draft keeps currency, amount and rate as text in `ExpenseDraft.foreign`;
  `convertedForeign` gives the part that follows. **One amount field** (bananasplit#197): an
  expense is typed in the form's own Amount field, which switches to the other currency, and the
  group amount follows (`convertMinorToGroup`) and shows under it ("€22.80 in the group
  currency"); `carryAmount` keeps the typed number when the field's currency changes. A
  reimbursement keeps its group amount in that field and the amount to transfer follows
  (`convertMinorToOriginal`) as "To pay: …" under it (in the Settle up dialog, under the picker),
  which is how a repayment in another currency is recorded (Balances, Review or Settle up, "Pay in
  another currency"). Nothing is recalculated until an input changes, so editing an expense never
  rewrites a stored amount from a rounded rate. Advanced stays mounted while collapsed
  (`forceMount`), so the conversion and the lookup run while it is closed.
- **The rate is shown, not edited** (bananasplit#197): a usable rate is text ("SEK 1.00 =
  €0.0912") with a pen ("Change the rate", opens the field and focuses it) and "Look up the rate
  again". The field shows itself when there is no usable rate (none for the date, offline, a
  failure) or the rate has an error, so people keep the looked-up rate unless they mean to change it.
- **Lookup**: when a currency is chosen or the date changes, 300 ms later the form asks the route
  (`#lib/api/rates.ts`; a newer call cancels the older through the SDK's request key) and fills the
  rate, unless the user typed one (`rateTyped`) or the device is offline. "Look up the rate again"
  clears that. No rate, a failure, offline and a rate from an earlier day each say so under the
  field, and the rate can always be typed. The typed rate is parsed in the format locale
  (`parseRateInput`, 8 decimals); a rate is shown as an amount of the group currency with up to
  six significant digits (`formatRate`), so "1,00 kr = 0,0912 €" is placed by `Intl`, never by
  hand.

### Documents (bananasplit#41)

- Switch and cap: `ENABLE_EXPENSE_DOCUMENTS` (the `enableExpenseDocuments` config flag hides the
  form section) and `MAX_DOCUMENTS_PER_GROUP`. The collection rules cannot see the environment, so
  `onRecordCreateRequest('expense_documents')` in `hooks/documents.pb.js` refuses uploads (403
  when off, `file: groupLimit` over the cap); superusers are exempt, which keeps administration and
  the permission tests independent of the flag. The integration harness turns the flag on.
- Pictures upload as soon as they are picked, unattached, through the collection API
  (`#lib/api/documents.ts`); the expense write lists their ids. Removing one the expense already has
  only drops it from the list (the server deletes it on save); one uploaded in this visit is deleted
  at once. `pruneOrphanDocuments` (hourly) removes unattached uploads older than a day.
- `#lib/documents/prepare.ts` checks the file and scales a photo over 2000 px or 2 MB down to a
  JPEG with the EXIF orientation applied and no EXIF left (no location leaks). Small files and GIFs
  go up as they are; formats the browser cannot decode (HEIC outside Safari) go up unscaled, without
  width and height. Uploads with a connection go up at once; without one the picture is queued on the device (see
  [Offline documents and rates](#offline-documents-and-rates-bananasplit60)).
- Viewing: files are protected, so an image needs a file token (`#lib/documents/file-token.ts`
  keeps one and renews it shortly before it expires); `DocumentImage` retries once with a fresh
  token when an image fails. Thumbnails use PocketBase's `256x256` (the field also keeps `100x100`
  for older clients, `1797700000_document_thumbs.js` added the larger one, sharp on dense screens);
  the viewer shows the original and steps with its buttons, the arrow keys (mirrored in RTL) or a
  horizontal swipe (`swipeStep` in `#lib/documents/swipe.ts`, pointer events on the picture, vertical
  scrolling left alone). The expense's page opens the same viewer from its thumbnails; on the list
  the paperclip is only a count, since the row's `ListRow` `action` slot is the edit pencil
  (bananasplit#160).
- Uploads go through `XMLHttpRequest` in `uploadDocument` because `fetch` reports no upload
  progress; the tile shows the share sent and a cancel button (`UploadCancelled`, not reported as a
  failure). Pictures stashed for the outbox have no progress, they are only written locally.
  Pictures still waiting on the device are shown from the copy kept there. Pictures of synced
  documents are kept for offline viewing (bananasplit#84): see below.
- Expense writes answer with the documents expanded, and the outbox stores them in the mirror with
  the expense. While a change is still queued, `overlayDocuments` shows the documents it lists (a
  file the mirror has not seen has no `file`), so editing again never drops one.
- Duplicating an expense and recurrence occurrences do not copy documents.
- **PDFs** (bananasplit#142): `1798500000_document_pdfs.js` adds `application/pdf` to the field.
  `prepareDocument` (`#lib/documents/prepare.ts`) sends a PDF as it is (typed by its extension when
  the browser left it untyped), anything else that is not a picture is `notSupported`; the receipt
  button keeps `prepareImage`. A document's kind comes from its stored name (`isPdfFileName`,
  `#lib/documents/kind.ts`; PocketBase keeps the extension), or for one waiting on the device from
  the type it was kept with (`PendingDocumentsStore.info`). `DocumentPreview` shows a PDF as a
  tile with an icon and the uploaded name (`uploadedName` drops PocketBase's `_` + ten character
  suffix; PocketBase also turns characters such as `-` into `_`), never asking for a thumbnail;
  `DocumentFilesStore.sync` skips PDFs, since PocketBase would answer a thumbnail request with the
  whole file. The viewer offers _Open PDF_ (`openDocument`, `#lib/documents/open-document.ts`): it
  opens the tab before awaiting anything (pop-up blockers), then points it at the signed URL
  online (and keeps the original for offline, like an opened picture), at the waiting blob, or at
  the kept original offline. `POST /ai/receipt` refuses a PDF with `documentId: notImage` before
  calling the provider.

### Offline documents and rates (bananasplit#60)

- **Pending pictures** live in the mirror's `pending_documents` table (schema version 4): `{id,
group, name, type, size, width, height, blob, created, uploaded}`. The `id` is minted on the
  device (`newRecordId()`) and becomes the document's record id: `expense_documents` accepts a
  client-chosen id on create (integration-tested), so the queued expense lists the id like any
  other document and **no payload is rewritten**. The form (`ExpenseDocumentsInput`) uploads at once
  when online and falls back to `repo.pendingDocuments.stash()` when offline or the upload gets no
  answer. `overlayDocuments` already shows ids the mirror has never seen, and `DocumentImage` shows a
  document with no `file` from the stashed blob (`PendingDocumentsStore.acquire`, reference counted
  object URLs).
- **Replay.** Before it sends a create or update, the runner uploads every picture the payload lists
  that has a pending row (`RemoteSource.uploadDocument`: `expense_documents` create with the chosen
  id), marks the row `uploaded` so an expense that needs another attempt does not send it again, and
  treats "id already exists" as done (a first attempt that reached the server). A network error, 5xx
  or 429 retries as usual. A refusal (403 disabled or over the group cap, a 400 for size or type)
  becomes a `RemoteUploadError`, classified as a `failed`/`invalid` op with a message naming the
  cause ("Fix in form" opens the expense, where the picture can be removed).
- **Cleanup.** `releaseDocuments(db, ids)` deletes the listed pending rows that no queued payload
  references any more. It runs in the same transaction as: sending an op (`finish`), `removeOp`
  (discard), taking the server's version of a conflict, and `enqueueOp` when a replace or drop
  leaves a picture out of the payload. The form releases the pictures picked in its visit when it is
  destroyed (queued ones are still referenced, so they stay), and `sweepPendingDocuments` at app
  start drops unreferenced rows older than a day, for forms that were abandoned by a crash.
- **Quota.** `PENDING_DOCUMENTS_MAX_BYTES` (50 MB) of waiting pictures; `stashDocument` refuses more
  with `pendingFull`, a browser `QuotaExceededError` is `storageFull`. Both show as form messages.
- **Rates.** `rate_cache` (`key` = `date|base|quote`, `entries`, `fetchedAt`) is filled by every
  lookup through `repo.rates.lookup` (`lookupRate`, `#lib/rates/rate-cache.ts`). A rate for a past date
  never changes and is kept; today, a future date and "no rate" are trusted for an hour, like the
  server's cache. Offline the saved answer is used whatever its age, marked `cached` when it is not
  settled; with none, the form says so and the rate is typed (`manual`). When the server cannot be
  reached online the saved answer is the fallback too. At most 300 lookups are kept (the oldest 100
  go when it is passed). The form reports where its rate came from (`ExpenseFormMeta.rateSource`:
  `live`, `cached`, `manual`); it is stored on the outbox op (`rateSource`, never sent to the server) and
  the sync sheet says so for `cached` and `manual`. There is no server field for it, so a rate that
  synced is indistinguishable afterwards by design.
- **Refreshing a waiting rate** (bananasplit#83). Before the runner sends a create or edit whose
  `rateSource` is `cached` or `manual`, it looks the rate up (`lookupRate`, online). When the
  server gives one that would change the stored amounts (`withRate` in `#lib/outbox/rate-refresh.ts`
  says so), the op gets `rateOffer` and is held like a failed one: its expense is skipped, the rest
  of the queue goes on. The sync sheet shows both rates and the amount before and after, with _Use
  the new rate_ and _Keep my rate_ (`answerRateOffer`; either sets `rateReviewed`, so it is asked
  once). No answer, no rate, a rate that changes nothing, or a failing server never hold a change.
  `withRate` rewrites only the waiting payload: an expense typed in the other currency keeps that
  amount and gets a new group amount (EVENLY, BY_SHARES and BY_PERCENTAGE follow it), BY_AMOUNT
  shares are scaled in proportion with the engine's apportioning so they add up (skipped if that
  is out of range), a reimbursement keeps its group amount and the amount to transfer follows.
  Editing the change in the form replaces the op, so the offer starts over.
- **Kept pictures of synced documents** (bananasplit#84). The `document_files` table (schema
  version 5, key `id|variant`, `variant` is `original` or a thumbnail size, with the document's
  `group`, the blob and `lastUsed`) holds blobs, not URLs, because the URLs carry short-lived file
  tokens. `DocumentFilesStore` (`repo.documentFiles`) fills it two ways: a picture `DocumentImage`
  has shown online is fetched and kept (`remember`, only for a document the mirror knows, so a photo
  uploaded a moment ago and not yet attached is not), and when a group's expense list is read online
  `sync` fetches the `256x256` thumbnails of its 40 newest documents that have none (stopping at the
  first failure). Policy: thumbnails for the recent ones, originals only once opened, 100 MB in all
  (`DOCUMENT_FILES_MAX_BYTES`), least recently used out first (`readDocumentFile` counts as use).
  Offline, or when the server cannot give the file, `DocumentImage` shows the kept variant asked for
  or else any kept one (a thumbnail stands in for an original never opened), else the placeholder.
  `sync` also drops the pictures of documents the mirror no longer has (deleted, removed from their
  expense, expense gone), offline too. Signing out deletes the whole mirror database, blobs
  included. A write that runs out of room just keeps nothing; showing a document never depends on it.
- **Not done.** The AI buttons (#42, #43) do not exist yet; they must use
  `OnlineOnly` when they do.

### Create from receipt (bananasplit#43)

- `POST /api/bananasplit/ai/receipt` (`hooks/ai.pb.js`, `hooks/lib/receipt.js`) takes the id of a
  document the app stored itself (unattached, in a group the caller can change), sends the picture
  as a base64 data URL to an OpenAI-compatible chat completions endpoint
  (`hooks/lib/openai.js`, the one place the server talks to a provider) with a strict JSON schema,
  and returns a draft `{ amount, categoryId, date, title }`. The answer is never trusted:
  `hooks/lib/receipt-format.js` turns the amount into minor units of the group's currency, maps the
  category by key onto a real id (falling back to `uncategorized.general`), and drops a date that is
  not a real calendar date between 1990 and tomorrow. Nothing is stored; the model is never pointed
  at a URL or a file the caller chose.
- The feature exists only with the flag, documents on and a key (`receiptExtractEnabled()`, which
  also feeds `enableReceiptExtract` in the public config). Every route under
  `/api/bananasplit/ai/` shares one per-IP rate rule placed before `/api/`
  (`migrations/1797400000_ai_rate_limit.js`).
- The expenses page offers it (`create-from-receipt-button.svelte`, online only): the picture is
  prepared and uploaded like any receipt, read, and the create form opens through
  `?receipt=<documentId>&amount=&title=&date=&category=` (`#lib/documents/receipt.ts` reads and
  writes that query; `receiptDraft` in `expense-draft.ts` builds the form). The form shows the
  picture attached and a note to check the values. If reading fails the uploaded picture is deleted
  best-effort (the hourly job removes strays) and a toast says why.

### Live updates (bananasplit#44)

- One code path for change: PocketBase's realtime stream is only a nudge ("something changed in
  group X") and the data always comes from the change feed through `GroupStore.refresh()`, the same
  path the outbox, a reconnection and the offline catch-up use. Events are never applied to the
  mirror themselves.
- The group layout watches the group on screen (`repo.watchGroup`, `#lib/repo/live-updates.ts`) and
  lets go when it is left, so nothing accumulates while navigating (`LiveUpdates.active` counts the
  watches). `PocketBaseRealtime` (`pb-realtime.ts`) subscribes to `activities`, `expenses` and
  `participants` filtered by `group`, and to the `groups` record; the SDK shares one stream per
  client, so it holds one group at a time and stopping clears the SDK's list instead of waiting for
  the unsubscribe handles (they exist only once the stream is up). The collection rules decide who
  is told (`tests/integration/realtime.test.ts`: members of the group only, nothing for a stranger
  or for someone who left).
- Events within 300 ms are answered with one pull. An event the mirror already holds (an expense
  at the same `rev`, a log entry it has) is the echo of this device's own write and does not cause
  a pull; the same user on another device is not an echo.
- Fallback: until the stream has connected, and while it is down, the open group is pulled every 60
  s while the tab is visible. A reconnection pulls once, since the stream does not replay what was
  missed.
- Notices: a log entry written by someone else (`user` differs) shows as a toast after the pull,
  worded by `activitySentence`, once per entry. Whether to show them is a device setting
  (`#lib/live-notices.svelte.ts`, localStorage, on by default) on the account page.
- Behind nginx the stream needs `proxy_buffering off` ([deployment](docs/deployment.md)).

### Balances page (bananasplit#32)

- `/groups/[groupId]/balances` reads `store.balances` (computed on the mirror from the stored owed
  amounts, so it works offline) and `getSuggestedReimbursements`, or `getPairwiseReimbursements`
  over the live expenses when the group's "Unsimplified debts" is on (bananasplit#170,
  a switch in the first group settings card under the group form, saved at once, `debts-setting.svelte`, online only, with an
  `InfoHint` noting that switching can show earlier payments as debts between new pairs). The
  hint above the list says which kind it is. `#lib/groups/balances-view.ts`
  builds the rows (participant order, bar length relative to the largest balance) and the
  reimbursement query. `getBalances` already asserts in dev builds that balances sum to 0, which
  is the "positives equal negatives" check.
- **Review** opens the create form with `?reimbursement=yes&from=<id>&to=<id>&amount=<minor units>`;
  `reimbursementFromQuery` ignores anything that is not a positive whole amount between two
  members, and `reimbursementDraft` builds the form (title "Reimbursement", EVENLY, one payee).
- **Settle up** confirms, then creates that same reimbursement through
  `GroupStore.createExpense` (after parsing with `expenseFormSchema`), so it also works offline. The
  confirmation holds the same `foreign-currency.svelte` block as the form ("Pay in another
  currency", bananasplit#78): the dialog's draft is the reimbursement draft, so the currency, the
  looked-up (or typed, or offline-cached) rate and the amount to transfer behave exactly as in
  Review and are saved as `original_amount`, `original_currency` and `conversion_rate`; left
  unchecked it records in the group currency as before. The page notes "Includes N unsynced changes" while the group has changes waiting.
- **How are these worked out?** (bananasplit#171): an `InfoHint` after the "Suggested
  reimbursements" heading explains them, matching the group's setting. Simplified: balances net
  everything, so a payment can go between people who never shared an expense, with a worked
  example (its amount through `formatMoney` in the group currency), and these are the fewest
  payments, stable when one is paid. Unsimplified: what each pair owes from shared expenses, and
  that this can take more payments.
- **Copy as text** (bananasplit#166), and **Share** where `navigator.share` exists, put
  `balancesText` (`balances-view.ts`) on the clipboard (`copyText`, with its plain-http fallback)
  or in the share sheet, for a chat: the group name, one line per member ("Ada is owed €20.00",
  "Cy is settled up"), then "Suggested reimbursements:" with "Bo pays Ada €4.00" lines, or
  "Everyone is settled up.", then a blank line and the group's balances URL (for members; anyone
  else gets sign-in or not found). Words are `BalancesView.text.*` messages in the interface language,
  amounts `formatMoney` in the regional format. It is built from the same mirror data as the page,
  so it works offline and includes unsynced changes.

### Stats page (bananasplit#33)

- `/groups/[groupId]/stats` computes everything on the client from the store's expenses (mirror
  plus waiting changes), so it works offline and changing the period never asks the server for
  anything. There is no stats route. The libraries of bananasplit#13 do the sums (see "Stats"
  above); `#lib/groups/stats-view.ts` only joins categories (`toStatsExpenses`), formats shares and
  month labels in the format locale, and reshapes the monthly view for a stacked chart
  (`stackMonthlySpending`).
- **Period**: `#lib/groups/stats-range.ts` (`year` default since bananasplit#149, then `month`,
  `last30`, `all`, `custom`, the selector's order) lives in the URL (no query is this year,
  `?range=all`, `?range=custom&from=YYYY-MM-DD&to=YYYY-MM-DD`; an invalid custom range reads as
  this year, reversed dates are swapped) and is applied with
  `filterExpensesByDateRange`. Choosing a period replaces the history entry.
- **Sections**: totals (group spending, the active participant's spending and share, expense count,
  average, largest), by category (bar plus share), by person (paid and share), spending over time,
  monthly spending by category (groups or categories). Reimbursements are in no figure.
  Recurring cost is not here: the recurring list on the Information tab has it (bananasplit#201).
  Your spending and share are hidden when the user has no participant.
- **Charts** use `layerchart` 2 (`BarChart`, SVG layer) for the two time charts; the category and
  person bars are plain elements (`stat-bar.svelte`), so there is still one chart library. Series
  colours are the `--chart-1..5` tokens (the biggest four categories, the rest as "Other" in the
  fifth, never a repeated colour), axes and tooltips format amounts through `formatChartCurrency`
  and `formatMoney` with the format locale. Axis labels are whole units, tooltips and tables exact.
- **Accessibility**: each chart has `role="img"` with a text description, and the same figures sit
  in a "Show as a table" `<details>` whose first column is a button per month, which is also the
  keyboard way to the drill-down. The category and person rows are text. Bars are never the only
  carrier of a number.
- **Drill-down**: clicking a category row, a bar or a table row opens `ExpensesDialog` with the
  expense cards behind it (`getExpensesByCategory`, `getExpensesByMonth`, within the period).

### Activity page (bananasplit#34)

- `/groups/[groupId]/activity` reads `store.activities` and shows them newest first under the expense
  list's date headings, 25 at a time as it is scrolled. The mirror holds the newest 100 (so the page
  works offline); the rest is fetched when the scroll reaches the end of what is on the device
  (bananasplit#74): `GroupStore.loadOlderActivities` calls `RemoteSource.loadActivitiesBefore`
  with the oldest known `(time, id)` as the cursor (`time < t or (time = t and id < id)`, sorted
  `-time,-id`, so new entries and equal timestamps neither shift pages nor skip rows) and appends
  the page. **Older pages live in the store's memory only**: each sync replaces the mirrored 100,
  and offline the page falls back to them. When a sync moves the edge of the mirrored window
  (new entries push the old 100th out of it) the fetched pages are dropped and the first is
  fetched again from the new edge, so nothing falls into a gap. Offline, or after a failed fetch,
  the end of the list shows "Older entries need a connection" / "Couldn't load older entries" with
  Try again, and a page that waited for a connection loads when it returns.
- `#lib/groups/activity-view.ts`: `buildActivityEntries` joins each row with the participant that
  acted (the live name, so a rename shows; else the `actor_name` the row kept when it was written,
  so a participant who was deleted still reads by name; "Someone" only when neither exists, as for
  rows older than #76 whose participant was already gone), whether its expense and series still exist (the title
  links only while the expense does), and a series' cadence. `RECURRING_OCCURRENCE` has no actor
  and shows an "Automatic" chip.
- `activities.actor_name` (bananasplit#76, migration `1797500000`) is copied by `logActivity` from
  the participant, else the user's name, else empty (system actions). `participant` clears when the
  participant is deleted, and a client cannot read other users' names, hence the copy. The
  migration backfills rows from their participant's current name; it deliberately does not use an
  account name for rows whose participant is already gone, because that is not the name the group
  knew the person by.
- Every type has one ICU sentence under `ActivityPage.sentences` with the arguments `actor`,
  `title`, `person` and `date`. `activitySentence` hands the message markers instead of the
  names and splits the result back into parts, so the page can bold people and link the title
  wherever a language puts them, and a title can never be read as markup. `data` is the title (or
  group name, or the other person's name in a member event) as it was at the time.

### Import from Spliit (bananasplit#45)

- `POST /api/bananasplit/groups/import` (`hooks/import.pb.js`, `hooks/lib/spliit-import.js`). The
  export is read by `src/lib/import/spliit.ts`, shared with the import page (preview in the browser)
  and built into `hooks/lib/spliit.js`: `parseSpliitExport` (structure; expenses it cannot read are
  `rejected`, keeping their index), `expenseBody` (the payload of the write routes: people and
  category mapped, EVENLY weights set to 100, recurrence dropped), `spliitOwed`. Spliit's real export
  has the group's fields at the top level next to `participants`, `expenses` and `activities`.
- One transaction: the group and its participants (or the matched ones of an existing group), then
  every expense through `keyedCreateTx` with source `spliit` and `onConflict: skip`, then one
  `EXPENSES_BATCH_CREATED` activity (`data`: `{ source, created, exists, skipped }`, worded on the
  activity page). Rows are validated with `validateExpenseInput` after the participants exist (the
  payload refers to their ids); an invalid row throws `ImportProblems` out of the transaction, so
  nothing is kept, unless `skipInvalid` was asked for. `createExpenseTx` got `extras` for this:
  `owed` (stored instead of the engine's, checked to add up like any other) and `log: false`.
- The owed amounts are Spliit's own (`spliitShares`, see docs/splits.md), so balances equal
  Spliit's; if they do not add up (float precision on enormous amounts) the engine's split is
  stored and counted as `recomputed`.
- No series are created and documents and Spliit's log are not imported. Importing into an existing
  group is how a re-run stays idempotent (the key is per group); a new group is made only without
  `groupId`.
- Limits: 10,000 expenses (a 20,000-expense run took about a minute, which a proxy would cut; 2,000
  take two seconds) and a 24 MiB body, the one route that is allowed more than 1 MiB
  (`MAX_IMPORT_BODY_BYTES` in `security-headers.js`).
- Tests: `src/lib/splits/spliit/compat.test.ts` (Spliit's cases + 160 golden inputs produced by
  running Spliit's `shares.ts`), `src/lib/import/spliit.test.ts`, `tests/integration/spliit-import.test.ts`
  (a fixture export whose expected owed amounts come from Spliit's code: amounts, balances, no
  series, one log entry, idempotent re-run, refusals leave nothing behind, 2,000 expenses),
  `e2e/spliit-import.spec.ts`. User documentation: `docs/import.md`.

### Export (bananasplit#37)

- The Export menu in the group's settings (bananasplit#137, `components/expenses/export-menu.svelte`; it used to sit above the expense list and stays off it, since that list holds only everyday actions), the first card under the Data heading with API access below it (bananasplit#204), builds CSV and
  JSON in the browser from the store (`store.expenses`, `participants`, `series`,
  `activities`, `repo.groups.categories`), so it works offline and includes queued changes, and
  no route or server load is added. The decision against a server route: the store already holds
  the whole group (it is what the balances sum), so there is no group too large to hold. Format
  reference: `docs/export.md`.
- `src/lib/export/`: `expense-export.ts` (`buildCsv`, `buildJson`), `csv.ts` (RFC 4180 writer
  with CRLF and a byte order mark, and the formula guard), `filename.ts`, `download.ts`. The ticket
  suggested `@json2csv/plainjs`; the writer is thirty lines and covered by tests, so no dependency
  is added (and none to keep current).
- Amounts in the CSV come from `formatAmountAsDecimal`, the plain decimal of the money module,
  never the regional format; the per-participant columns are the stored `paid_for.amount` and add
  up to the expense amount on every row (unit-tested). The JSON keeps minor units. Text cells
  starting with `= + - @ tab CR` get a leading `'`; numeric cells are written unguarded
  (`NumericCell`), since a negative amount legitimately starts with `-`.
- Activities in the JSON are what the device holds (newest 100 plus any older pages opened).

Rules:

- All UI reads and writes of synced data go through `src/lib/repo`. Components never call
  `pb.collection(...)` directly (enforced by the guard test above).
- Recurring occurrences are created by the server cron, so they appear on the next sync.

## Data model

Collections, created by the schema tickets (bananasplit#5, #6, #7, #11):

- **`users`** (PocketBase auth collection, bananasplit#5): email + password only (no username),
  password 8-71 chars, auth token 30 days (`AUTH_TOKEN_DAYS`). Extra fields: `name` (required,
  max 50, defaults to the email local part on create), `locale`, `format_locale` (BCP-47-ish
  pattern, empty = auto), `currency_display` (`symbol` | `code`, defaults to `symbol`), `date_short` (`iso` | `dmy` | `mdy` | `dmy-dot`) and `date_long` (`iso` | `dmy` | `mdy`), both empty = follow the regional format (bananasplit#125), set to `iso` on creation (bananasplit#134), the five
  `push_*` notification defaults of `user_group_prefs` below (bananasplit#159), plus
  PocketBase's default `avatar`. Rules: public create, self-only list/view/update; **delete is
  superuser only**, an account is deleted by `DELETE /api/bananasplit/account` (below);
  `emailVisibility` is forced off. Verification, password-reset and email-change mails link to
  the SPA routes `/confirm-verification/{TOKEN}`, `/confirm-password-reset/{TOKEN}` and
  `/confirm-email-change/{TOKEN}`. Email verification is required before using the app, unless `REQUIRE_EMAIL_VERIFICATION=false` (bananasplit#115): `onRecordAfterCreateSuccess` on `users` then sets `verified` by SQL (validation refuses a client-created record that already says it, so it cannot be set in the create request), `onBootstrap` verifies the accounts still waiting, so every rule that checks `verified` works untouched, and the config route tells the SPA (`requireEmailVerification`, default on): `register()` mails no link, the register page goes straight to `next` and clears the remembered one, and `/verify-email` refreshes a stale unverified session. Turning it back on leaves verified accounts verified. Rate
  limiting is enabled with per-IP limits on auth, request/confirm and guest sign-up endpoints.
- **`groups`** (bananasplit#6): `name` (2-50), `information` (text, max 10000), `currency`
  (symbol, 1-5 chars, defaults to `$` via `hooks/groups.pb.js`), `currency_code` (three upper-case
  letters or empty), `owner` (rel users), `members` (rel users, multiple), `invite_key` (32 chars,
  autogenerated `[a-z0-9]{32}`, unique), `delete_at` (date, empty = not scheduled), `archived_at` (date,
  empty = active, see "Group archive"), `last_expense_number` (hidden, the expense number counter,
  bananasplit#192), `rev` (int, starts at 0), `created`, `updated`.
  - Rules: list/view for verified members. Create: verified user, `owner` = self and `members` =
    exactly [self], no `invite_key`/`delete_at`/`archived_at`/`rev`. Update: the owner while `delete_at` is empty,
    without touching `members`, `owner`, `invite_key`, `delete_at`, `archived_at` or `rev` (that includes the
    `members+`/`members-` modifiers). Delete: nobody (scheduled-deletion flow, "Group deletion").
- **`participants`** (bananasplit#6): `group` (rel, cascade delete), `name` (2-50, unique per
  group case-insensitively), `user` (rel users, optional; unique per (group, user) when set),
  `inactive` (bool, default false, bananasplit#151), `rev`, `created`, `updated`. A participant is
  either linked to a user (a member) or a **guest** (name only). Joining via invite claims an
  unlinked guest, creates a new participant, or links none (a member may have no participant). An `inactive` guest is left out of new expenses
  (below, "Group settings"); linking a participant clears the flag.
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
- **`expenses`** (bananasplit#11): `group` (cascade), `expense_date` (text `YYYY-MM-DD`; text
  rather than a PocketBase date so no time or timezone is attached), `title` (2-200), `category`
  (rel categories, optional; the write route falls back to `uncategorized.general`), `amount`
  (int minor units, |amount| <= 10,000,000.00; non-zero is checked by the write route),
  `original_amount` (int, minor units of `original_currency`), `original_currency` (ISO code or
  empty), `conversion_rate` (>= 0, the route requires > 0 when set), `paid_by` (rel participants,
  cascade), `is_reimbursement`, `split_mode` (`EVENLY` | `BY_SHARES` | `BY_PERCENTAGE` |
  `BY_AMOUNT`), `notes` (<= 5000), `recurrence_rule` (`NONE` | `DAILY` | `WEEKLY` | `MONTHLY` |
  `YEARLY`), `series` (rel recurring_series, set on every occurrence), `number` (per group from 1,
  server-assigned, see "Expense numbers"), `deleted_at` and `purge_at` (dates, empty = live, see
  "Soft-deleted expenses"), `created_by`, `rev`,
  `external_source` (<= 64), `external_id` (<= 128), `created`, `updated`. Select fields have no
  defaults in PocketBase; the write routes set `split_mode`, `recurrence_rule`, `rev` (1) and
  `expense_date` (today).
  - `(group, external_source, external_id)` is unique when `external_id` is non-empty, so
    integrations can re-run their imports without duplicates and look up earlier creations, also after
    deletion (tombstones keep the external key, with longer retention). Written only by the API
    routes (bananasplit#64). Distinct from the client-generated record `id` used for offline
    replay.
- **`expense_paid_for`**: `expense` (cascade), `participant` (cascade), `shares` (int >= 1, the
  input weight: EVENLY = 100 each, BY_SHARES = shares x 100, BY_PERCENTAGE = percent x 100 summing
  to 10000, BY_AMOUNT = minor units as a positive magnitude, also for incomes), `amount` (int
  minor units, the stored owed amount computed by the split engine). Unique (expense, participant). Σ `amount` per expense == `expense.amount` is
  guaranteed by the write route and checked by the integrity job.
- **`expense_documents`**: `group` (cascade), `expense` (optional until the expense route attaches
  it; cascade), `file` (one protected file: jpeg/png/webp/gif/heic/heif or pdf (bananasplit#142),
  <= 10 MB, thumb `100x100` and `256x256` for pictures), `width`, `height`, `created`, `updated`. Members may upload unattached documents and
  delete them while `expense` is empty; nothing else is client-writable.
- **`recurring_series`** (replaces Spliit's `RecurringExpenseLink`): `group` (cascade), `rule`
  (`DAILY` | `WEEKLY` | `MONTHLY` | `YEARLY`), `anchor_day` (1-31, MONTHLY/YEARLY only),
  `next_date` (`YYYY-MM-DD`, empty when not active), `status` (`active` | `paused` | `ended`),
  `last_expense` (rel expenses: the latest occurrence, the template for future ones; when it is
  deleted the newest remaining occurrence takes over, and a series with none left ends), `occurrences`, `end_date` (`YYYY-MM-DD`, the last day one
  may fall on, empty = none; bananasplit#164), `created_by`, `ended_at` (`YYYY-MM-DD`), `rev`,
  `created`, `updated`. Indexed on (group, status) and (status, next_date) for the cron.
- **`activities`**: `group` (cascade), `user` (empty for system actions), `time` (autodate),
  `activity_type` (`UPDATE_GROUP` | `CREATE_EXPENSE` | `UPDATE_EXPENSE` | `DELETE_EXPENSE` |
  `SCHEDULE_GROUP_DELETION` | `RESTORE_GROUP` | `RECURRING_CREATED` | `RECURRING_OCCURRENCE` |
  `RECURRING_UPDATED` | `RECURRING_PAUSED` | `RECURRING_RESUMED` | `RECURRING_ENDED` |
  `EXPENSES_BATCH_CREATED` (reserved, nothing writes it) | `MEMBER_JOINED` | `MEMBER_LEFT` |
  `MEMBER_REMOVED` | `OWNERSHIP_TRANSFERRED` | `PARTICIPANT_LINKED` | `PARTICIPANT_UNLINKED` |
  `INVITE_REGENERATED` | `ARCHIVE_GROUP` | `UNARCHIVE_GROUP` | `RESTORE_EXPENSE`; the same list is in
  `#lib/types.ts`),
  `participant` (rel, no cascade), `actor_name` (the actor's name when written, bananasplit#76),
  `expense` and `series` (plain ids, since those records can be
  deleted), `expense_number` (the expense's number when written, bananasplit#176), `data` (text), and on expense entries `involved` (json, the participant ids of the payer
  and the split, before and after an edit) and `reimbursement` (bool), which decide who is notified
  even once the expense is deleted (bananasplit#159). On `UPDATE_EXPENSE`, `changes` (json,
  bananasplit#174, migration `1799200000`) lists what the edit changed; edits from before it have
  none. Written server-side only.
- **`user_group_prefs`**: `user` (cascade), `group` (cascade), `favorite`, `default_splitting`
  (json `SplittingOptions`), `category_suggestions_off`, `frequent_categories_off`, `created`, `updated`. Unique (user, group). Only the user can read
  and write their own rows, only for groups they belong to, and can't move a row to another user
  or group. Replaces Spliit's localStorage favorites and saved splitting options. Push
  notifications about the group (bananasplit#159, which replaced bananasplit#116's `muted`) follow
  the same five booleans on the user (the account's defaults) unless `push_custom` gives the group
  its own: `push_expenses_mine_off`, `push_expenses_others_off`, `push_reimbursements_mine_off`,
  `push_members_off` and `push_reimbursements_others_on`, each holding the change from the built-in
  default (everything on but other people's reimbursements); `#lib/groups/push-prefs.ts` reads
  them. A group that was muted became its own set with everything off. The two `*_off` booleans (bananasplit#155) hold the
  user's switches for the category help below; a bool starts false, so both features are on until turned off.
- **`push_subscriptions`** (bananasplit#116): `user` (cascade), `endpoint` (unique), `p256dh`, `auth`,
  `label`, `created`, `updated`. No collection rule opens it; `hooks/push.pb.js` writes it.
- Expenses, paid-for rows, series and activities are readable by verified group members and have
  no client write rules. Test fixtures for these live in `tests/integration/fixtures.ts`.
- **`tombstones`** (bananasplit#55): `collection` (`expenses`, `participants`, `recurring_series`,
  or `members`), `record_id`, `group` (plain ids, since the rows are gone), `deleted_at`, `rev`,
  `external_source`, `external_id` (copied from a deleted expense). No client access. Written in the
  transaction of the delete itself by `onRecordDelete` hooks (`hooks/sync.pb.js`; a failing
  tombstone write rolls the delete back). A `members` tombstone says a user left, was removed from,
  or lost a deleted group (`record_id` is the user id). A daily cron purges plain tombstones after
  `TOMBSTONE_RETENTION_DAYS` and ones with an external key after `EXTERNAL_ID_RETENTION_DAYS`.
- **`rev`** on `groups`, `participants`, `recurring_series` is bumped by an `onRecordUpdate` hook on
  every change; the expense routes bump their own. `expenses` also carries two hidden hashes
  (`create_hash`, `write_hash`) the routes use to recognise a replayed write.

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
- `POST /api/bananasplit/groups` (bananasplit#18, `hooks/groups.pb.js`): verified users only
  (401 anonymous, 403 unverified). Body `{ name, information?, currency, currencyCode?,
participants: [{ name }], me? }`; `me` is the index of the caller's own participant. Without
  `me`, a participant is created from the user's name, or the route answers `me: meRequired` when
  that name is unusable (length, clash). One transaction creates the group (caller as owner and
  only member) and the participants; responds `{ id }`. `owner`, `members`, `invite_key`,
  `delete_at` and participant `user` in the body are ignored. Online-only, so the UI calls it via
  `#lib/api/groups.ts` rather than `#lib/repo`.
- `POST /api/bananasplit/groups/import` (bananasplit#45, `hooks/import.pb.js`): verified users only;
  into an existing group only for someone who may change it (404 otherwise, 423 while it is
  scheduled for deletion). See [Import from Spliit](#import-from-spliit-bananasplit45).
- Invite routes (bananasplit#19, `hooks/invite.pb.js`), verified users only, 30 requests a minute
  per IP. Malformed and unknown codes give the same 404, a group scheduled for deletion 410.
  - `GET /api/bananasplit/invite/{code}`: members get `{ groupName, alreadyMember: true,
groupId }`; anyone else only `{ groupName, alreadyMember: false, unclaimedParticipants:
[{ id, name }], canAddParticipant }`.
  - `POST /api/bananasplit/invite/{code}/join` with `{ participantId }` (claim an unlinked
    participant; 409 if taken, 404 if not in this group) or `{ newParticipantName }` (400
    `duplicateParticipantName` or `groupFull`) or `{ noParticipant: true }` (join with no
    participant, bananasplit#205; works in a full group too); exactly one of the three, else
    `chooseParticipant`. One transaction adds the user to `members` and links the participant;
    responds `{ groupId, participantId, alreadyMember }`, `participantId` null without one; the
    `MEMBER_JOINED` activity then carries the account's name. Joining again returns the existing
    participant, and a former member whose participant is still linked rejoins as it. A member
    without a participant can link one by sending the same body: the route then links the participant and leaves the
    member list alone (`alreadyMember: true`, `participantId` set); without a choice in the body it
    answers `participantId: null`. The group shell uses this.
  - Shared hook helpers: `hooks/lib/http.js` (`fieldErrors`, `requireVerified`, `jsonBody`,
    `transaction`) and `hooks/lib/invite.js`. An error thrown straight out of `runInTransaction`
    reaches the client as a generic 400. Use `transaction(app, fn)`: anything `fn` throws rolls
    back and is rethrown with its own status and data.
- Group settings routes (bananasplit#26, `hooks/groups.pb.js`, logic in
  `hooks/lib/group-settings.js`), verified users only:
  - `PUT /api/bananasplit/groups/{groupId}`: any member may edit (as in Spliit). Body is the
    group's own fields (`validateUpdateGroup`); `participants` is ignored. Logs one `UPDATE_GROUP`
    activity (`data` = the group name, `participant` = the editor's).
  - `PUT .../hidden-categories` (bananasplit#117): any member replaces the group's
    `hidden_categories` (a multi-relation to `categories` on `groups`, written only here, the
    collection rule refuses it). Body `{ categories: [id] }`; `categories: invalidCategory` for an
    unknown id or the default category. The field travels with the group row to the offline
    mirror (`GroupRow.hidden_categories`, absent on rows from before it, read as none). Logs
    `UPDATE_GROUP`.
  - `PUT .../pairwise-debts` (bananasplit#170): any member sets the group's `pairwise_debts`
    bool (written only here, the collection rule refuses it on create and update). Body
    `{ pairwise: boolean }`, else `pairwise: invalid`. Off by default; travels with the group row
    (`GroupRow.pairwise_debts`, absent on older rows, read as off). Logs `UPDATE_GROUP` only when
    the value changes.
  - `POST .../participants` (201 `{ id }`), `PATCH .../participants/{participantId}` and
    `DELETE .../participants/{participantId}` (204), all under `/api/bananasplit/groups/{groupId}`: any
    member (bananasplit#105, replacing the whole-list `PUT` that was last-writer-wins, where an
    edit from a stale form deleted a participant someone else had just added). Names are
    validated by `validateParticipantName` and unique case-insensitively (`name: duplicateParticipantName`), at most 100 per group
    (`name: groupFull`). `DELETE` is 409 for a
    participant named by an expense (`participants: participantInUse`) or linked to an account
    (`participants: participantLinked`); a participant of another group is a 404. Each call is one
    transaction and logs one `UPDATE_GROUP`.
  - `POST .../participants/{participantId}/deactivate` and `.../activate` (204, bananasplit#151):
    any member; sets `participants.inactive` (409 `participants: participantLinked` when deactivating
    one a member is linked to; same state again changes and logs nothing). **A default, not a hard
    rule**: the expense routes still accept an inactive participant, so settling up with someone who
    left and changes queued offline before another device deactivated them keep working. The
    expense form leaves them out, and `materializeSeriesTx` leaves them out of `EVENLY`/`BY_SHARES`
    occurrences (`currentShares` in `hooks/lib/recurring.js`; fixed-amount and percentage splits are
    kept as written, and a split left empty stays as it is).
  - `POST /api/bananasplit/groups/{groupId}/invite/regenerate`: owner only (403 for another
    member, 404 for a stranger). Writes a new 32-character `invite_key`; the old link is a 404 at
    once. Responds `{ inviteKey }`.
- Invitations by email (bananasplit#114, `hooks/invite-email.pb.js`, logic in
  `hooks/lib/invite-email.js`): `POST /api/bananasplit/invite-email/{groupId}` `{ email }`, any
  verified member of a group that is not scheduled for deletion (404 stranger, 423 scheduled, 403
  unverified, 403 when SMTP is not set up, 400 `email: emailInvalid`). It mails the group's
  **existing** invite link with `?email=<address>` appended, so there are no new tokens and
  whoever opens it joins through the normal invite route, with or without an account. It answers
  204 whoever the address is, and sends nothing, silently, to an address that is already a member
  or got a mail for the same group in the last day, so it never says whether an address has an
  account. A user may send 20 a day (429 `limit: dailyLimit`); a mail server that refuses is 502
  `mail: sendFailed`. The limits read `invite_mails` (migration `1798000000_invite_mails.js`:
  group, user, a SHA-256 of the lower-cased address, `created`; no rule opens it; the daily cron
  `purgeInviteMails` deletes rows over two days old, so no address is kept). **The path has the
  group id after a fixed prefix** (not `/groups/{id}/invite-email`) because rate-limit labels match
  prefixes: `/api/bananasplit/invite-email/` gets 10 a minute per IP, placed before `/api/`. The
  mail is English (the recipient's language is unknown), HTML-escaped, in the shared mail layout
  (see "Design") with a plain-text part.
  `/invite/<key>?email=` is only a prefill: sign-in and register read the address from `next`
  (`emailFromNext`, invite links only) and the person can change it; the verification mail cannot
  carry `next`, so `rememberNext` keeps the whole path, query included, on the device.
- Web push (bananasplit#116, optional, `hooks/push.pb.js`, logic in `hooks/lib/push.js`, the sender
  in `push/`). **Off unless `PUSH_SERVICE_URL`, `PUSH_SERVICE_SECRET` and `VAPID_PUBLIC_KEY` are
  all set**: then `pushPublicKey` in the config route is empty, the SPA shows no push UI, the
  service worker's `push` handler never fires and the hooks make no outgoing call.
  - **Why a helper**: a push needs an ES256-signed VAPID JWT and RFC 8291 payload encryption (ECDH
    P-256, HKDF, AES-128-GCM); the JSVM has neither and PocketBase stays the stock binary. `push/`
    is a stateless Go service on `webpush-go` (own Dockerfile, a static binary on `scratch`, about
    10 MB and 7 MiB of memory idle; compose profile `push`) that holds the VAPID private key. It
    started as a Node service on `web-push`; both passed the same black-box contract tests, and Go
    won on footprint for self-hosters. `push keys` prints a key pair and `push healthcheck` is the
    container's health probe (no shell in the image). The push service delivers to the origin the browser subscribed from
    whichever host sends, so the helper can run anywhere that can reach both PocketBase and the
    internet. Its tests (`cd push && go test ./...`) decrypt what it sends against a local HTTPS stub and check
    the VAPID signature.
  - **Helper contract** (deviation from the ticket's `{ subscriptions, payload }`: one payload per
    recipient's language, so the batch is flat): `POST /send` with `x-push-secret`, body
    `{ messages: [{ subscription: { endpoint, keys: { p256dh, auth } }, payload }] }` (1 to 500),
    answer `{ results: [{ status }] }` in the same order, `status` being `ok`, `gone` (the push
    service said 404 or 410) or `failed`. 401 for a wrong secret. An optional `delay` (1 to 60
    seconds) answers 202 `{ queued }` at once and sends later without reporting back (a restart in
    between loses it; at most 1000 messages wait, then 503): the JSVM has no background tasks and a
    browser timer stops once the app is in the background, so the helper does the waiting. Endpoints must be public https
    hosts (no IP literal, no dotless host), so the helper cannot be aimed at its own network.
  - **Subscriptions**: `push_subscriptions` (migration `1798100000_push.js`: `user` cascade,
    unique `endpoint`, `p256dh`, `auth`, `label`; no collection rule opens it). Deviation from the
    ticket's owner rules: three routes own it, so an endpoint registered by another account on a
    shared device moves to the caller, endpoints are validated and a user keeps their ten newest.
    `GET /api/bananasplit/push/subscriptions` (own endpoints), `POST .../push/subscribe`
    (a `PushSubscription` as JSON plus `label`; 403 when push is off), `POST .../push/unsubscribe`
    `{ endpoint }`. Sign-out (`/sign-out`) unsubscribes the browser first when push is on.
    `POST .../push/test` `{ endpoint, delayed }` (bananasplit#139) sends a `Push.test*` notification
    to the caller's own subscription, now or through the helper's `delay` 30 seconds later, so
    someone can check delivery with the app closed; own per-IP limit of 6 a minute (migration
    `1798400000_push_test_rate_limit.js`).
  - **When**: `onRecordAfterCreateSuccess` on `activities`. Every change that matters is logged as an
    activity inside its transaction and PocketBase fires the hook after the commit, so there is one
    choke point (expense routes, keyed creates, import, recurring). It notifies for
    `CREATE_EXPENSE`, `UPDATE_EXPENSE`, `DELETE_EXPENSE` and `MEMBER_JOINED` done by a user, to the
    other members of the group (never the actor, nobody for a system action such as the recurring
    cron), each by their categories for the group (bananasplit#159; the group's own set when it has
    one, otherwise their account's defaults): expenses and reimbursements
    they are part of (paid or in the split, before or after an edit, as logged on the activity),
    other expenses, other reimbursements (off by default) and people joining. "Being added to a group" is read as "someone joined": there
    is no add-by-owner flow, people join through the invite link, and the existing members are
    told. The call is inline with a 3 second timeout: PocketBase's JSVM has no background tasks,
    and a queue drained by a cron would delay a push by a minute. A failure is logged, never
    thrown; a `gone` answer deletes the subscription, `failed` keeps it.
  - **Text**: written on the server in the recipient's `users.locale`, because the worker cannot
    lazy-load catalogs and the JSVM has no `Intl`. `npm run build:hooks` writes
    `hooks/lib/push-messages.js` from the `Push.*` messages of every locale (`generated` in
    `scripts/build-hooks.mjs`; a unit test fails when it is stale); a locale without them falls back
    to `en-US`. Messages use plain `{name}` arguments only (no ICU plurals). Amounts are written
    as `formatMoney` writes them for the recipient's `users.format_locale` and
    `users.currency_display` (bananasplit#158), through `formatMoneyPlain` (`#lib/money-plain.ts`,
    bundled as `hooks/lib/money-plain.js`), which replays templates, separators, grouping, digits
    and per-locale currency symbols that `npm run build:hooks` captures from `Intl` into
    `hooks/lib/money-formats.js` for every `FORMAT_LOCALES` entry and supported currency. Its
    test checks it against `formatMoney` for all of them. The data follows the building Node's
    ICU, so build it on CI's Node (26) or the staleness test fails. A tag outside the list falls
    back to the first of its language, then `en-US`; Auto (empty), which only the browser can
    resolve, uses `users.locale` the same way. An expense's
    notification opens its page (`/groups/<id>/expenses/<expenseId>`). The
    payload is `{ title (the group), body, url, tag, lang }`; `parsePush` and `showTarget`
    (`#lib/pwa/sw-core.ts`) turn it into a notification and open `url`, never leaving the origin.
  - **UI**: Account has a Notifications switch for this browser (`PushSection`; asks permission on
    that click only, so a refusal is never cached by an automatic prompt); once on, it offers
    "Send a test notification" and "Send one in 30 seconds", and below it the defaults by category
    (`PushDefaultsSection`). Group settings has "Use my notification defaults"; turning it off
    copies the defaults into the group's own switches (`GroupNotifications`). Both share
    `PushCategorySwitches` and are online only. iOS delivers push
    only to a PWA added to the Home Screen (16.4 and later); elsewhere `PushManager` is missing and
    the section says so.
- Account routes (bananasplit#17, `hooks/account.pb.js`, logic in `hooks/lib/account.js`), any
  signed-in user, a wrong password is 400 `password: wrongPassword`, per-IP limit of 10 a minute
  (migration `1797000000_account.js`, which also nulls the users delete rule). Contract and the
  deletion semantics: docs/api.md.
  - `POST /api/bananasplit/account/sign-out-everywhere` `{ password }`: `refreshTokenKey()` on the
    user, which invalidates every token (they are stateless JWTs); answers `{ token }`, a fresh one
    for the calling device, so it stays signed in and keeps its mirror.
  - `DELETE /api/bananasplit/account` `{ password }` (#103): schedules the deletion. Sets
    `users.delete_at` (hidden date, migration `1797800000_account_deletion.js`; the users update
    rule refuses a body with it) `GROUP_DELETION_GRACE_DAYS` away, refreshes the `tokenKey` (every
    session ends) and mails a restore link, a JWT signed with the new `tokenKey` and the
    `restoreAccount` type, so it needs no stored key and dies once used (restoring refreshes the
    key again), when the password changes, and at the deadline. Answers 200 `{ deleteAt }`. The
    account's groups are untouched meanwhile.
  - `POST /api/bananasplit/account/restore` (public, same per-IP limit): `{ token }` or `{ email,
password }`; 400 `token: invalidToken` / `password: wrongPassword` (an unknown email looks
    like a wrong password), 409 `account: expired` past the date, 204.
  - `onRecordAuthRequest` on `users` refuses a scheduled account a session (password sign-in
    and refresh alike): 403 `account: scheduledForDeletion`, the message being the date.
  - Cron `purgeDeletedAccounts` (daily 03:27) runs the immediate removal for accounts past their
    date, each in its own transaction that re-checks the date: a group with nobody else is
    deleted, an owned group goes to the earliest-joined other member, the user leaves every group
    (their participant stays as a guest), then the user is deleted.
- Member routes (bananasplit#27, `hooks/members.pb.js`, logic in `hooks/lib/members.js`),
  verified members only (a stranger gets 404), all answering 204:
  - `POST /groups/{groupId}/leave`: removes the caller from `members`. **Their participant stays
    with `user` cleared**, so it becomes a guest and every expense and balance is unchanged; the
    groups hook writes the `members` tombstone. The owner cannot leave: 409 `ownerMustTransfer`
    when others are in the group, 409 `soleOwner` when alone (the app then says to delete the
    group instead, or that deletion is turned off, see "Group deletion").
  - `POST /groups/{groupId}/members/{userId}/remove`: owner only (403), same effect on another
    member; 409 `ownerCannotBeRemoved` for the owner, 404 for a non-member.
  - `POST /groups/{groupId}/transfer-ownership` `{ userId }`: owner only; the target must be
    another member (400 `notMember`, `alreadyOwner`, `invalid`).
  - `POST /groups/{groupId}/participants/{participantId}/link` `{ userId? }`: links an unlinked
    guest to a member who has no participant (409 `participantTaken`, `userHasParticipant`). A
    member links themselves; the owner may name another member (403 otherwise).
  - `POST /groups/{groupId}/participants/{participantId}/unlink`: frees a linked participant; the
    owner for anyone, a member for their own (403 otherwise, 409 `notLinked`).
  - Each action runs in a transaction. A former member rejoins through the invite and claims
    their old participant like any guest. Prefs (`user_group_prefs`) are left in place; their rule
    hides them from someone who is no longer a member. Each of leave, remove and
    transfer logs one activity (`MEMBER_LEFT`, `MEMBER_REMOVED`, `OWNERSHIP_TRANSFERRED`), joining
    through an invite logs `MEMBER_JOINED` (not when an existing member claims a participant), and
    deleting an account logs the `MEMBER_LEFT` (and the `OWNERSHIP_TRANSFERRED` of a group it owned)
    per group. Linking and unlinking a participant log `PARTICIPANT_LINKED` and
    `PARTICIPANT_UNLINKED` (the participant's name in `data`; a member unlinking themselves is
    attributed to the participant they were), and a new invite link logs `INVITE_REGENERATED`
    (bananasplit#77). Creating a group is not logged, as in Spliit.
- Expense write routes (bananasplit#22, `hooks/expenses.pb.js`): `POST
/api/bananasplit/groups/{groupId}/expenses`, `PUT` and `DELETE …/expenses/{expenseId}`.
  Verified members only; anyone else, an unknown group and an expense of another group get the
  same 404. The request/response contract is in [docs/api.md](docs/api.md).
  - `hooks/lib/expenses.js` holds the logic shared with the external-id create and the Spliit import
    (bananasplit#64, #45): `normalizeExpenseInput` (validation, no DB), `memberGroup`,
    `updateWithBaseRev` / `deleteWithBaseRev` (the `baseRev` check and the replay handling) and
    `createExpenseTx`, which check references (participants of this group,
    existing category, the group's unattached documents), compute and store owed amounts, attach
    or delete documents, call `applyRecurrence` (`hooks/lib/series.js`, #39) and log activity
    through `hooks/lib/activity.js#logActivity`.
  - An unknown category id is rejected (`category: invalid`); only an empty one falls back to
    `uncategorized.general`.
- **Recurring expenses** (bananasplit#39; contract in
  [docs/api.md](docs/api.md#recurring-expenses-bananasplit39)):
  - One `recurring_series` row per chain of expenses. `hooks/lib/series.js` keeps it in step with
    the expense routes (`applyRecurrence` on create/update, `onExpenseDeleting` on delete) and holds
    the pause / resume / stop operations behind `hooks/series.pb.js`. Only the **latest**
    occurrence (`last_expense`) steers the series; editing an older one does not.
  - The date maths is one TypeScript module, `src/lib/groups/recurrence.ts`
    (`nextRecurringDate(rule, prior, anchorDay)`), used by the form preview and bundled into
    `hooks/lib/recurrence.js` for the server, so the two cannot drift. Dates are plain
    `YYYY-MM-DD` calendar arithmetic; "today" is the server's local date (`TZ`).
  - The hourly cron job `materializeRecurring` (`hooks/lib/recurring.js`) makes the due
    occurrences, one transaction per series, re-reading the series inside it so overlapping runs
    cannot duplicate an occurrence. It is oldest-due first and capped at 100 occurrences per series
    and run. Occurrences are ordinary independent expenses (no link to the template except
    `series`), logged as `RECURRING_OCCURRENCE` without a user.
  - **End date of a series** (bananasplit#164; user decision: an end date only, no "after N
    times"): `end_date`, set with `recurrence.endDate` on a create or by the latest occurrence's
    edit (absent = keep). One shared test, `mayOccur(endDate, next)` in
    `#lib/groups/recurrence.ts`, decides everywhere: the job stops at the end date and ends the
    series in the same run (`RECURRING_ENDED` without a user, shown as automatic, "reached its
    end"), an edit that leaves nothing before it ends it as the editor, and resume (also
    back-filling) and unarchive never run past it: a series whose next date would be past it ends
    instead. The form validates with the API's own `recurrenceEndError` (an end date before the
    next occurrence is refused), so the two cannot differ.
- **External ids** (bananasplit#64, `hooks/lib/external.js`, `hooks/external.pb.js`; contract in
  [docs/api.md](docs/api.md#external-ids-bananasplit64)). The key `(group, external_source,
external_id)` is unique when `external_id` is set (partial index on `expenses`). A create that
  carries `externalId` goes through `keyedCreate`: key lookup, then `onConflict` (`skip` default,
  `update`, `error`), a tombstone check (the key survives deletion: 410 unless `recreateDeleted`),
  then `createExpenseTx`. It answers with an envelope `{status, expense, matches, diff}`; a create
  without a key keeps the bare expense, which is what the offline client's outbox expects. A lost
  race (unique index, database lock) is caught outside the transaction, the winner is re-read and
  answered as `exists`, otherwise the transaction is retried. `drift` is `compareWithPayload`.
  There is deliberately no batch or bulk-lookup route: this is self-hosted software, so an
  integration loops over the single endpoints and rate limiting stays minimal (user decision). The
  UI shows the key read-only with a copy button on the edit page.
- **Sync protocol** (bananasplit#55, `hooks/sync.pb.js`, `hooks/lib/sync.js`; contract in
  [docs/api.md](docs/api.md#sync-bananasplit55)):
  - `GET /api/bananasplit/groups/{groupId}/changes?cursor&limit` is the change feed. The cursor is
    the `(time, id)` of the last change a client saw, merged across the group, participants,
    expenses (with owed amounts and documents), series and deletions. A feed that is caught up hands
    out a cursor that **re-reads its last millisecond**: rows saved by a transaction that commits
    just after the read can share it, and clients merge by id, so a row delivered twice is
    harmless. A page with more behind it hands out a strict cursor, so paging always advances even
    when a whole page shares one millisecond. A cursor issued longer ago than the retention gets
    `resyncRequired`.
  - `GET /api/bananasplit/sync/groups` lists the user's groups and the ones they were removed from.
  - **Idempotent writes**: a replayed create (same id, caller and payload) returns the expense; a
    replayed delete of a deleted expense is a 204; an update carries `baseRev` and a stale one is a
    409 with the server's copy (edit vs delete reported as `expense: deleted`).
  - Removing a user from `groups.members` (or deleting the group) writes `members` tombstones, so
    the user hears about it and the feed answers them with 403 instead of the plain 404.
- **Integration API** (bananasplit#65; guide in
  [docs/api.md](docs/api.md#using-the-api-from-a-script-bananasplit65), contract in
  [docs/openapi.yaml](docs/openapi.yaml)):
  - **Friendly inputs** are resolved by `resolveFriendlyBody` (`src/lib/validation/friendly-input.ts`,
    bundled into `hooks/lib/validation.js`), which `normalizeExpenseInput` runs before
    `validateExpenseInput` on create, keyed create and update. It only rewrites the body into the raw
    shape (participant names to ids, category keys to ids, `amountDecimal` to minor units, `split` to
    `splitMode` and `paidFor`), so the validator, the split engine and every stored byte stay the
    same. The directory it resolves against is the group's own participants and the categories, so
    a name from another group never matches. `parseStrictDecimal` never rounds. A friendly form
    next to its raw counterpart is a 400 (`conflictsWithRaw`, or `mismatch` for amounts that
    disagree). Errors keep PocketBase's shape; the unknown-name error is code `invalid` with a
    message listing the valid names.
  - `GET /api/bananasplit/me` (`hooks/me.pb.js`, `hooks/lib/me.js`): the caller, their groups with
    participants and the category keys, so a script does one lookup.
  - `GET /api/bananasplit/groups/{groupId}/expenses` (bananasplit#162, `hooks/lib/expense-list.js`)
    lists a group's live expenses, newest first, in the create answer's shape. Paging is a keyset
    cursor `<expense_date>_<id>` over the total order `-expense_date,-id`, not an offset: a write
    while a script pages never repeats or skips an expense whose date stays put, which an offset
    would. Filters (`from`, `to`, `source`, `category`, `participant` as paid-by or share) take the
    friendly names through `resolveFriendlyBody`. Deletions are left to the change feed.
  - **The spec is tested, not just written.** `docs/openapi.yaml` (OpenAPI 3.1) lists its examples
    in `x-contract-sequence`. `tests/integration/openapi.test.ts` runs that sequence against a real
    server, checks each status and validates each answer with Ajv against the spec's schemas, and
    fails when an operation or example is missing from the sequence. `npm run lint:openapi` (CI)
    validates the document.
  - `examples/` (curl, Node, Python via `uv`, and a CSV importer in TypeScript and Python) are run
    by `tests/integration/examples.test.ts`, including a second run that must create nothing.
    Locally a runner whose tool is missing (curl, jq, uv) is skipped; with `CI` set it must exist,
    and the integration job installs `uv`.
  - Group settings has an online-only **API access** card under Data, after Export (`api-access.svelte`,
    `#lib/api/api-example.ts`): the address, the group id and a curl example with placeholders
    for the credentials.
  - Stability: the documented routes only change by addition; a breaking change goes under
    `/api/bananasplit/v2/`.

## Routing

- `/` has no UI. Signed-in users (stored session) go straight to `/groups`; everyone else goes to
  the public, prerendered `/landing`.
- `/landing` stays reachable for signed-in users too (bananasplit#53).
- **The index decision** is `src/routes/+page.ts`: a `redirect(307)` in `load`, from the stored
  token and user in `pb.authStore` only (no network, so it works offline), before anything is
  painted. It does not read `?next=`; that is for sign-in.
- **The landing page** (`src/routes/(public)/landing/`) is the only page with `prerender = true`
  and `ssr = true`; the root layout stays `ssr = false`. Prerendering runs the root `load` and the
  modules the page imports at build time, so they must not touch browser APIs at module scope:
  `+layout.ts` returns early unless `browser`, and `#lib/pocketbase.js` falls back to an empty base
  URL without `window`. The prerendered HTML is the signed-out page: anything that depends on the
  visitor or the deployment (the call-to-action buttons, the receipt feature) is added after
  `onMount`, so hydration matches the HTML it is given. The copy is in the `Landing.*` messages
  (the prerendered HTML is English; the client switches to the visitor's language after load).
- PocketBase maps a path to a file by exact name, so `hooks/seo.pb.js` serves `/landing` from
  `landing.html` (falling back to the shell when there is no build). It also serves `/robots.txt`
  and `/sitemap.xml` (`hooks/lib/seo.js`) because a sitemap needs absolute URLs and the address is
  only known at run time (`APP_URL`). They replace a static `robots.txt`.
- **Indexing**: only `/landing` is indexable (`<meta name="robots" content="index, follow">`).
  The `(app)` layout and every other `(public)` page say `noindex`, and `robots.txt` also
  disallows the API, the admin UI, the app routes and invite links. `description` is set by the
  landing page only; `app.html` keeps the generic `og:*` tags so shared invite links get a preview.
- `scripts/landing-browser-check.mjs` (`npm run test:browser-landing`, after `npm run build`)
  drives the built SPA in Chromium against a throwaway PocketBase: index redirect for both
  states without the landing page ever rendering, `/landing` for signed-in users, offline, no
  hydration warnings, and the prerendered HTML and SEO files.
- `scripts/recurring-browser-check.mjs` (`npm run test:browser-recurring`, after `npm run build`)
  creates a monthly expense through the Advanced section and drives the recurring list: status,
  next date, Active count and summary after pause / resume / stop without a reload, offline
  disabled actions, the occurrences filter and the edit page note.
- `scripts/no-verification-browser-check.mjs` (`npm run test:browser-no-verification`, after
  `npm run build`) starts PocketBase with `REQUIRE_EMAIL_VERIFICATION=false` and no SMTP and
  registers in Chromium: the account lands in the app without the verification page, a `next`
  path is followed and nothing stays remembered (bananasplit#115).
- `scripts/browser-docker.sh` runs these `test:browser-*` scripts in
  `mcr.microsoft.com/playwright:v<installed playwright-core>-noble` (host network, repo mounted, the
  host's `node_modules` and PocketBase binary) for machines whose Chromium cannot start; CI
  installs Chromium with `--with-deps` instead.

## Internationalisation

Decided in bananasplit#23. The interface language is separate from the **format** locale (#63):
messages take already formatted amounts and dates as ICU arguments, and `formatMoney` and the
date helpers keep using the format locale.

- **Library.** `intl-messageformat` for ICU (`plural`, `select`, `selectordinal`, `{name}`) and
  `@formatjs/intl-localematcher` for matching. `svelte-i18n` was rejected: it pulls esbuild and
  minimatch, with open advisories, into the production dependencies. The runtime is
  `src/lib/i18n/`: `locales.ts` (the 38 locales, `matchLocale`, direction), `catalog.ts`
  (flatten and render), `index.svelte.ts` (the `i18n` state, `m`, `mTry`, `setLocale`,
  `initI18n`).
- **Catalogues.** `src/lib/i18n/messages/<code>.json` for Spliit's 38 locales (MIT). `en-US.json`
  is the source of truth and the only file in the initial bundle; every other file is its own
  chunk, loaded when the language is chosen (`import.meta.glob`). The service worker precaches
  all of them with the rest of the hashed build, so a language can be chosen offline. Keys are
  `Scope.key`, where the scope is the PascalCase file name of the component or route
  (`GroupForm.errors.min1`); strings whose English was identical to one of Spliit's reuse its
  key and its translations (about 67 messages per locale), everything else is English until
  somebody translates it. A locale file may only hold keys of `en-US.json`, with the same ICU
  arguments (`npm run i18n:check`).
- **Using messages.** `m('Scope.key', { name })` returns text and is typed against `en-US.json`.
  Call it where it is rendered (template, `$derived`, function called from either), never in a
  module-level constant, so a language change re-renders it. `mTry(`Scope.errors.${code}`)`
  returns `undefined` for a key built at run time that has no message (server error codes).
  Plurals, genders and ordinals are ICU in the message, never `n === 1 ?` in code.
- **Category names** (bananasplit#93). The stored name of a category row is English and stays so in
  exports and the API. In the app, `categoryLabel(key, stored)` and `groupingLabel(stored)`
  (`#lib/groups/category-names.ts`) look up `Categories.names.<group>.<name>` and
  `Categories.groups.<group>` (the slugs of the category `key`, `food-and-drink.dining-out`) and
  fall back to the stored name, so a category added on a server later still shows. They are used
  by the category select, the stats page (`toStatsExpenses`, `stackMonthlySpending`) and the
  conflict dialog; `category-names.test.ts` requires a message for every seeded category.
- **Which language.** A choice not yet saved to the account, else `users.locale`, else the
  device's choice (`localStorage` `bananasplit:locale`), else `navigator.languages` matched with
  `matchLocale`, else `en-US`. `setLocale` applies at once, stores it on the device and saves it
  to the account when signed in and online; otherwise it stays pending and goes with the next
  connection. `<html lang>` and `dir` follow (`ar`, `fa`, `he` are right-to-left).
  `LocaleSwitcher` is in the public header and on `/account`; once signed in it is not in the top
  bar but behind the user menu's Language entry, which opens a dialog with it (`LocaleDialog`,
  bananasplit#120).
- **Interface language and regional format** (bananasplit#69). Two settings, one rule: _words
  follow the interface language, values follow the regional format_.
  - Words and phrases are the interface language's: every message, plural and ordinal (ICU in the
    message), relative times (`formatAgo`: "5 minutes ago"), the month name inside a sentence
    (`cadenceText`: "Every year on 29 Feb"), currency names and the names of regional formats
    (`Intl.DisplayNames`). Callers pass `i18n.locale`; nothing that makes words may take
    `formatPrefs.formatLocale`.
  - Values are the format locale's: amounts and percentages, dates and times (`12.3.2026`,
    `Mar 12, 2026`), month labels on chart axes, file sizes, digits, and the first day of the week.
    A value inside a sentence stays a value ("Last expense {date}" keeps the format's date), so a
    Finnish interface with an English format can read `Mar 12, 2026` in a Finnish sentence. That
    is the price of the two settings being independent, and the format can be changed in one tap
    (user menu, `/account`).
  - **Auto** format stays the browser's regional locale and does _not_ follow the chosen
    interface language, including when the browser's language list does not contain it. The
    device's region is the best signal for numbers and dates (an English interface on a Finnish
    phone still wants `12,30 €`), and switching the interface language is often about reading
    comfort, not about moving. Someone who wants Finnish numbers with a US browser picks the
    format once.
  - `design-guard.test.ts` keeps `Intl.RelativeTimeFormat`, `ListFormat`, `DisplayNames` and
    `PluralRules` to the modules that take the language from the caller, and requires `formatAgo`
    to be called with `i18n.locale`.
- **Layout.** Tailwind logical utilities only (`ms-`, `pe-`, `start-`, `text-start`,
  `rounded-s`, ...), never `ml-`, `pr-`, `left-` or `text-left`; arrows that point along the
  reading direction get `rtl:-scale-x-100`.

## UI requirements

- A **list of recurring expenses** with Active / Paused / Ended status (bananasplit#57, see "Recurring list"). Recurring
  activity (series created, changed, paused, resumed, ended, and every automatic occurrence) appears
  in the activity log.
- In the new/edit expense form, **recurrence and "spent in another currency" sit behind an
  "Advanced" disclosure** (bananasplit#126), collapsed by default. It auto-expands when editing an
  expense that already recurs or is in another currency, or when one of those fields has a
  validation error, and shows a dot while something in it is set and it is collapsed.

## Design

User decision: Spliit's structure and flows, with a bananasplit identity. The palette is **"Split"**
(lemon primary, violet ink, Outfit, radius 1rem), signed off in bananasplit#62.
**[docs/design.md](docs/design.md) is the reference**. It covers the tokens, typography, patterns,
button usage, touch targets, motion and brand assets. The rules that apply everywhere:

- Colours come only from the tokens in `src/app.css`. `design-guard.test.ts` rejects raw colours,
  and `npm run check:contrast` (in CI) gates WCAG AA and colour-blind-safe charts.
- Layout uses logical properties (`ms-`, `pe-`, `start-`, `text-start`), so Arabic, Persian and Hebrew
  mirror; `design-guard.test.ts` rejects `ml-`, `pr-`, `left-`, `text-left` and the like (a named
  side such as a sheet is allowlisted there). Centring with `left-1/2` plus a translate is fine.
- Accessibility is checked end to end by `e2e/a11y.spec.ts` (bananasplit#51): axe (WCAG A to 2.2 AA
  and best practices) on every main page, light and dark, at 360px and 768px, with no horizontal
  overflow; the right-to-left locales; dialogs, validation errors and the invitation page; a
  dialog's focus trap; a visible focus indicator on every control of the expense form. A new page
  goes into its path list. The page also sets `viewport-fit=cover`, so the shell pads for the
  safe-area insets (`app.css`, the app layout, the form's sticky action bar).
- Copying text goes through `copyText` (`#lib/clipboard.ts`): the Clipboard API, and a hidden field
  where it does not exist (a self-hosted instance opened over plain http).
- Pages are built from the shared patterns in `src/lib/components/app/` and the shadcn components.
- Every box is a `<SectionCard>` with its title in small caps above the card (bananasplit#201,
  user decision); docs/design.md "Boxes" lists the kinds and the few deliberate exceptions.
- Money uses `<Money>`: tabular figures, and a sign whenever it is coloured.
- Brand assets are generated by `scripts/brand/`. The live reference is the dev-only
  `/dev/styleguide`.
- Every mail shares one layout (bananasplit#148, `hooks/lib/email.js`): the tile mark
  (`{APP_URL}/icon-192.png`) and wordmark above a card on the `muted` page, a lemon button, a
  muted note under a divider, and a footer. Content is a small HTML fragment (`<h1>`, `<p>`,
  `<p class="note">`, `<p class="link">`, `<a class="btn">`, `<a>`, `<b>`, `<i>`, `<br/>`);
  `emailHtml` inlines the styles and adds dark colours under `prefers-color-scheme`, and
  `emailText` derives the plain-text part. The colours are the `app.css` tokens as hex
  (`src/lib/hooks-email.test.ts` keeps them equal). The users collection's templates
  (verification, password reset, email change, new sign-in alert, OTP; migration
  `1798600000_email_templates.js`) hold only fragments: PocketBase renders one into its own
  document, and `hooks/mail.pb.js` (`onMailerRecord*Send`) takes the body out and lays it out.
  The invitation and account-restore mails build theirs with `layoutMessage`.
- New sign-in mail (bananasplit#154), PocketBase's own `users.authAlert`, is **opt-in** through
  `ENABLE_NEW_SIGNIN_ALERT` (`true|yes|1|on` enables, anything else or blank disables, like the
  feature flags). `hooks/settings.pb.js` sets `authAlert.enabled` on every boot and migration
  `1798800000_auth_alert_setting.js` does the same on a fresh database. PocketBase stores a
  fingerprint of IP and user agent per origin in its system collection `_authOrigins` only while the
  alert is on, so with it off the table stays empty, and turning it off clears what was stored. The
  collection is part of PocketBase and cannot be dropped. The mail itself uses the layout like the
  others (`onMailerRecordAuthAlertSend`).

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
  limits). PocketBase runs with `--automigrate=false`, so a test that changes a collection
  through the admin API (e.g. fault injection) cannot write a migration into `migrations/`.
- **Permission matrix** (bananasplit#35, `tests/integration/permissions.test.ts`, world builder in
  `permissions-world.ts`): the header of the file is the matrix as a table, and the test names are
  its cells. Six actors against two groups: `owner`, `member`, `former` (left through the route),
  `outsider` (owns the other group), `unverified` (added to the group but never confirmed) and
  `anonymous`, plus a superuser for the routes. It covers
  - every collection: who can list and view which rows (`READS`; the universe of rows spans both
    groups, so a leak in either direction fails) and who may create, update or delete (`WRITES`;
    a refused call must also leave the record untouched or create nothing);
  - every custom route (`ROUTES`): anonymous 401, unverified 403, not in the group 404, owner-only
    routes 403 for a member, the change feed 403 for a former member; allowed callers get a fresh
    world, because most calls change it;
  - ids of another group in the URL or body, what the change feed, `sync/groups`, the groups
    summary and the invite preview return, hostile query and path input, file tokens for the
    protected documents, and the attacks the rules exist for (rewriting `members`, `owner` or
    `invite_key`, planting `external_id`, choosing owed amounts, verifying oneself).
  - **Meta-tests**: the file parses `hooks/*.pb.js` for `routerAdd(...)` and lists the collections
    from the database; a route or a collection without a row (or a row for one that is gone) fails.
    A ticket that adds either adds its row here: a `ROUTES` entry (with `expect` for every actor)
    or a `READS` and `WRITES` entry.
- **Playwright** e2e suites (bananasplit#46, #47, #61), in `e2e/`, against the production image:
  - `npm run e2e` builds the image, starts it with `compose.e2e.yaml` (data on tmpfs, port 8190,
    first-run superuser from `SUPERUSER_EMAIL/PASSWORD`), runs the suite and tears it down.
    `npm run e2e:up`, `e2e:test` and `e2e:down` keep the app up between runs; locally set
    `CHROME_PATH` to use an installed Chrome instead of `npx playwright install chromium`, or
    `E2E_DOCKER=1` to run Playwright in `mcr.microsoft.com/playwright` (tag from the installed
    Playwright, host network) where the local Chromium lacks system libraries. `npm run
screenshots` always does, so the README images render the same on every machine.
  - The two fakes run as services of `compose.e2e.yaml` (`node:26-alpine` running the scripts
    from a read-only mount of `e2e/`), not on the host: the app reaches them by service name, and
    nothing goes from a container to the host, which a firewall that does not trust Docker's
    bridges (NixOS by default) drops (bananasplit#145).
  - The app sends mail over SMTP to `e2e/mail-sink.ts` (service `mail`), which keeps every message
    and serves them on :2526, published on `127.0.0.1` (`E2E_MAIL_API_PORT`); `e2e/mail.ts` waits
    for one and takes the link out.
  - The receipt reader talks to `e2e/openai-stub.ts` (service `openai`, :2527, set through
    `OPENAI_BASE_URL` in `compose.e2e.yaml`, not published). It answers from the width of the picture it is shown:
    13 px wide is an empty receipt, 14 px makes the provider fail, anything else is a receipt.
  - `e2e/global-setup.ts` turns the rate limits off through the settings API. Tests create their
    users and groups through the superuser and group APIs (`e2e/api.ts`) with unique names, so
    they run in parallel and never share state, and use the UI only for what they test.
  - The `as(user)` fixture opens a page in its own browser context, already signed in; use one
    per person in a multi-user test. Open groups from the list (`e2e/pages.ts`) rather than by
    URL where the page needs the local mirror, until a deep link into an empty mirror works.
  - No fixed sleeps and no retries: assertions are web-first, and a flaky test is a bug.
  - **App project** (`e2e/*.spec.ts`, bananasplit#46, #47): auth, account, groups, members, invites,
    group deletion, information, activity (incl. the older-pages cursor), API access, i18n,
    expenses (create, edit, delete, validation, search, copy, reimbursement), split modes (all four
    modes with 1.00 over 3 and 2 to 20 participants, comparing the UI preview, the stored owed
    amounts and the balances page to the cent), balances and settling up (suggestions, the confirm
    dialog, partial payments), multi-currency (rates stubbed with `page.route`), documents, export (CSV and JSON), stats,
    recurring expenses (Advanced section, list statuses, pause, resume, stop) and the landing page,
    the `/` redirect, the manifest and the service worker registration.
  - **Cron project** (`e2e/cron/`, bananasplit#47): `POST /api/crons/materializeRecurring` runs the
    job for _every_ due series on the server and answers before it finishes, so these specs poll
    for the expenses they expect and run alone, after `app` and `offline` (a project
    `dependencies` entry), serially. A test that needs a series left untouched pairs it with a
    later due "sentinel" series: the job works in due order, so once the sentinel is done the first
    one was passed over.
  - **Offline project** (`e2e/offline/`, bananasplit#61): the `Device` fixture is a persistent
    Chromium profile (service worker, IndexedDB and localStorage survive `restart()`, which is the
    app being swiped away) with `goOffline()` / `goOnline()` that wait for the connectivity
    indicator (`data-testid="connectivity-status"`, `data-mode`). `installed()` waits for the
    service worker and reloads, because the first page load is not controlled (no
    `clients.claim()`), and a page that is not controlled cannot fetch its lazy route chunks
    offline. Specs: cold start, reads (every group page compared online against offline), writes
    (all four split modes, reimbursement, edit, delete, restart, exactly-once replay, server
    amounts and balances), conflicts (each resolution), session (expired token, re-authentication
    keeps the outbox, sign-out warning), online-only controls, flaky network (lost requests and
    lost responses during replay), storage (eviction, quota errors), mirror schema upgrade (a
    version 1 database seeded by hand), and the update (`update.spec.ts`, its own project that
    runs last, after `cron` too, because it swaps the served `service-worker.js` and `index.html` in the compose
    container). A failing test attaches the IndexedDB of every device as JSON.
  - Playwright's `setOffline` does not reach requests the service worker makes itself, so the
    worker's own network fallbacks (`offline.html` for an unknown file) stay covered by the
    `sw-core` unit tests. Every group page has an anchor in the reads spec.
  - `docs/offline-test-checklist.md` is the manual matrix for real devices, run before each
    release.

### CI (`.github/`)

`main` is protected and only takes merged PRs, so the test and quality workflows run on PRs
into `main` (and by hand), not on pushes; a merge to `main` runs nothing beyond what its PR ran.

- `ci.yml` (PRs into main, manual): svelte-check, Prettier, the environment variable docs check, a rebuild-and-diff of the `hooks/lib`
  bundles, unit tests (split engine, parity corpus under Node, fairness simulation, version
  guard), the SPA build, the browser parity job (Chromium through `playwright-core`), and the
  integration tests with the PocketBase binary cached by `.pb-version` (these include parity in
  PocketBase, the write-route fuzzing and the integrity check). Node 26.
- `mutation.yml` (daily, and PRs into main touching the splits, shares or balances modules or the Stryker
  config): `npm run test:mutation`, failing under a 95 % mutation score; the HTML report is an
  artifact.
- `docker.yml`: builds the image and smoke-tests it on PRs into main; on `v*` tags it also builds
  amd64+arm64 and pushes to `ghcr.io/justcallmelarry/bananasplit`. A second job does the same for
  the push helper (`push/`) and pushes `ghcr.io/justcallmelarry/bananasplit-push`. **Both images
  share the tag of the release** (`X.Y.Z`, `X.Y`, `latest`; `latest` skips pre-releases such as
  `v0.1.0-rc1`), even when the helper's code did not change, so one version always means a matching
  pair. To release: make sure the last PR into `main` was green, then `scripts/release.sh patch|minor|major|X.Y.Z[-rc.1]`
  (`npm run release -- …`; `--dry-run` shows the plan, `--yes` skips the question). Since `main` only
  takes PRs, it cuts `release/vX.Y.Z` from `origin/main` in a temporary worktree (so it runs from
  any branch and leaves the working tree alone), sets the version in `package.json` and
  `package-lock.json` (the only places it is written), commits `Release vX.Y.Z` and opens a PR into
  `main`. On that PR the CI and E2E jobs are skipped (a job-level
  `if` on `release/` branches, so they report as skipped and still satisfy required checks): the
  commit it bumps already passed them in its own PR. Instead `ci.yml`'s `release-bump-only` job
  fails if the PR changes anything but the `version` lines of those two files, and `docker.yml`
  still builds and smoke-tests the image. The script watches them
  (`gh pr checks --watch`; it needs `gh` signed in), squash-merges the PR, then tags the merge
  commit (after checking it carries the version) and pushes the tag, which starts the publishing.
  If it stops after opening the PR (a failed check, Ctrl-C), running it again with the exact
  version picks up the open or merged PR. That version is also what the app shows: Vite
  `define`s `__APP_VERSION__` from `package.json` (`#lib/version.ts`), and the last item of the user
  menu links to the GitHub release of tag `v<version>` (`v<version>-dev`, unlinked, under
  `npm run dev`), so each release needs its notes on GitHub (bananasplit#156). The first time, set each new GHCR package to
  public in its settings (new packages start private). The Dockerfile's build and
  download stages run on `$BUILDPLATFORM`, so arm64 builds don't emulate Node.
- `e2e.yml` (PRs into main that touch `src/`, `hooks/`, `migrations/`, `e2e/`, `static/`,
  the Dockerfile, `compose.e2e.yaml`, the Playwright, Svelte or Vite config, `package*.json` or
  `.pb-version`; manual): `npm run e2e`, the Playwright suite against the production image
  through `compose.e2e.yaml` (the `cron` project still runs alone after `app` and `offline`, which
  the Playwright config orders). A newer push to the PR cancels the running job (like `ci.yml`). The Chromium
  download is cached by Playwright version; `test-results/` (with traces) is uploaded when it
  fails. On a runner a job takes about 8 minutes: ~1 minute for the image, ~6.5 for the suite with
  2 workers (bananasplit#97). A path-filtered workflow reports nothing for PRs that skip it,
  so it cannot be a required check as it is; if it should be, drop the filter and gate the steps
  instead.
- `nightly.yml`: the split engine against the oracle at full volume (`SPLITS_ORACLE_RUNS=2000000`).
- `pocketbase-bump.yml` (weekly, manual with a `dry_run` input):
  - reads the release feed `ganigeorgiev.com/meta/pocketbase/pocketbase/releases.atom` through
    `scripts/pb-latest.mjs`, which fails loudly if the feed or its title format changes;
  - checks that the release zips exist;
  - opens a PR bumping `.pb-version`. PRs opened with the default token don't trigger CI; add a
    `PB_BUMP_TOKEN` secret (a fine-grained PAT) to make them do so.
- Dependabot opens weekly grouped PRs for npm, Actions and the Docker base images. TypeScript and
  tailwind-variants majors are ignored (see the version table). `dependabot-automerge.yml`
  enables auto-merge for patch-only PRs. This needs "Allow auto-merge" and branch protection on
  `main` requiring the CI jobs.
- To be added by their tickets: the contrast gate (`npm run check:contrast`) once bananasplit#62
  applies a palette, the raw-colour lint (#62), the repository-layer guard (#54). `npm run
i18n:check` (#23) runs in the CI job next to the contrast gate.

## Source references

Spliit and edh-stats may not exist locally. Each ticket summarises the behaviour it needs. A cited
Spliit path such as `src/lib/balances.ts` refers to that file in github.com/spliit-app/spliit.
