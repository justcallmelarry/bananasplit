#!/usr/bin/env sh
# Runs npm scripts inside Microsoft's Playwright image, for machines whose Chromium lacks system
# libraries. The image tag follows the installed Playwright so its bundled browser matches.
# Usage: scripts/browser-docker.sh test:browser-landing [test:browser-format ...]
#        scripts/browser-docker.sh            (every test:browser-* script)
set -eu
cd "$(dirname "$0")/.."

version=$(node -p "require('./node_modules/playwright-core/package.json').version")
if [ "$#" -eq 0 ]; then
	set -- $(node -p "Object.keys(require('./package.json').scripts).filter((s) => s.startsWith('test:browser-')).join(' ')")
fi

commands=""
for script in "$@"; do
	commands="$commands npm run --silent $script &&"
done

exec docker run --rm --network host --init \
	--user "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_update_notifier=false \
	-v "$PWD:/app" -w /app \
	"mcr.microsoft.com/playwright:v$version-noble" \
	sh -c "$commands true"
