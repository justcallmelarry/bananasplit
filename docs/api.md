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
| `id`               | string, create only                                       | the new expense's record id, `^[a-z0-9]{15}$` (`invalid`); 409 `taken` if it exists. Omitted = the server mints one. See below                          |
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
will store. `id` is read from the raw body, outside `validateExpenseInput`. A taken id answers 409
(`id: taken`); replaying a create idempotently is bananasplit#55.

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
- **Recurrence.** Stores `recurrence_rule`. Series and occurrences come with bananasplit#39
  (`applyRecurrence` in `hooks/lib/expenses.js`).
- **External ids.** Stored on create (empty when absent); `externalId: duplicate` if the group
  already has an expense with the same `(externalSource, externalId)`. On update they may be
  omitted or repeated, but not changed or added later (`immutable`). Idempotent replay and lookup
  are bananasplit#64.
- **Bookkeeping.** `created_by` is the caller on create and never changes; `rev` is 1 on create
  and goes up by one on each update.
- **Activity.** `CREATE_EXPENSE`, `UPDATE_EXPENSE` or `DELETE_EXPENSE`, with the caller, their
  participant, the expense id and the title as `data`.
- **Delete.** Removes the expense; its rows and documents (and files) go by cascade.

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
