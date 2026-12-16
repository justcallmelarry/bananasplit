# Exporting a group

The **Export** menu on a group's Expenses page saves the group as a file. It is built in the
browser from the copy of the group on the device, so it works offline and includes changes that are
still waiting to sync. Nothing is sent to the server, and every member can do it, including while a
group is scheduled for deletion.

The files are named `<group name>-<date>.csv` or `.json`, with anything a file system dislikes in
the name turned into a dash.

## CSV

One row per expense, newest first as on screen, reimbursements included. Amounts are plain decimals
(`.` as the separator, no thousands separator, the currency's own number of digits), never the
regional format you read the app in. The file is UTF-8 with a byte order mark and CRLF line
endings, so Excel reads accents correctly; commas, quotes and line breaks inside a cell are quoted.

| Column                                                    | Content                                                                              |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `number`                                                  | The expense's number in the group (`41` for #41), empty until a new expense syncs    |
| `date`                                                    | `YYYY-MM-DD`                                                                         |
| `title`                                                   |                                                                                      |
| `category_group`, `category`                              | The English names, empty without a category                                          |
| `amount`                                                  | In the group currency                                                                |
| `currency`                                                | The ISO code, or the symbol of a custom currency                                     |
| `original_amount`, `original_currency`, `conversion_rate` | Only for an expense made in another currency; the rate is group currency per unit    |
| `paid_by`                                                 | The participant's name                                                               |
| `reimbursement`                                           | `true` or `false`                                                                    |
| `split_mode`                                              | `EVENLY`, `BY_SHARES`, `BY_PERCENTAGE` or `BY_AMOUNT`                                |
| `recurrence`                                              | `NONE`, `DAILY`, `WEEKLY`, `MONTHLY` or `YEARLY`                                     |
| `series_id`, `series_status`                              | For an expense made by a recurring expense: its id and `active`, `paused` or `ended` |
| `notes`                                                   |                                                                                      |
| `external_source`, `external_id`                          | The reference set through the API, empty otherwise                                   |
| `id`                                                      | The expense id                                                                       |
| `owed: <name>`                                            | One column per participant: what they owe for the expense, in the group currency     |

The `owed:` columns are the stored owed amounts, the same numbers the balances are made of, not a
recomputation. A participant who is not part of the expense has an empty cell, and the cells of a row
always add up to its `amount`.

Text that a spreadsheet would run as a formula (it starts with `=`, `+`, `-`, `@`, a tab or a
carriage return) gets a leading `'`, which spreadsheets show as plain text. Amounts are never
changed.

## JSON

```jsonc
{
	"format": "bananasplit-export",
	"version": 1,
	"exportedAt": "2026-12-12T10:00:00.000Z",
	"group": {
		"id": "",
		"name": "",
		"information": "",
		"currency": "€",
		"currencyCode": "EUR",
		"currencyDecimalDigits": 2
	},
	"participants": [{ "id": "", "name": "" }],
	"expenses": [
		{
			"id": "",
			"number": 41, // or null until a new expense syncs
			"createdAt": "",
			"expenseDate": "2026-02-01",
			"title": "",
			"category": {
				"key": "food-and-drink.groceries",
				"grouping": "Food and Drink",
				"name": "Groceries"
			}, // or null
			"amount": 3000, // minor units of the group currency
			"originalAmount": null,
			"originalCurrency": null,
			"conversionRate": null,
			"paidById": "",
			"paidFor": [{ "participantId": "", "shares": 100, "amount": 1000 }], // amount: owed, minor units
			"isReimbursement": false,
			"splitMode": "EVENLY",
			"recurrenceRule": "NONE",
			"seriesId": null,
			"notes": "",
			"externalSource": "",
			"externalId": ""
		}
	],
	"recurringSeries": [
		{
			"id": "",
			"rule": "MONTHLY",
			"status": "active",
			"nextDate": null,
			"anchorDay": null,
			"lastExpenseId": "",
			"occurrences": 3,
			"endedAt": null
		}
	],
	"activities": [
		{
			"id": "",
			"time": "",
			"type": "CREATE_EXPENSE",
			"participantId": null,
			"expenseId": null,
			"expenseNumber": null, // the expense's number when the entry was written
			"seriesId": null,
			"data": ""
		}
	]
}
```

Amounts are integers in minor units (divide by `10 ** currencyDecimalDigits`), so nothing is
rounded. `shares` is the stored input weight for the split mode (see [splits.md](splits.md)).
`activities` is the whole log when the export is made with a connection (the older pages are
fetched first, the menu shows "Preparing…" meanwhile). Without one, or if fetching them fails, the
file has the entries held on the device (the newest 100, plus older ones when the activity page has
been scrolled back) and the app says that older entries were left out. Importing a file is not supported yet; the shape is stable under
`version`.
