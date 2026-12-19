#!/usr/bin/env bash
# Releases a version through a PR, since main only takes merged PRs: bumps package.json and
# package-lock.json on a release/vX.Y.Z branch cut from origin/main, opens a PR into main, waits for
# its checks, squash-merges it, then tags the merge commit vX.Y.Z and pushes the tag. The tag starts
# .github/workflows/docker.yml, which publishes ghcr.io/<owner>/bananasplit and
# ghcr.io/<owner>/bananasplit-push with that version.
#
#   scripts/release.sh patch|minor|major|prerelease|X.Y.Z[-pre]  [--yes] [--dry-run]
#
# Works from any branch and leaves the working tree alone (the bump happens in a temporary
# worktree). Needs gh signed in. Asks before it pushes anything (--yes skips the question, --dry-run
# only reports). If it stops after opening the PR, run it again with the exact version to carry on.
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
[ -n "$bump" ] || { sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }

fail() { echo "$1" >&2; exit 1; }
version_at() { git show "$1:package.json" | node -p 'JSON.parse(require("fs").readFileSync(0)).version'; }

gh auth status >/dev/null 2>&1 || fail "gh is not signed in; run gh auth login first."
git fetch --quiet origin main --tags

current="$(version_at origin/main)"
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
branch="release/$tag"
git rev-parse -q --verify "refs/tags/$tag" >/dev/null && fail "The tag $tag already exists."

pr_info="$(gh pr list --head "$branch" --base main --state all --limit 1 \
	--json number,state -q '.[0] // empty | "\(.number) \(.state)"')"
read -r pr pr_state <<<"$pr_info"
case "${pr_state:-}" in
	'') [ "$next" != "$current" ] || fail "main is already at $current." ;;
	OPEN | MERGED) ;;
	*) fail "The release PR #$pr for $tag is $pr_state; reopen it or delete the $branch branch." ;;
esac

stable="yes"
[[ "$next" == *-* ]] && stable="no (pre-release: no 'latest' tag)"
echo "Release $current -> $next"
if [ -z "${pr_state:-}" ]; then
	echo "  1. $branch from origin/main with package.json and package-lock.json at $next, PR into main"
else
	echo "  1. (done) release PR #$pr is $pr_state"
fi
echo "  2. wait for the PR's checks, squash-merge it"
echo "  3. tag $tag on the merge commit and push it; the Docker workflow then publishes both images"
echo "  Stable release: $stable"
git log --oneline -1 origin/main | sed 's/^/  Based on: /'
if $dry_run; then echo "Dry run: nothing changed."; exit 0; fi

if ! $assume_yes; then
	read -r -p "Go ahead? [y/N] " answer
	[[ "$answer" =~ ^[Yy]$ ]] || fail "Cancelled."
fi

resume="Run scripts/release.sh $next again to carry on."

if [ -z "${pr_state:-}" ]; then
	git ls-remote --exit-code --heads origin "$branch" >/dev/null &&
		fail "The branch $branch already exists on origin without a PR; delete it first."
	worktree="$(mktemp -d)"
	trap 'git worktree remove --force "$worktree" >/dev/null 2>&1 || true' EXIT
	git worktree add --quiet --detach "$worktree" origin/main
	(
		cd "$worktree"
		npm version "$next" --no-git-tag-version --silent >/dev/null
		git add package.json package-lock.json
		git commit --quiet -m "Release $tag"
		git push --quiet origin "HEAD:refs/heads/$branch"
	)
	body="$(sed -e '/^<!--.*-->$/d' -e "s/{{version}}/$next/g; s/{{tag}}/$tag/g" \
		.github/PULL_REQUEST_TEMPLATE/release.md | sed '/./,$!d')"
	gh pr create --base main --head "$branch" --title "Release $tag" --body "$body" >/dev/null
	pr="$(gh pr view "$branch" --json number -q .number)"
	pr_state=OPEN
	echo "Opened PR #$pr."
fi

if [ "$pr_state" = OPEN ]; then
	echo "Waiting for the checks of PR #$pr to start..."
	for _ in $(seq 1 36); do
		[ "$(gh pr checks "$pr" --json name -q length 2>/dev/null || echo 0)" -gt 0 ] && break
		sleep 5
	done
	[ "$(gh pr checks "$pr" --json name -q length 2>/dev/null || echo 0)" -gt 0 ] ||
		fail "No checks started on PR #$pr within 3 minutes. $resume"
	gh pr checks "$pr" --watch --fail-fast ||
		fail "A check failed on PR #$pr; the PR stays open. Fix main, then close it and release again, or $resume"
	gh pr merge "$pr" --squash \
		--match-head-commit "$(gh pr view "$pr" --json headRefOid -q .headRefOid)"
fi

merge_commit="$(gh pr view "$pr" --json mergeCommit -q .mergeCommit.oid)"
[ -n "$merge_commit" ] || fail "PR #$pr has no merge commit yet. $resume"
git fetch --quiet origin main
[ "$(version_at "$merge_commit")" = "$next" ] ||
	fail "The merge commit $merge_commit of PR #$pr is not at version $next; not tagging."
git tag -a "$tag" -m "$tag" "$merge_commit"
git push origin "$tag"
echo "Released $tag. Follow the build at the repository's Actions tab; when it is done, make the new"
echo "GHCR packages public (first release only). Pull main to get the release commit locally."
