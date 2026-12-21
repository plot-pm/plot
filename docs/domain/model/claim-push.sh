#!/usr/bin/env bash
# claim-push.sh — the facts about `git push` that Claim.tla takes as given, checked on real git.
# It makes one bare repository and two clones in a temp dir, checks nine pushes and compares each exit code
# with the one the model assumes. No network. Run: bash docs/domain/model/claim-push.sh
#
#   bare ref   = a branch that points at a commit of the default branch, with no commit of its own (the rows
#                claim-rule-commit*)
#   claim      = an empty commit with a nonce on top of the default branch, pushed with an empty lease so that the
#                push fails where the ref exists (Refs.claimBranch in
#                packages/domain/src/adapters/refs/refs-remote-git.ts, and the claim of skills/plot-implement/SKILL.md)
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
claim_commit() { # claim_commit CLONE BRANCH NONCE: the commit Refs.claimBranch builds
	local base
	base="$(main_of "$1")"
	git -C "$root/$1" commit-tree "$base^{tree}" -p "$base" -m "plot: claim $2" -m "claim-id: $3"
}
push_claim() { git -C "$root/$1" push -q --force-with-lease="refs/heads/$2:" origin "$3:refs/heads/$2" 2>/dev/null; }
claim() { push_claim "$1" "$2" "$(claim_commit "$1" "$2" "$3")"; } # claim CLONE BRANCH NONCE: what Refs.claimBranch runs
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
claim a feature/x n1; expect rejected $? "4  a claim over a bare ref: the lease wants no ref, so a fast-forward is refused too"
claim a feature/y n1; expect accepted $? "5  a claim on a new name"
claim b feature/y n2; expect rejected $? "6  a second claim over a claim, same base: the ref exists"
move_main base3
claim b feature/y n3; expect rejected $? "7  a second claim over a claim, from a newer default branch: the ref exists"
bare b feature/y; expect rejected $? "8  a bare ref over a claim: not a fast-forward"
c="$(claim_commit a feature/z n4)"; push_claim a feature/z "$c"
push_claim a feature/z "$c"; expect accepted $? "9  the same claim commit pushed again: nothing to update, so the lease is not asked (why the nonce)"
printf 'git: %s\n' "$(git --version)"
exit "$fail"
