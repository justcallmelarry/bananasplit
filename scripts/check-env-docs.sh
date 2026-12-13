#!/usr/bin/env bash
# Fails when an environment variable the code reads is missing from docs/configuration.md, or is
# documented but not passed through by compose.yml. Reads: hooks/ (getEnv, env, $os.getenv) and
# docker-entrypoint.sh (${NAME}). The variables for settings PocketBase's admin UI also has
# (hooks/settings.pb.js) must be documented but are deliberately not passed through by compose.yml. A line in compose.yml that is
# commented out counts: it is there for people to uncomment.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
doc="$root/docs/configuration.md"
compose="$root/compose.yml"

used="$(
	{
		grep -rhoE "(getEnv|env|getenv)\(['\"][A-Z][A-Z0-9_]+['\"]" "$root/hooks" |
			sed -E "s/.*\(['\"]//; s/['\"]$//"
		grep -ohE '\$\{[A-Z][A-Z0-9_]+' "$root/docker-entrypoint.sh" | sed 's/^\${//'
	} | sort -u
)"

ui_settings=" APP_URL SMTP_HOST SMTP_PORT SMTP_USERNAME SMTP_PASSWORD SMTP_TLS MAIL_SENDER_ADDRESS MAIL_SENDER_NAME TRUSTED_PROXY_HEADERS LOGS_MAX_DAYS BACKUP_CRON BACKUP_MAX_KEEP BACKUP_S3_BUCKET BACKUP_S3_REGION BACKUP_S3_ENDPOINT BACKUP_S3_ACCESS_KEY BACKUP_S3_SECRET BACKUP_S3_FORCE_PATH_STYLE "

status=0
for name in $used; do
	if ! grep -qF "\`$name\`" "$doc"; then
		echo "docs/configuration.md does not document $name" >&2
		status=1
	fi
	if [[ "$ui_settings" != *" $name "* ]] && ! grep -qE "^\s+(# *)?$name:" "$compose"; then
		echo "compose.yml does not pass $name through" >&2
		status=1
	fi
done

[ "$status" -eq 0 ] && echo "env docs ok: $(echo "$used" | wc -l | tr -d ' ') variables"
exit "$status"
