#!/bin/sh
# Starts PocketBase as the unprivileged `pocketbase` user. Started as root (the default) it first
# hands the data volume to that user, so a bind mount that Docker created as root works; started as
# another user (`user:` in compose, `--user`, Kubernetes runAsUser) it runs as is and the volume
# must already be writable by that user.
set -e

# Cross-origin requests are refused unless CORS_ORIGINS (comma-separated origins) lists them: the
# app and the API share an origin. PocketBase allows every origin when its list is empty, so the
# default is an origin that cannot exist.
if [ "$1" = /pb/pocketbase ] && [ "$2" = serve ]; then
	set -- "$@" "--origins=${CORS_ORIGINS:-https://cors-disabled.invalid}"
fi

if [ "$(id -u)" = 0 ]; then
	if [ "$(stat -c %U /pb/pb_data)" != pocketbase ]; then
		chown -R pocketbase:pocketbase /pb/pb_data
	fi
	set -- su-exec pocketbase "$@"
fi

exec "$@"
