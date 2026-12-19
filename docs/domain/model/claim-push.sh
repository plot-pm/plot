#!/usr/bin/env bash
# claim-push.sh — the facts about `git push` that Claim.tla takes as given, checked on real git.
# It makes one bare repository and two clones in a temp dir, runs seven pushes and compares each exit code with the
# one the model assumes. No network. Run: bash docs/domain/model/claim-push.sh
#
#   bare ref   = a branch that points at a commit of the default branch (the claim of skills/plot-implement/SKILL.md)
#   claim      = an empty commit with a nonce on top of the default branch (Refs.claimBranch in
#                packages/domain/src/adapters/refs/refs-remote-git.ts)
set -uo pipefail
root="$(mktemp -d "${TMPDIR:-/tmp}/plot-claim-push.XXXXXX")"
trap 'rm -rf "$root"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
export GIT_AUTHOR_NAME=model GIT_AUTHOR_EMAIL=model@example.invalid GIT_COMMITTER_NAME=model GIT_COMMITTER_EMAIL=model@example.invalid
fail=0
git init -q --bare "$root/origin"
git clone -q "$root/origin" "$root/a" 2>/dev/null
git -C "$root/a" commit -q --allow-empty -m base1
git -C "$root/a" push -q origin HEAD:refs/heads/main
git clone -q "$root/origin" "$root/b" 2>/dev/null

main_of() { git -C "$root/$1" fetch -q origin && git -C "$root/$1" rev-parse origin/main; }
move_main() { git -C "$root/a" fetch -q origin && git -C "$root/a" reset -q --hard origin/main && git -C "$root/a" commit -q --allow-empty -m "$1" && git -C "$root/a" push -q origin HEAD:refs/heads/main; }
bare() { git -C "$root/$1" push -q origin "$(main_of "$1"):refs/heads/$2" 2>/dev/null; }
claim() { # claim CLONE BRANCH NONCE: what Refs.claimBranch runs
	local base commit
	base="$(main_of "$1")"
	commit="$(git -C "$root/$1" commit-tree "$base^{tree}" -p "$base" -m "plot: claim $2" -m "claim-id: $3")"
	git -C "$root/$1" push -q origin "$commit:refs/heads/$2" 2>/dev/null
}
expect() { # expect WANT GOT TEXT
	local verdict=ok
	if [ "$1" = accepted ] && [ "$2" != 0 ]; then verdict=FAIL; fi
	if [ "$1" = rejected ] && [ "$2" = 0 ]; then verdict=FAIL; fi
	[ "$verdict" = ok ] || fail=1
	printf '%-8s %-9s %s\n' "$verdict" "$1" "$3"
}

bare a feature/x; expect accepted $? "1  a bare ref on a new name"
bare b feature/x; expect accepted $? "2  a second bare ref on the same name, same commit: both pushes succeed"
move_main base2
bare b feature/x; expect accepted $? "3  a bare ref from a newer default branch over an older bare ref: a fast-forward"
claim a feature/x n1; expect accepted $? "4  a claim over a bare ref: a fast-forward, so the claim 'wins' a name that was taken"
claim b feature/x n2; expect rejected $? "5  a second claim over a claim, same base: not a fast-forward"
move_main base3
claim b feature/x n3; expect rejected $? "6  a second claim over a claim, from a newer default branch: not a fast-forward"
bare b feature/x; expect rejected $? "7  a bare ref over a claim: not a fast-forward"
printf 'git: %s\n' "$(git --version)"
exit "$fail"
