## Implementation brief — a-person-holds-a-pr-until-a-person-lifts-it (slice: The hold record)

- **Plan (canonical):** docs/plans/2026-12-06-a-person-holds-a-pr-until-a-person-lifts-it.md on main
- **Approved:** 2026-12-06, jwloka, plan-PR #3947 merged
- **Branch:** `bug/a-person-holds-a-pr-in-a-record` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review, per the plan's `Review: pr`

This is slice 1 of 4. The three slices below it wait on this branch and read what it builds: `bug/a-held-pr-refuses-every-merge` reads `prPersonHold` and the store in `mergeArm` and `mergeAt`, `bug/the-loop-does-not-mark-a-held-pr-ready` reads the store in the worker loop, and `bug/the-board-holds-and-lifts-a-pr` calls `prHoldAt` and `prHoldLiftAt` from two routes. Build the record, the rule, the two writers and the two `plot-ask.mjs` verbs. No reader of the hold is wired in this branch.

### What to build

On 2026-12-06 the agent loop marked PR #3940 ready (22:27:11 UTC) after the person had converted it to draft (21:53:42), and fleetd's merge arm merged it at 22:58:58. The host records the same login for the person's act and the loop's, because the agent runs on the person's token, so no reader can tell them apart by actor. A draft is therefore not a hold. This slice builds the hold the later slices read: a per-PR record only a person's controller act writes. The plan's `## Design › Approach` is canonical; this is orientation.

Copy the shape of the release person hold, which is already on main, and change only what the plan says to change:

| Part | Model on main | This slice |
|---|---|---|
| Entity | `packages/domain/src/entities/release-hold-person.ts` | `entities/pr-hold-person.ts`: `{v, pr, act, at, by, reason}`, `act` is `hold` or `lift`, `.strict()`, `encode` and `decode` |
| Port | `ports/release-hold-person.ts` | `ports/pr-hold-person.ts`, `read(pr)` and `write(record)`; see the reading below |
| Adapter | `adapters/release-hold-person/release-hold-person-file.ts` | `adapters/pr-hold-person/`: one file per PR at `.plot/state/pr-hold/<pr>.json` under the state home, whole-file write through a temp file and `rename` |
| Rule | `rules/release-hold-person.ts` | `rules/pr-hold-person.ts`: `prPersonHold(pr, record)` |
| Workflow | `workflows/release-hold.ts` | `workflows/pr-hold.ts`: `prHoldAt`, `prHoldLiftAt`, a result type, and a message function if the board slice needs one (leave that to it) |
| Verbs | `release-hold` in `packages/board/src/server/entry/ask.ts` | `pr-hold <pr> [--reason <text>] [--who <name>]` and `pr-hold-lift <pr> [--who <name>]` |

Export the new names from `packages/domain/src/index.ts` and `adapters/index.ts` as the neighbours are exported.

### Settled decisions — do not re-derive them

**The record is explicit and the draft is not read as a hold (`[decision-explicit-hold]`).** The rejected alternative records that the loop opened a PR as a draft and marks ready only that draft. Every `pr-ready` writer (`workflows/approve.ts:466` and `:671`, `entry/approve.ts:1325`) and any `gh pr ready` on the person's token lifts such a draft, and the host writes the same login for each. Do not build draft provenance.

**The store's read answers three things, not two.** The release store's `read` returns `null` for a missing file and for an unparseable one. That is wrong here. The plan's rule fails closed: a file at `pr-hold/<pr>.json` that does not parse, or has another `v`, holds the PR as `pr-hold-unreadable`, and a missing file holds nothing. So the port's reading must tell *absent*, *a record* and *unreadable* apart, and `failed` stays the port's own answer for an I/O error. `ENOENT` reads absent. A decode that returns `null` on a file that exists reads unreadable. The file name gives the PR number even where the content gives none. A copy of `releaseHoldPersonAt` that maps both cases to `null` passes every test the release hold has and fails this rule.

**`prPersonHold` reads no clock and no index row (`[decision-rule]`).** It answers `{holds: true, pr, since, by, reason}` while the record reads `hold`, and `{holds: false, reason}` otherwise. The release hold ends after `Checks wait` and holds only while an OPEN index row exists. This one has neither: the issue requires it to last until a person lifts it, and a merged or closed PR cannot be merged, so the record holds nothing that matters there. A reopened PR is held again. Do not add a bound, a `now` parameter or a row parameter. `holds: false` carries its own reason word (for example `no-record`, `lifted`), and the unreadable case is `holds: true` with the reason word `pr-hold-unreadable`.

**A person's last act replaces the record whole.** A hold after a lift and a lift after a hold are both valid; the file holds the last act, and `holds` is derived on every read. Never store `holds: true`. The release record's `// plot-state: classification` comment on `act` is how `scripts/check-state-declarations.sh` accepts a field; the new `act` field needs the same declaration.

**Writers refuse by name and write nothing on a refusal (`[decision-writers]`).**

- Both refuse `unattended` under `PLOT_UNATTENDED=1` before any read.
- `prHoldAt` refuses `already-held` and does not move `at`; `pr-not-open` where the host reports the PR merged or closed; `unaskable` where the host cannot answer or the file cannot be read or written. Ask the host through the host port's PR state, the same read `mergeAt` makes.
- `prHoldLiftAt` refuses `not-held` where the record reads absent or `lift`.
- A refusal is the end of the action, as in every controller.

**Per PR, so two writers never share a file.** One file per PR is why this is not one `pr-hold.json` with a map: two holds on different PRs would read-modify-write the same file. The adapter creates the `pr-hold/` directory on write.

**Rules carried over unchanged.** Absent is not false for a missing *file*: it holds nothing, because an unread input must never start a hold, and the exception above is for a file that exists. Read the exit code, not the emptiness. A merge cannot be undone, which is the reason an unreadable record fails closed and a missing one does not.

### Done when

The plan's `## Done when` is the specification, with the slice's `tests:` comment as its list: `packages/domain/test/pr-hold-person.test.ts` (new; it fails first because the module does not exist) and `workflows-pr-hold.test.ts`. The assertions that exist because a naive implementation passes without them:

- A record `act: 'hold'` holds, however old its `at`. Catches a copy of the release hold's time bound.
- A record `act: 'lift'` holds nothing, and a hold written after it holds again.
- A missing file holds nothing, and an unparseable file, an empty file and a file with another `v` each hold as `pr-hold-unreadable`. Catches the two-way read that maps unreadable to absent.
- A hold on PR 12 does not change what PR 13 reads. Catches a shared file.
- `prHoldAt` twice: the second refuses `already-held` and the file's `at` is unchanged.
- `prHoldLiftAt` on a PR with no record and on a lifted PR refuses `not-held`.
- A merged and a closed PR refuse `pr-not-open` with no write; a failed host read refuses `unaskable` with no write.
- Both writers refuse `unattended` with no read of the store or the host. Catches a guard placed after the first port call.
- An interrupted write leaves no half file: the adapter writes a temp file and renames it.
- `plot-ask.mjs pr-hold <pr>` and `pr-hold-lift <pr>` print one JSON line, exit 2 with a usage line on a missing or non-numeric PR, and refuse `PLOT_UNATTENDED=1`. Follow `ask-release-hold.test.ts` for the shape.

Plus the repo's gates. Add a `.changeset/*.md` for `plot`, patch, with the plan's Changelog line as its description FIRST and the `bumps:` block LAST, and `plan: docs/plans/2026-12-06-a-person-holds-a-pr-until-a-person-lifts-it.md` in the comment block; this slice adds it because the plan has one changeset and this is its first slice, and the later slices add none unless their brief says. Update the `board/plot-ask.mjs` row of `skills/plot/scripts/README.md` to name the two verbs (`scripts/check-helper-table.sh`). `pnpm build:board` output is never committed (`scripts/check-no-bundle-diff.sh`), so `skills/plot/scripts/board/plot-ask.mjs` stays out of the diff. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. This branch should touch no `.sh` file; `scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base, and it counts commands, not lines. If you must touch a `.sh` file, remove shell elsewhere in the same change or write the rule in the domain and ask it through a bundle. New code is arrow functions with factual TSDoc, and the domain imports `zod` only outside `adapters/`.

### Bookkeeping

Push the first real commit as soon as it exists. Open the PR through the controller: `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). Do not run `gh pr create`. `plot-open-pr.sh` records `→ #<number>` on this branch's line under `### The hold record` in the plan. Do not hand-edit the plan or any `State:` line.

### Scope guard

This branch owns the new entity, port, adapter, rule and workflow files named above, their exports in `packages/domain/src/index.ts` and `adapters/index.ts`, the two verbs in `packages/board/src/server/entry/ask.ts` with the state-home wiring they need (`packages/board/src/server/state-home.ts` is the neighbour), the new tests, the changeset and the README row.

Do not touch what the other slices own: `mergeArm` and `HoldReason` in `rules/slice-pr-next.ts`, `mergeAt` and `MergePorts` in `workflows/merge.ts`, `markReadyDecision`, the agent loop, `rules/controller-gate.ts` and `entry/gate.ts`, the board routes and `prHoldAction`, and every `.tsx` file. `MergePorts.prHold` becomes required in slice 2, not here. `CLAUDE.md` and `AGENTS.md` are not in this slice: the plan's paragraph describes the readers, so it lands with the last slice that builds one.

`.plot/hold` (`HOLD_FILE`, `rules/hold-clear.ts`) is a different mechanism with a different subject and is not reused (`[decision-dot-plot-hold]`). Use the file name `pr-hold/<pr>.json` and the refusal word `person-hold` only for this record.

The plan is silent on one case, and this branch decides it: a lift over an **unreadable** record. `not-held` would leave a PR held with no way for a person to lift it, so the lift writes `act: 'lift'` over an unreadable file and succeeds. Report that you did this, with the test that holds it, so the plan can record it.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
