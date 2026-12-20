# What runs by itself

In Plot's planning core, nothing runs by itself. A person starts every station from an approved plan to a release, either with a command in a Claude Code session or with a button on the board. The board starts a Claude Code session only when a person presses a button whose command key is set. The approval of a plan and the approval of a release stay with a person.

This page names, for each station, how a person runs it, the keys that change what the station does, their defaults, and what Plot's own repository sets. Code names on this page are anchors: find each one by its text, because line numbers move.

## Plot by hand

Plot by hand needs the plugin and a `## Plot Config` section. A person writes plans, approves them, implements the slices or asks an agent to, merges the pull requests and cuts the release.

- Write and question a plan: `/plot-idea`, then `/challenge-the-plan` or `/plot-panel`.
- Approve it: `/plot-approve <slug>`.
- Prepare the work: `/plot-implement <slug>` writes the hand-off brief and records the start.
- Land it: a person merges each slice pull request.
- Finish it: `/plot-deliver <slug>`, then `/plot-release`.

The board is optional. It adds the once-per-repository `/plot-board-setup` (or the board question at the end of `/plot-init`), git 2.42 or later and Node 22.18 or later.

## The stations

| # | Station | A person does it | Keys | Default | Plot's own |
|---|---|---|---|---|---|
| 0 | Write and question the plan | `/plot-idea`, then `/challenge-the-plan` or `/plot-panel`; on the board, Create plan runs `/plot-idea` through `Idea command`, and Interrogate runs through `Interrogate command` | `Idea command`; `Interrogate command`; `Story command` for Create story | absent: each button refuses and names its key | all three set |
| 1 | Approve the plan | `/plot-approve <slug>`: the merge of the plan PR, an in-session go, or a ballot, as `Review:` in the plan says. The board-free approve command refuses a caller that runs with `PLOT_UNATTENDED=1` | `Plan PRs` bounds the review channels a repository allows; where `Shape gates` reads `disagree` or `all`, a plan whose author and juror shape letters disagree needs a named person from `People` (`shapeGatesOf`, `packages/domain/src/rules/shape-gates.ts`); `Approve command` makes the board's Approve button run `/plot-approve` in a session instead of the script | a person always; `Shape gates` absent reads as off; `Approve command` absent: the button runs the script | `Plan PRs: required`; `Shape gates: on`; no `Approve command` |
| 2 | Write the hand-off brief and start the work | `/plot-implement <slug>`; on the board, Write brief and Start work run it through `Implement command` | `Implement command`; `Agent settings` names the settings file the started session runs with | absent: the button refuses and names `Implement command` | `Implement command` and `Agent settings` set |
| 3 | Implement the slice | a person works the branch, or asks a coding agent to, and opens the pull request with `skills/plot/scripts/plot-open-pr.sh` | none | not a key | not a key |
| 4 | Review the slice pull request | a person reads the pull request. `/plot-approve` writes the `plot/review` status on a plan pull request where `Review app` is declared (`plot-review-writer.ts`); the planning core writes it on no other pull request | `Review app`; on Bitbucket `Review identity` | `Review app` absent: the reading of `plot/review` is unchecked (`docs/review-status-rollout.md`) | `Review app` set |
| 5 | Merge the slice pull request | `plot-ask.mjs merge <pr> <sha>` re-reads the head, the checks and the default branch, and merges pinned to `<sha>` or refuses by name (`handMergeAt`, `packages/domain/src/workflows/hand-merge.ts`) | `Merger app` decides the identity: declared, the Merger App merges; absent, the person's own `gh` identity merges. `Review app` adds a passing `plot/review` on the head to the conditions | the person's own `gh` identity | `Merger app` set; `Review app` set |
| 6 | Deliver the plan | `/plot-deliver <slug>` refuses while a slice pull request is open or unmerged | `Claim stale after` decides when a claim with no work reads as stale in `/plot-reconcile` | `Claim stale after` 24 hours | `Claim stale after: 24` |
| 7 | Prepare the release | `/plot-release`: the sprint gate, the RC tag, the checklist, and the changesets release PR (`RELEASING.md`) | `Release directory` names where the checklist goes | `docs/releases/` | not set |
| 8 | Approve and ship the release | the board's passkey button, or `gh pr merge --match-head-commit <sha>` on the release PR after `validate`, with no `--admin`. After the merge the release finish books the plans as Released, and the board's Book as Released button runs the finish again for a plan it missed | none: the board route needs a registered passkey, on the board's own `http://localhost:<port>` or on an `https://` origin that `PLOT_BOARD_ORIGINS` declares and that registered its own passkey with an enrolment code (`passkeySiteOf`, `passkey-origin.ts`) | a person always | not a key |

**`plot/review` with no `Review app`.** Where no `Review app` key is declared, and on Bitbucket without `Review identity: separate`, the reading of `plot/review` is unchecked and the status state passes through (`docs/review-status-rollout.md`). Any writer of the status then satisfies the merge, the operator's own account included.

**A person merges every pull request.** The planning core has no merge that runs without a person's command. An extension can add agents that run stations by themselves; this repository ships none, and an extension documents its own keys.

## Where a setting lives

A key is read in this order, and the first answer wins:

1. The `## Plot Config` section of `CLAUDE.md` or `AGENTS.md`, read through `skills/plot/scripts/plot-config.sh`.
2. The default in the code. An absent key reads as its default.

The other keys that the planning core reads describe the repository and the machine, and they move no station: `CI`, `Git host` and `Tracker` name the services Plot reads from, and the layout keys (`Plan directory`, `Sprint directory` and the like) name where the files are.
