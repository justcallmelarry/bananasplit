# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Imports a bank-export-like CSV into a group. Safe to run again: every row gets a key from a
hash of its content, so a second run finds each expense that exists and creates nothing.

    BANANASPLIT_URL=http://localhost:8090 BANANASPLIT_EMAIL=bot@example.com \
    BANANASPLIT_PASSWORD=... BANANASPLIT_GROUP="Trip" \
    uv run examples/import_csv.py examples/sample-expenses.csv

Columns: date (YYYY-MM-DD), description, amount (a decimal like 12.30), payer (a participant's
name), split (names separated by ";", or empty for everyone in the group).

Rows that cannot be imported are reported and skipped. The exit code is 1 if any failed.
"""

import csv
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request

SOURCE = "csv-import"

url = os.environ.get("BANANASPLIT_URL")
email = os.environ.get("BANANASPLIT_EMAIL")
password = os.environ.get("BANANASPLIT_PASSWORD")
group_ref = os.environ.get("BANANASPLIT_GROUP")
if not (url and email and password and group_ref and len(sys.argv) == 2):
    sys.exit(
        "Usage: BANANASPLIT_URL=… BANANASPLIT_EMAIL=… BANANASPLIT_PASSWORD=… "
        "BANANASPLIT_GROUP=… uv run import_csv.py file.csv"
    )


def call(path, method="GET", token=None, body=None):
    headers = {"content-type": "application/json"}
    if token:
        headers["authorization"] = token
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(url + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request) as response:
            text = response.read().decode()
            return response.status, json.loads(text) if text else None
    except urllib.error.HTTPError as error:
        text = error.read().decode()
        return error.code, json.loads(text) if text else None


def with_retry(path, method, token, body):
    """Network errors, 429 and 5xx are retried with the same key: a retry cannot duplicate."""
    for attempt in range(1, 5):
        try:
            status, result = call(path, method, token, body)
        except urllib.error.URLError:
            if attempt == 4:
                raise
        else:
            if (status == 429 or status >= 500) and attempt < 4:
                pass
            else:
                return status, result
        time.sleep(0.5 * 2**attempt)


status, session = call(
    "/api/collections/users/auth-with-password",
    "POST",
    body={"identity": email, "password": password},
)
if status != 200:
    sys.exit(f"Sign-in failed ({status}): {session.get('message')}")
token = session["token"]

_, me = call("/api/bananasplit/me", token=token)
group = next((g for g in me["groups"] if group_ref in (g["id"], g["name"])), None)
if group is None:
    sys.exit(f"No group {group_ref!r}.")
everyone = [p["name"] for p in group["participants"]]

counts = {"created": 0, "exists": 0, "updated": 0, "failed": 0}
seen = {}

with open(sys.argv[1], newline="", encoding="utf-8") as handle:
    reader = csv.DictReader(handle)
    reader.fieldnames = [name.strip().lower() for name in reader.fieldnames or []]
    missing = {"date", "description", "amount", "payer", "split"} - set(reader.fieldnames)
    if missing:
        sys.exit(f"Missing columns: {', '.join(sorted(missing))}")

    for number, row in enumerate(reader, start=2):
        cells = {key: (row.get(key) or "").strip() for key in reader.fieldnames}
        content = "|".join(cells[key] for key in ("date", "description", "amount", "payer", "split"))
        # Two identical rows (the same coffee twice in a day) get different keys by their order.
        seen[content] = seen.get(content, 0) + 1
        external_id = f"{hashlib.sha256(content.encode()).hexdigest()[:16]}-{seen[content]}"

        people = [n.strip() for n in cells["split"].split(";")] if cells["split"] else everyone
        status, result = with_retry(
            f"/api/bananasplit/groups/{group['id']}/expenses",
            "POST",
            token,
            {
                "externalSource": SOURCE,
                "externalId": external_id,
                "expenseDate": cells["date"],
                "title": cells["description"],
                "amountDecimal": cells["amount"],
                "paidBy": cells["payer"],
                "split": {"mode": "EVENLY", "participants": people},
            },
        )
        if status >= 400:
            counts["failed"] += 1
            print(f"row {number}: {status} {json.dumps((result or {}).get('data', result))}", file=sys.stderr)
        else:
            counts[result["status"]] += 1

print(f"created {counts['created']}, already there {counts['exists']}, failed {counts['failed']}")
sys.exit(1 if counts["failed"] else 0)
