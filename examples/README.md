# Examples for integrations

Scripts that sign in to a bananasplit server and create or list expenses through the API. They use names
and decimal amounts, send an external id so a re-run is safe, and keep one token for the run. The
contract is in [docs/api.md](../docs/api.md) and [docs/openapi.yaml](../docs/openapi.yaml).

They read the same environment variables:

| Variable               | Meaning                                               |
| ---------------------- | ----------------------------------------------------- |
| `BANANASPLIT_URL`      | The server, for example `http://localhost:8090`       |
| `BANANASPLIT_EMAIL`    | The integration account's email address (verified)    |
| `BANANASPLIT_PASSWORD` | Its password                                          |
| `BANANASPLIT_GROUP`    | The group's name or id (the account must be a member) |

| Script               | What it does                                                                                                                           |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `create-expense.sh`  | curl and jq: sign in, create one expense, create it again                                                                              |
| `create-expense.mjs` | The same in Node 22 or later (`node examples/create-expense.mjs`)                                                                      |
| `create_expense.py`  | The same in Python (`uv run examples/create_expense.py`)                                                                               |
| `import-csv.ts`      | Imports a CSV, safe to re-run (`node examples/import-csv.ts examples/sample-expenses.csv`, Node 22.18 or later)                        |
| `import_csv.py`      | The same in Python (`uv run examples/import_csv.py examples/sample-expenses.csv`)                                                      |
| `export-csv.mjs`     | Writes a group's expenses as CSV in the importers' columns, paging through the list route (`node examples/export-csv.mjs [from] [to]`) |

`sample-expenses.csv` has the columns the importers read: `date`, `description`, `amount`,
`payer`, `split` (participant names separated by `;`, or empty for everyone). The importers print
how many rows were created, already there or failed; run one twice and the second run creates
nothing.

Never put a real password in a script you commit: read it from the environment or a secret store.
The integration tests run every example against a real server (`tests/integration/examples.test.ts`).
