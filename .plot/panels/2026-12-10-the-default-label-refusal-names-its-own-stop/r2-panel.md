# Panel round 2

- **Subject:** docs/plans/2026-12-10-the-default-label-refusal-names-its-own-stop.md (issue #2644, plan PR #4105), amended at `235dd9d7d`
- **Commitment:** `Position: proceed|amend|reject`
- **Reconcile:** `unanimous	amend	correctness,operator,factory-fit`

## Jurors

| Lens | Position | Evidence |
|------|----------|----------|
| correctness | amend | ran: the shipped `plot-old-label.mjs` with `start-default` (prints the `start` text), and a scratch copy of the stub's keyed `launchctl` arm (`bootout` exits 113, the job stays loaded); read: every citation against `origin/main` at `4f27712ec`; ran no contract test |
| operator | amend | ran: the tests at `fleetctl.test.mjs:2758` and `:3958` (both pass and print today's wrong advice); read: the refusal code, the stop and start paths, the stubs, the skill table and the plist |
| factory-fit | amend | ran: the tests at `:2758` and `:3958`, and `gh pr list` over open plan PRs (no collision); read: the stub source and the citations |

Round 2 rests on more than reading. Two jurors ran the existing tests, and one ran the stub arm the required test depends on.

## Agreement

All three jurors find the defect statement and the citations true on `origin/main` at `4f27712ec`, and all 8 round-1 amendments applied. All three find the four `[decision-*]` bullets sound. The operator juror withdraws its round-1 claim that the wrong `--stop` writes the stop marker: `plot-fleetctl.sh:1450` is the only write, after a confirmed unload, so `[decision-no-stop-marker]` stands.

All three find the same defect in amendment 4 as applied (`[decision-advice-runs]`): the required end-to-end test cannot pass on the existing stubs. In label-keyed mode `stubPlatform` answers "loaded" on every call, answers `bootout` with exit 113 and records nothing, so the printed `--stop` waits out its 30 s bound, prints `supervisor did NOT unload` and exits 1, and the next `--start` refuses `start-default` again. `stubUnload` unloads on `bootout` but answers "loaded" for every label, so the first `--start` refuses `start` and never reaches `start-default`.

## Disagreements

None on the position or the main finding. Single-lens notes:

- **Factory-fit alone:** `retire_old_label` sits at `plot-fleetctl.sh:631`, not `:632`.
- **Correctness alone:** the changeset's package must be `plot`, with `plot-fleet: patch` in its `bumps:` block; the second `--start` should assert that no `start-default` refusal appears and that `com.example.configured.plist` is filled, while exit 1 at the sandbox's guarded `bootstrap` is expected.
- **Operator alone, non-blocking:** the `start-default` refusal could say that the corrected stop also stops this checkout's dispatched agents.

## Shared blind spot

No juror ran the `--stop` then `--start` sequence end to end, because the stub it needs does not exist yet. The stub finding rests on one scratch run of the keyed arm and on reading. The slice's own run of the new test is the first proof that the advice works.

## Remaining amendments

1. Name the stub change the end-to-end test needs: an option on the label-keyed `stubPlatform` arm (for example `unloadOnBootout`) that makes `bootout` and `disable` of the keyed label write a record file and makes `print` answer 113 afterwards, documented in the merged JSDoc block, used through `startAndReadLabel` so the test still extends `:2758`. Run the printed `--stop` with `--wait 1` and assert the recorded `bootout gui/<uid>/com.plot-pm.fleetd`.
2. State what the second `--start` asserts: no `start-default` refusal in its output and a filled `com.example.configured.plist`; exit 1 at the sandbox's guarded `bootstrap` is expected.
3. Name the changeset shape: package `plot`, `plot-fleet: patch` in the `bumps:` block.
4. Correct the citation `retire_old_label` (`plot-fleetctl.sh:632`) to `:631`.
5. Optional: add one line to the `start-default` refusal that names the cost, that the stop also stops this checkout's dispatched agents.
