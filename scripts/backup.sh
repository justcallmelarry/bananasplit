#!/bin/sh
# Makes a PocketBase backup of a running compose deployment and prints its file name. The backup
# lands in pb_data/backups inside the container (or in the S3 bucket, if one is configured).
#
#   PB_SUPERUSER_EMAIL=you@example.com PB_SUPERUSER_PASSWORD=... scripts/backup.sh [service]
#
# Fetch it with: docker compose cp bananasplit:/pb/pb_data/backups/<name> .
set -eu

service="${1:-bananasplit}"
: "${PB_SUPERUSER_EMAIL:?set PB_SUPERUSER_EMAIL}"
: "${PB_SUPERUSER_PASSWORD:?set PB_SUPERUSER_PASSWORD}"

docker compose exec -T \
	-e PB_SUPERUSER_EMAIL -e PB_SUPERUSER_PASSWORD "$service" sh -eu -c '
	api=http://127.0.0.1:8090/api
	json="Content-Type: application/json"
	token=$(wget -qO- --header="$json" \
		--post-data="{\"identity\":\"$PB_SUPERUSER_EMAIL\",\"password\":\"$PB_SUPERUSER_PASSWORD\"}" \
		"$api/collections/_superusers/auth-with-password" |
		sed -n "s/.*\"token\":\"\([^\"]*\)\".*/\1/p")
	[ -n "$token" ] || { echo "Could not sign in as a superuser." >&2; exit 1; }
	name="manual_$(date -u +%Y%m%d_%H%M%S).zip"
	wget -qO- --header="$json" --header="Authorization: $token" \
		--post-data="{\"name\":\"$name\"}" "$api/backups" >/dev/null
	echo "$name"
'
