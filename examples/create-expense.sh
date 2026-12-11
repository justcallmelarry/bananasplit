#!/usr/bin/env bash
# Signs in, creates one expense with an external id, then sends it again to show that a re-run is
# safe. Needs curl and jq:
#
#   BANANASPLIT_URL=http://localhost:8090 BANANASPLIT_EMAIL=bot@example.com \
#   BANANASPLIT_PASSWORD=... BANANASPLIT_GROUP="Trip" examples/create-expense.sh
#
# BANANASPLIT_GROUP is a group's name or id.
set -euo pipefail

: "${BANANASPLIT_URL:?}" "${BANANASPLIT_EMAIL:?}" "${BANANASPLIT_PASSWORD:?}" "${BANANASPLIT_GROUP:?}"

# Sign in once and keep the token: signing in on every call hits the rate limit. The password goes
# in through jq so it never appears in the process list.
token=$(jq -n --arg identity "$BANANASPLIT_EMAIL" --arg password "$BANANASPLIT_PASSWORD" \
	'{identity: $identity, password: $password}' |
	curl -sf -X POST "$BANANASPLIT_URL/api/collections/users/auth-with-password" \
		-H 'content-type: application/json' --data @- | jq -r .token)

me=$(curl -sf "$BANANASPLIT_URL/api/bananasplit/me" -H "Authorization: $token")
group=$(jq -c --arg g "$BANANASPLIT_GROUP" '.groups[] | select(.id == $g or .name == $g)' <<<"$me" | head -n1)
[ -n "$group" ] || { echo "No group \"$BANANASPLIT_GROUP\"" >&2; exit 1; }
group_id=$(jq -r .id <<<"$group")

body=$(jq -c '{
	externalSource: "example",
	externalId: "coffee-2026-09-01",
	expenseDate: "2026-09-01",
	title: "Coffee",
	amountDecimal: "3.80",
	paidBy: .participants[0].name,
	split: {mode: "EVENLY", participants: [.participants[].name]}
}' <<<"$group")

for attempt in first second; do
	answer=$(curl -s -X POST "$BANANASPLIT_URL/api/bananasplit/groups/$group_id/expenses" \
		-H "Authorization: $token" -H 'content-type: application/json' -d "$body")
	status=$(jq -r '.status // empty' <<<"$answer")
	case "$status" in
		created | exists | updated) echo "$attempt request: $status" ;;
		*) echo "$attempt request failed: $answer" >&2; exit 1 ;;
	esac
done
