#!/usr/bin/env bash
# Runs the pinned PocketBase with this repo's hooks and migrations, plus `vite dev`, with the mail
# going to MailCrab (web UI on :1080) when Docker is there and SMTP_HOST is not set. Documents on
# expenses are on unless ENABLE_EXPENSE_DOCUMENTS is set in the shell.
# Usage: scripts/dev.sh [--pb-only] [--no-mail]
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
bin="$("$root/scripts/pocketbase-bin.sh")"

pb_only=false
mail=true
for arg in "$@"; do
	case "$arg" in
		--pb-only) pb_only=true ;;
		--no-mail) mail=false ;;
		*) echo "usage: scripts/dev.sh [--pb-only] [--no-mail]" >&2; exit 2 ;;
	esac
done

mailcrab_image=marlonb/mailcrab:v1.11.0
mailcrab_name=bananasplit-dev-mailcrab
mailcrab_smtp_port="${MAILCRAB_SMTP_PORT:-1025}"
mailcrab_ui_port="${MAILCRAB_UI_PORT:-1080}"

cleanup() {
	[[ -n "${pb_pid:-}" ]] && kill "$pb_pid" 2>/dev/null || true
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
