# The path eval leaves a held port to e2e

> The path eval's README names the two tests that cover a held board port and says why no eval session can test it, and the root README says what init does when another checkout's board holds the port.

## Status

- **State:** Draft
- **Type:** docs
- **Issue:** #4425
- **Review:** pr
- **Impl:** own branches

## Changelog

- The path eval's README names `test/e2e/path.test.ts` "path 1" and `test/reconcile/init-board-offer.test.ts` as the coverage for a held board port, and says why an eval session cannot see a held port.
- The root README's step 1 says that init starts the board on a free port where another checkout's board holds the declared one, as it has done since #4351.

<!-- Board impact: none. The change is in evals/path/README.md and README.md; no plan format, template, helper script or docs/plans layout changes. -->

## Motivation

#4425: the path eval cannot test a held board port. Slice `infra/the-path-eval-meets-the-measured-shapes` (PR #4423) built a held-port fixture on 2026-12-27 and removed it. With a listener on the reserved port, `plot-boardctl.sh --status` in the session printed `nothing listening`, and `--start` failed with `listen EPERM`. `claude plugin eval` writes the session's `settings.json` with `sandbox.network.allowedDomains: []`, and a project `.claude/settings.json` does not change that (`evals/path/README.md`, "The session's sandbox").

So no eval session can see a held port, whatever the fixture does. A reading that `run.ts` takes outside the session, as the board case does for `/api/board` (`evals/path/run.ts:352-354`), tests `plot-boardctl.sh`, not the session, and two tests already read that behaviour:

- `test/e2e/path.test.ts` "path 1: adopt — the board starts on a free port while another checkout's board holds the declared one" (`:180`) runs the adoption with a decoy checkout's board on the declared port, and asserts that the offer named another port.
- `test/reconcile/init-board-offer.test.ts` "init offer: a port held by another checkout's board starts this board on a free port and leaves the holder" (`:163`) asserts the `Board:` line names a free port, the board there serves this checkout, and the holder's board still runs.

The root README is stale on the same shape. `README.md:65` says "init does not try a free one (#4351)", and #4351 is closed: the two tests above show that init starts the board on a free port.

Decided with jwloka on 2027-01-02 from the three options #4425 names: leave the shape to `test/e2e/` and the manual measurement, and name that coverage in the eval's README.

## Design

### Approach

- `[decision-the-readme-names-the-coverage]` `evals/path/README.md` keeps the held-port item under "Shapes not built" and rewrites it to state three facts: the session sees no listener of another process, and cannot bind a port, because of `allowedDomains: []`; a wrapper reading outside the session would test `plot-boardctl.sh` and not the session; the shape's coverage is the two tests named in the Motivation, by file and test name. No case, scaffold or reading changes.
- `[decision-the-root-readme-says-free-port]` `README.md:65` says what init does now: where another checkout's board holds the declared port, init starts this board on a free port and names it on the `Board:` line, with `Pass --port <N> to /plot-board --status and --stop.` It no longer tells the person to start the board on another port by hand. The rewrite quotes the `Board:` line shape from `init-board-offer.test.ts:174` and the `Pass --port` line from `:180`, so the text matches what a person sees.
- `[decision-no-sandbox-request]` The plan files no request for a loopback setting in `claude plugin eval`. The two tests cover the behaviour, and the request would leave the item open on an outside tool.

### Kept behaviour

- Every path eval case, scaffold and reading in `evals/path/run.ts` is unchanged; only `evals/path/README.md` changes under `evals/`.
- `test/e2e/path.test.ts` and `test/reconcile/init-board-offer.test.ts` are unchanged; the README cites them and does not move them.
- `README.md:117`, step 3's `/plot-board --status` text, still tells the person to start with `--port <free port>` where the port serves another checkout, because that is `/plot-board`'s behaviour and not init's.
- `plot-boardctl.sh`'s refusal sentence "it serves ANOTHER checkout" stays the text the rule reads (`ANOTHER_CHECKOUT_REFUSAL`, `packages/domain/src/rules/board-offer.ts:73`).

### Open Questions

- [x] `[question-wrapper-reading]` Does a reading in `run.ts`, outside the session, add coverage? No: it would start `plot-boardctl.sh` against a held port with no session involved, which is what "path 1" and `init-board-offer.test.ts` already assert, and it would cost paid runs.

## Slices

### Held port coverage

- `docs/the-path-eval-leaves-a-held-port-to-e2e` — `evals/path/README.md` names the held-port coverage and the sandbox limit, and `README.md:65` says init starts the board on a free port

## Done when

- **Held port coverage:**
  - `evals/path/README.md`'s held-port item names `test/e2e/path.test.ts` "path 1" and `test/reconcile/init-board-offer.test.ts`'s free-port test by file and test name, and says why an eval session cannot see a held port.
  - `README.md:65` says init starts the board on a free port where another checkout's board holds the declared one, and its quoted lines match `init-board-offer.test.ts:174` and `:180`. `command grep -n '#4351' README.md` finds no "does not try a free one".
  - No file under `evals/path/` other than `README.md` changes, and the PR body says so.
  - A changeset is not needed: the change touches no skill and no package.

## Notes

- 2027-01-02: plan written for #4425. jwloka chose to leave the held-port shape to `test/e2e/` over a wrapper reading or a sandbox request. Writing it found `README.md:65` stale against the closed #4351.
