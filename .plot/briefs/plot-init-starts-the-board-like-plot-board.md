## Implementation brief — one-person-one-agent-path (slice: Init starts the board like plot-board)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on main
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `bug/plot-init-starts-the-board-like-plot-board` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** the repository's PR review (`Review required since` applies)

This slice runs after `docs/the-30-minute-path-is-measured` (merged, #4358) and before `bug/plot-init-speaks-to-one-person`. Slices of one plan run one after another, so nothing else of this plan edits init while this branch is open.

### What to build

Stop 1 of the measured path (#4351, `docs/internal/path-measurements/2026-12-21.md`): both measured runs answered yes to "Set up the board and start it now?" and ended with no board. Another checkout's board held port 7777 (run 2: 7777 and 7778). `plot-board-offer.mjs` started its board through `plot-boardctl.sh --start`, which refused with `it serves ANOTHER checkout … Use --port N for a second board`, and the entry's second attempt asked the same question and got the same refusal. In run 1 the person's next command, `/plot-board --start`, got a board on 7778, because the agent read that refusal and passed `--port N`. That judgment is what init lacks.

Make the entry do what that agent did: where the port the start would use is held by another checkout's board, start this checkout's board on a free port and print its URL. The mechanism, on the layering rule (`CLAUDE.md`, *The Layering Rule*):

- The entry (`packages/board/src/server/entry/board-offer.ts`) is the controller. It reads the start's answer and asks the domain what that answer calls for.
- The domain (`packages/domain/src/rules/board-offer.ts`) decides. Add the question "does this refusal name another checkout's board" as a rule over the start's output, and keep `boardStartVerdict` and `BOARD_START_ATTEMPTS = 2` as they are: a start on another port is a second call of the same attempt, not a third attempt.
- The `BoardControl` port (`packages/domain/src/ports/board-control.ts`) takes the port: `start(port?: number)`. The adapter (`adapters/board-control/board-control-shell.ts`) passes `--port N` to `plot-boardctl.sh --start`, and picks the free port by binding port 0 on 127.0.0.1 and releasing it. No script is reached outside an adapter.
- `plot-boardctl.sh` needs no new behaviour. `--start --port N` already starts a second board and records its pid in this checkout's pidfile.

### Decisions this brief settles — do not re-derive them

**The slice text says "runs the start route `/plot-board --start` runs", and that route does not pick a free port.** Read `plot-boardctl.sh:400-413`: a port held by another checkout's board ends in `Use --port N for a second board` and exit 1. `skills/plot-board/SKILL.md` step 4 makes the choice a judgment by the agent. So "the same route" means the same script call with a port the entry chose, not a call to a script that already does it. Do not look for a free-port mode in the script and do not add one: `check-shell-lines.sh` refuses growth in shipped shell, and the domain plus the adapter is where the target for scripts points (`the-shell-shrinks-into-the-domain`).

**Pick the port in the adapter, with `PORT=0` kept out of it.** The server accepts `PORT=0`, but `plot-boardctl.sh` proves a start by fetching `/api/board` on the port it holds, so a port the OS chooses after the fetch target is fixed cannot be proved. Bind, read the number, release, pass it. The window between release and bind is a race of milliseconds; the proof by `/api/board` catches a loss, and the second attempt picks again.

**Only a board that serves another checkout earns a new port.** A port held by something that answers no `/api/board` (the existing test `init offer: a port held by a foreign process…`) keeps its refusal, its status text and its `Retry:` line: whose process it is cannot be told, and moving past it hides a fault. A port held by this checkout's own board is reused: `plot-boardctl.sh` already exits 0 with `nothing to do` and the URL. Neither case changes.

**The rule applies to the port the start would use, whether the key or the default gave it.** The issue says "default port", but no test may go near 7777 (`test/reconcile/init-board-offer.test.ts` header: an operator's board holds it), so the test declares a `Board port` and holds it with a second board. A declared key held by another checkout's board moves to a free port for this start too, and the output says so. The key is not rewritten: writing config the person was not asked about is what `/plot-init` refuses everywhere else.

**The result is a URL, and the person gets the port to ask about.** The entry's `Board:` line already carries the URL from the start's output (`startedUrl`, first `http://localhost:<port>` in it). Where the port is not the declared one, add one line naming `--port <N>`, because `/plot-board --status` and `--stop` read the key and the default and answer about the other checkout's board without it. Making `--stop` and `--status` find the port themselves is slice `bug/the-board-stop-reads-its-own-port` (#4356), later in this plan: do not change `plot-boardctl.sh` here.

**Rules carried over unchanged.** Exit 0 is not evidence: the running board answering `/api/board` is (the entry's own header says so). Never stop a board this checkout did not start. Under `PLOT_UNATTENDED=1` the entry starts nothing and prints the `PLOT-UNASKED:` line. Absent is not false: where the refusal text cannot be read, the rule answers "not another checkout's board", never the reverse.

### Done when

The plan's `Tests` line for this slice is the specification: with 7777 (here: the declared port) held by another checkout's board, init answering yes ends with this project's board answering `/api/board` on a free port. Fails first: run the new tests against the merge base and record that run's failure in the PR body.

Assertions that exist because a naive implementation would pass without them:

- **`server.repo` of the new board is this checkout's root.** A test that fetches `/api/board` and checks only that columns exist passes against A's board on the held port. The new board must answer on a port other than the held one and name B's root.
- **A's board is still running, and still serves A.** Assert A's pid is alive and A's `/api/board` still names A's root after the run. It catches an implementation that stops the holder to take the port.
- **The `Board:` line carries the chosen port, not the held one.** It catches a URL built from the key.
- **A second yes with the board already running reuses it.** One board for B, not two. It catches a retry that picks a new port after a success.
- **The existing foreign-process test still passes unchanged** (holder alive, `Retry:` printed, exit 1).
- **The rule has a domain unit test per refusal text**: another checkout's board, this checkout's own, a non-board holder, an empty reason. It reads `skills/plot/scripts/plot-boardctl.sh`'s sentence, so one test in `test/reconcile/` pins that sentence to the rule: where the script's wording changes, the test names both strings.

Plus the repository gates. Commit, then run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` config key run in CI, and a failure there comes back as a correction. Run no full suite and not `test:e2e`.

- The slice touches no `.sh` file. If you find you must, `scripts/check-shell-lines.sh` refuses growth: pay for it in the same change or write the rule in the domain.
- The shipped bundle `skills/plot/scripts/board/plot-board-offer.mjs` is generated. Do not commit a rebuild (`scripts/check-no-bundle-diff.sh`); run `pnpm build:board` only to test.
- New functions are arrows. Docs for exports are factual TSDoc: what it does, its parameters, what it returns. Reasoning goes in the commit message.
- `skills/plot-init/SKILL.md` step 6 (lines about "Where the board does not answer") and `skills/plot-init/README.md` state this behaviour: a start on another port is a second call, and the refusal still stops at a non-board holder. Update both. `packages/board/test/unit/board-offer.test.ts` and `packages/domain/test/board-offer.test.ts` hold the existing unit coverage.
- No changeset: the one changeset of this plan, `'plot': minor`, belongs to `docs/the-readme-leads-with-the-path`.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (`--draft` while the work moves), which records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Close #4351 in the PR body.

### Scope guard

This branch owns: `packages/domain/src/rules/board-offer.ts`, `packages/domain/src/ports/board-control.ts`, `packages/domain/src/adapters/board-control/`, `packages/board/src/server/entry/board-offer.ts`, their tests, `test/reconcile/init-board-offer.test.ts`, `skills/plot-init/SKILL.md` step 6 and `skills/plot-init/README.md`.

It does not own `plot-boardctl.sh` (#4356 changes it), `plot-board-probe.sh` (`bug/the-board-probe-prefers-its-own-install`, #4355), or init's proposal and offers (`bug/plot-init-speaks-to-one-person`, #4352). Those are later slices of this plan and run after this one. Other plans in flight (`the-board-sorts-and-tiers-its-rows`, `the-board-refuses-what-it-cannot-prove`, `delivery-and-the-bundle-leave-no-residue`) touch the board's cards and delivery, not init; check `git log origin/main -- packages/domain/src/rules/board-offer.ts` for a collision before you start.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
