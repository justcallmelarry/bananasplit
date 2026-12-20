# Custom API routes

Routes under `/api/bananasplit/...` that the PocketBase collection API doesn't cover. All take and
return JSON. Errors use PocketBase's error shape: `{ status, message, data }`, where a 400 from
validation has `data` keyed by field path (`paidFor.2.participant`) with the i18n key as `code`:

```json
{
	"status": 400,
	"message": "Check the highlighted fields.",
	"data": { "title": { "code": "min2", "message": "min2" } }
}
```

The client reads these with `pbFieldCodes()` (`#lib/pb-errors.ts`). Group creation and invites are
described in [ARCHITECTURE.md](../ARCHITECTURE.md#access-rules-and-api).

## Using the API from a script (bananasplit#65)

Everything an integration needs is on this page and in [openapi.yaml](openapi.yaml), the
machine-readable contract. `tests/integration/openapi.test.ts` runs every example in it against a
real server, so the two cannot drift from the code. Working scripts are in
[examples/](../examples/README.md): curl, Node, Python and a CSV importer.

### 1. Sign in

PocketBase has no HTTP Basic auth. Sign in as a verified user and send the token on every call:

```sh
curl -s -X POST "$URL/api/collections/users/auth-with-password" \
  -H 'content-type: application/json' \
  -d '{"identity":"importer@example.com","password":"…"}'
# {"token":"eyJ…","record":{"id":"…","name":"…"}}
```

Send it as `Authorization: <token>` (`Authorization: Bearer <token>` works too). Then:

- **Sign in once** and keep the token for the run. The sign-in endpoint is rate limited (10 a
  minute per address), so a script that signs in before every call gets 429.
- **Renew** a long-running script's token with `POST /api/collections/users/auth-refresh` before
  it expires; the token lasts `AUTH_TOKEN_DAYS` (30 by default).
- **Treat the token like a password.** Anyone holding it can act as the account until it expires.
- The account must be **verified** (it has followed the link in the verification email). Calls
  from an unverified account get 403.

### 2. Find your group

`GET /api/bananasplit/me` returns the user, their groups with currency and participants, and the
categories in one call:

```sh
curl -s "$URL/api/bananasplit/me" -H "Authorization: $TOKEN"
```

```json
{
	"user": { "id": "…", "name": "Anna", "email": "importer@example.com" },
	"groups": [
		{
			"id": "g8f2c7m1d0r5t4y",
			"name": "Trip",
			"currencyCode": "EUR",
			"decimalDigits": 2,
			"owner": true,
			"participants": [
				{ "id": "…", "name": "Anna", "me": true },
				{ "id": "…", "name": "Bob", "me": false }
			]
		}
	],
	"categories": [
		{
			"id": "…",
			"key": "food-and-drink.groceries",
			"grouping": "Food and Drink",
			"name": "Groceries"
		}
	]
}
```

The collection API reads the same data (`GET /api/collections/groups/records`,
`participants/records?filter=group="<id>"`, `categories/records`) if you prefer it.

### 3. Create an expense with names and decimal amounts

Wherever a participant appears you can give its **id or exact name**; a category is an **id or key**;
`amountDecimal` is the amount as a string; and `split` is a readable split. The raw forms
(`amount` in minor units, `paidFor` with weights, `splitMode`) still work and are described under
[Expenses](#expenses-bananasplit22).

```sh
curl -s -X POST "$URL/api/bananasplit/groups/$GROUP/expenses" \
  -H "Authorization: $TOKEN" -H 'content-type: application/json' -d '{
    "externalSource": "bank", "externalId": "tx-1",
    "expenseDate": "2026-09-01", "title": "Coffee", "amountDecimal": "3.80",
    "paidBy": "Anna", "category": "food-and-drink.dining-out",
    "split": { "mode": "EVENLY", "participants": ["Anna", "Bob", "Cleo"] }
  }'
```

| Field                                               | Friendly form                                                      | Instead of                |
| --------------------------------------------------- | ------------------------------------------------------------------ | ------------------------- |
| `paidBy`, `paidFor.N.participant`, names in `split` | a participant's id **or** exact name, or `{ "id" }` / `{ "name" }` | an id only                |
| `category`                                          | an id or a key such as `food-and-drink.groceries`                  | an id only                |
| `amountDecimal`                                     | `"12.30"`                                                          | `amount`: 1230            |
| `originalAmountDecimal`                             | `"250.00"`, read with the digits of `originalCurrency`             | `originalAmount`          |
| `split`                                             | see below                                                          | `splitMode` and `paidFor` |

`split` is one of:

```json
{ "mode": "EVENLY", "participants": ["Anna", "Bob"] }
{ "mode": "BY_SHARES", "shares": { "Anna": 2, "Bob": 1 } }
{ "mode": "BY_PERCENTAGE", "percentages": { "Anna": "33.33", "Bob": "66.67" } }
{ "mode": "BY_AMOUNT", "amounts": { "Anna": "4.10", "Bob": "8.20" } }
```

Shares are whole numbers or decimal strings (`"1.5"`); percentages must total 100 and amounts the
expense amount. The result is exactly what the app stores for the same split: the friendly forms
are turned into the raw ones before anything else runs, and
`tests/integration/friendly-api.test.ts` checks the stored owed amounts against the raw payload for
2 to 20 participants in every mode.

**Decimals are read strictly and never rounded.** `amountDecimal` is a string with a dot and at
most the currency's decimals (two for EUR, none for JPY, three for KWD). `"12.345"` in euros,
`"1,234.50"`, `" 12"`, `"1e3"` and the number `12.3` are all 400. Percentages and split amounts are
strings too; a share count may also be a whole number.

**Both forms of one thing are refused.** `split` together with `paidFor` or `splitMode` is a 400
(`split: conflictsWithRaw`). `amount` together with `amountDecimal` is accepted when they agree and
a 400 (`amountDecimal: mismatch`) when they do not. A participant name that is not in the group,
or belongs to two participants (`ambiguous`, use an id), is a 400 whose message names the value and
lists the valid ones:

```json
{
	"status": 400,
	"message": "Check the highlighted fields.",
	"data": {
		"paidBy": {
			"code": "invalid",
			"message": "Unknown participant \"Anne\". Valid: Anna, Bob, Cleo."
		}
	}
}
```

The same forms work on `PUT .../expenses/{expenseId}`. They resolve only against the group in the
URL, so a name or id from another group never matches.

### 4. Re-run safely

Send an `externalId` (your own identifier; optionally an `externalSource` to namespace it) and the
create becomes idempotent: the answer is `created` the first time and `exists` after, and nothing
is duplicated. All the details, including `onConflict`, drift reporting, deleted expenses and
lookup, are under [External ids](#external-ids-bananasplit64). To build an importer:

1. Derive each row's key from something that does not change: the bank's transaction id, or a
   hash of the row's content (plus a counter for identical rows), as the CSV importer in
   [examples/](../examples/README.md) does.
2. Sign in once, then `POST` each row. Count `created`, `exists` and failures.
3. Retry network errors, 429 and 5xx with the **same** key; a retry cannot create a duplicate. Do
   not retry a 4xx unchanged: fix the row. 400 names the field; 404 means the group is not
   visible to the account; 410 means somebody deleted that expense on purpose.
4. Run it again whenever. A second run creates nothing.

Delete an expense in the app and the next run answers 410 for its key instead of quietly bringing
it back; send `recreateDeleted: true` to create it again.

### 5. A dedicated account for the script

Use a separate account only the script uses, not your own:

1. Register it (a plus address such as `you+bank@example.com` works), verify its email, or, as an
   administrator, create a verified user in the PocketBase admin UI (`users`, tick `verified`).
2. Add it to the group: open the group's invite link with that account and pick "I don't need a
   participant", so it joins as a member without a name in the expenses. (Joining as a new
   participant, for example "Bank import", or claiming a guest works too.)
3. Give the script that account's email and password, from the environment or a secret store.

What that means, plainly: the account is a member, so it can read everything in the group and add,
change and delete expenses. Its token lasts as long as the configured token lifetime. Revoke the
access by removing the member (Members in the group's settings) or by changing the account's
password; the token stops working when the account's password changes.

The group settings page has an **API** section with the address, the group id and a ready curl
example.

### 6. Limits and stability

- Request bodies are limited to 1 MiB, and PocketBase's rate limits apply per address
  ([hardening](hardening.md#rate-limits)): sign-in 10 a minute, every other call 300 per 10
  seconds. A loop of single creates stays well inside that for an import of a few thousand rows;
  back off on 429.
- The routes in [openapi.yaml](openapi.yaml) change only by addition: new optional fields and new
  answers a tolerant client can ignore. A breaking change would be published under
  `/api/bananasplit/v2/...` and the current routes would keep working.
- Everything else under `/api/bananasplit/` belongs to the app and may change with it.

## Expenses (bananasplit#22)

`hooks/expenses.pb.js`, with the shared logic in `hooks/lib/expenses.js`.

| Method   | Path                                                             | Success          |
| -------- | ---------------------------------------------------------------- | ---------------- |
| `POST`   | `/api/bananasplit/groups/{groupId}/expenses`                     | 200, the expense |
| `PUT`    | `/api/bananasplit/groups/{groupId}/expenses/{expenseId}`         | 200, the expense |
| `DELETE` | `/api/bananasplit/groups/{groupId}/expenses/{expenseId}`         | 204, no body     |
| `POST`   | `/api/bananasplit/groups/{groupId}/expenses/{expenseId}/restore` | 200, the expense |

Access: 401 without a session, 403 for an unverified account, 404 when the group doesn't exist,
the caller isn't a member, or the expense isn't in that group (these three are not told apart).
The membership check runs before the body is validated.

### Request body (create and update)

The body is the output of `expenseFormSchema`: amounts and shares are already integers. Scripts can
send the friendly forms instead, listed after this table and explained in
[Using the API from a script](#using-the-api-from-a-script-bananasplit65); they are turned into
this shape before anything is validated.

| Field              | Type                                                      | Rules (error key)                                                                                                                                       |
| ------------------ | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `expenseDate`      | `YYYY-MM-DD`                                              | pattern (`invalidDate`); omitted = today in the server's `TZ`                                                                                           |
| `title`            | string                                                    | required (`titleRequired`), trimmed, 2-200 characters (`min2`, `max200`)                                                                                |
| `category`         | category id, `''` or null                                 | must exist (`invalid`); empty = `uncategorized.general`                                                                                                 |
| `amount`           | integer, minor units                                      | required (`amountRequired`), integer (`invalidNumber`), non-zero (`amountNotZero`), \|amount\| <= 1,000,000,000 (`amountTenMillion`); negative = income |
| `originalAmount`   | integer or null                                           | minor units of `originalCurrency`, same rules as `amount`                                                                                               |
| `originalCurrency` | ISO code, `''` or null                                    | `^[A-Z]{3}$` (`currencyCode`); not the group's currency (`sameCurrency`)                                                                                |
| `conversionRate`   | number or null                                            | > 0 (`ratePositive`); group currency per 1 `originalCurrency`                                                                                           |
| `paidBy`           | participant id                                            | required (`paidByRequired`), a participant of this group (`invalid`)                                                                                    |
| `paidFor`          | `[{ participant, shares }]`                               | 1-100 rows (`paidForMin1`, `max100`); see below                                                                                                         |
| `splitMode`        | `EVENLY` \| `BY_SHARES` \| `BY_PERCENTAGE` \| `BY_AMOUNT` | default `EVENLY`                                                                                                                                        |
| `isReimbursement`  | boolean                                                   | default false                                                                                                                                           |
| `notes`            | string or null                                            | <= 5000 characters (`max5000`)                                                                                                                          |
| `recurrence`       | `{ rule, endDate? }` or null                              | `rule`: `DAILY` \| `WEEKLY` \| `MONTHLY` \| `YEARLY` (`NONE` = null); `endDate`: see below                                                              |
| `documents`        | document ids                                              | <= 100 (`max100`); see below                                                                                                                            |
| `id`               | string, create only                                       | the new expense's record id, `^[a-z0-9]{15}$` (`invalid`); omitted = the server mints one. Replays and conflicts: see below                             |
| `baseRev`          | integer >= 1, update only                                 | the `rev` the edit was based on (`invalid`); a stale one is a 409. Omitted = overwrite. See below                                                       |
| `externalId`       | string or null                                            | <= 128 characters (`max128`); see below                                                                                                                 |
| `externalSource`   | string or null                                            | <= 64 characters (`max64`)                                                                                                                              |

A value of the wrong type is `invalid` at its path. Unknown fields are ignored, including
`created_by`, `rev`, `series` and any `amount` on a `paidFor` row.

Friendly forms (create and update). Each is read before the table's rules apply and replaces its raw
counterpart; sending both is refused where noted.

| Field                                      | Type                         | Rules (error key)                                                                                                                                                               |
| ------------------------------------------ | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `amountDecimal`                            | string                       | `^-?\d+(\.\d+)?$` with at most the currency's digits (`invalid`, `tooManyDecimals`, `tooLarge`); with `amount` it must agree (`mismatch`)                                       |
| `originalAmountDecimal`                    | string                       | same, with the digits of `originalCurrency`                                                                                                                                     |
| `paidBy`, `paidFor.N.participant`, `split` | participant id or exact name | unknown (`invalid`) or shared by two participants (`ambiguous`); the message lists the valid names                                                                              |
| `category`                                 | category id or key           | unknown (`invalid`)                                                                                                                                                             |
| `split`                                    | `{ mode, … }`                | `EVENLY` with `participants`; `BY_SHARES` with `shares`; `BY_PERCENTAGE` with `percentages`; `BY_AMOUNT` with `amounts`; with `paidFor` or `splitMode` it is `conflictsWithRaw` |

`paidFor` rows:

- `participant`: a participant of this group (`paidFor.N.participant: invalid`), each at most
  once (`duplicateParticipant`).
- `shares`: a positive integer (`paidFor.N.shares: invalidNumber`, `paidFor: noZeroShares`), the
  stored weight from `normalizeShare`: EVENLY 100 (any positive value is stored as 100),
  BY_SHARES shares x 100 with a total <= 9,000,000 (`sharesTooLarge`), BY_PERCENTAGE percent x 100
  summing to 10000 (`percentageSum`), BY_AMOUNT minor units as positive magnitudes summing to
  |amount| (`amountSum`).

**Client-chosen id (create only).** The split engine breaks ties by expense id, so a client that
mints the id first (`newRecordId()` in `#lib/records.ts`) can show the exact owed amounts the server
will store. `id` is read from the raw body, outside `validateExpenseInput`.

**Safe to send twice** (bananasplit#55). Each write is remembered by a hash of its normalised
payload (rows whose order carries no meaning are sorted) and, for an edit, the `baseRev`:

| Request                                                         | Answer                                                                                                       |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `POST` with an `id` that exists: same group, caller and payload | 200, the expense as it is now (later edits included). Nothing is written or logged                           |
| `POST` with an `id` that exists, any difference                 | 409 `id: taken`                                                                                              |
| `POST` with the `id` of an expense that was since deleted       | 409 `id: deleted`: it was created, and is deleted (soft or for good)                                         |
| `PUT` with `baseRev` equal to the current `rev`                 | applied, 200                                                                                                 |
| `PUT` with a stale `baseRev`, and it is exactly the last write  | 200, the current expense: a retry of an edit that already happened                                           |
| `PUT` with a stale `baseRev`, anything else                     | 409 `baseRev: stale`, with the server's expense in `current` (shape of a 200)                                |
| `PUT` with `baseRev` for an expense that was deleted            | 409 `expense: deleted`, with `current` while it can still be restored. Without `baseRev` it is the usual 404 |
| `DELETE` of an expense already deleted                          | 204. An id that never existed is 404                                                                         |
| `POST .../restore` of an expense that is not deleted            | 200, the expense; nothing is written or logged                                                               |
| `DELETE ?baseRev=N` and the expense changed since               | 409 `baseRev: stale`, with `current`; nothing is deleted                                                     |

A 409 keeps PocketBase's error shape and adds `current`:

```json
{
	"status": 409,
	"message": "The expense changed on the server.",
	"data": { "baseRev": { "code": "stale", "message": "stale" } },
	"current": { "id": "k3o9…", "rev": 2, "title": "Dinner", "expand": {} }
}
```

Conflicts are whole-record: the client shows both versions and resubmits one of them with the
`rev` it got in `current`.

The server validator is `validateExpenseInput` (`src/lib/validation/expense-input.ts`, bundled
into `hooks/lib/validation.js`). A parity test keeps it in step with `expenseFormSchema`.

### What the route does

One transaction per request, so a failure anywhere leaves nothing behind:

- **Owed amounts.** The split engine (`computeOwed`, seeded with the expense id) computes each
  row's `amount`; the route checks that they sum to the expense amount and aborts otherwise.
  Rows are replaced on every update, so their ids change.
- **Documents.** Each listed document must belong to the group and be unattached or already on
  this expense (`documents.N: invalid`). Listed documents are attached; on update, previously
  attached ones that are no longer listed are deleted with their files.
- **Recurrence.** Stores `recurrence_rule` and keeps the `recurring_series` behind it in step
  (`applyRecurrence`, `hooks/lib/series.js`; see [Recurring expenses](#recurring-expenses-bananasplit39)).
  A rule on an expense without a series starts one (`expenses.series` is set, activity
  `RECURRING_CREATED`).
- **End date of a series** (bananasplit#164). `recurrence.endDate` is the last day an occurrence
  may fall on: a real date (`invalidDate`) on or after the occurrence after `expenseDate`
  (`endBeforeNext`), or null or `''` for never; another type is `invalid`. Omitted, a create
  has no end date and an update keeps the series' own.
- **External ids.** Stored on create (empty when absent). A create that carries an `externalId`
  is idempotent and answers with an envelope; see [External ids](#external-ids-bananasplit64).
  On update they may be omitted or repeated, but not changed or added later (`immutable`).
- **Bookkeeping.** `created_by` is the caller on create and never changes; `rev` is 1 on create
  and goes up by one on each update. A replayed write does not change it.
- **Number.** `number` is the expense's number in its group (1, 2, 3, …; bananasplit#192), given
  by the server on create from a counter that only goes up, so a deleted expense's number is never
  given again. It never changes and cannot be set; a replayed create keeps the first one. Recurring
  occurrences and imports are numbered the same way.
- **Activity.** `CREATE_EXPENSE`, `UPDATE_EXPENSE` or `DELETE_EXPENSE`, with the caller, their
  participant, the expense id, its `expense_number` and the title as `data`. An update also stores `changes`: what it
  changed, one entry per field (`{ "field": "amount", "from": 3000, "to": 4500 }`; the split as
  `paidFor` with `added`, `removed` and `changed` people; notes only as `{ "field": "notes" }`;
  documents as counts) (bananasplit#174).
- **Delete** (soft, bananasplit#177). Sets `deleted_at` and `purge_at`
  (`EXPENSE_DELETION_GRACE_DAYS`, default 30, from now) and bumps `rev`; rows and documents stay.
  The expense leaves balances, the groups summary and the list for scripts at once, and is
  refused for edits; the change feed carries it with its dates. A latest recurring occurrence
  hands the series to the newest live one, as before. A participant it names stays in use until
  it is purged.
- **Restore** (`POST .../restore`, any member, 423 while the group is scheduled for deletion).
  Clears both dates, bumps `rev`, logs `RESTORE_EXPENSE` (a push like an edit's) and makes the
  expense its series' template again when it is newer than the current one; an ended series stays
  ended. 409 `expense: expired` once `purge_at` has passed, whether or not the purge has run.
- **Purge.** The daily job `purgeDeletedExpenses` (03:23) deletes expenses past `purge_at`, each
  in its own transaction; rows and documents (and files) go by cascade, and a tombstone is written
  in the same transaction (see Sync).

### Response

`POST` and `PUT` return the expense record with its owed rows and documents expanded:

```json
{
	"id": "k3o9…",
	"group": "…",
	"number": 7,
	"expense_date": "2026-09-01",
	"title": "Dinner",
	"category": "…",
	"amount": 1000,
	"original_amount": 0,
	"original_currency": "",
	"conversion_rate": 0,
	"paid_by": "…",
	"is_reimbursement": false,
	"split_mode": "EVENLY",
	"notes": "",
	"recurrence_rule": "NONE",
	"series": "",
	"created_by": "…",
	"rev": 1,
	"external_source": "",
	"external_id": "",
	"expand": {
		"expense_paid_for_via_expense": [
			{ "id": "…", "expense": "k3o9…", "participant": "…", "shares": 100, "amount": 334 }
		],
		"expense_documents_via_expense": [{ "id": "…", "file": "…", "width": 1, "height": 1 }]
	}
}
```

`original_amount` and `conversion_rate` are 0 when not set.

## External ids (bananasplit#64)

For scripts, bank imports and automations that must be able to re-run without creating duplicates,
and ask "was this created before?". The identifier is the integrator's own, not our record `id`
(which is the one our own clients mint for offline replay; if a request carries both they must
refer to the same expense, else 409 `id: mismatch`).

`hooks/external.pb.js` (lookup), `hooks/expenses.pb.js` (create), logic in
`hooks/lib/external.js`.

The key is `(group, externalSource, externalId)`. Both parts are trimmed, case-sensitive and
printable (no control characters, `invalid`); `externalId` is at most 128 and `externalSource` at
most 64 characters. `externalSource` namespaces integrations (`bank-import`, `homeassistant`) and
may be empty. The same key in two groups is two unrelated expenses. The key can only be set
through these routes, never from the UI, and cannot change afterwards. The duplicate action and
recurring occurrences do not copy it.

### Authenticate first

Sign in and send the token as described in [Using the API from a script](#using-the-api-from-a-script-bananasplit65); the examples below use `$TOKEN` and `$URL`.

### Create with an external id

`POST /api/bananasplit/groups/{groupId}/expenses` with the usual payload (raw or friendly) plus:

| Field             | Meaning                                                                                |
| ----------------- | -------------------------------------------------------------------------------------- |
| `externalId`      | makes the create idempotent                                                            |
| `externalSource`  | namespace, default `''`                                                                |
| `onConflict`      | `skip` (default), `update` or `error`: what to do when the key already has an expense  |
| `recreateDeleted` | `true` to create again when the key's expense was deleted; default: answer 410 instead |

```sh
curl -s -X POST "$URL/api/bananasplit/groups/$GROUP/expenses" -H "Authorization: $TOKEN" \
  -H 'content-type: application/json' -d '{
    "externalSource": "bank", "externalId": "tx-1", "title": "Coffee", "amountDecimal": "3.80",
    "expenseDate": "2026-09-01", "paidBy": "Anna",
    "split": {"mode": "EVENLY", "participants": ["Anna", "Bob"]}
  }'
```

A request without `externalId` is unchanged: it returns the bare expense (200). With one:

```json
{
	"status": "created",
	"expense": { "id": "k3o9…", "external_id": "tx-1", "expand": {} },
	"matches": true
}
```

| `status`  | HTTP | When                                                                                                                    |
| --------- | ---- | ----------------------------------------------------------------------------------------------------------------------- |
| `created` | 201  | new key                                                                                                                 |
| `exists`  | 200  | the key has an expense (`skip`, or `update` with an identical payload). The stored one is untouched                     |
| `updated` | 200  | `onConflict: "update"` and the payload differed: applied like a `PUT` (no `baseRev`), logs `UPDATE_EXPENSE`, `rev` + 1  |
| -         | 409  | `onConflict: "error"` and the key has an expense: `data.externalId.code` is `exists`, plus `expense`, `matches`, `diff` |
| -         | 410  | the key had an expense that was deleted: `{ "status": "deleted", "deletedAt", "expenseId" }`                            |

**Drift.** For `exists` (and `updated`), `matches` says whether the stored expense equals the
submitted payload and `diff` lists what differs, so a re-run can notice that the source changed:

```json
{
	"status": "exists",
	"matches": false,
	"expense": { "…": "…" },
	"diff": [{ "field": "amount", "stored": 1000, "submitted": 1200 }]
}
```

Compared: `expenseDate`, `title`, `category` (empty means the default), `amount`, `paidBy`, `paidFor`
(participant and shares), `splitMode`, `isReimbursement`, `notes`, `originalAmount`,
`originalCurrency`, `conversionRate`. Documents and recurrence are not compared.

**Races.** Twenty concurrent identical requests create exactly one expense: the unique index
decides, the others find the winner and answer `exists`.

### Look up

```sh
curl -s "$URL/api/bananasplit/groups/$GROUP/expenses/by-external-id/tx-1?source=bank" \
  -H "Authorization: $TOKEN"
```

`GET .../expenses/by-external-id/{externalId}?source=` answers 200 with the expense (rows
expanded), 404 when the key was never used, or 410 `{ "status": "deleted", "deletedAt", "expenseId" }`
when it was created and later deleted. Encode the id (`/` is `%2F`).

The change feed (`GET .../changes?externalId=&source=`) and the collection list
(`?filter=external_id = "tx-1"`) filter by key too. On the feed, `externalId` alone means source
`''`, and `source` alone matches every expense of that source; groups, participants and series are
left out, deletions of matching expenses are included.

### Deleted expenses are remembered

A deleted expense keeps its key while it waits for the purge and answers like one removed for
good (410 here and in the lookup; `recreateDeleted` removes it for good first, freeing the key).
The purge writes a tombstone that carries the key, kept for `EXTERNAL_ID_RETENTION_DAYS`
(default 365, `0` = forever; plain tombstones follow `TOMBSTONE_RETENTION_DAYS`). So a re-run does not
silently bring back something a user deleted: it gets 410 unless `recreateDeleted` is set.
Deleting the group removes everything.

The three original fields go together: when any is set the others are required
(`originalAmountRequired`, `originalCurrencyRequired`, `conversionRateRequired`).

## Listing expenses (bananasplit#162)

`GET /api/bananasplit/groups/{groupId}/expenses` (`hooks/expenses.pb.js`, logic in
`hooks/lib/expense-list.js`) pages through a group's expenses for exports and reconciliation.
Members only (404 otherwise, like every group route); a read-only group can be listed.

```sh
curl -s "$URL/api/bananasplit/groups/$GROUP/expenses?from=2026-09-01&participant=Bob&limit=100" \
  -H "Authorization: $TOKEN"
# {"items":[{"id":"…","expense_date":"2026-09-03","amount":1200,"expand":{…}}],"nextCursor":"2026-09-01_k3o9z1p0aq7w2xe"}
```

Each item has the shape of the create answer, split rows expanded. The order is `expense_date`
descending, then `id` descending, so it is total. `nextCursor` is null on the last page; send it
back as `cursor` with the same filters. It is a position (opaque; do not build one), not an offset,
so expenses added, edited or deleted while you page never make another expense repeat or go
missing. Only an expense whose own date an edit moves past the cursor turns up where its new date
puts it.

| Parameter     | Meaning                                                           |
| ------------- | ----------------------------------------------------------------- |
| `limit`       | 1 to 200, default 50                                              |
| `cursor`      | the previous page's `nextCursor`                                  |
| `from`, `to`  | `YYYY-MM-DD`, both inclusive                                      |
| `source`      | only expenses created with this `externalSource`                  |
| `category`    | a category key (`food-and-drink.dining-out`) or id                |
| `participant` | a participant's name or id: expenses they paid or have a share in |

A wrong parameter answers 400 with `data.<parameter>.code`: `invalid` (`limit`, `cursor`, or an
unknown `participant` / `category`, whose message lists the valid names), `invalidDate` (`from`,
`to`) or `beforeFrom` (`to` earlier than `from`).

Deleted expenses are not listed. To follow deletions too, use the change feed
([Sync](#sync-bananasplit55)), which reports them as tombstones. `examples/export-csv.mjs` writes a
group to CSV with this route.

## Me (bananasplit#65)

`hooks/me.pb.js`, with the logic in `hooks/lib/me.js`.

`GET /api/bananasplit/me` (verified account; 401 and 403 otherwise) describes the caller: `user`
(`id`, `name`, `email`), `groups` (every group they are a member of, with `id`, `name`, `currency`,
`currencyCode`, `decimalDigits`, `owner`, `deleteAt` and `participants` as `{ id, name, me }`) and
`categories` (`id`, `key`, `grouping`, `name`). It is the one call a script needs to turn names into
ids, and it shows nothing from groups the caller does not belong to.

## Exchange rates (bananasplit#40)

`GET /api/bananasplit/rates?date=YYYY-MM-DD&base=SEK&quote=EUR`, verified accounts. The rate of
1 `base` in `quote` on `date`, as Frankfurter v2 answers it: a list `[{ "date", "base", "quote",
"rate" }]`, where `date` can be an earlier day than asked (weekends, the future) and an empty list
means there is no rate. The server asks `RATES_API_BASE_URL` (default `https://api.frankfurter.dev`)
and caches the answer (`rate_cache`).

| Status | When                                                                                      |
| ------ | ----------------------------------------------------------------------------------------- |
| 400    | `date: invalidDate`; `base` or `quote: currencyCode`; `quote: sameCurrency` (equal codes) |
| 502    | the provider is down, times out or answers something else: `rates: ratesUnavailable`      |

## Documents (bananasplit#41)

Receipt photos and PDFs are `expense_documents` records (pictures as JPEG, PNG, WebP, GIF or
HEIC/HEIF, or `application/pdf`; at most 10 MB; a PDF has no `width`/`height` and no thumbnails,
bananasplit#142), written through the collection API (not a custom
route). A member uploads one with a multipart `POST /api/collections/expense_documents/records`
(`group`, `file`, optional `width` and `height`, and optionally an `id` of your own: 15
characters of `[a-z0-9]`, which the app uses for photos picked offline; an id that exists is a 400
on `id`); it stays unattached until an expense write lists
its id in `documents` (see [Expenses](#expenses-bananasplit22)). Only unattached documents can be
deleted through the collection.

| Status | When                                                                                            |
| ------ | ----------------------------------------------------------------------------------------------- |
| 403    | `ENABLE_EXPENSE_DOCUMENTS` is off (superusers are exempt)                                       |
| 400    | `file: groupLimit` once the group holds `MAX_DOCUMENTS_PER_GROUP`; PocketBase's own file errors |

Files are protected: fetch `/api/files/expense_documents/{id}/{file}?token=…` with the token from
`GET /api/files/token`, which PocketBase issues for a couple of minutes (`pb.files.getToken()`).
`?thumb=100x100` or `?thumb=256x256` gives a thumbnail. An hourly job (`pruneOrphanDocuments`) deletes uploads that
were never attached after 24 hours.

## Receipt reading (bananasplit#43)

`hooks/ai.pb.js` with the logic in `hooks/lib/receipt.js` (answer checking in
`hooks/lib/receipt-format.js`, the provider call in `hooks/lib/openai.js`). Verified accounts only.
Needs `ENABLE_RECEIPT_EXTRACT`, `ENABLE_EXPENSE_DOCUMENTS` and `OPENAI_API_KEY`
([configuration](configuration.md#ai-features)). Limited to 10 requests per 10 minutes per IP.

### `POST /api/bananasplit/ai/receipt`

Body `{ "documentId": "…" }`: an unattached `expense_documents` record, uploaded to a group the
caller can change (see [Documents](#documents-bananasplit41)). The picture is sent to the provider
and the answer is checked before it is returned; nothing is saved.

```json
{ "amount": 1250, "categoryId": "…", "date": "2026-12-01", "title": "Corner Bakery" }
```

`amount` is in minor units of the group's currency; `categoryId` is empty when the model named
none and `uncategorized.general` is not available; `date` is empty unless it is a real date from
1990 to tomorrow; `title` is trimmed to 200 characters.

| Status | When                                                                        |
| ------ | --------------------------------------------------------------------------- |
| 400    | `documentId: required`; `documentId: attached` (already part of an expense) |
| 400    | `documentId: tooLarge` (over 8 MiB)                                         |
| 403    | the feature is off, or `ENABLE_EXPENSE_DOCUMENTS` is                        |
| 404    | no such document, or the group is not one the caller can change             |
| 422    | `receipt: nothingExtracted`: no positive amount could be read               |
| 502    | `receipt: unavailable`: the provider is down, timed out or refused          |
| 503    | `receipt: notConfigured`: no `OPENAI_API_KEY`                               |

## Import from Spliit (bananasplit#45)

`hooks/import.pb.js` with the logic in `hooks/lib/spliit-import.js`; the export is read and mapped
by `hooks/lib/spliit.js` (built from `src/lib/import/spliit.ts`, which the import page shares). Verified
accounts only. For people, see [import](import.md).

### `POST /api/bananasplit/groups/import`

```json
{
	"data": { "…": "the file Spliit exported" },
	"me": "<Spliit participant id>",
	"skipInvalid": false
}
```

- `data`: the export as is (its own `name`, `information`, `currency`, `currencyCode`, `participants`,
  `expenses`; `activities` is ignored).
- `me`: which of the export's participants the caller is. Required for a new group.
- `groupId`: instead of `me`, an existing group the caller may change. Participants are matched by
  name (case-insensitive) and missing ones are created; the group's currency must match.
- `skipInvalid` (default `false`): leave out expenses that cannot be stored instead of refusing the
  import.

The whole run is one transaction. Every expense goes through the keyed create (`external_source`
`spliit`, `external_id` the Spliit expense id, `onConflict: skip`, deleted ones stay deleted), so
running it again with `groupId` creates nothing twice. Recurrence is dropped (no series are made),
the owed amounts are Spliit's own (see [splits](splits.md#importing-from-spliit)), and one
`EXPENSES_BATCH_CREATED` activity is written for the run instead of one per expense.

```json
{
	"groupId": "…",
	"newGroup": true,
	"participantsCreated": 4,
	"created": 13,
	"exists": 0,
	"deleted": 0,
	"recomputed": 0,
	"recurringIgnored": 1,
	"skipped": [{ "index": 3, "id": "spliit id", "title": "x", "errors": { "title": "min2" } }],
	"skippedCount": 0
}
```

`skipped` lists at most the first 100 rows; `skippedCount` is the full number.

| Status | When                                                                                                                                                                                                                     |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 400    | `data: notAnExport` or `noParticipants`; `me: meRequired`; the group's own fields or participants by path (`name`, `participants.2.name`, as for creating a group); `currency: mismatch` for a group in another currency |
| 400    | `expenses: invalidRows` with `rows` (the first 100 refused rows, `index`, `id`, `title`, `errors`) and `rowCount`; nothing was written                                                                                   |
| 404    | `groupId` is not a group the caller can see; 423 when it is scheduled for deletion                                                                                                                                       |
| 413    | more than 10,000 expenses (`data: tooManyExpenses`), or a body over 24 MiB (the other routes take 1 MiB)                                                                                                                 |

## Groups list (bananasplit#20)

`hooks/groups.pb.js` with the logic in `hooks/lib/group-summary.js`. Verified accounts only (401
anonymous, 403 unverified).

### `GET /api/bananasplit/groups/summary`

What the groups list needs about every group of the caller, in a fixed number of queries however
many groups there are (groups, participant counts, latest expense dates, favourites).

```json
{
	"groups": [
		{
			"id": "…",
			"name": "Trip",
			"participantCount": 3,
			"lastExpenseDate": "2026-09-15",
			"favorite": true
		}
	]
}
```

`lastExpenseDate` is the latest `expense_date` (`YYYY-MM-DD`) or `""` for a group without
expenses. `favorite` is the caller's own `user_group_prefs.favorite`. The order is not specified:
the client sorts. Only groups the caller is a member of are listed.

### `GET /api/bananasplit/balances/me` (bananasplit#38)

`hooks/balances.pb.js`, logic in `hooks/lib/balances-me.js`. What the caller owes or is owed in each
group, for the global balance card. Verified accounts only (401 anonymous, 403 unverified).

```json
{
	"groups": [
		{
			"groupId": "…",
			"groupName": "Trip",
			"currency": "€",
			"currencyCode": "EUR",
			"balance": 1500
		}
	]
}
```

`balance` is in minor units of the group's currency and is positive when the caller is owed money:
what the caller's participant paid, minus what the expenses make it owe (the stored
`paidFor` amounts), reimbursements included, the same as the balances page. Only groups the caller
is a member of **and** has a participant in are listed, and groups scheduled for deletion and
archived groups are left out. Balances in different currencies are separate entries: add them per `currencyCode` (custom
currencies have an empty one; group those by `currency`), never across.

### Group deletion (bananasplit#29)

`hooks/group-deletion.pb.js`, logic in `hooks/lib/group-deletion.js`. Verified members; a stranger
gets 404.

| Method | Path                                        | Who   | Answer                                               |
| ------ | ------------------------------------------- | ----- | ---------------------------------------------------- |
| `POST` | `/api/bananasplit/groups/{groupId}/delete`  | owner | 200 `{ "deleteAt": "2026-12-31 08:30:00.000Z" }`     |
| `POST` | `/api/bananasplit/groups/{groupId}/restore` | owner | 204; nothing changes when the group is not scheduled |

`delete` sets the date `GROUP_DELETION_GRACE_DAYS` (default 30) from now and logs
`SCHEDULE_GROUP_DELETION`; repeating it keeps the first date. It needs `ENABLE_GROUP_DELETION`
(403 otherwise). `restore` logs `RESTORE_GROUP` and still works with the feature off. Errors: 403
for a member who is not the owner, 409 `group: expired` for `restore` after the date (also
before the purge job has run).

While a group is scheduled, the routes that change its content (create, edit and delete
expenses, pause/resume/stop a series, `PUT` the group, regenerate the invite) answer **423**
`group: scheduledForDeletion`; the invite lookup answers 410. A daily job (`purgeDeletedGroups`,
03:17) deletes groups whose date has passed together with everything in them.

### Group archive (bananasplit#113)

`hooks/group-archive.pb.js`, logic in `hooks/lib/group-archive.js`. Verified accounts; a stranger
gets 404.

| Method   | Path                                        | Who   | Answer                                              |
| -------- | ------------------------------------------- | ----- | --------------------------------------------------- |
| `POST`   | `/api/bananasplit/groups/{groupId}/archive` | owner | 200 `{ "archivedAt": "2026-12-31 08:30:00.000Z" }`  |
| `DELETE` | `/api/bananasplit/groups/{groupId}/archive` | owner | 204; nothing changes when the group is not archived |

Archiving marks a group that is over, such as a trip, for every member. It logs `ARCHIVE_GROUP` and
keeps the first date when repeated. Unarchiving logs `UNARCHIVE_GROUP`. Errors: 403 for a member who
is not the owner, 423 `group: scheduledForDeletion` while the group is scheduled for deletion.

The group stays open and editable. An archived group is left out of `GET /api/bananasplit/balances/me`
and of the app's total balance, its recurring expenses stop being made, and `GET /api/bananasplit/me`
shows it with `archivedAt`. Unarchiving **skips** the recurring expenses that came due meanwhile: each
active series continues from its first occurrence on or after today. `archived_at` cannot be written
through the `groups` collection API.

### `PUT /api/bananasplit/groups/{groupId}`

Edits the group's own fields (bananasplit#26). Any member may call it; a stranger gets 404.
Participants have their own routes below, so two people editing at once never overwrite each
other's list (bananasplit#105).

```json
{ "name": "Trip", "information": "", "currency": "€", "currencyCode": "EUR" }
```

Rules and error keys are those of the create form (`min2`, `max50`, `max10000`, `currencyCode`,
...). A `participants` key in the body is ignored.

| Status | When                                |
| ------ | ----------------------------------- |
| 200    | `{ "id": "<groupId>" }`             |
| 400    | field errors                        |
| 423    | the group is scheduled for deletion |

A rejected edit changes nothing. Success logs one `UPDATE_GROUP` activity. `owner`, `members`,
`invite_key`, `delete_at` and `rev` in the body are ignored.

### `PUT /api/bananasplit/groups/{groupId}/hidden-categories` (bananasplit#117)

Sets which categories the group leaves out of its expense form. Any member may call it; a stranger
gets 404. The body is the whole list, so an empty one shows every category again; the last write
wins.

```json
{ "categories": ["<categoryId>", "<categoryId>"] }
```

| Status | When                                                                                                           |
| ------ | -------------------------------------------------------------------------------------------------------------- |
| 200    | `{ "id": "<groupId>" }`                                                                                        |
| 400    | `categories: invalidCategory`: an unknown id, the default (General) category, or not a list of at most 200 ids |
| 423    | the group is scheduled for deletion                                                                            |

Hiding only affects choosing a category: expenses keep theirs, and the list, stats and exports are
unchanged. Duplicates are dropped. The list is the group's `hidden_categories` field, which
reaches devices through the usual sync; the `groups` collection API refuses a body with it.
Success logs one `UPDATE_GROUP` activity.

### `PUT /api/bananasplit/groups/{groupId}/pairwise-debts` (bananasplit#170)

Chooses how the group's suggested payments are worked out, the same for every member. Off (the
default) suggests the fewest payments that settle everyone; on suggests what each pair owes the
other, netting the stored owed amounts of the expenses they shared (reimbursements included).
Balances are the same either way. Any member may call it; a stranger gets 404.

```json
{ "pairwise": true }
```

| Status | When                                |
| ------ | ----------------------------------- |
| 200    | `{ "id": "<groupId>" }`             |
| 400    | `pairwise: invalid`: not a boolean  |
| 423    | the group is scheduled for deletion |

The setting is the group's `pairwise_debts` field, which reaches devices through the usual sync;
the `groups` collection API refuses a body with it. A change logs one `UPDATE_GROUP` activity;
setting the value the group already has changes and logs nothing.

### Participants

Any member may add, rename and remove guests; a stranger gets 404 for all three, an unverified
account 403, and a group scheduled for deletion 423. Each call runs in a transaction and logs one
`UPDATE_GROUP` activity (a rename to the same name changes and logs nothing).

| Method   | Path                                                  | Body / answer                    |
| -------- | ----------------------------------------------------- | -------------------------------- |
| `POST`   | `/api/bananasplit/groups/{groupId}/participants`      | `{ "name": "…" }` → 201 `{ id }` |
| `PATCH`  | `/api/bananasplit/groups/{groupId}/participants/{id}` | `{ "name": "…" }` → 204          |
| `DELETE` | `/api/bananasplit/groups/{groupId}/participants/{id}` | 204                              |

Errors: 400 `name` with `min2`, `max50`, `invalid`, `duplicateParticipantName` (case-insensitive,
another participant has it) or `groupFull` (100 participants); 404 when the participant is gone or
belongs to another group; 409 for `DELETE` with `participants: participantInUse` (an expense
names them as payer or among who it was paid for) or `participants: participantLinked` (they are
linked to an account; renaming one is allowed).

### `POST /api/bananasplit/groups/{groupId}/participants/{id}/deactivate` and `/activate` (bananasplit#151)

Any member, no body, 204; the same 404, 403 and 423 as the routes above. A deactivated participant
keeps their balance, history and expenses but is left out of **new** expenses: the app's expense
form no longer offers them (payer, split, saved default split, duplicates; an expense being edited
still shows the ones it names), and recurring occurrences leave them out of `EVENLY` and
`BY_SHARES` splits (fixed amounts and percentages are kept as written). The expense routes do
**not** refuse a deactivated participant, so settling up with someone who left and writes queued
offline still go through, and `GET /api/bananasplit/me` does not report the flag. `deactivate`
answers 409 `participants: participantLinked` for a participant a member is linked to; doing either
twice changes and logs nothing; each change logs one `UPDATE_GROUP`. Linking a participant to a
member (invite claim or `link`) reactivates it.

### `POST /api/bananasplit/groups/{groupId}/invite/regenerate`

Owner only: 403 for another member, 404 for a stranger. Gives the group a new `invite_key`;
the previous invite link answers 404 from then on. Responds `{ "inviteKey": "…" }`.

### `POST /api/bananasplit/invite-email/{groupId}` (bananasplit#114)

Mails the group's invite link to an address. Any verified member; a stranger gets 404, a group
scheduled for deletion 423, and the route answers 403 when the server has no SMTP set up (the
`enableInviteEmail` flag of `GET /api/bananasplit/config` says so).

```json
{ "email": "friend@example.com" }
```

Answers **204** whoever the address is: nothing in the answer says whether it has an account. No
mail goes out, silently, when the address already belongs to a member of the group, or already got a
mail for this group in the last day (case ignored). Other answers: 400 `email: emailInvalid`, 429
`limit: dailyLimit` after 20 mails by the same user in a day, 502 `mail: sendFailed` when the mail
server refuses.

The mail carries the existing invite link plus the address, `{APP_URL}/invite/<key>?email=<address>`.
It adds no token: whoever opens it signs in or registers (the address is prefilled, and can be
changed) and joins through the normal invite route. The path puts the group id after
`/api/bananasplit/invite-email/` so the per-IP rate limit (10 a minute) can match that prefix. Only
a hash of the address is kept, for a day or two, to enforce the limits.

## Web push (bananasplit#116)

`hooks/push.pb.js`, logic in `hooks/lib/push.js`. Only for servers with the push helper set up
(`pushPublicKey` in `GET /api/bananasplit/config` is empty otherwise). Verified accounts, 401
anonymous. They keep the caller's browser subscriptions; the notifications themselves go out when
an expense is created, edited or deleted, or someone joins, and are not part of the API.

| Method | Path                                  | Answer                                                                           |
| ------ | ------------------------------------- | -------------------------------------------------------------------------------- |
| `GET`  | `/api/bananasplit/push/subscriptions` | `{ "endpoints": ["https://…"] }`, the caller's own                               |
| `POST` | `/api/bananasplit/push/subscribe`     | 204. Body: a `PushSubscription` as JSON, `{ endpoint, keys: { p256dh, auth } }`  |
| `POST` | `/api/bananasplit/push/unsubscribe`   | 204. Body `{ "endpoint": "…" }`; an unknown endpoint, or someone else's, is fine |

`subscribe` answers 403 when push is not set up, and 400 `endpoint: endpointInvalid` (not an
`https://` address with a public host name, or over 2048 characters) or `keys.p256dh` /
`keys.auth: keyInvalid`. An endpoint is one browser profile: registering one that another account
holds moves it to the caller, and an account keeps its ten newest subscriptions. What each member
is notified about is chosen by category with five `push_*` booleans (expenses and reimbursements
they are part of, other expenses, other reimbursements, people joining; everything but other
people's reimbursements by default): on the user record as the account's defaults, and on
`user_group_prefs` for a group whose `push_custom` is set.

`POST /api/bananasplit/push/test` `{ "endpoint": "…", "delayed": true }` sends a test notification
to one of the caller's own subscriptions (bananasplit#139): 204 once sent, or with `delayed` 202
once the helper has queued it for 30 seconds. 403 when push is not set up, 404 for an endpoint the
caller has not registered, 502 when the helper did not take it. Limited to 6 a minute per IP.

## Members (bananasplit#27)

`hooks/members.pb.js` with the logic in `hooks/lib/members.js`. Verified accounts; the caller must
be a member of the group, otherwise 404 (not told apart from an unknown group). Every route
answers **204** and runs in a transaction. A member who leaves or is removed keeps their
participant in the group with `user` cleared, so expenses and balances do not change.

| Method | Path                                                         | Who                                  |
| ------ | ------------------------------------------------------------ | ------------------------------------ |
| `POST` | `/api/bananasplit/groups/{groupId}/leave`                    | any member except the owner          |
| `POST` | `/api/bananasplit/groups/{groupId}/members/{userId}/remove`  | owner                                |
| `POST` | `/api/bananasplit/groups/{groupId}/transfer-ownership`       | owner; body `{ "userId": "…" }`      |
| `POST` | `/api/bananasplit/groups/{groupId}/participants/{id}/link`   | member for themselves, owner for any |
| `POST` | `/api/bananasplit/groups/{groupId}/participants/{id}/unlink` | member for their own, owner for any  |

`leave`, `remove` and `transfer-ownership` each log one activity (`MEMBER_LEFT`; `MEMBER_REMOVED`
and `OWNERSHIP_TRANSFERRED` with the other person's name in `data`), acting as the caller's
participant; joining through an invite logs `MEMBER_JOINED`. `link` and `unlink` log
`PARTICIPANT_LINKED` and `PARTICIPANT_UNLINKED` with the participant's name in `data`, and
`invite/regenerate` logs `INVITE_REGENERATED`; a rejected call logs nothing.

`link` takes an optional body `{ "userId": "…" }` (default: the caller). Errors:

| Status | Code (path)                                                                                             |
| ------ | ------------------------------------------------------------------------------------------------------- |
| 403    | the caller is not the owner (or not the member concerned)                                               |
| 404    | not a member of the group; `remove` of someone who is not a member; a participant of another group      |
| 409    | `owner: ownerMustTransfer`, `owner: soleOwner` (leave); `userId: ownerCannotBeRemoved` (remove)         |
| 409    | `participant: participantTaken`, `userId: userHasParticipant` (link); `participant: notLinked` (unlink) |
| 400    | `userId: invalid`, `notMember`, `alreadyOwner` (transfer, link)                                         |

## Account (bananasplit#17)

`hooks/account.pb.js` with the logic in `hooks/lib/account.js`. Any signed-in user, verified or
not (an unverified account must be able to remove itself). Both account routes take the account password
in the body and answer a wrong, empty or missing one with **400** `{ password: wrongPassword }`
before changing anything. They share a per-IP rate limit (10 a minute), since a password is
guessable here. Everything else about an account goes through the `users` collection:

- name, locale, regional format: `PATCH /api/collections/users/records/{id}`;
- password: the same call with `oldPassword`, `password`, `passwordConfirm`. PocketBase ends every
  session of the account, the caller's included, so sign in again with the new password;
- email: `requestEmailChange` mails the new address (`/confirm-email-change/{token}`), and
  `confirm-email-change` with the token and the password applies it and ends every session. A
  direct `email` update is refused;
- deleting the account through the collection API is refused (the rule is null), so it cannot
  skip the rules below, and `delete_at` cannot be written through it either.

| Method   | Path                                           | Answers                   |
| -------- | ---------------------------------------------- | ------------------------- |
| `POST`   | `/api/bananasplit/account/sign-out-everywhere` | 200 `{ "token": "…" }`    |
| `DELETE` | `/api/bananasplit/account`                     | 200 `{ "deleteAt": "…" }` |
| `POST`   | `/api/bananasplit/account/restore`             | 204                       |

**Sign out everywhere** gives the account a new `tokenKey`, which makes every token issued before
fail verification (they are stateless JWTs): other devices get a 401 on their next refresh and
show "Sign in again". The caller gets a fresh token in the response and stays signed in, so
nothing on the device is lost; the client stores it with `authStore.save`.

**Delete account** only schedules the deletion, `GROUP_DELETION_GRACE_DAYS` (default 30, see
[configuration](configuration.md)) away. It answers `{ deleteAt }` (`YYYY-MM-DD HH:MM:SS.mmmZ`),
ends every session of the account and mails a restore link (`{APP_URL}/restore-account/{token}`).
Until the date the account's groups are untouched and the email address stays taken, but the
account cannot sign in: password sign-in and token refresh answer **403**
`{ account: { code: "scheduledForDeletion", message: "<deleteAt>." } }` (PocketBase adds the
full stop).

**Restore account** is open to everyone, since the account cannot sign in. Send `{ token }` from
the mail (single use: it stops working once the account is restored, its password changes, or the
date passes), or `{ email, password }`. A bad token is **400** `{ token: invalidToken }`, a
wrong password or unknown email **400** `{ password: wrongPassword }`, a date in the past **409**
`{ account: expired }`; restoring an account that is not scheduled changes nothing. It does not
sign anyone in: sign in afterwards. It shares the per-IP limit of the other account routes.

The daily job `purgeDeletedAccounts` removes the accounts whose date has passed, each in one
transaction. In every group of the user:

- they are the only member: the group is deleted with everything in it (participants, expenses,
  documents), since nobody could restore it;
- they own it and others remain: the earliest-joined other member (the first of `members`
  after them) becomes the owner;
- then they leave. Their participant stays as a guest (`user` cleared), so expenses and balances
  do not change; the other members' clients hear it as a normal member change, and a deleted group
  as a `members` tombstone for the user.

Then the user record goes: their `user_group_prefs` with it, and `created_by` / activity `user`
references are cleared.

## Recurring expenses (bananasplit#39)

`hooks/series.pb.js`, with the logic in `hooks/lib/series.js` (series changes), `hooks/lib/recurring.js`
(the cron job) and `hooks/lib/recurrence.js` (date maths, bundled from `src/lib/groups/recurrence.ts`).

A `recurring_series` row is the schedule behind a chain of expenses: `rule`, `anchor_day` (monthly
and yearly: the day of month it keeps to, so 31 Jan -> 28 Feb -> 31 Mar), `next_date` (empty unless
`active`), `status` (`active` | `paused` | `ended`), `last_expense` (the template future occurrences
copy), `occurrences` and `end_date` (bananasplit#164: the last day an occurrence may fall on, `''`
for none). Members read series through the collection API; nothing writes them but these
routes and the expense routes.

**How the expense routes change a series.** Create or update with `recurrence: { rule }`:

- an expense without a series gets one, with itself as the first occurrence;
- the **latest** occurrence (`last_expense`) with `recurrence: null` ends the series
  (`RECURRING_ENDED`); with a different rule or date it moves `next_date` and the anchor, and with
  a different `endDate` it stores it (`RECURRING_UPDATED`). When its next occurrence would be past
  the end date (a later expense date with the end date kept) the series ends at once, logged as the
  editor's `RECURRING_ENDED`. Any other edit to it just changes what future
  occurrences copy;
- an **older** occurrence never changes the series, its end date included;
- an ended series is not revived: giving its latest occurrence a rule again starts a new series.

Deleting an occurrence never deletes the series. When the latest one is deleted the newest remaining
occurrence becomes the template; when none is left the series ends (`RECURRING_ENDED`).

**Series routes.** Verified members of the group; anyone else, an unknown group and a series of
another group get the same 404. Each answers 200 with the series record and runs in a transaction.
Repeating a request that already holds changes nothing and logs nothing.

| Method | Path                                                         | Effect                                                                             |
| ------ | ------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `POST` | `/api/bananasplit/groups/{groupId}/series/{seriesId}/pause`  | `active` -> `paused`, `next_date` cleared (`RECURRING_PAUSED`)                     |
| `POST` | `/api/bananasplit/groups/{groupId}/series/{seriesId}/resume` | `paused` -> `active` (`RECURRING_RESUMED`); body `{ "skipMissed": true \| false }` |
| `POST` | `/api/bananasplit/groups/{groupId}/series/{seriesId}/stop`   | any -> `ended`, permanent (`RECURRING_ENDED`)                                      |

`resume` with `skipMissed` (the default) schedules the first occurrence on or after today and
creates nothing for the time the series was paused; with `false` it schedules the period after the
latest occurrence and the cron job back-fills every missed period, up to the series' end. A series
whose first occurrence after resuming would be past its end ends instead (`RECURRING_ENDED`, no
`RECURRING_RESUMED`) and the route answers with it ended. Errors: 409 `status: ended` for
`pause` and `resume` of an ended series (`status: empty` when there is no template left to resume
from), 400 `skipMissed: invalid`.

**The cron job** `materializeRecurring` runs hourly (minute 7, server time). For every `active`
series with `next_date <= today` it creates, in one transaction per series, one expense per missed
period, oldest first, each copying the latest occurrence (title, amount, category, payer, split
mode, notes, original currency, the paid-for participants and shares; **not** documents) with its
own owed amounts from the split engine, and moves `last_expense`, `occurrences` and `next_date`
on. The series is re-read inside the transaction, so overlapping runs and a series paused or
stopped meanwhile are handled; paused and ended series and groups scheduled for deletion are
skipped. At most 100 occurrences are made per series and run, the next run continues. It makes
none after the series' `end_date` (one may fall on it). The run that reaches it ends the series and
logs `RECURRING_ENDED` with no user; unarchiving a group does the same for a series whose end date
passed while it was archived. Each
occurrence logs `RECURRING_OCCURRENCE` with no user, the expense and the series. Occurrences are
ordinary expenses and reach clients through the change feed.

## Sync (bananasplit#55)

`hooks/sync.pb.js` with the logic in `hooks/lib/sync.js`. For the offline mirror (see
[ARCHITECTURE.md](../ARCHITECTURE.md#mirror-and-repositories-bananasplit54)). Both routes need a
verified account.

### `GET /api/bananasplit/groups/{groupId}/changes?cursor=&limit=`

Everything that changed in a group after `cursor`, oldest first. An empty cursor is a full
snapshot. `limit` is 1 to 500 (default 100); a malformed `cursor` or `limit` is a 400.

```json
{
	"cursor": "1796900000123.k3o9mq2x4b7c1de.1.1796900000500",
	"hasMore": false,
	"resyncRequired": false,
	"group": { "id": "…", "name": "Trip", "rev": 3, "updated": "…" },
	"participants": [{ "id": "…", "name": "Alice", "rev": 0 }],
	"expenses": [
		{
			"id": "…",
			"rev": 2,
			"expand": {
				"expense_paid_for_via_expense": [{ "participant": "…", "shares": 100, "amount": 334 }],
				"expense_documents_via_expense": [{ "id": "…", "file": "…", "width": 1, "height": 1 }]
			}
		}
	],
	"series": [],
	"deleted": [{ "collection": "expenses", "id": "…", "rev": 1 }]
}
```

- `group` is `null` when it did not change. Expenses carry their paid-for rows with the stored owed
  amounts and the documents attached to them (unattached uploads are not part of the feed).
  `deleted` lists expenses, participants and series that no longer exist.
- **Cursor.** Opaque: pass back what you got. Changes are ordered by `(time, id)` across all the
  lists. While `hasMore` is true the cursor is strict (resumes after the last row), so paging
  always advances. When `hasMore` is false the cursor **re-reads the last millisecond**: a
  transaction that commits just after a read can save rows with that same timestamp. A client
  merges by `id`, so a row delivered twice is harmless; skip writing rows whose `updated` and `rev`
  are unchanged.
- **`resyncRequired`.** The cursor was issued longer ago than `TOMBSTONE_RETENTION_DAYS`
  (default 90), so deletions may have been forgotten. Nothing else is returned: start again with
  an empty cursor and replace the local copy with the snapshot.
- Access: 404 for a group that does not exist or the caller never belonged to; **403 for a user who
  was in the group and no longer is**, so the client drops its copy.
- The feed is for pulling. The app uses PocketBase's realtime stream (`/api/realtime`, subscribed
  per group with the filter `group = "…"`) only as a nudge that something changed and then pulls
  this feed; it is not a second event channel, and members only hear of their own groups
  (bananasplit#44).

### `GET /api/bananasplit/sync/groups`

```json
{
	"groups": [{ "id": "…", "name": "Trip", "rev": 3, "updated": "…" }],
	"removedGroups": [{ "id": "…", "removedAt": "2026-12-10 16:00:00.123Z" }]
}
```

`removedGroups` are groups the caller used to be a member of (removed, left, or deleted) and no
longer is; a group the user joined again is not listed.

### Tombstones

Deleting an expense, participant or series writes a row in `tombstones` in the same transaction.
Removing a user from `groups.members` and deleting a group write one `members` row per user. The
collection has no client access. A daily job (`purgeTombstones`) removes rows past
`TOMBSTONE_RETENTION_DAYS`; rows with an external key (bananasplit#64) are kept for
`EXTERNAL_ID_RETENTION_DAYS` (default 365, 0 = forever), and `resyncRequired` only considers the
plain retention.

## Integrity check (bananasplit#59)

### `GET /api/bananasplit/admin/integrity`

Superusers only (401 without credentials, 403 for a user). Scans every group and returns what is
stored against what the write routes guarantee. It reports and never repairs.

```json
{
	"ok": false,
	"checkedAt": "2026-12-10T03:41:00.000Z",
	"groups": 12,
	"expenses": 934,
	"issues": [
		{
			"type": "owed-sum-mismatch",
			"groupId": "…",
			"expenseId": "…",
			"participantId": "",
			"detail": "owed amounts add up to 99, the amount is 100"
		}
	]
}
```

`type` is one of:

- `owed-sum-mismatch`: the `expense_paid_for.amount` rows of an expense do not add up to its
  `amount` (also an expense with no rows).
- `foreign-participant`: `paid_by` or a paid-for row names a participant of another group
  (`participantId` says which).
- `balances-not-zero`: the balances of a group (paid minus owed, per participant) do not sum to 0.

The same scan runs daily from the `integrityCheck` cron job. Each issue is logged at `warn` level
and the outcome at `info` level ("integrity check finished") through `$app.logger()`, so the
PocketBase logs show it.
