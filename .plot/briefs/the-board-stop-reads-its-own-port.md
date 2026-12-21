## Implementation brief — one-person-one-agent-path (slice: Board stop reads its own port)

- **Plan (canonical):** `docs/plans/2026-12-19-one-person-one-agent-path.md` on `main`, slice `### Board stop reads its own port`
- **Approved:** 2026-12-19, jwloka, plan-PR #4306 merged
- **Branch:** `bug/the-board-stop-reads-its-own-port` (base: `main`)
- **Ends as:** one PR to `main`
- **Review of the code:** per repo convention (PR review; the Review app `plot/review` must pass before merge)

Slice order: no slice in this plan waits on this one, and this slice waits on none. `bug/plot-init-starts-the-board-like-plot-board` (#4365) changes the init side of the same start route; the two touch different files.

### What to build

`plot-boardctl.sh --stop` and `--status` ask the wrong port when a board runs on a port other than the default. Measured on 2026-12-21 (`docs/internal/path-measurements/2026-12-21.md`, #4356): `--start --port 7778` bound the project's board on 7778 because another checkout's board held 7777. A later `--stop` in that project read port 7777 (the `--port` flag, else the `Board port` key, else 7777), found pid 47965 there, and refused with "port 7777: pid 47965, which does not descend from 36938". The recorded pid (36938) holds 7778. The two facts can never agree, so the board cannot be stopped through the command.

The fix: `--start` records the port it bound beside the pid, and `--stop` and `--status` read that recorded port when `--port` is not given.

- Record the port in a second file, `.plot/state/board.port`, written next to `board.pid` at the same step (after `printf ... > "$pidfile"`). Keep `board.pid` a bare pid.
- Port precedence for `--stop` and `--status`: `--port N`, then the recorded port, then the `Board port` key, then 7777. For `--start` nothing changes: `--port N`, then the key, then 7777. Never read the recorded port in `--start`.
- Remove `board.port` wherever the script removes `board.pid` (the failed-start path and the end of a successful `--stop`). A `--stop` refusal leaves both files, because they are the evidence for a second attempt.
- `--status` names the port it asked and where it came from (flag, record, key or default) so the person sees why it asked that port. Keep the existing `port: <N>` line shape; tests match `^port <N>: pid \d+ listening`.
- Update the three prose owners of the behaviour in the same change: the header comment of `plot-boardctl.sh`, `skills/plot-board/SKILL.md` (the `--port` row at line 43 and the `--stop` section) and `skills/plot-board/README.md`, plus the `plot-boardctl.sh` row in `skills/plot/scripts/README.md`.

### Decisions the plan settles — do not re-derive them

**Do not put the port in `board.pid`.** `recorded_pid` reads the file with `tr -dc '0-9'`, which would fuse a second number into the pid. `test/reconcile/boardctl.test.ts` and `test/reconcile/init-board-offer.test.ts` read `board.pid` as a bare pid, and `signalRecorded` (`own-process.ts`) signals it. A separate file changes none of them.

**Do not ask `lsof` which port the recorded pid holds instead of recording it.** The two-fact rule in the header exists so the port is an independent fact. A port derived from the pid would make the second fact a function of the first, and a recycled pid would then agree with itself. The recorded port is the port `--start` bound, and the listener on it must still descend from the recorded pid — the existing `descends_from` check stays as it is.

**Do not scan ports, and do not `pkill`.** The 2026-09-04 `pkill -f 'board-server.mjs'` killed an operator's board. A recorded port keeps `--stop` to one port and one tree.

**The flag still wins.** `--port N` is explicit, and the test 'port: --port N wins over the Board port key' guards the order. Place the recorded-port read after the flag loop, like the key read's neighbour, and keep the flag check (`port_from_flag`) as what decides it. A read placed before the flag loop inverts the order and the existing cases still pass, which is the trap that test's comment names.

**A recorded port with a stale pidfile is still reported.** `--status` reports `pidfile: <pid> (STALE ...)` and asks the recorded port; `--stop` refuses a stale pid as it does today. The record is evidence, never repaired by `--status`.

**Absent is not a value.** A missing, empty or non-numeric `board.port` reads as "no recorded port" and falls through to the key. It is not an error and is not port 0.

**Exit code, not emptiness.** The existing suite's rule stands: the bound port is the evidence, read back from the socket that answered (`boundPort`), never from `--start`'s exit code.

### Done when

The plan's slice line is the specification: `--start` records the port it bound with the pid, and `--stop` and `--status` check that port. Its test line says: fails first — board A on 7777 and board B on a free port, `--stop` in B's checkout stops B and leaves A, `--status` in B names B's port.

Assertions a naive implementation would pass without:

- **A is still answering after B's `--stop`.** Check `boundPort` for A's port after the stop, not only that B's is free. A fix that stops by pattern or by the default port would kill A and pass a "B is gone" check.
- **The test must not touch 7777.** This suite never goes near 7777, because an operator's board holds it. Stand A on `freePort()` and declare it as the `Board port` key of both sandboxes, so the default the script would ask is A's port. B starts with `--port <other free port>`. The failing-first state is then the real one: before the fix, `--stop` in B asks A's port and refuses.
- **`--status` in B prints B's port and says `serving THIS repository`.** Without the second half, a `--status` that merely echoes the recorded number and still asks nothing would pass.
- **`--port` still wins over the record,** and **a deleted or non-numeric `board.port` falls back to the key** — one case each.
- **The record is removed on a successful `--stop` and on a failed start,** and kept on a refusal.
- **Fails first:** run the new tests against the merge base of the script and record that output in the PR body.

Use the stand-in board (`standInBoard`, `reap`, `boundPort`, `NO_OTHER_ARTIFACT`) already in `test/reconcile/boardctl.test.ts`. The stand-in answers `/api/board` with `{server:{repo, port}}`, so two sandboxes give two different `repo` values. A second sandbox needs its own `sandbox('...')` call. Every test must reap what it starts; `scripts/owned-run.sh` fails a run that leaks a temp entry.

Plus the repo gates. Run `node skills/plot/scripts/board/plot-local-checks.mjs` before each push and run what it prints. The suites in the `CI suites` key run in CI, and a failure there comes back as a correction. Do not run `test:e2e` locally. Add a changeset under `.changeset/` (package `'plot'`, level `patch`, description first and the `bumps:` block last, `plot-board: patch` in it).

`scripts/check-shell-lines.sh` refuses a pull request whose shell under `skills/` is longer than at its merge base. This slice edits `plot-boardctl.sh`, so growth is paid for in the same change: remove shell elsewhere in `skills/`, or move the rule into the domain and ask it through a bundle. The gate counts commands, not lines: joining statements with `;` or `&&`, or folding `fi` or `done` onto the line before, is not a payment. The gate stores no number and has no override. `plot-boardctl.sh` has repeated `here=$(cd ...)`/`there=$(cd ...)` realpath pairs in `--status` and `--start`; a shared helper there is the obvious place to recover lines.

### Bookkeeping

Open the PR with `skills/plot/scripts/plot-open-pr.sh` (add `--draft` while the work moves). It records `→ #<number>` in the plan. Never run `gh pr create` and never edit the plan by hand. Push the first real commit as soon as it exists. Commit style: `plot-board: <description>`.

### Scope guard

This branch owns: `skills/plot/scripts/plot-boardctl.sh`, `test/reconcile/boardctl.test.ts`, `skills/plot-board/SKILL.md`, `skills/plot-board/README.md`, the `plot-boardctl.sh` row in `skills/plot/scripts/README.md`, and one changeset. It does not touch `skills/plot/scripts/board/` (generated bundles; `check-no-bundle-diff.sh` refuses a diff there) or `packages/`.

Other slices of this plan in flight touch other files: `bug/plot-init-starts-the-board-like-plot-board` (`plot-board-offer`, init's board step) and `bug/the-board-probe-prefers-its-own-install` (`plot-board-probe.sh`). `plot-boardctl.sh` calls the probe in `--start`; do not change the probe's output fields. `test/reconcile/init-board-offer.test.ts` reads `board.pid`; it must still pass unchanged.

If you find something the plan did not anticipate, report it rather than improvising outside scope.
