# The job map: which CI jobs a `plot-local-checks.mjs --ci` answer selects.
#
# Input: the answer. `$changed` (`--rawfile`): the changed paths, one per
# line. Output: one object, each job's flag, `corpus_tests`,
# `contracts_tests` and `widened_by`. `.estateTests` set `contracts` and
# join `contracts_tests`, and set no other job: a plan PR starts no e2e run.
# `.planOnly == true` is read first and sets every job and `checks` false
# with empty test lists, so a plan-only change never widens. Any other value,
# or no field, maps as below with `checks` true.
# `ci.yml`'s `select` job reads it twice:
# for this run's selection, and for the reuse diff against an earlier run.
def under($p): . == $p or startswith($p + "/");
if .planOnly == true then
  {
    corpus: false, corpus_tests: "", contracts: false, contracts_tests: "",
    board: false, delivery: false, domain: false, fleet: false, e2e: false,
    macos: false, census: false, checks: false, widened_by: ""
  }
else
($changed | split("\n") | map(select(. != ""))) as $paths
| [.checks[] | select(.always | not) | .suite] as $suites
| ([.checks[] | select((.always | not) and .suite == "test/reconcile") | .tests[]] | unique) as $contracts
| ((.estateTests // []) - $contracts) as $estate
| ([.untested[] | select((endswith(".md") and (startswith("skills/") | not)) | not)]) as $wide
| ($wide | length > 0) as $all
| any($suites[]; under("packages/domain")) as $domain
| ($all or $domain or any($suites[]; under("packages/board"))) as $board
| ($all or $domain or any($suites[]; under("packages/fleet"))) as $fleet
| ($all or ($contracts | length > 0)) as $contract
| {
    corpus: ($all or .corpus or (.corpusTests | length > 0)),
    corpus_tests: (if $all or .corpus then "" else (.corpusTests | map(sub("^packages/domain/"; "")) | join(" ")) end),
    contracts: ($contract or ($estate | length > 0)),
    contracts_tests: (if $all then "" else (($contracts + $estate) | unique | join(" ")) end),
    board: $board,
    delivery: ($all or any($paths[]; under("packages/board/src/app") or under("packages/board/test/catalogue") or under("docs/superpowers/specs/2026-11-16-delivery-tab-mockups"))),
    domain: ($all or $domain),
    fleet: $fleet,
    e2e: ($all or $contract or $board or $domain or $fleet),
    macos: ($all or any($paths[]; endswith(".sh")) or any($contracts[]; test("^test/reconcile/[^/]*gate[^/]*[.]test[.]mjs$"))),
    census: ($all or $board or $fleet or any($paths[]; under("skills/plot/scripts"))),
    checks: true,
    widened_by: ($wide | join(" "))
  }
end
