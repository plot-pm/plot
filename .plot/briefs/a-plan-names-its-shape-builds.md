## Implementation brief — a-plan-names-its-shape-and-what-it-keeps (slice: Duplicate builds)

- **Plan (canonical):** `docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md` on `main`
- **Approved:** 2026-12-08, jwloka, plan-PR #4041 merged
- **Branch:** `feature/a-plan-names-its-shape-builds` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (`Auto-review: true`, the review app writes `plot/review`)

Third of seven slices, in heading order: Method skill (merged, #4050) → Shape field (merged, #4054) → Duplicate builds → Blind copy → Shape tally → Author step → Shape and slices lens. No `waits:` line. The Author step and Lens slices call the verb this slice adds, so keep its stdout format stable. Blind copy and Shape tally add their own verbs to the same bundle and the same test file.

### What to build

A domain rule `duplicateBuilds` and a second verb, `duplicate-builds`, on the bundle `plot-plan-checks.mjs` that the Shape field slice created. The verb reads `plot-plan-meta.sh` JSONL on stdin and reports each `builds:` name that two or more slices of one plan share.

The failure it serves: the panel's Obfuscated Slices check (two slices that build the same element under different headings) has no data reader. `/plot-idea` writes a `builds:` annotation per slice (`skills/plot-idea/SKILL.md:308`) and `plot-plan-meta.sh` parses it into `waves[].branches[].builds`, but nothing compares two slices' values. The rule gives the Author step and the Lens slice a report to call.

What exists to build on, all on `main` since #4054: `packages/board/src/server/entry/plan-checks.ts` holds `VERBS: Record<string, (text: string) => string>`, `EXIT` (`ok: 0`, `usage: 2`) and `run(argv, stdin, write)`; `packages/domain/src/rules/plan-shape.ts` shows the rule style; `packages/board/test/unit/plan-checks-entry.test.ts` is the file to extend; the bundle block in `packages/board/build.mjs` and the row for `board/plot-plan-checks.mjs` in `skills/plot/scripts/README.md` already exist. The plan is canonical; this brief is orientation.

### Decisions the plan settles — do not re-derive them

- **Two slices share a name when the text before the first comma matches** (`[decision-builds-key]`). The template and `/plot-idea` write `builds: <design element>, <words to search for>`. Measured 2026-12-08 over `docs/plans/`: 752 slices in 328 plans carry a `builds:` value, and 397 of the 752 carry no comma, so the whole value is the name. Trim the name, then compare it case-sensitively: the names are identifiers, so `RegistrationForm` and `registrationForm` do not match. Fuzzy matching is out of scope (`[question-builds-key]`); the juror reads near-identical names. A slice with no `builds:` takes no part.
- **The baseline is zero.** The same measurement found 0 shared names on `main`. An empty report is the expected reading and is not evidence that the check works, so the fixture tests carry the proof. Do not add a corpus test that expects 0 on the live plans: it would fail the first time a plan legitimately shares a name.
- **The verb is a report, not a gate.** It reads JSONL on stdin, one record per line, and spawns nothing and opens nothing: the file arrives on stdin for the reason `entry/panel.ts` gives. It exits 0 whether or not it found a shared name. Do not call `plot-plan-meta.sh` from the entry; the caller pipes it in.
- **Output.** One line per shared name, carrying the plan (the record's `file`), the name and every slice branch that shares it. A name shared by three slices prints once with three branches. No shared name prints nothing.
- **Error and bad input are separate.** A record with an `error` key prints `error\t<file>` on stderr, is skipped and does not change the exit code. A line that is not JSON exits 2. `plot-plan-meta.sh` emits `error` records for an unreadable plan, so a batch must survive one bad file.
- **Verbs take different inputs.** `shape` takes one plan's markdown text and `duplicate-builds` takes JSONL. Both keep the `(text) => string` shape of `VERBS`, but a non-zero exit for malformed JSONL needs a way out of a verb that today only returns a string. Choose the smallest change that lets a verb request exit 2 and keep `shape` unchanged; `shape`'s exit-0-for-every-readable-plan contract and its existing tests must stay green.
- **The wave key is `waves`.** The parser's JSON still says `waves[].branches[]` for what the domain calls slices. Read that key as written; use `Slice` in your own names and never add a new `Wave` to code (CLAUDE.md, The Domain Package).
- **Do not touch `plot-plan-meta.sh`.** `test/reconcile/parser.test.mjs` must stay green byte for byte, and `scripts/check-shell-lines.sh pr` refuses shell growth with no override. This slice changes no `.sh` file.

**Carried-over rules a naive draft breaks:**

- **Absent is not false.** A record with no `waves`, a slice with no `builds` and a record whose `builds` is an empty string all take no part; none is an error and none matches another.
- **Read the exit code, not the emptiness.** An empty stdout means no shared name, exit 0. Exit 2 means the input was not JSON.
- **A function you write is an arrow** (`export const duplicateBuilds = (…) => …`), with factual TSDoc: what it does, the parameters, the return, how it fails. No history of the decision in the comment; the reasoning goes in the commit message. Domain rules import `zod` and nothing else outside `adapters/`. Import `@plot-pm/domain/rules/duplicate-builds` by the narrow path in the entry, never the package root.
- Write prose to ASD-STE100 style; one paragraph per line, no hard wrap.

### Done when

The plan's slice line and its `tests:` annotation are the specification. Write the tests first and see them fail.

`packages/domain/test/duplicate-builds.test.ts`:

- Two slices with `youCaseOfItem, the held check` and `youCaseOfItem, the TSDoc` share `youCaseOfItem`. This pins the first-comma rule; a whole-value comparison finds nothing here.
- `RegistrationForm` and `registrationForm` do not share a name. This catches a case-folded comparison.
- A value with no comma is its whole name: two slices with `the board` share `the board`.
- A slice with no `builds:` takes no part: two slices without one share nothing.
- Three slices on one name report once with three slices.
- No shared name gives an empty list.

`packages/board/test/unit/plan-checks-entry.test.ts` (extend the file from #4054):

- The verb fed two JSONL records, one with a duplicate, prints one line naming the plan, the name and both branches, and exits 0.
- Fed records without a duplicate, it prints nothing and exits 0.
- A record with an `error` key prints `error` and its file on stderr and exits 0.
- A line that is not JSON exits 2.
- The existing `shape` tests stay green.

Plus: `skills/plot/scripts/README.md` extends the row for `board/plot-plan-checks.mjs` with the new verb (`./scripts/check-helper-table.sh` passes). `./scripts/check-shell-lines.sh pr` passes with no `.sh` change. The generated bundle `skills/plot/scripts/board/plot-plan-checks.mjs` must not appear in the PR diff (`scripts/check-no-bundle-diff.sh`): `main` builds its own bundles after every merge. Run `pnpm build:board` to test locally and restore the generated paths before you push. A changeset for package `plot` with the description first and the `bumps:` block last, a minor bump; name no skill under `bumps: skills:` unless a skill's text changes. Optionally add `plan: docs/plans/2026-12-08-a-plan-names-its-shape-and-what-it-keeps.md` in the same block. `./scripts/check-changeset-packages.sh` must pass.

For tests, commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite locally, and never `pnpm run test:e2e`.

### Bookkeeping

- Push the first real commit as soon as it exists.
- Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work still moves). It takes the title from the slice heading and records `→ #<number>` in the plan. Never run `gh pr create`, and never edit the plan by hand.

### Scope guard

This branch owns: `packages/domain/src/rules/duplicate-builds.ts`, `packages/domain/test/duplicate-builds.test.ts`, the `duplicate-builds` verb in `packages/board/src/server/entry/plan-checks.ts` and its cases in `packages/board/test/unit/plan-checks-entry.test.ts`, the row text in `skills/plot/scripts/README.md`, and one `.changeset/*.md`. It touches no `.sh` file, no generated bundle, no `plan-shape.ts` and no skill text.

Other branches in flight on this plan: none running; Method skill (#4050) and Shape field (#4054) merged. The later slices (`-blind`, `-tally`) add to `plan-checks.ts` and `plan-checks-entry.test.ts`, so they start only after this one merges.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
