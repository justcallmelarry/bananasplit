#!/usr/bin/env bash
# Builds the image, starts it with compose.e2e.yaml, waits for it, runs the Playwright suite and
# tears everything down. `npm run e2e`. Extra arguments go to Playwright (`npm run e2e -- auth`).
# To keep the app up between runs: `npm run e2e:up`, `npm run e2e:test`, `npm run e2e:down`.
# E2E_DOCKER=1 runs Playwright in Microsoft's Playwright image instead, for machines whose Chromium
# cannot start (`npm run screenshots` always does, so the README images look the same everywhere).
set -euo pipefail
cd "$(dirname "$0")/.."

compose=(docker compose -f compose.e2e.yaml)
port="${E2E_PORT:-8190}"

up() {
	"${compose[@]}" up --build -d
	for _ in $(seq 1 60); do
		if curl -fsS "http://127.0.0.1:${port}/api/health" >/dev/null 2>&1; then return 0; fi
		sleep 1
	done
	echo "The app did not become healthy" >&2
	"${compose[@]}" logs app >&2
	return 1
}

playwright() {
	export E2E_BASE_URL="http://127.0.0.1:${port}"
	if [[ "${E2E_DOCKER:-}" != 1 ]]; then
		npx playwright test "$@"
		return
	fi
	local version
	version=$(node -p "require('./node_modules/playwright-core/package.json').version")
	docker run --rm --network host --init \
		--user "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_update_notifier=false \
		-e E2E_BASE_URL -e E2E_PORT -e E2E_SMTP_PORT -e E2E_OPENAI_PORT -e SCREENSHOTS -e CI \
		-v "$PWD:/app" -w /app \
		"mcr.microsoft.com/playwright:v${version}-noble" \
		npx playwright test "$@"
}

mode="${1:-}"
case "$mode" in
up | down | test) shift ;;
esac

case "$mode" in
up) up ;;
down) "${compose[@]}" down -v ;;
test) playwright "$@" ;;
*)
	trap '"${compose[@]}" down -v' EXIT
	up
	playwright "$@" || {
		status=$?
		"${compose[@]}" logs app | tail -n 50 >&2
		exit "$status"
	}
	;;
esac
