#!/usr/bin/env bash
# Fails when an environment variable the code reads is missing from docs/configuration.md, or is
# documented but not passed through by compose.yml. Reads: hooks/ (getEnv, env, $os.getenv) and
# docker-entrypoint.sh (${NAME}).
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

status=0
for name in $used; do
	if ! grep -qF "\`$name\`" "$doc"; then
		echo "docs/configuration.md does not document $name" >&2
		status=1
	fi
	if ! grep -qE "^\s+$name:" "$compose"; then
		echo "compose.yml does not pass $name through" >&2
		status=1
	fi
done

[ "$status" -eq 0 ] && echo "env docs ok: $(echo "$used" | wc -l | tr -d ' ') variables"
exit "$status"
