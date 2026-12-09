#!/usr/bin/env bash
# Prints the path of the PocketBase binary pinned in .pb-version, downloading it on first use
# into pocketbase/bin/<version>/. Progress goes to stderr so stdout is only the path.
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
	echo "Downloading PocketBase $version ($os/$arch)" >&2
	mkdir -p "$bin_dir"
	tmp="$(mktemp)"
	trap 'rm -f "$tmp"' EXIT
	curl -fsSL -o "$tmp" "$url"
	# Extract to a temp name and rename so concurrent callers never see a partial binary.
	unzip -p "$tmp" pocketbase > "$bin.partial.$$"
	chmod +x "$bin.partial.$$"
	mv -f "$bin.partial.$$" "$bin"
fi

echo "$bin"
