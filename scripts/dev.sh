#!/usr/bin/env bash
# Runs the pinned PocketBase with this repo's hooks and migrations, plus `vite dev`.
# Usage: scripts/dev.sh [--pb-only]
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
bin="$("$root/scripts/pocketbase-bin.sh")"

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
