## Implementation brief — a-slice-is-cut-from-its-plans-base (slice: The slice PR targets the base)

- **Plan (canonical):** `docs/plans/2026-12-14-a-slice-is-cut-from-its-plans-base.md` on main
- **Approved:** 2026-12-14, jwloka, plan-PR #4229 merged
- **Branch:** `bug/slice-base-pr-and-records` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (PR review through the review app)

This is slice 3 of 4. Slice 1 (`bug/slice-base-home-and-base`, #4236) and slice 2 (`bug/slice-base-every-cut`, #4237) are merged. Slice 1 added `PlanRecord.base`, `sliceBaseOf`, `wrongCut`, `recordedBaseOf`, `baseHoldReading`, the `base-unreadable` queue hold and the shared reader `readSliceBase` in `packages/domain/src/workflows/slice-base-reader.ts`. Slice 2 moved the queue, the manifest, the take-up and `restart` onto that reader. Slice 4 (`bug/slice-base-hold-and-template`) waits on this one. Read `readSliceBase` and `SliceBase` before you write anything; do not re-implement them.

### What to build

Issue #4216, second symptom: at 12:57 on 2026-12-13, `plot-open-pr.sh` decided base `main` for `infra/bundles-target-node-22`, a slice on a sprint base. The cause is `planBaseFor` (`packages/board/src/server/entry/plan-lookup.ts`): it returns `''` at once where `origin/<default>` holds the plan file, and `plot-open-pr.sh` takes `''` as the PR base and then falls back to the default branch. A plan that declares `Base:` has no way to reach the PR. The same value answers a second question in `record-pr.ts`: where the `→ #N` booking goes.

Re-read the line numbers; slices 1 and 2 moved neighbouring code. This slice moves the PR-opening path onto the shared reader:

- **`planBaseFor` over `readSliceBase`** (`plan-lookup.ts`). It no longer fails open. Today `main.ok === false` or an empty default branch answers `''`, and an unread `fileExistsSync` counts as "on the default branch". Rebuilt, an unread default branch or an unread plan file answers an `unread` reading, and an absent or unreadable declared base answers `base-unreadable`. The function returns the shared reader's two answers (home and base) or an unread, not a bare string. Give its two callers (`plan-for-branch.ts`, `record-pr.ts`) the answer they need: the PR base for the first, the home for the second. Update the TSDoc of `planBaseFor`.
- **`plot-plan-for-branch.mjs`** (`plan-for-branch.ts`). It prints the declared base as the `<base>` field, read from the plan on `origin/<home>`, so a desk whose tree holds a copy without `Base:` still prints the declared base. It exits 2 with one stderr line where the default branch or the plan file does not read (`unread`), and with `base-unreadable` where the declared base ref is absent or unreadable. With an explicit `--base <branch>`: equal to the declared base is accepted; a different one exits 2 with `base-mismatch` on stderr (a person who wants another base edits `Base:`, which is a reviewed plan change). A plan with no `Base:` and an explicit `--base` behaves as today. Update the header comment's exit-code list.
- **A `Plan source` plan keeps today's behaviour.** `cloneLine` prints an empty base and the slice PR targets this repository's default branch. Do not read `Base:` there: the field would name a branch of another repository than the one it is read in. A test asserts the empty base.
- **`plot-open-pr.sh --base`** passes an explicit `--base` through to the bundle (`node "$lookup" "$branch" --base "$base"` where one was given). The shell already refuses every lookup exit other than 0 and 1 and opens nothing, `--dry-run` too, so the bundle's exit 2 becomes the shell's exit 1 with the bundle's stderr. No shell line compares bases.
- **`record-pr.ts`** books `→ #N` on the home. Replace `planHome` (`ctx.source === undefined ? await planHome(...)`) so it reads the home from the shared reader: a main-held plan with `Base: integration/x` is recorded on the default branch's copy, never on `integration/x`. `--branch <name>` still wins. An unread home refuses (`Refused`), as `planHome` does for an unread plan directory.

The plan is canonical; this is orientation.

### Settled decisions — do not re-derive them

- **The bundle decides `--base`, not the shell.** A shell comparison would be a second implementation of the rule, would need a corpus pair, and would be charged by `scripts/check-shell-lines.sh`. The bundle exits 2 with `base-unreadable` or `base-mismatch`; the shell's only change is passing the flag. If you find yourself adding a comparison line to `plot-open-pr.sh`, stop.
- **`planBaseFor` fails closed.** `''` is a legitimate answer for the default branch and must not stand in for "unread". An unread reading never answers `''` or `ok`: absent is not false. Branch on the answer's kind, not on emptiness. A test pins that an unread plan file exits 2 and that a declared base that is absent never prints `''`.
- **Only an absent or unreadable base ref refuses.** The reader asks `Refs.remoteHead`; there is no containment check, because a fresh integration branch with no commits is contained in `origin/main` and a containment test would hold the first slice the plan serves. `Refs.resolve` merges an absent ref and a failed read into one failure and is not used.
- **`Base:` is read from the plan on `origin/<home>`, never from the desk's tree.** `plot-open-pr.sh` runs in a slice's desk, and an integration branch cut before a person added `Base:` holds a copy without the field. `readSliceBase` does this; do not read the plan through a store rooted at the caller's checkout for this field.
- **The home and the base are separate answers.** The PR targets the base; the `→ #N` booking and the brief live on the home. A plan without `Base:` answers both with today's value, so such a plan behaves as before. The one deliberate change for such a plan is the fail-closed read: `plot-open-pr.sh` now refuses where the default branch or the plan file does not read, where it fell back to the default branch.
- **`dispatch.ts:375` and `implement.ts:186-189` are not causes.** Leave both unchanged.
- **Do not name `sprint/plot-runs-as-typescript`.** Tests use a fixture branch such as `integration/x` in a temporary repository. Do not edit the conversion plan or add `Base:` to any plan.
- **Carried rules:** a function you write is an arrow (`export const f = (…) => …`), and a neighbour you pass through stays as it is; TSDoc states what an export does, its parameters, its result and how it fails, and the reasoning goes to the commit message; the domain imports `zod` and nothing else outside `adapters/`; a controller never spawns, and the CI ratchet `One place reaches a process` must not grow; every ancestry call declares its kind (`scripts/check-ancestry-decisions.sh`), and this slice needs none.

### Done when

The plan's slice 3 test list is the specification. Each test fails before the change and runs with no host.

`test/reconcile` (`openpr.test.ts`, `openpr-lookup.test.ts`, `record-pr.test.ts` are the neighbours; read them first):

- `plot-open-pr.sh` in a fixture repository whose plan is on the default branch with `Base: integration/x` opens its PR with `--base integration/x`.
- An absent base, and a different explicit `--base`, each exit 1, name `base-unreadable` or `base-mismatch` on stderr, and open nothing (`--dry-run` too).
- `plot-plan-for-branch.mjs` run from a desk whose tree holds a copy without `Base:` prints the declared base.
- An unread plan file exits 2.
- A `Plan source` plan prints an empty base.

`packages/board/test/unit` (`plan-lookup.test.ts`, `plan-for-branch-entry.test.ts`, `record-pr.test.ts`):

- `record-pr` books `→ #N` on the default branch's copy for a main-held plan with `Base:`.
- `planBaseFor` answers unread, not `''`, where the default branch does not read.

The assertions a naive implementation would pass without: **an absent declared base never prints `''`** (catches the silent fall back to the default branch), **a desk copy without `Base:` still prints the declared base** (catches reading the plan through the caller's tree), and **the `Plan source` empty base** (catches reading `Base:` across repositories).

Plus: the bundles under `skills/plot/scripts/board/` are generated; never commit a rebuilt one (`check-no-bundle-diff.sh`). Add a changeset (`'plot': patch`, description first, `bumps:` block last; the plan names `plot-open-pr.sh` and `plot-plan-for-branch.mjs` as changed behaviour) and do not hand-edit versions. Update the `plot-plan-for-branch.mjs` and `plot-open-pr.sh` rows in `skills/plot/scripts/README.md`. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in `CI suites` run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`. If you touch `plot-open-pr.sh`, `scripts/check-shell-lines.sh` refuses a longer shell: the one-flag pass-through must add no command net of what it replaces, and any growth is paid for in the same change by removing shell elsewhere or asking the domain through a bundle. The gate counts commands, not lines, and has no override.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists.

### Scope guard

This branch owns: `packages/board/src/server/entry/plan-lookup.ts`, `plan-for-branch.ts` and `record-pr.ts`, the matching unit tests under `packages/board/test/unit/`, `skills/plot/scripts/plot-open-pr.sh` (one flag pass-through), the `test/reconcile` tests named above, the two rows of `skills/plot/scripts/README.md`, and the changeset.

It does not own `packages/domain/src/rules/slice-base.ts`, `slice-base-reader.ts`, `queue.ts`, `queue-reading.ts`, `origin-desk.ts`, `agent-loop.ts`, `fleet.ts`, `schema.ts`, the templates or the skill docs. Slices 1 and 2 own the first six; slice 4 owns the rest. If the shared reader lacks an answer this slice needs, report it rather than editing it. Slice 4 is the only other branch of this plan in flight and touches `fleet.ts`, `schema.ts`, `slice-reading.ts` and the templates, so no file collides. If you find something the plan did not anticipate, report it rather than improvising outside scope.
