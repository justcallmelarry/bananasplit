#!/usr/bin/env bash
# Runs the pinned PocketBase with this repo's hooks and migrations, plus `vite dev`.
# Usage: scripts/dev.sh [--pb-only]
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
version="$(tr -d '[:space:]' < "$root/.pb-version")"

case "$(uname -s)" in
	Linux) os=linux ;;
	Darwin) os=darwin ;;
	*) echo "unsupported OS: $(uname -s)" >&2; exit 1 ;;
esac
case "$(uname -m)" in
	x86_64 | amd64) arch=amd64 ;;
	aarch64 | arm64) arch=arm64 ;;
	*) echo "unsupported arch: $(uname -m)" >&2; exit 1 ;;
esac

bin_dir="$root/pocketbase/bin/$version"
bin="$bin_dir/pocketbase"
if [[ ! -x "$bin" ]]; then
	url="https://ganigeorgiev.com/meta/pocketbase/pocketbase/download/v${version}/pocketbase_${version}_${os}_${arch}.zip"
	echo "Downloading PocketBase $version ($os/$arch)"
	mkdir -p "$bin_dir"
	tmp="$(mktemp)"
	trap 'rm -f "$tmp"' EXIT
	curl -fsSL -o "$tmp" "$url"
	unzip -o -q "$tmp" pocketbase -d "$bin_dir"
	chmod +x "$bin"
fi

pb_args=(
	serve
	--dev
	--http=127.0.0.1:8090
	--dir="$root/pocketbase/pb_data"
	--hooksDir="$root/hooks"
	--migrationsDir="$root/migrations"
	--publicDir="$root/build"
)

if [[ "${1:-}" == "--pb-only" ]]; then
	exec "$bin" "${pb_args[@]}"
fi

"$bin" "${pb_args[@]}" &
pb_pid=$!
trap 'kill "$pb_pid" 2>/dev/null || true' EXIT INT TERM

cd "$root"
npm run dev
