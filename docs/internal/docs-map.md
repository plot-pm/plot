# Docs map

This map lists every reader-facing file of Plot with its audience and its one topic. `test/reconcile/docs-map.test.ts` computes the reader-facing set from the tree and compares it with the first column of the table below. A reader-facing file that has no row fails the test, and so does a row whose path does not exist.

The audiences are:

- `reader` — a person who uses Plot with their coding agent.
- `operator` — a person who sets Plot up for a repository: its keys, its apps, its CI and its unattended runs.
- `contributor` — a person who changes Plot itself.

## Reader-facing files

| Path | Audience | Topic |
|---|---|---|
| [README.md](../../README.md) | reader | What Plot is, who it is for, and the way in: install, the five-step path, the lifecycle, and pointers to the command and configuration references |
| [docs/README.md](../README.md) | reader | The index of the documentation under `docs/` |
| [docs/reference/commands.md](../reference/commands.md) | reader | The one home of the commands: every command, what it does, and its arguments and flags |
| [docs/reference/configuration.md](../reference/configuration.md) | operator | The one home of the configuration keys and of the stacks Plot drives: every `## Plot Config` key with its default, its meaning, and whether Plot or an installed extension reads it, and the values of `Git host`, `Tracker` and `CI` that reach a service |
| [docs/guide.md](../guide.md) | reader | The one home of the lifecycle and of the install: every step from the plugin install to the first release, each with a `Do:` and a `Check:` line, working several branches at once, sprints, issues, the review gate and a Bitbucket repository |
| [docs/adoption-guide.md](../adoption-guide.md) | reader | A pointer to `docs/guide.md`: the title and one link |
| [docs/how-plot-fits.md](../how-plot-fits.md) | operator | The one home of how Plot sits beside CI, review and a release: the three layers and the hand-off contracts, each station with how a person runs it and the `## Plot Config` keys that change it, and the one-time setup of the `plot/review` required check with the GitHub Apps, their keys, the branch ruleset and the `plot/main` check |
| [docs/automation-spectrum.md](../automation-spectrum.md) | operator | A pointer to `docs/how-plot-fits.md`: the title and one link |
| [docs/plot-in-the-pipeline.md](../plot-in-the-pipeline.md) | operator | A pointer to `docs/how-plot-fits.md`: the title and one link |
| [docs/review-status-rollout.md](../review-status-rollout.md) | operator | A pointer to `docs/how-plot-fits.md`: the title and one link |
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
| [skills/plot/intro-to-using-plot.md](../../skills/plot/intro-to-using-plot.md) | reader | A pointer to `docs/guide.md`: the title and one link. `skills/plot/SKILL.md` loads it as the human tutorial |
| [skills/plot/docs/quickstart.md](../../skills/plot/docs/quickstart.md) | reader | A pointer to `docs/guide.md`: the title and one link |
| [skills/plot/docs/unattended.md](../../skills/plot/docs/unattended.md) | operator | How a skill behaves under `PLOT_UNATTENDED=1`, when nobody can answer its question |
| [docs/releases/](../releases/) | operator | The release checklists that `/plot-release` writes, one per release |

## Files outside the set

The test does not walk these files, and the map gives them no row:

- `skills/*/SKILL.md` — agent files. The skill loader reads their front matter. `skills/plot/SKILL.md` loads `skills/plot/intro-to-using-plot.md` as the human tutorial, and that file points to `docs/guide.md`.
- `skills/plot/changelog.md` — the dated history of the hub skill.
- `skills/*/README.md` other than `skills/plot/README.md` — developer notes beside each skill.
- `docs/internal/`, `docs/plans/`, `docs/sprints/`, `docs/stories/` and `.plot/` — dated records.
- The files in `docs/releases/` — the directory has one row, because `/plot-release` adds a file every release. The test checks no file in it for HTML or links.

## Overlaps

Each overlap names the files that hold the same topic and the slice of the plan `the-docs-say-each-thing-once` that merges them into one home.

- **How to use Plot, step by step** — merged by `docs/one-guide-walks-the-path`. `docs/guide.md` is the one home. `docs/adoption-guide.md`, `skills/plot/intro-to-using-plot.md` and `skills/plot/docs/quickstart.md` are pointers to it. The README keeps the five-step path and the "Lifecycle" overview, and links to the guide for the detail. `test/reconcile/docs-map.test.ts` fails where a pointer holds more than its title and its link, and where another reader-facing file holds a lifecycle heading of the guide.
- **How to install Plot** — merged by `docs/one-guide-walks-the-path`. `docs/guide.md` is the one home, in "Prepare the machine" and "Install from a clone". The README keeps the plugin install under "Prerequisites" and the section "Other ways to install", and the guide links to both. `test/reconcile/docs-map.test.ts` fails where another reader-facing file holds an install heading of the guide.
- **What each command and each config key does** — the README sections "Skills", "Configuration" and "Which stacks Plot drives". `skills/plot/docs/quickstart.md` held a "Plot Config" example until `docs/one-guide-walks-the-path` made it a pointer. `docs/one-reference-lists-commands-and-keys` merged them into `docs/reference/commands.md` and `docs/reference/configuration.md`, and `test/reconcile/docs-reference.test.ts` holds both pages to the tree. The README kept a copy of the stack table until `docs/the-docs-say-each-thing-once` made `docs/reference/configuration.md` its one home: the README section "Configuration" links the table.
- **The one-line description of each command** — the `description` in each `skills/*/SKILL.md` front matter and the README's "Skills" table. `docs/the-skill-descriptions-say-what-each-command-does` makes them say the same.
- **How Plot sits beside CI, review and a release** — merged by `docs/how-plot-fits-ci-and-review`. `docs/how-plot-fits.md` is the one home. `docs/automation-spectrum.md`, `docs/plot-in-the-pipeline.md` and `docs/review-status-rollout.md` are pointers to it, and `test/reconcile/docs-map.test.ts` fails where a pointer holds more than its title and its link. The README section "Who merges, and who does not" and the tier-two steps of `docs/guide.md` hold a short form of the topic and link `docs/how-plot-fits.md`. Neither repeats a heading of `docs/how-plot-fits.md`, so `test/reconcile/docs-map.test.ts` passes with both in place.
- **Where each topic lives** — `test/reconcile/docs-map.test.ts` holds one table of homes: each topic names its one home file, the headings that identify the topic, and its pointers. The test fails where a heading of a topic is in a reader-facing file other than its home, where the home lacks the heading, where this map and the table disagree on a home or a pointer, and where `docs/README.md` links a home other than once. The topics are the lifecycle and the install (`docs/guide.md`), how Plot fits (`docs/how-plot-fits.md`), the commands (`docs/reference/commands.md`), and the configuration keys and the stacks Plot drives (`docs/reference/configuration.md`).

`skills/plot/MANIFESTO.md` also has a "Lifecycle" section. No slice removes it: the plan's open question `question-manifesto-home` decides where the manifesto lives.
