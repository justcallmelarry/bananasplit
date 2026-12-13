#!/usr/bin/env bash
# Releases a version: bumps package.json and package-lock.json, commits and pushes that to main,
# then tags it vX.Y.Z and pushes the tag. The tag starts .github/workflows/docker.yml, which
# publishes ghcr.io/<owner>/bananasplit and ghcr.io/<owner>/bananasplit-push with that version.
#
#   scripts/release.sh patch|minor|major|prerelease|X.Y.Z[-pre]  [--yes] [--dry-run]
#
# Refuses to run unless you are on main with a clean tree that matches origin/main, and the tag does
# not exist yet. Asks before it pushes anything (--yes skips the question, --dry-run only reports).
set -euo pipefail

cd "$(cd "$(dirname "$0")/.." && pwd)"

bump=""
assume_yes=false
dry_run=false
for arg in "$@"; do
	case "$arg" in
		--yes) assume_yes=true ;;
		--dry-run) dry_run=true ;;
		-*) echo "Unknown option $arg" >&2; exit 2 ;;
		*) [ -z "$bump" ] || { echo "Give one version or bump type." >&2; exit 2; }; bump="$arg" ;;
	esac
done
[ -n "$bump" ] || { sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }

fail() { echo "$1" >&2; exit 1; }

[ "$(git branch --show-current)" = main ] || fail "Release from main (you are on $(git branch --show-current))."
[ -z "$(git status --porcelain)" ] || fail "The working tree is not clean; commit or stash first."
git fetch --quiet origin main --tags
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] ||
	fail "main differs from origin/main; pull or push first."

current="$(node -p "require('./package.json').version")"
if [[ "$bump" =~ ^(patch|minor|major|prerelease|premajor|preminor|prepatch)$ ]]; then
	scratch="$(mktemp -d)"
	printf '{"name":"x","version":"%s"}' "$current" >"$scratch/package.json"
	next="$(cd "$scratch" && npm version "$bump" --no-git-tag-version --silent | tr -d v)"
	rm -rf "$scratch"
else
	[[ "$bump" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] ||
		fail "'$bump' is not patch, minor, major, prerelease or a version like 1.2.3 or 1.2.3-rc.1."
	next="$bump"
fi
tag="v$next"
[ "$next" != "$current" ] || fail "package.json is already at $current."
git rev-parse -q --verify "refs/tags/$tag" >/dev/null && fail "The tag $tag already exists."

stable="yes"
[[ "$next" == *-* ]] && stable="no (pre-release: no 'latest' tag)"
echo "Release $current -> $next"
echo "  1. package.json and package-lock.json set to $next, committed, pushed to main"
echo "  2. tag $tag created on that commit and pushed; the Docker workflow then publishes both images"
echo "  Stable release: $stable"
git log --oneline -1 | sed 's/^/  Based on: /'
if $dry_run; then echo "Dry run: nothing changed."; exit 0; fi

if ! $assume_yes; then
	read -r -p "Go ahead? [y/N] " answer
	[[ "$answer" =~ ^[Yy]$ ]] || fail "Cancelled."
fi

npm version "$next" --no-git-tag-version --silent
git add package.json package-lock.json
git commit --quiet -m "Release $tag"
git push origin main
git tag -a "$tag" -m "$tag"
git push origin "$tag"
echo "Released $tag. Follow the build at the repository's Actions tab; when it is done, make the new"
echo "GHCR packages public (first release only)."
