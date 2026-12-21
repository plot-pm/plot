## Implementation brief — one-person-one-agent-path (slice: Init speaks to one person)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on main
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `bug/plot-init-speaks-to-one-person` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the repository's PR review (`Review required since` applies)

This slice runs after `bug/plot-init-starts-the-board-like-plot-board` (#4365) and before `bug/an-approved-plan-holds-one-approval-record`. Slices of one plan run one after another, so nothing else of this plan edits init while this branch is open. Check `git log origin/main -- skills/plot-init/SKILL.md packages/domain/src/rules/adoption.ts` for the previous slice's merge before you start: both files change in both slices.

### What to build

Stop 2 of the measured path (#4352, `docs/internal/path-measurements/2026-12-21.md`): a person with one repository and one Claude Code session ran `/plot-init` and met three things that belong to running several agents. Init wrote `Worktree root: .worktrees`, appended a `.gitignore` entry commented "The dispatch worktrees, gathered here by the `Worktree root` key …", and asked "Install the post-commit commit record? The new `Worktree root` key means several desks may write to one plan estate." The person had to answer a question whose reason does not apply to them, in words the 3.2.0 README does not explain ("dispatch", "desks", "plan estate").

Make init write and ask only what a single person's path uses. Where the repository shows no signal for several agents, init writes no `Worktree root` key, appends no worktree `.gitignore` line, and does not offer the commit record. Where the signal is present, init offers all three exactly as it does today. The mechanism, on the layering rule (`CLAUDE.md`, *The Layering Rule*):

- **The domain decides.** `composeAdoption` (`packages/domain/src/rules/adoption.ts`) pushes the `Worktree root` key unconditionally (`keys.push({ key: 'Worktree root', value: root, … })`, with `root` defaulting to `DEFAULT_WORKTREE_ROOT` when `answers.worktreeRoot` is empty) and returns `ignoreLine: ignoreLineFor(root)`. Change it so an empty `worktreeRoot` writes no key and returns `ignoreLine: ''`, and a non-empty one behaves as today. The signal is a reading, so it enters the rule as a value, not a port: the domain takes readings as values (`CLAUDE.md`, *A note on shape*).
- **The skill reads the signal and proposes.** `skills/plot-init/SKILL.md` step 2 (the "worktree root" bullet, near line 132) proposes `.worktrees` unconditionally today. It proposes only where the probe or `git worktree list` shows the signal below, and it puts `worktreeRoot` in the answers file only then. Step 3's sentence "An empty `worktreeRoot` takes `.worktrees` with the matching `.gitignore` line" (near line 576) becomes "an empty `worktreeRoot` writes no key and no ignore line".
- **The commit-record offer** (step 4's table row "Repo dispatches agents (a `Worktree root` key, or `.plot/agents/`)", near line 711) keys on the same signal. Today the key init itself just wrote satisfies the row, which is why every adoption asked. With no key written, the row fires only on the real signal.

### Decisions this brief settles — do not re-derive them

**Writing no key does not move where desks go.** `deskRoot` (`packages/domain/src/rules/desk-root.ts:22,70`) answers `<repo>/.worktrees` when the key is absent, and `excludeDeskRoot` (`packages/board/src/server/agent-log.ts:291`) writes the exclusion to `.git/info/exclude` where the board creates a desk. So a single-person repository that later starts a desk still gets a working, ignored location with no key and no `.gitignore` line. Do not add a fallback that writes the key later and do not change `deskRoot`. The plot-init README (`skills/plot-init/README.md:234`) already states the absent-key default; read it and keep it true.

**The key and the ignore line stay one decision.** The guardrail "Never write the `Worktree root` key without the matching ignore line" (`SKILL.md:955`) holds in both directions: no key means no line, a key means the line. A test must hold the pair, because either half alone is the defect that guardrail exists for (`test/reconcile/init-worktree-root.test.ts` header).

**The signal is a reading of the repository, never of the person.** Do not ask "do you run several agents?": the issue's expected line is that init writes only what the path uses, and a question whose answer the repository already shows is the wrong shape. The issue names two signals: **an existing worktree root** and **an installed extension that reads the key**. Take, in this order, (1) a `Worktree root` key, which is moot on first adoption and relevant on a re-run; (2) `git worktree list` naming a worktree besides the main one, whose location the existing proposal logic already reads (`SKILL.md:135-145`, where the proposal then follows that location rather than `.worktrees`); (3) `.plot/agents/` present, the signal the commit-record row already uses. For the installed extension, find how the board decides an extension applies (`applicableRoots` and `loadAndStartExtensions`, #4357's slice `bug/the-board-respects-a-turned-off-extension`) and reuse its reading, or leave this signal out and say so in the PR body. Do not invent a second reading of `enabledPlugins`.

**Absent is not false.** Where the probe cannot read `git worktree list` (not a git worktree, git missing), the answer is "no signal", which writes no key. That is the safe direction here because the default still resolves; the reverse (writing the key from an unreadable answer) is the defect this slice removes.

**Do not rewrite the text init writes when the signal is present.** The `.gitignore` comment in `plot-write-config.sh` (near lines 209-211) and the commit-record question keep their words for the several-agent case: the issue's last sentence says "with the signal present, it still offers them". The issue's phrase "every text init writes or asks uses the README's words" is checked here against what a single person sees, which after this slice is none of the three. Do not edit `plot-write-config.sh`: `scripts/check-shell-lines.sh` refuses growth in shipped shell, and the rule (the domain) already decides what the script writes through `ignoreLine`.

**The unattended path needs no new line.** Step 2 already stops under `PLOT_UNATTENDED=1` with one `PLOT-UNASKED` line that covers the whole proposal (`SKILL.md:150-155`). The commit-record offer keeps its own `PLOT-UNASKED` line (`SKILL.md:736`). Add none.

**Rules carried over unchanged.** Adoption is additive and moves nothing (`SKILL.md:959`): a repository whose worktrees already live elsewhere keeps its convention. Read the exit code of `git worktree list`, not whether its output is empty. Only `/plot-init` writes `.gitignore`, and only appended, only on a confirmation.

### Done when

The plan's `Tests` line for this slice is the specification: a fresh single-person repository gets none of the three; a repository with an existing worktree root gets them. Fails first: run the new tests against the merge base and record that run's failure in the PR body.

Assertions that exist because a naive implementation would pass without them:

- **The three are held together, in a fresh repository.** Run adoption on a repository with one worktree and no `.plot/agents/`. Assert the written config has no `Worktree root` line, `.gitignore` gains no line naming a worktree root, and the commit-record question is absent. A test that checks only the key passes while the ignore line still lands (`composeAdoption` returns `ignoreLine` separately from `keys`).
- **The `.gitignore` is byte-identical.** Compare the file before and after, not whether a pattern appears. It catches a comment written with no line.
- **The signal still offers all three.** A repository with a second worktree (create it with `git worktree add` in the test) gets the key at that worktree's location, its ignore line, and the commit-record offer. A test run only on the fresh repository passes when the offer is deleted outright.
- **A fresh repository gets no key and the default still resolves.** After adoption, `plot-desk-root.sh` (or `deskRoot` with `configured: ''`) answers `<repo>/.worktrees`. It catches a change that removes the key and breaks the desk lookup.
- **The existing tests flip, and the flip is the fails-first.** `packages/domain/test/adoption.test.ts` (the describe "composeAdoption — the worktree root and its ignore line", near line 656), `packages/board/test/unit/adopt.test.ts` (near line 186, `ignoreLine` `.worktrees/`) and `test/reconcile/init-worktree-root.test.ts` assert today's default as the proposal. Update each to the new rule and keep their assertions about the pair. `test/reconcile/init.test.ts` and the other init tests (`init-agent-commands.test.ts`, `init-board-offer.test.ts`, `init-stack.test.ts`) must pass unchanged where they do not touch the key; if one of them reads the written config for `Worktree root`, say which in the PR body.
- **The skill text and the rule agree.** `init-worktree-root.test.ts` reads both, so a changed SKILL.md sentence without the rule change (or the reverse) fails it.

Plus the repository gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`.

- The slice touches no `.sh` file. If you find you must, `scripts/check-shell-lines.sh` refuses growth: pay for it in the same change or write the rule in the domain and ask it through a bundle.
- The shipped bundles under `skills/plot/scripts/board/` (`plot-adopt.mjs` among them) are generated. Do not commit a rebuild (`scripts/check-no-bundle-diff.sh`); run `pnpm build:board` only to test.
- New functions are arrows. Docs for exports are factual TSDoc: what it does, its parameters, what it returns. Reasoning goes in the commit message, with the measurement: *a fresh single-person repository got `Worktree root`, a worktree `.gitignore` entry and a commit-record question, 2026-12-21*.
- `skills/plot-init/README.md` (the worktree-root section, lines near 218-249) states the old default. Update it with the SKILL.md change. Run `./scripts/check-agents-md.sh` only if you touch `CLAUDE.md`, which this slice does not.
- Where the skill changes a step, update its Model Guidance table if the step's tier changes. The probe-reading step stays Small.
- No changeset: the one changeset of this plan, `'plot': minor`, belongs to `docs/the-readme-leads-with-the-path`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Close #4352 in the PR body.

### Scope guard

This branch owns: `packages/domain/src/rules/adoption.ts` and its test, `packages/board/src/server/entry/adopt.ts` and `packages/board/test/unit/adopt.test.ts` where the answers or the readings change, `skills/plot-init/SKILL.md` (the worktree-root proposal, step 3's empty-answer sentence, step 4's commit-record row), `skills/plot-init/README.md`, `test/reconcile/init-worktree-root.test.ts` and any init test that asserts the old default.

It does not own: `plot-write-config.sh` (it writes what the rule decides), `deskRoot` and the board's desk code, init's board step (`bug/plot-init-starts-the-board-like-plot-board`, the slice before this one), the agent command and settings steps (merged), `.gitignore` entries other than the worktree root's (`bug/plot-init-ignores-the-runtime-state`, #4360, a later slice of this plan adds the runtime-state paths to the same write: expect to rebase over it, and do not widen this slice to cover it), and the plan template (`bug/an-approved-plan-holds-one-approval-record`). Other plans in flight (`the-board-sorts-and-tiers-its-rows`, `the-board-refuses-what-it-cannot-prove`, `delivery-and-the-bundle-leave-no-residue`) touch the board's cards and delivery, not init.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
