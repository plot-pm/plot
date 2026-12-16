# The job map: which CI jobs a `plot-local-checks.mjs --ci` answer selects.
#
# Input: the answer. `$changed` (`--rawfile`): the changed paths, one per
# line. Output: one object, each job's flag, `corpus_tests`,
# `contracts_tests` and `widened_by`. `.estateTests` set `contracts` and
# join `contracts_tests`, and set no other job: a plan PR starts no e2e run.
# `.planOnly == true` is read first and sets every job and `checks` false,
# so a plan-only change never widens. Only `.planOnlyReaders` turns a job
# back on: a non-empty `contracts` list sets `contracts` with those files as
# `contracts_tests`, and a non-empty `corpus` list sets `corpus` with those
# files as `corpus_tests`. Empty lists, or no field, leave both false with
# empty test lists. Any other `.planOnly` value, or no field, maps as below
# with `checks` true.
# `ci.yml`'s `select` job reads it twice:
# for this run's selection, and for the reuse diff against an earlier run.
# `fleet` reads the changed paths rather than a suite: `## Plot Config`'s
# `Local checks` names no `packages/fleet` check.
def under($p): . == $p or startswith($p + "/");
if .planOnly == true then
  (.planOnlyReaders.contracts // []) as $readers
  | (.planOnlyReaders.corpus // []) as $corpus
  | {
    corpus: ($corpus | length > 0),
    corpus_tests: ($corpus | map(sub("^packages/domain/"; "")) | join(" ")),
    contracts: ($readers | length > 0),
    contracts_tests: ($readers | join(" ")),
    board: false, delivery: false, domain: false, fleet: false, e2e: false,
    macos: false, census: false, node22: false, checks: false, widened_by: ""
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
| ($all or $domain or any($paths[]; under("packages/fleet"))) as $fleet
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
    macos: ($all or any($paths[]; endswith(".sh")) or any($contracts[]; test("^test/reconcile/[^/]*gate[^/]*[.]test[.](mjs|ts)$"))),
    census: ($all or $board or $fleet or any($paths[]; under("skills/plot/scripts"))),
    node22: ($all or any($paths[]; under("skills/plot/scripts") or . == "packages/board/build.ts" or . == "packages/fleet/build.ts" or . == ".github/workflows/ci.yml" or . == "test/reconcile/node-floor.test.ts" or . == "test/reconcile/node-floor-smoke.ts")),
    checks: true,
    widened_by: ($wide | join(" "))
  }
end
