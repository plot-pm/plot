# Docs map

This map lists every reader-facing file of Plot with its audience and its one topic. `test/reconcile/docs-map.test.ts` computes the reader-facing set from the tree and compares it with the first column of the table below. A reader-facing file that has no row fails the test, and so does a row whose path does not exist.

The audiences are:

- `reader` — a person who uses Plot with their coding agent.
- `operator` — a person who sets Plot up for a repository: its keys, its apps, its CI and its unattended runs.
- `contributor` — a person who changes Plot itself.

## Reader-facing files

| Path | Audience | Topic |
|---|---|---|
| [README.md](../../README.md) | reader | What Plot is, who it is for, and the way in: install, the lifecycle, configuration and the skill list |
| [docs/README.md](../README.md) | reader | The index of the documentation under `docs/` |
| [docs/adoption-guide.md](../adoption-guide.md) | reader | Every step from the plugin install to the first release, each with a `Do:` and a `Check:` line, including the review gate and a Bitbucket repository |
| [docs/automation-spectrum.md](../automation-spectrum.md) | operator | For each station from an approved plan to a release, how a person runs it and the `## Plot Config` keys that change it |
| [docs/plot-in-the-pipeline.md](../plot-in-the-pipeline.md) | operator | The three layers of a delivery pipeline, the layer Plot owns, and the hand-off contracts on either side |
| [docs/review-status-rollout.md](../review-status-rollout.md) | operator | The one-time setup of the `plot/review` required check: the GitHub Apps, their keys, the branch ruleset and the `plot/main` check |
| [docs/definition-of-done.md](../definition-of-done.md) | contributor | What "done" means for a change to Plot: the items CI gates and the items the author and the reviewer uphold |
| [docs/shell-and-domain.md](../shell-and-domain.md) | contributor | When a shell script calls a rule in `packages/domain`, where the call goes, and how a test holds a declared duplicate |
| [docs/board-domain-model.md](../board-domain-model.md) | contributor | The board's entities, their relations, the phase and wave constraints, and who owns each status |
| [docs/board-entity-properties.md](../board-entity-properties.md) | contributor | An inventory of the properties the board's entities carry, measured on 2026-08-23 |
| [docs/domain/card-grammar.md](../domain/card-grammar.md) | contributor | The card grammar: the five facets, the three sections and the vocabulary every board card follows |
| [docs/domain/desk-root.md](../domain/desk-root.md) | contributor | The desk root: the directory under which Plot creates agent worktrees and writes its action records |
| [docs/domain/merge-subject.md](../domain/merge-subject.md) | contributor | The merge subject: how a host's merge commit subject settles a slice and why no destructive decision reads it |
| [docs/domain/model/README.md](../domain/model/README.md) | contributor | A TLA+ model of four Plot protocols (booking, hand merge, claim, crash rerun) and its findings |
| [skills/plot/MANIFESTO.md](../../skills/plot/MANIFESTO.md) | contributor | Plot's design principles and the checklist every design decision passes |
| [skills/plot/README.md](../../skills/plot/README.md) | contributor | The hub skill's developer notes: its structure, roles, test runs, known gaps and planned improvements |
| [skills/plot/intro-to-using-plot.md](../../skills/plot/intro-to-using-plot.md) | reader | A walk through the lifecycle once, end to end, with the command for each step |
| [skills/plot/docs/quickstart.md](../../skills/plot/docs/quickstart.md) | reader | The prerequisites, the install and a first plan in six numbered steps |
| [skills/plot/docs/unattended.md](../../skills/plot/docs/unattended.md) | operator | How a skill behaves under `PLOT_UNATTENDED=1`, when nobody can answer its question |
| [docs/releases/](../releases/) | operator | The release checklists that `/plot-release` writes, one per release |

## Files outside the set

The test does not walk these files, and the map gives them no row:

- `skills/*/SKILL.md` — agent files. The skill loader reads their front matter. `skills/plot/SKILL.md` loads `skills/plot/intro-to-using-plot.md` as the human tutorial.
- `skills/plot/changelog.md` — the dated history of the hub skill.
- `skills/*/README.md` other than `skills/plot/README.md` — developer notes beside each skill.
- `docs/internal/`, `docs/plans/`, `docs/sprints/`, `docs/stories/` and `.plot/` — dated records.
- The files in `docs/releases/` — the directory has one row, because `/plot-release` adds a file every release. The test checks no file in it for HTML or links.

## Overlaps

Each overlap names the files that hold the same topic and the slice of the plan `the-docs-say-each-thing-once` that merges them into one home.

- **How to use Plot, step by step** — the README sections "Start here" and "Lifecycle", `docs/adoption-guide.md`, `skills/plot/intro-to-using-plot.md` and `skills/plot/docs/quickstart.md`. `docs/one-guide-walks-the-path` merges them into `docs/guide.md`.
- **How to install Plot** — the README section "Other ways to install", `docs/adoption-guide.md` ("Prepare the machine"), `skills/plot/intro-to-using-plot.md` ("Installing Plot") and `skills/plot/docs/quickstart.md` ("Install the Skills", "Other ways to install"). `docs/one-guide-walks-the-path` merges them into `docs/guide.md`.
- **What each command and each config key does** — the README sections "Skills", "Configuration" and "Which stacks Plot drives", and `skills/plot/docs/quickstart.md` ("Plot Config"). `docs/one-reference-lists-commands-and-keys` merges them into `docs/reference/commands.md` and `docs/reference/configuration.md`.
- **The one-line description of each command** — the `description` in each `skills/*/SKILL.md` front matter and the README's "Skills" table. `docs/the-skill-descriptions-say-what-each-command-does` makes them say the same.
- **How Plot sits beside CI, review and a release** — `docs/automation-spectrum.md`, `docs/plot-in-the-pipeline.md`, `docs/review-status-rollout.md`, the README section "Who merges, and who does not", and the tier-two steps of `docs/adoption-guide.md`. `docs/how-plot-fits-ci-and-review` merges them into `docs/how-plot-fits.md`.
- **Where each topic lives** — `docs/README.md` links each home once after the merges above. `docs/the-docs-say-each-thing-once` adds that check to the docs-map test.

`skills/plot/MANIFESTO.md` also has a "Lifecycle" section. No slice removes it: the plan's open question `question-manifesto-home` decides where the manifesto lives.
