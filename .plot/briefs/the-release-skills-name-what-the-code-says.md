## Implementation brief — a-stopped-release-leaves-a-record (slice: Release docs)

- **Plan (canonical):** docs/plans/2026-12-03-a-stopped-release-leaves-a-record.md on main
- **Approved:** 2026-12-03, jwloka, plan-PR #3859 merged
- **Branch:** `docs/the-release-skills-name-what-the-code-says` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review, per the plan's `Review: pr`

This slice is third in heading order. It becomes eligible only after `Finish record` (#3863) and `Release run` (#3868) have merged, so the code you document is final when you start. Nothing waits on this slice.

### What to build

Three text files state release outputs that the code does not produce. Fix the text. Change no code.

- **`skills/plot-release/SKILL.md`, step 3 (about lines 507-536 on the plan's approval commit).** Four defects, all verified on `main`:
  1. The GET states list three words. `ReleaseState` in `packages/board/src/server/release.ts` has four: `unknown`, `running`, `done`, `failed`. Name `unknown` and treat it as a failure to report, not as "keep waiting".
  2. The text never reads the POST's own status. `handleRelease` answers 400 (bad slug or version), 403 (cross-origin, or a refused passkey proof with `reason` and `detail`), 409 `already-running`, 500 (log cannot open) and 202 (started). Read the status first and poll `GET /api/release/<slug>` only after a 202.
  3. The poll has no bound. Give it one — an interval and a maximum wait — and say what to report where the bound passes with the state still `running`.
  4. The example line `a release for other-plan is already running` is the POST's 409 `detail`, not a GET `message`. The GET `message` is the run's last log lines, or the "ended while no board observed it" text. Move the example to the POST case or replace it with a real GET message.
  Also fix two statements: the no-board failure does not print "a `Refused` message" (read what `plot-deliver.sh --release` and its bundle actually print on stderr and in the `summary:` footer, and quote that), and the "back-to-back calls are safe" paragraph gives the wrong reason (per-slug logs and state files, plus the per-slug `already-running` guard, are the reasons; re-read `handleRelease` for the order of the guard and the log truncation).
- **`skills/plot-deliver/SKILL.md`, the `tracker=` table (about lines 462-471).** Add rows for `already` and `unreachable`. `TrackerWriteOutcome` in `packages/domain/src/rules/issue-status.ts` is `written | already | no-target | unreachable | unaskable | failed`, and `noTransitionOutcome` splits the two: `already` means the issue already holds the wanted status (compared without regard to case), `unreachable` means no offered transition reaches the wanted status. State `unreachable` in those terms. Do not claim the status exists: it covers a status the workflow lacks. The line saying `plan-state=` "takes the same values as `tracker=`" is wrong; read `plot-plan-state.sh`'s bundle for the words it prints and list them.
- **`skills/plot/scripts/plot-issue-status.sh`, header lines 3-6.** The per-write word list and the `summary: tracker=<…>` list are the old set. Replace both with the six words above plus `none` on the summary line and `skipped` on the per-issue lines. This is a comment change in a launcher-class script; it adds no command.

### Decisions the plan settles — do not re-derive them

- **`unreachable` is described as "no offered transition reaches the wanted status".** The alternative, "the status does not exist in the tracker", is false: a status can exist and still be unreachable from the issue's current state. `WORST_LAST` ranks `unreachable` worse than `no-target` for that reason. Write the definition the code states.
- **The two `ReleaseSkipReason` members that are never produced stay out.** `packages/domain/src/rules/issue-status.ts:104` is a code finding, and it changes no output. The plan leaves it out; do not touch the domain.
- **The MEDIUM finding "an unknown word reads as `written`" is already fixed on `main`** (`tracker-jira.ts` matches `written` exactly and fails any other word). Do not document it as open.
- **Describe the code on `main` when you start, not the code in this brief.** The `Release run` slice changes what `releaseStatus` returns for a run whose board died. Read `release.ts` and `board-run.ts` on `main` before you write the `failed` and `unknown` wording, and quote the message the code builds.
- **Carried-over rules:** absent is not false, and read the exit code, not the emptiness — the poll text must branch on the HTTP status and the `state` word, never on an empty body. A skill states behaviour with a subject and a verb (see `~/.claude/CLAUDE.md` Writing): write the POST statuses and GET states as a table, one row per word.

### Done when

The plan's `## Done when` list for this slice is the specification: `pnpm test` parses every skill, and `./scripts/check-*.sh` pass. Lift two checks that a careless edit passes without:

- Every word you add to a table exists in the code. Grep each one in `packages/` and `skills/plot/scripts/` before you commit (`already`, `unreachable`, `unknown`, `already-running`). A word invented in prose passes every gate here.
- A skill's `## Model Guidance` table and `metadata.version` stay as they are. Do not edit versions by hand. Add a changeset instead, with the description first and the `bumps:` block last:

```markdown
---
'plot': patch
---

The description, 20 characters or more.

<!--
plan: docs/plans/2026-12-03-a-stopped-release-leaves-a-record.md
bumps:
  skills:
    plot-release: patch
    plot-deliver: patch
    plot: patch
-->
```

Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. List no full suite, and do not run `test:e2e`.

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice touches one `.sh` file, `plot-issue-status.sh`, for its header comment only. A comment is not a command, so the count does not move. If your change adds a command line, remove an equal number elsewhere in the same change.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves), which records `→ #<number>` in the plan. Never edit the plan by hand and never run `gh pr create`. Push the first real commit as soon as it exists. Commit with `plot-release: <description>` or `plot-deliver: <description>`, per the repo's commit convention.

### Scope guard

This branch owns `skills/plot-release/SKILL.md`, `skills/plot-deliver/SKILL.md`, `skills/plot/scripts/plot-issue-status.sh` (header only), the README row of a skill if its description changes, and one new `.changeset/*.md`. It owns no file under `packages/` and no plan file.

The other branches of the plan are `bug/a-stopped-release-finish-leaves-a-record` (#3863, `release-finish.ts`, `passkey.ts`, the record store, the unbooked-release row) and `bug/a-board-restart-frees-a-plan-release` (#3868, `release.ts` and its tests). Both merge before this slice starts, so no collision is expected.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
