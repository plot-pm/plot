## Implementation brief — one-person-one-agent-path (slice: Plan state without hand steps)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on `main`
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `bug/plan-state-leaves-no-hand-step` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** PR review, per the plan's `Review: pr`
- **Ordering:** no slice above it waits on it, and it waits on none. `bug/delivery-moves-the-dated-active-link` (#4253) sits below it and touches the delivery link rule; this slice must not edit that rule.

### What to build

Issue #4249 lists four hand steps that a single person with one agent hits between plan commands. The slice makes each one a command's own work, or a named finding, so the five-step path needs no `sed`, no `gh pr ready` and no hand `/plot-deliver` lookup. The issue gives its gap ids (G002, G003, G009, G023) from a pilot's own log; they are not in this repository, so read the issue text, not the ids.

| Hand step in #4249 | State on `main` at `8fe5233f9` | What this slice does |
|---|---|---|
| G009: `plot-approve` refuses a draft plan PR, no step marks it ready | Already fixed in code: `approve.ts:1400-1406` readies an open draft PR and merges it; `skills/plot-approve/SKILL.md` lines 102, 120 and 247 already say so after #4325. | Nothing to build. Add one contract test that approving a draft plan PR readies it, only if `test/reconcile/approve-entry.test.ts:343-350` does not already assert it for both attended and unattended runs. Do not reopen the decision (jwloka, 2026-12-19). |
| G023: `plot-open-pr.sh` refuses a plan-less `infra/` branch | Open. `openSlicePr` (`packages/domain/src/rules/slice-pr.ts`, `openSlicePr`) answers `plan-unknown` for any branch no plan names; nothing exempts `infra/`. | Build it. `infra/` is one of this repository's configured `Branch prefixes`, and a config change has no plan. Accept a plan-less `infra/` branch **with a stated reason**: the refusal path takes a reason argument, the PR body carries it, and a branch with no reason still refuses `plan-unknown`. The `infra/` match reads the `Branch prefixes` config through the existing readings, not a literal in the rule. |
| G002: a plan stays Approved after its implementation PR merged, until a hand `/plot-deliver` | Reconcile section 2 (`plot-reconcile-scan.sh`, "Merged-but-not-delivered") already names such a plan and prints `/plot-deliver`. | Measure first. Run the scan in a sandbox with an Approved plan whose slice PR merged and check the finding prints the command. If it does, add the contract test that pins it and stop. If a case reads as clean (a squash-merged branch with the ref deleted is the one the section's header comments measured), fix that case. Do not make a command deliver on its own: delivery is a controller action, and the master agent rule forbids any other route. |
| G003: reconcile does not flag a Draft plan whose Changelog is already on `main` | Open as far as the scan's section list shows: no section names it (`grep` for a Draft-on-default-branch finding returns nothing). | Build it, scoped as follows. A plan whose `State:` reads `Draft` while its file sits on the default branch and its slice PRs have merged is drift. The scan reports it with a `fix:` line naming `/plot-approve <slug>` or `/plot-deliver <slug>`, whichever the plan's reading calls for. Put the rule in the domain and ask it through a bundle (see below). |

G003's wording in #4249 ("whose Changelog is already on main") is the pilot's own and is loose. The reading above is the measurable one. If the sandbox measurement shows the issue meant a different case, report it as a question in the PR body rather than guessing; do not widen the finding past a plan the domain can state in one sentence.

### Settled decisions — do not re-derive them

**The decision lives in the domain, and the scan asks it.** The scan is bash. `docs/shell-and-domain.md` and the CLAUDE.md section "A Shell Script Asks The Domain" settle it: a script that runs once per operator command calls a bundle; a script that runs in a loop over many plans may duplicate the rule, and a corpus test then holds the pair. The reconcile scan loops over every plan, so a new finding there is a declared duplicate under `packages/domain/corpus/` with a comparison test, or a call to an existing bundle. Pick the bundle route if an existing `plot-ask.mjs` question or the board's drift reading already answers it; check `rules/` for a plan-phase-against-default-branch reading before writing a second one.

**The shell pays in lines.** `scripts/check-shell-lines.sh` refuses a PR whose shipped shell under `skills/` is longer than at its merge base. A new finding in `plot-reconcile-scan.sh` that adds lines must remove an equal number elsewhere in the same change. The gate counts commands, so joining statements with `;` or `&&` is not a payment, and there is no override. Writing the rule in the domain and calling the bundle is the cheapest route.

**`plot-open-pr.sh` stays a performer.** Its header says "the domain decides, this performs" and that it states no refusal of its own. The `infra/` acceptance is a change to `openSlicePr` and its readings, not an `if` in the script. `plot-host.sh pr-create` stays the only host call; the script never names `gh` or `bb`.

**Absent is not false.** An unreadable plan or an unread PR list is `unknown` and never "no finding". Read the exit code, not the emptiness of stdout.

**Four refusals stay four.** `plan-unknown`, `slice-unnamed`, `pr-exists` and `branch-empty` are measured refusals (`openSlicePr` TSDoc). Do not add a fifth reason name unless the `infra/` case needs one; if it does, add it to `SlicePrRefusalReason` and to the test that lists them.

### Done when

The plan's slice is the specification: plan state, reconcile and open-pr finish what they start, so the single-agent path needs no hand step between them (#4249); its tests fail first, with one contract test per hand step in #4249 that shows the command completes it. Assertions that exist because a naive implementation would pass without them:

- **`infra/` with a reason opens; without a reason it refuses.** A test that only checks the accepted case passes an implementation that exempts every plan-less branch. Assert `plan-unknown` for `infra/x` with no reason, `plan-unknown` for `feature/x` with a reason, and a PR body that carries the reason for `infra/x`.
- **The prefix comes from config.** Assert with `Branch prefixes` set to a list without `infra/` that the branch refuses, so a literal `infra/` in the rule fails.
- **G003's finding names the right plan and no other.** Assert it for a Draft plan on the default branch with merged slices, and assert it is silent for a Draft plan on an idea branch only, for a Draft plan whose slices have not merged, and for an Approved plan. Without the silent cases a rule that flags every Draft plan passes.
- **G002 pins the squash-merge case.** The host's `mergedAt` answers, not ancestry (CLAUDE.md, "One Answer To Did This Land"). Assert a plan whose branch ref is deleted and whose PR merged is named.
- **Every hand step has one test that fails on the merge base.** Run the new tests against `origin/main` first and record that run in the PR body; the plan names it as the fails-first proof. A test that passes there is the G009 and G002 case: say so in the PR body and keep it as a pin, not as a fix.

Plus the repo gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints; the suites in the `CI suites` config key run in CI and a failure there comes back as a correction. Do not run `test:e2e` locally. The slice touches `.sh` files, so `scripts/check-shell-lines.sh` applies: pay for growth in the same change. Write functions you add or rewrite as arrows, and write TSDoc that states what an export does, its parameters, its result and how it fails, with no history of the decision. Add one changeset (`'plot': patch`, description first, the `bumps:` block last, `plot-reconcile: patch` and `plot-idea: patch` inside it for the skills whose text changes); the README slice owns the `'plot': minor`. Do not commit a rebuilt `board-server.mjs` or any other generated bundle. A new script gets a row in `skills/plot/scripts/README.md`.

### Bookkeeping

Open the PR with `../plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Put "resolves #4249" in the PR body, and name in it each of the four hand steps with the word `built`, `pinned` or `already fixed`.

### Scope guard

This branch owns `packages/domain/src/rules/slice-pr.ts` and its test, `packages/board/src/server/entry/slice-pr.ts`, `skills/plot/scripts/plot-open-pr.sh`, the reconcile section it adds to `skills/plot/scripts/plot-reconcile-scan.sh` with its test in `test/reconcile/scan.test.ts`, and the `skills/plot-reconcile/` and `skills/plot-idea/` text that describes them.

It does not own `skills/plot-approve/SKILL.md` (G009 is closed there by #4325), the delivery link rule (`bug/delivery-moves-the-dated-active-link`, #4253), the board's cards (`bug/the-board-shows-an-unpushed-plan`, merged), or `skills/plot-init/` and its settings (`bug/the-agent-settings-name-their-scripts`, merged as #4338). Not verified at dispatch: list open branches with `git ls-remote --heads origin` before the first push and check none of them changes a file this slice owns.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
