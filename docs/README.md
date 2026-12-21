# Plot documentation

This directory holds the reader documentation for Plot, the planning workflow for one person and their coding agent. Start with the repository's [README](../README.md), then use this index.

## Reader documentation

- [The Plot guide](guide.md) — every step from the plugin install to the first release, each with the command to run and the check that proves it worked, then the everyday use of Plot: several branches at once, sprints, issues, the optional review gate with GitHub Apps, a passkey and a branch ruleset, and a Bitbucket section.
- [From install to the first release](adoption-guide.md) — a pointer to the guide.
- [The commands reference](reference/commands.md) — every command, with what it does and its arguments and flags.
- [The configuration reference](reference/configuration.md) — every `## Plot Config` key, with its default, its meaning, and whether Plot or an installed extension reads it.
- [What runs by itself](automation-spectrum.md) — for each station from an approved plan to a release, how a person runs it, the `## Plot Config` keys that change it, their defaults and the values Plot's own repository sets.
- [Plot in the pipeline](plot-in-the-pipeline.md) — the three layers of a delivery pipeline (plan management, plan content, domain knowledge), the part Plot owns, and the hand-off contracts on either side, so an adopter can wire their own tools to Plot.
- [Rolling out the `plot/review` required check](review-status-rollout.md) — the one-time setup of the review gate: which call writes the status, the GitHub Apps and their permissions, where the keys live, the branch ruleset, the `plot/main` check and the Bitbucket variant.
- [Release checklists](releases/) — the checklists that `/plot-release` writes, one per release, which a person walks before a release ships.

## Contributing

- [Definition of Done](definition-of-done.md) — what "done" means for a change to Plot: the items CI gates and the judgement items the author and reviewer uphold, including how to resolve a conflict in a generated board bundle.
- [A shell script asks the domain](shell-and-domain.md) — when a bash script calls a rule in `packages/domain` rather than duplicating it, where the call goes, and how a declared duplicate is held to the rule.
- [The domain](domain/) — the domain's concepts (the card grammar, the desk root, the merge subject) and a formal model of four of Plot's protocols.
- [The board's domain model](board-domain-model.md) — the board's entities, their properties, their relations and who owns each status.
- [What the board's entities carry](board-entity-properties.md) — an inventory of the properties on the board's entities, read off its payload and contract on 2026-08-23, the companion to the domain model above.

## Records

These directories hold Plot's own planning records. A reader does not need them to use Plot.

- [plans/](plans/), [sprints/](sprints/) and [stories/](stories/) — Plot's own plans, sprints and stories, written with Plot.
- [internal/](internal/) — dated internal material: release test lists, session logs, run sheets, research notes, design specs and prompts.
