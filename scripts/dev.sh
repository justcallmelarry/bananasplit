#!/usr/bin/env bash
# Runs the pinned PocketBase with this repo's hooks and migrations, plus `vite dev`, with the mail
# going to MailCrab (web UI on :1080) when Docker is there and SMTP_HOST is not set. Documents on
# expenses and group deletion are on unless ENABLE_EXPENSE_DOCUMENTS or ENABLE_GROUP_DELETION is set
# in the shell. Web push is on through the helper in push/ (built with Go, or Docker without it) on
# :8091 unless PUSH_SERVICE_URL is set; its keys and secret are made once and kept in
# pocketbase/push-dev.env.
# Usage: scripts/dev.sh [--pb-only] [--no-mail] [--no-push]
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
bin="$("$root/scripts/pocketbase-bin.sh")"

pb_only=false
mail=true
push=true
for arg in "$@"; do
	case "$arg" in
		--pb-only) pb_only=true ;;
		--no-mail) mail=false ;;
		--no-push) push=false ;;
		*) echo "usage: scripts/dev.sh [--pb-only] [--no-mail] [--no-push]" >&2; exit 2 ;;
	esac
done

mailcrab_image=marlonb/mailcrab:v1.11.0
mailcrab_name=bananasplit-dev-mailcrab
mailcrab_smtp_port="${MAILCRAB_SMTP_PORT:-1025}"
mailcrab_ui_port="${MAILCRAB_UI_PORT:-1080}"

push_port="${PUSH_DEV_PORT:-8091}"
push_env="$root/pocketbase/push-dev.env"
push_name=bananasplit-dev-push

cleanup() {
	[[ -n "${pb_pid:-}" ]] && kill "$pb_pid" 2>/dev/null || true
	[[ -n "${push_pid:-}" ]] && kill "$push_pid" 2>/dev/null || true
	[[ "${push_container:-}" == true ]] && docker rm -f "$push_name" >/dev/null 2>&1 || true
	[[ "${mailcrab_started:-}" == true ]] && docker rm -f "$mailcrab_name" >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM

if [[ "$mail" == true && -n "${SMTP_HOST:-}" ]]; then
	echo "dev.sh: SMTP_HOST is set, not starting MailCrab" >&2
elif [[ "$mail" == true ]] && ! docker info >/dev/null 2>&1; then
	echo "dev.sh: Docker is not available, not starting MailCrab (mail will fail to send)" >&2
elif [[ "$mail" == true ]]; then
	docker rm -f "$mailcrab_name" >/dev/null 2>&1 || true
	docker run -d --rm --name "$mailcrab_name" \
		-p "127.0.0.1:$mailcrab_smtp_port:1025" \
		-p "127.0.0.1:$mailcrab_ui_port:1080" \
		"$mailcrab_image" >/dev/null
	mailcrab_started=true
	# These end up in the stored settings; a later run with SMTP_HOST set overrides them again.
	export SMTP_HOST=127.0.0.1 SMTP_PORT="$mailcrab_smtp_port" SMTP_USERNAME= SMTP_PASSWORD= SMTP_TLS=
	export MAIL_SENDER_ADDRESS="${MAIL_SENDER_ADDRESS:-noreply@bananasplit.localhost}"
	echo "dev.sh: mail goes to MailCrab, read it at http://localhost:$mailcrab_ui_port" >&2
fi

export ENABLE_EXPENSE_DOCUMENTS="${ENABLE_EXPENSE_DOCUMENTS:-true}"
export ENABLE_GROUP_DELETION="${ENABLE_GROUP_DELETION:-true}"

# The service worker only runs in a build, so notifications arrive with --pb-only after
# `npm run build`; under `vite dev` the settings show but nothing is delivered.
if [[ "$push" == true && -n "${PUSH_SERVICE_URL:-}" ]]; then
	echo "dev.sh: PUSH_SERVICE_URL is set, not starting the push helper" >&2
elif [[ "$push" == true ]]; then
	if command -v go >/dev/null 2>&1; then
		push_runner=go
	elif docker info >/dev/null 2>&1; then
		push_runner=docker
	else
		push_runner=
		echo "dev.sh: neither Go nor Docker is available, push stays off" >&2
	fi
	if [[ -n "$push_runner" ]]; then
		if [[ ! -s "$push_env" ]]; then
			mkdir -p "$(dirname "$push_env")"
			if [[ "$push_runner" == go ]]; then
				keys="$(cd "$root/push" && go run . keys)"
			else
				docker build -q -t "$push_name" "$root/push" >/dev/null
				keys="$(docker run --rm "$push_name" keys)"
			fi
			{
				echo "$keys"
				echo "PUSH_SERVICE_SECRET=$(od -An -tx1 -N32 /dev/urandom | tr -d ' \n')"
			} >"$push_env"
		fi
		set -a
		# shellcheck source=/dev/null
		source "$push_env"
		set +a
		export VAPID_SUBJECT="${VAPID_SUBJECT:-mailto:dev@bananasplit.localhost}"
		if [[ "$push_runner" == go ]]; then
			(cd "$root/push" && go build -o "$root/pocketbase/bin/push-dev" .)
			PORT="$push_port" "$root/pocketbase/bin/push-dev" &
			push_pid=$!
		else
			docker build -q -t "$push_name" "$root/push" >/dev/null
			docker rm -f "$push_name" >/dev/null 2>&1 || true
			docker run -d --rm --name "$push_name" -p "127.0.0.1:$push_port:8080" \
				-e PUSH_SERVICE_SECRET -e VAPID_PUBLIC_KEY -e VAPID_PRIVATE_KEY -e VAPID_SUBJECT \
				"$push_name" >/dev/null
			push_container=true
		fi
		export PUSH_SERVICE_URL="http://127.0.0.1:$push_port"
		echo "dev.sh: push helper on :$push_port (keys in pocketbase/push-dev.env)" >&2
	fi
fi

if [[ "$pb_only" == true ]]; then
	export APP_URL="${APP_URL:-http://localhost:8090}"
else
	export APP_URL="${APP_URL:-http://localhost:5173}"
fi

"$bin" serve \
	--dev \
	--http=127.0.0.1:8090 \
	--dir="$root/pocketbase/pb_data" \
	--hooksDir="$root/hooks" \
	--migrationsDir="$root/migrations" \
	--publicDir="$root/build" &
pb_pid=$!

if [[ "$pb_only" == true ]]; then
	wait "$pb_pid"
else
	cd "$root"
	npm run dev
fi
