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

## Expenses (bananasplit#22)

`hooks/expenses.pb.js`, with the shared logic in `hooks/lib/expenses.js`.

| Method   | Path                                                     | Success          |
| -------- | -------------------------------------------------------- | ---------------- |
| `POST`   | `/api/bananasplit/groups/{groupId}/expenses`             | 200, the expense |
| `PUT`    | `/api/bananasplit/groups/{groupId}/expenses/{expenseId}` | 200, the expense |
| `DELETE` | `/api/bananasplit/groups/{groupId}/expenses/{expenseId}` | 204, no body     |

Access: 401 without a session, 403 for an unverified account, 404 when the group doesn't exist,
the caller isn't a member, or the expense isn't in that group (these three are not told apart).
The membership check runs before the body is validated.

### Request body (create and update)

The body is the output of `expenseFormSchema`: amounts and shares are already integers.

| Field              | Type                                                      | Rules (error key)                                                                                                                                       |
| ------------------ | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `expenseDate`      | `YYYY-MM-DD`                                              | pattern (`invalidDate`); omitted = today in the server's `TZ`                                                                                           |
| `title`            | string                                                    | required (`titleRequired`), trimmed, 2-200 characters (`min2`, `max200`)                                                                                |
| `category`         | category id, `''` or null                                 | must exist (`invalid`); empty = `uncategorized.general`                                                                                                 |
| `amount`           | integer, minor units                                      | required (`amountRequired`), integer (`invalidNumber`), non-zero (`amountNotZero`), \|amount\| <= 1,000,000,000 (`amountTenMillion`); negative = income |
| `originalAmount`   | integer or null                                           | minor units of `originalCurrency`, same rules as `amount`                                                                                               |
| `originalCurrency` | ISO code, `''` or null                                    | `^[A-Z]{3}$` (`currencyCode`)                                                                                                                           |
| `conversionRate`   | number or null                                            | > 0 (`ratePositive`)                                                                                                                                    |
| `paidBy`           | participant id                                            | required (`paidByRequired`), a participant of this group (`invalid`)                                                                                    |
| `paidFor`          | `[{ participant, shares }]`                               | 1-100 rows (`paidForMin1`, `max100`); see below                                                                                                         |
| `splitMode`        | `EVENLY` \| `BY_SHARES` \| `BY_PERCENTAGE` \| `BY_AMOUNT` | default `EVENLY`                                                                                                                                        |
| `isReimbursement`  | boolean                                                   | default false                                                                                                                                           |
| `notes`            | string or null                                            | <= 5000 characters (`max5000`)                                                                                                                          |
| `recurrence`       | `{ rule }` or null                                        | `rule`: `DAILY` \| `WEEKLY` \| `MONTHLY` \| `YEARLY` (`NONE` = null)                                                                                    |
| `documents`        | document ids                                              | <= 100 (`max100`); see below                                                                                                                            |
| `id`               | string, create only                                       | the new expense's record id, `^[a-z0-9]{15}$` (`invalid`); omitted = the server mints one. Replays and conflicts: see below                             |
| `baseRev`          | integer >= 1, update only                                 | the `rev` the edit was based on (`invalid`); a stale one is a 409. Omitted = overwrite. See below                                                       |
| `externalId`       | string or null                                            | <= 128 characters (`max128`); see below                                                                                                                 |
| `externalSource`   | string or null                                            | <= 64 characters (`max64`)                                                                                                                              |

A value of the wrong type is `invalid` at its path. Unknown fields are ignored, including
`created_by`, `rev`, `series` and any `amount` on a `paidFor` row.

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

| Request                                                         | Answer                                                                             |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `POST` with an `id` that exists: same group, caller and payload | 200, the expense as it is now (later edits included). Nothing is written or logged |
| `POST` with an `id` that exists, any difference                 | 409 `id: taken`                                                                    |
| `POST` with the `id` of an expense that was since deleted       | 409 `id: deleted`: it was created, and is gone                                     |
| `PUT` with `baseRev` equal to the current `rev`                 | applied, 200                                                                       |
| `PUT` with a stale `baseRev`, and it is exactly the last write  | 200, the current expense: a retry of an edit that already happened                 |
| `PUT` with a stale `baseRev`, anything else                     | 409 `baseRev: stale`, with the server's expense in `current` (shape of a 200)      |
| `PUT` with `baseRev` for an expense that was deleted            | 409 `expense: deleted`. Without `baseRev` it is the usual 404                      |
| `DELETE` of an expense already deleted                          | 204. An id that never existed is 404                                               |
| `DELETE ?baseRev=N` and the expense changed since               | 409 `baseRev: stale`, with `current`; nothing is deleted                           |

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
- **External ids.** Stored on create (empty when absent); `externalId: duplicate` if the group
  already has an expense with the same `(externalSource, externalId)`. On update they may be
  omitted or repeated, but not changed or added later (`immutable`). Idempotent replay and lookup
  are bananasplit#64.
- **Bookkeeping.** `created_by` is the caller on create and never changes; `rev` is 1 on create
  and goes up by one on each update. A replayed write does not change it.
- **Activity.** `CREATE_EXPENSE`, `UPDATE_EXPENSE` or `DELETE_EXPENSE`, with the caller, their
  participant, the expense id and the title as `data`.
- **Delete.** Removes the expense; its rows and documents (and files) go by cascade, and a
  tombstone is written in the same transaction (see Sync).

### Response

`POST` and `PUT` return the expense record with its rows expanded:

```json
{
	"id": "k3o9…",
	"group": "…",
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
		]
	}
}
```

`original_amount` and `conversion_rate` are 0 when not set.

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

### `PUT /api/bananasplit/groups/{groupId}`

Edits a group and its participants (bananasplit#26). Any member may call it; a stranger gets 404.

```json
{
	"name": "Trip",
	"information": "",
	"currency": "€",
	"currencyCode": "EUR",
	"participants": [{ "id": "abcdefghij12345", "name": "Alice" }, { "name": "New person" }]
}
```

`participants` is the complete new list. An entry with an `id` keeps that participant (renamed
when the name differs; the account link is untouched), an entry without one is created, and an
existing participant that is not listed is deleted. Rules and error keys are those of the create
form (`min2`, `max50`, `duplicateParticipantName`, ...), by path, plus `participants.N.id:
invalid` (wrong type or length, or listed twice).

| Status | When                                                                                                                            |
| ------ | ------------------------------------------------------------------------------------------------------------------------------- |
| 200    | `{ "id": "<groupId>" }`                                                                                                         |
| 400    | field errors                                                                                                                    |
| 409    | `participants: participantInUse` (an expense names it), `participants: participantLinked`, `participants.N.id: participantGone` |

A rejected edit changes nothing. Success logs one `UPDATE_GROUP` activity. `owner`, `members`,
`invite_key`, `delete_at` and `rev` in the body are ignored.

### `POST /api/bananasplit/groups/{groupId}/invite/regenerate`

Owner only: 403 for another member, 404 for a stranger. Gives the group a new `invite_key`;
the previous invite link answers 404 from then on. Responds `{ "inviteKey": "…" }`.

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

`link` takes an optional body `{ "userId": "…" }` (default: the caller). Errors:

| Status | Code (path)                                                                                             |
| ------ | ------------------------------------------------------------------------------------------------------- |
| 403    | the caller is not the owner (or not the member concerned)                                               |
| 404    | not a member of the group; `remove` of someone who is not a member; a participant of another group      |
| 409    | `owner: ownerMustTransfer`, `owner: soleOwner` (leave); `userId: ownerCannotBeRemoved` (remove)         |
| 409    | `participant: participantTaken`, `userId: userHasParticipant` (link); `participant: notLinked` (unlink) |
| 400    | `userId: invalid`, `notMember`, `alreadyOwner` (transfer, link)                                         |

## Recurring expenses (bananasplit#39)

`hooks/series.pb.js`, with the logic in `hooks/lib/series.js` (series changes), `hooks/lib/recurring.js`
(the cron job) and `hooks/lib/recurrence.js` (date maths, bundled from `src/lib/groups/recurrence.ts`).

A `recurring_series` row is the schedule behind a chain of expenses: `rule`, `anchor_day` (monthly
and yearly: the day of month it keeps to, so 31 Jan -> 28 Feb -> 31 Mar), `next_date` (empty unless
`active`), `status` (`active` | `paused` | `ended`), `last_expense` (the template future occurrences
copy), `occurrences`. Members read series through the collection API; nothing writes them but these
routes and the expense routes.

**How the expense routes change a series.** Create or update with `recurrence: { rule }`:

- an expense without a series gets one, with itself as the first occurrence;
- the **latest** occurrence (`last_expense`) with `recurrence: null` ends the series
  (`RECURRING_ENDED`); with a different rule or date it moves `next_date` and the anchor
  (`RECURRING_UPDATED`). Any other edit to it just changes what future occurrences copy;
- an **older** occurrence never changes the series;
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
latest occurrence and the cron job back-fills every missed period. Errors: 409 `status: ended` for
`pause` and `resume` of an ended series (`status: empty` when there is no template left to resume
from), 400 `skipMissed: invalid`.

**The cron job** `materializeRecurring` runs hourly (minute 7, server time). For every `active`
series with `next_date <= today` it creates, in one transaction per series, one expense per missed
period, oldest first, each copying the latest occurrence (title, amount, category, payer, split
mode, notes, original currency, the paid-for participants and shares; **not** documents) with its
own owed amounts from the split engine, and moves `last_expense`, `occurrences` and `next_date`
on. The series is re-read inside the transaction, so overlapping runs and a series paused or
stopped meanwhile are handled; paused and ended series and groups scheduled for deletion are
skipped. At most 100 occurrences are made per series and run, the next run continues. Each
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
- The feed is for pulling; use it as a notification plus pull (realtime, bananasplit#44) rather
  than a second event channel.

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
