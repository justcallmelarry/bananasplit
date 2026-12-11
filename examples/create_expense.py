# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Signs in, creates one expense with an external id, then sends it again to show that a re-run
is safe. Standard library only:

    BANANASPLIT_URL=http://localhost:8090 BANANASPLIT_EMAIL=bot@example.com \
    BANANASPLIT_PASSWORD=... BANANASPLIT_GROUP="Trip" uv run examples/create_expense.py

BANANASPLIT_GROUP is a group's name or id. Participants are named in the request.
"""

import json
import os
import sys
import urllib.error
import urllib.request

url = os.environ.get("BANANASPLIT_URL")
email = os.environ.get("BANANASPLIT_EMAIL")
password = os.environ.get("BANANASPLIT_PASSWORD")
group_ref = os.environ.get("BANANASPLIT_GROUP")
if not (url and email and password and group_ref):
    sys.exit("Set BANANASPLIT_URL, BANANASPLIT_EMAIL, BANANASPLIT_PASSWORD and BANANASPLIT_GROUP.")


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


# Sign in once and keep the token: a script that signs in on every call hits the rate limit.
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
    sys.exit(f"No group {group_ref!r}. You are in: {', '.join(g['name'] for g in me['groups'])}")
people = [p["name"] for p in group["participants"]]

expense = {
    "externalSource": "example",
    "externalId": "coffee-2026-09-01",
    "expenseDate": "2026-09-01",
    "title": "Coffee",
    "amountDecimal": "3.80",
    "paidBy": people[0],
    "split": {"mode": "EVENLY", "participants": people},
}

for attempt in ("first", "second"):
    status, result = call(f"/api/bananasplit/groups/{group['id']}/expenses", "POST", token, expense)
    if status >= 400:
        sys.exit(f"{attempt} request failed ({status}): {json.dumps(result)}")
    print(f"{attempt} request: {result['status']}")  # created, then exists
