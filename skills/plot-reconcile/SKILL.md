---
name: plot-reconcile
description: >-
  Plot/branch hygiene sweep — enumerate plan phase↔symlink drift,
  merged-but-not-delivered plans, and stale branches. Read-only; prints
  remediating commands, the human decides what to run. Use on /plot-reconcile.
globs: []
license: CC0-1.0
metadata:
  author: eins78
  repo: https://github.com/plot-pm/plot
  version: 1.7.3
compatibility: >-
  Designed for Claude Code. Requires git and jq; gh (GitHub) or bb (Bitbucket)
  CLI adds open-PR precision — without one the sweep degrades to git
  merge-state.
---

# Plot: Reconcile

The periodic reconciliation pass for the plot workflow. It closes the loop that per-delivery attention misses: drift only becomes visible in aggregate, across dozens of plans and branches. This command surfaces it so a stale symlink, an un-delivered plan, or a merged-but-undeleted branch gets caught in one sweep instead of rediscovered by hand every few weeks.

Run it on a cadence (weekly fits), and especially **after a delivery batch**, when drift is freshest — a `/plot-deliver` that half-lands (symlink moved, phase not flipped) is exactly what this catches. It is **read-only**: it prints the exact remediating command for every finding but never runs it. The judgment — is this branch still relevant, should this plan be delivered or rejected — stays yours.

**Input:** `$ARGUMENTS` is optional. `--no-fetch` skips the `git fetch` (offline, or when you just fetched); `--no-pr` skips the git-host `pr list` call; `--offline` skips both (a fully network-free sweep — what the `/plot` hygiene line uses). Flags combine in any order. For the explicit `/plot-reconcile` command, run the **full** sweep (no flags) so the stale-branch section is accurate against the git host.

<!-- keep in sync with plot/SKILL.md Setup -->
## Setup

Add a `## Plot Config` section to the adopting project's `CLAUDE.md`:

    ## Plot Config
    <!-- Optional: uncomment if using a GitHub Projects board -->
    <!-- - **Project board:** owner/number (e.g. eins78/5) -->
    - **Branch prefixes:** idea/, feature/, bug/, docs/, infra/
    - **Plan directory:** docs/plans/
    - **Active index:** docs/plans/active/
    - **Delivered index:** docs/plans/delivered/
    - **Sprint directory:** docs/sprints/
    <!-- Optional: only when origin/HEAD detection picks the wrong branch -->
    <!-- - **Main branch:** develop -->

The scan reads the plan directory, both indexes, and the branch prefixes from
`## Plot Config` (via the shared `plot-config.sh` accessor), falling back to
plot's defaults. Branches are compared against the **main branch**, detected
from `origin/HEAD` (self-healing via `git remote set-head origin -a` during
the fetch); set `- **Main branch:** <name>` only when that detection is wrong
for your setup.

## Model Guidance

| Steps | Min. Tier | Notes |
|-------|-----------|-------|
| Stage 1 — Scan | Small | Run the script, read structured output. No judgment. |
| Stage 2 — Act | Frontier | Which drift to fix, whether a branch is truly stale, whether a plan should be delivered or rejected — semantic judgment on unstructured state. |

The scan is mechanical; a small model can run it and relay the report verbatim. Deciding *what to do* about each finding — especially stale-branch deletion and orphan branches ahead of the main branch — is where a frontier tier earns its keep. Smaller tiers should present the findings and ask the human rather than act.

> **Unattended (`PLOT_UNATTENDED=1`):** relay the report and act on nothing.
> This command is read-only by design — it prints remediating commands and a
> human decides which to run — so the unattended path is simply the whole
> command: the scan runs, the findings print, and no branch is deleted.
> `PLOT-UNASKED: Which of the <n> findings should be remediated? — stopped — report relayed; nothing deleted, nothing pushed`

> **User interaction:** Use `AskUserQuestion` (Claude Code) / `ask_question` (Cursor) for all questions, proposals, and confirmations.
>
> **No user present?** If `PLOT_UNATTENDED=1` is set, do not call the question tool — each question below declares what to do instead, and every skipped question is named in the output. See [Running unattended](../plot/docs/unattended.md).

## What you do

This is a **two-stage** review: a deterministic extraction you trust, then the decisions only you can make.

### Stage 1 — Scan (computational, trust it)

Run the scanner (it lives in the plot skill's `scripts/` directory, next to the other helpers) from anywhere inside the adopting project — it operates on the repo you are in:

```bash
../plot/scripts/plot-reconcile-scan.sh            # full sweep (fetches origin first)
../plot/scripts/plot-reconcile-scan.sh --no-fetch # skip the fetch (offline / just-fetched)
../plot/scripts/plot-reconcile-scan.sh --offline  # no network at all (skips fetch + git-host pr list)
```

It reads `origin/*` refs, the configured plan directory and the repository's worktrees, and emits twenty-three sections, each finding carrying its exact remediating command as copy-paste text. The ones an operator acts on most often:

1. **Phase↔symlink drift** — a plan whose phase disagrees with which index dir (`active/` vs `delivered/`) its symlink lives in. The `Delivered` + still-in-`active/` case is the classic half-delivery failure mode. A plan linked in BOTH directories is drift too: the phase names which link is stale.
2. **Merged-but-not-delivered** — a plan still `Approved` whose impl branch (resolved from the `## Slices` `→ #NNN` links) is already merged to the main branch. Candidate `/plot-deliver`.
3. **Stale branches** — remote branches under a configured prefix with no open PR: merged into the main branch → deletion candidates; ahead of it → orphans needing judgment, unless the branch is *contained in an open PR* or *kept by a deferred or moved slice* (see below). The main branch and `release/*` are never listed.
### Contained in an open PR (inside section 3)

A branch that is an **ancestor of some open PR's head** is work in flight on a
stack, not abandoned work. The scan lists it separately and it does **not**
count toward `stale=`:

```
  -- contained in an open PR (work in flight, not stale) --
  origin/feature/stack-base — contained in open PR #200 → not orphaned
```

Being the head of an open PR was always recognised; being *below* one was not,
so every branch under the top of a stack read as an orphan.

This test runs **after** the claim check, and the obvious justification for
that order is wrong. An empty claim is an ancestor of nothing — its claim
commit puts it one commit *ahead* of the branch point. The real case is the
reverse: once a worker builds on its claim, the claim commit becomes part of
the working branch, which is typically the head of the PR it opens. Such a
claim is legitimately contained in an open PR, and must still be reported as a
**claim**, because that is the more specific fact.

Containment is only asked for *unmerged* branches. A merged branch is an
ancestor of the main branch, and therefore of every open PR branched from it —
asking earlier would swallow the whole deletion-candidate class.

### Kept by a deferred slice (inside section 3)

A branch that carries work, has no open PR and was given up by the plans is not an orphan: a plan keeps the ref on purpose. The scan lists it under `-- kept by a deferred or moved slice (a plan keeps this ref; not stale) --` as `origin/<branch> — kept by <plan file> (deferred <date>) → not stale`, prints no `fix:` command and does not count it in `stale=`. The date is the leading `YYYY-MM-DD` of the annotation's reason, or `undated`.

The rule is `branchGivenUpBy` in `packages/domain/src/rules/branch-given-up.ts`, the one `plot-reap.sh` asks, reached through `board/plot-given-up.mjs` once per scan. A plan that marks the branch `deferred:` or `moved:` gives it up unless a plan in the Active index also names it without the marker. Delivered and released plans count.

The check sits last in the unmerged arm. An open PR, an empty claim, a merge, containment in an open PR and the Bitbucket merge ask each decide first, so a merged deferred branch stays a deletion candidate. Where the bundle or `node` is missing, the answer is empty and every branch keeps its other classification.

### Claims (inside section 3)

A branch whose only commits beyond main are **empty `plot: claim …` markers**
is a claim: a dispatcher pushed it to take that work. Two very different situations leave that
identical artifact, and git cannot tell them apart:

| Plan says | Meaning | Report |
|---|---|---|
| `deferred:` / `moved:` on that branch, in any plan under the plan directory (a live line in an Active-index plan overrides it) | the worker gave it up deliberately | **abandoned claim** — deletion candidate, with the command |
| a bare `claimed:`, or nothing | the worker may be thinking, or may be dead | **needs judgment** — no deletion command offered |

Reading the plan annotation here is the one deliberate exception to "git is the
truth, the annotation is only a reflection". It is safe because this gate
decides *cleanup*, not *work*: a wrong annotation costs at most a missed
cleanup, never lost or duplicated work.

**Never offer to delete a claim that was not explicitly given up.** A worker
that is simply slow looks exactly like a dead one, and deleting its branch
destroys work in progress. Check `/plot-pulse` and the worker's log
(`../plot-wt-*/.plot-worker.log`) before deciding.

4. **Concurrent-delivery check** — each active plan's impl branch shown as ahead/behind `origin/<main>`, so a parallel session's delivery is visible before you act on the same plan.
5. **Needs attention** — malformed or non-conforming plans: an unrecognized phase value, a front-matter `status:`/`phase:` disagreement, or a **dangling index symlink** (a link in `active/`/`delivered/` whose target no longer exists). Skip-and-warn — never a crash, never silent.
6. **Delivered but already released** — a `Delivered` plan whose merge commit is already inside a release tag. Candidate `/plot-release`.
7. **Uncut slices** — a `### ` slice heading carrying more than one branch line. A slice holds one branch; one holding several is a shape `/plot-reslice` can repair. Actionable but non-blocking; see below.
8. **Prose slice names** — a `### ` slice heading written as a sentence, not a label. A sentence-length name paints over the cells beside it on the board; the fix is to rename the heading in the plan. Actionable but non-blocking; see below.
9. **Index drift (convenience)** — a plan with no symlink in either index, or a `.md` file in the plan directory carrying no `State:` field at all. Nothing depends on either; see below.
10. **Desks** — a worktree the fleet left behind. It is the one section that decides nothing itself: the scan takes the readings and asks `board/plot-reconcile.mjs`, which asks the domain's `reap()`, so the five refusals have one home. A finished desk is reported with its `git worktree remove`; a desk holding uncommitted work, a `PLOT-BLOCKED` marker, or sitting on the default branch is reported as **needing a person** and offered no command; a desk somebody is working at is not reported at all.

    **A tree it cannot classify is reported and never promoted.** A dispatch desk is recognised by its `.plot-worker.pid` file or a legacy `plot-wt-` path, and a tree matching neither used to be skipped in silence — not reaped, not kept, not counted, not named, which is how ten finished desks went unnoticed while the reaper reported three. Such a tree now appears as unclassified, with no removal command: the recognition test stays exactly as strict, and only the silence goes. A hand-made checkout outside the configured `Worktree root` still produces nothing, because a person's tree must never become an instruction to remove it.

### Why an unlinked plan is not a defect (and what still is)

The index directories used to be the query path: `plot-fleet-scan.sh` globbed
`active/`, so a plan with no symlink was genuinely unreachable — invisible to
every unscoped pulse, absent from the board, undispatchable. Calling it
*orphaned* and counting it as attention was accurate.

Since the phase grouping became derived from plan content, the same plan is
visible everywhere that decides anything. The symlinks now buy human browsing
and stable slug-named paths, so a missing one is a **convenience** finding: it
is printed with an `optional:` command in section 9 and deliberately kept out
of `attention=`, because that count gates `/plot-deliver`'s delivery-landed
check and the `/plot` hygiene line, and a cosmetic gap must not hold up a
delivery.

Two things kept their severity, and both stay in section 5:

- **A dangling symlink.** A link pointing at nothing is a broken pointer —
  `cat active/foo.md` fails and a bookmarked path 404s. No `fix:` command is
  offered: repointing it at a renamed plan and removing a link whose plan is
  gone are different remedies, and the script cannot tell which applies.
- **An unrecognized phase value.** The file *declared* a phase; the parser did
  not recognise it. That is a plan with a bad field.

**A file with no `State:` field is not a plan** — the same rule
`plot-fleet-scan.sh` applies, so the two consumers of one directory give one
answer. `plot-plan-meta.sh` is the format contract; "is this a plan" is its
call, and a sweep answering differently would be a second implementation free
to drift. Such a file is still listed in section 9 (`not a plan (decision log /
note?)`) — a phase-less file in the plan directory is worth a glance — but it
no longer claims to be a broken plan.

Plan files are parsed by the shared `plot-plan-meta.sh` parser, which understands both the canonical `## Status` body format (`- **State:** …`) and YAML front matter (`status:`/`phase:`). Do not re-derive this list by hand; the script is the source of truth for *what the state is*. Your job is *what to do about it*.

**PR state, bound to origin's git host.** The scan enumerates open-PR branches with the CLI matching the `origin` remote's host — `gh` on GitHub, `bb` on Bitbucket — never a CLI's own idea of the "current repo" (a second remote on another git host must not win). Without a matching CLI it prints `PR state: DEGRADED` and falls back to git merge-state alone; in that mode the stale-branch section may list a branch that still has an open PR, so confirm each before deleting.

**Summary footer.** The report's final line is machine-countable — consumers that only need counts (the `/plot` hygiene line, the Automation Output below) read it instead of parsing section bodies:

```
summary: drift=1 merged_not_delivered=1 stale=3 claims=0 attention=0 concurrent=1 unreleased_delivered=0 uncut_slices=1 prose_slice_names=0 index_drift=2 open_issues=1 unread_headings=0 unread_waits=0 unread_heading_items=0 unread_branch_items=0 temp_sweepable=0 legacy_tmp_caches=0 broken_locks=0 pr_source=gh main=main
```

`uncut_slices` is the count from section 7 — slices carrying more than one
branch, a shape `/plot-reslice` can repair. It is actionable but **non-blocking**
and kept out of `attention=` for the same reason `index_drift` is: an uncut
slice is a shape to fix, not a branch that cannot move.

`prose_slice_names` is the count from section 8 — slice names too long to be a
label. Non-blocking for the same reason: the fix is to rename the heading in
the plan, and a cosmetic name must not gate a delivery.

`unread_headings` is the count from section 24 — a slice heading that carries `Branch:` and whose slice holds no branch, so no consumer ever sees that slice. Each finding names its repair: `#1042` where the value is a readable branch, and a rewrite to `Branch: <prefix>/<name>` otherwise. **The first arm reports nothing on this estate since 2026-09-28**: it named the 5 slices the first-heading latch lost, and #1042 removed the latch, so a readable value now reads. It stays because the shape can recur — a heading whose branch is readable and unread is still the finding, and the arm names the fix rather than asserting a count. An empty slice whose heading carries no `Branch:` is narrative and is not counted. Non-blocking: the plan is not broken, its slice is invisible, and the repair is one edit.

Section 24b reports the opposite direction: a heading-shape list item naming a branch no heading in its slice claims, read from `unread_heading_items`. Each finding names which of two repairs applies, by checking whether the slice's own heading read a `Branch:` at all — a slice with none gets the repair that gives it a `(Branch: <name>)` heading, and a slice whose heading already claims a different branch gets the repair that names that claim instead. Non-blocking: the item is simply invisible to anything that reads the heading's claim, and the repair is one edit.

**Section 24c is the one exception in this group, and it BLOCKS delivery.** `unread_branch_items` is a list item in a `## Slices`/`## Waves` section that is not a branch claim at all (`branch_claim_re` does not match it) and yet names a token matching a configured branch prefix — a foreign-repository branch cited in prose, or a backticked branch with no claim and no PR yet. Unlike 24/24a/24b, which annotate a claim that still reads (so the slice is accounted for even while a detail is lost), here there is **no claim to fall back on**: the branch exists only as this item, so a plan could report every other branch verified while this one was never read at all. That is exactly the shape measured on `ewz-kus-portal` plan 3853 (six of seven branches named only this way) and plan 3819 (`` - Umsetzung: `bug/…` `` parsing to zero branches) — both read as deliverable by `/plot-deliver --dry-run` before this section existed. Each finding names the plan, the branch, and the line, and prints a rewrite: either a claim line (`` - `<branch>` — <repo>: … → owner/repo#N ``) or a `<!-- deferred: <reason> -->` marker. A `<!-- deferred: … -->` or `<!-- moved -->` marker excludes the item from this section entirely. Each token loses its trailing punctuation and markup (`bug/foo.`, `**bug/foo**`, `"bug/foo"`, `«bug/ch»`) before the glob and file-path tests run. The finding names the first branch token on the item that no claim reads under the key (repository, branch): a claim reads in the repository of its `→ owner/repo#N` arrow, in the plan's own repository with a `→ #N` arrow, in both the plan's own repository and the named one with an arrowless `— <repo>:` prefix whose word is a lowercase repository name, else in the plan's own repository (`— #1355:`, `— Domain:` and a backticked `` — `x.sh:89` `` name no repository), and an item reads in the claim repository it names, else in the plan's own repository, else (where it names an `owner/repo` token or a hyphenated word) in a repository no claim names. An item whose every token a claim reads is silent, and a claim anywhere in the plan counts, deferred claims included. The rule reads the raw list-item text — inside and outside backtick code spans — and uses no keyword, so a German, French, or English line is read identically. **It carries its own counter, `unread_branch_items=`, and is printed ABOVE `== blocking sections end ==`** — `/plot-deliver`'s gate greps everything above that marker for the plan's filename, so a nonzero count here refuses the delivery until the line changes. This section decides nothing about whether a *claimed-but-unmerged* branch should also block — that is a later slice's question.

`unread_waits` is the count from section 24a — a `<!-- waits: … -->` marker on a branch line whose value the parser could not read as a branch, read from the parser field `unread_waits`. A typo or a syntax example written on the branch's own line reaches here; the same marker written as prose on a line with no branch claim stays silent, since reporting that would fire on every plan that documents the annotation. Non-blocking: the slice carries one fewer prerequisite than intended, not a broken plan, and the repair is to fix the value.

`temp_sweepable`, `legacy_tmp_caches` and `broken_locks` are the three counts from section 25, the temp paths and ledger locks a killed process left behind. `temp_sweepable` is what `plot-reap.sh --sweep-temp --yes` would remove: `$TMPDIR/plot-*` entries and dead-pid budget memos older than `Temp sweep after` hours (default 24). `legacy_tmp_caches` counts fleet-scan caches that releases before `plot-tmp.sh` left as `tmp.*` directories; the scan prints no removal command for them, because `tmp.*` is every template-less `mktemp` on the machine, and a person removes each by its exact path. `broken_locks` is the line count of `budget-lock-broken.tsv`; an absent file is zero. All three are non-blocking.

`index_drift` is the convenience count from section 9. It is reported so the
gap is visible, and it must never be read as a blocker: `attention=0` with
`index_drift=2` is a healthy estate with two stale browsing links.

`open_issues` is the count from the open-issue section — a plan at Delivered or
Released whose `Issue:` field names a ticket the tracker still reports as open.
Measured 2026-09-24: a plan released in 2.19.0 left its issue open for five
days, and a person reading a sprint sweep was the only thing that noticed.
Non-blocking for a reason the others do not share: a tracker is a **copy** of
Plot's state, so an open ticket must never stop a delivery. It stays out of
`attention=` like the rest.

**Absence is not a closed issue.** The section asks `issue-view <key>` once per
distinct key a finished plan names, across the whole sweep — never `issue-list`,
so there is no page or window to exceed and no count a key could fall outside
of. A tracker that cannot be asked, or a failed question, prints
`(not evaluated — …)` for that key and never `(none)`.

`double_claims` is the count from section 12 — branches listed by more than one
plan, each finding naming both plans and the slice each lists it under. Only
meaningful since the branch matcher anchored to the start of a list item: before
that, a plan CITING another plan's branch to declare a dependency read as a
second claim. Non-blocking for the same reason as the others — a double claim is
a shape for a person to resolve, not a branch that cannot move — so it stays out
of `attention=`.

### Stage 2 — Act (your judgment)

For each finding, decide whether to run the printed command. The scan never runs them; you do, deliberately.

- **Drift (section 1):** almost always safe to fix — run the printed command. Moving a link prints `git rm … && ln -s … && git add -A` (one `git add -A`, so the flip and the symlink move commit together — a per-path `git add` on the removed path aborts staging and ships a half-fix); a plan linked in both directories already has the right link in place, so its fix is `git rm <stale link> && git add -A` with no `ln -s`. A phase outside the drift rules (`design`, for example) prints the finding with no fix command — picking a link to remove would be a guess.
- **Merged-but-not-delivered:** run `/plot-deliver <slug>` — but first `git fetch` and check section 4's counts; a parallel session may already be delivering it.
- **Stale branches:** confirm the branch is truly done (no open PR, work landed) before `git push origin --delete`. Orphans (ahead of the main branch) need a real look — `git log` them first; they may be unfinished work, not trash.
- **Needs attention → dangling symlink:** `readlink` it first. If the plan was renamed, repoint the link; if the plan is gone, `git rm` the link. Never guess — a link is the only remaining record of what the plan was called.
- **Uncut slices (section 7):** a slice heading carrying more than one branch. Run the printed `/plot-reslice <slug>` only when someone decides to slice it — the order is a human judgment `/plot-reslice` asks for. Non-blocking: never present it alongside drift as comparable work, and a `complete` slice listed here is history `/plot-reslice` will decline.
- **Prose slice names (section 8):** a slice heading written as a sentence, not a label. The fix is a human editing the plan — shorten the heading to a label; the full name stays on hover on the board. Non-blocking: never present it alongside drift as comparable work.
- **Index drift (section 9):** optional, always. Run the printed `ln -s` only if someone wants the browsing path back. A phase-less file listed here is pre-plot history or a note — leave it (no backfill) unless you are deliberately adopting it into the plot lifecycle. Never propose "fixing" all of section 9.
- **Double-claimed branches (section 12):** two plans listing one branch. There is no command to run — deciding which plan OWNS the branch is the judgment, and the other plan should cite it in prose rather than list it. Read both plans before proposing either side; the branch itself is usually fine, and the fault is in the bookkeeping. Non-blocking: never present it alongside drift as comparable work.
- **Removed State branch key (section 26):** `plot/state` is ahead of the default branch while no `State branch` key is declared, so every reader skips its records. Fix in the printed order: merge the sync PR, then remove the key. Never delete `plot/state` first. Non-blocking for drift, blocking for the records it strands.

Batch the fixes you choose into one commit, then re-run the scan to confirm the sections you acted on are clear.

## Output

You produce **text only** — a short summary of what the scan found and which findings you recommend acting on, ordered by safety (drift first, branch deletions last, the non-blocking sections 7, 8 and 9 last of all — or omitted when nothing else was found). You do NOT apply fixes automatically; you present them and let the human run the ones they choose (or run them yourself only on explicit confirmation, one batch, then re-scan).

## What you must NOT do

- **Do not let the command mutate anything on its own.** The scan is read-only by construction; keep it that way. Symlink moves, phase flips, and branch deletions happen only when the human runs a printed command (or explicitly tells you to run a batch).
- **Do not flag a phase-less file as a broken plan.** It never claimed to be one — `plot-fleet-scan.sh` applies the same rule. It appears in section 9 for visibility; report the count and move on.
- **Do not report index drift as something to fix.** Section 9 findings block nothing. Presenting `index_drift=3` alongside `drift=3` as comparable work is the misreading this split exists to prevent.
- **Do not report an uncut slice or a prose slice name as a blocker.** Sections 7 and 8 findings block nothing either; `/plot-reslice` and a plan rename are the repairs, and both are human judgments. Presenting `uncut_slices=3` or `prose_slice_names=3` alongside `drift=3` as comparable work is the same misreading.
- **Do not report a double claim as a blocker, and do not resolve one yourself.** Section 12 findings block nothing, and which plan owns a contested branch is not a fact the scan holds — it is a decision about what the two plans MEAN. Present the collision and both claimants; let a person choose.
- **Do not delete a branch the scan degraded on.** If no git-host CLI was available, the "no open PR" signal is unverified — confirm before any deletion.
- **Do not re-derive the state by hand.** Trust the scan for *what is*; spend your judgment on *what to do*.

**Tip:** Run `/plot` to see overall status and what to do next.

## Automation Output

When the conversation context indicates automation (see `/plot` for detection rules), append:

```json
{
  "command": "/plot-reconcile",
  "main_branch": "main",
  "pr_source": "gh",
  "findings": {
    "drift": 0,
    "merged_not_delivered": 0,
    "stale_branches": 0,
    "needs_attention": 0,
    "unread_branch_items": 0
  },
  "info": {
    "concurrent_delivery": 0,
    "uncut_slices": 0,
    "prose_slice_names": 0,
    "unread_headings": 0,
    "unread_waits": 0,
    "temp_sweepable": 0,
    "legacy_tmp_caches": 0,
    "broken_locks": 0,
    "index_drift": 0
  },
  "actions_taken": [],
  "message": "Sweep complete. This report is advisory — nothing was changed.",
  "next_action": null
}
```

`pr_source` is `gh`, `bb`, `degraded` (no git-host CLI), or `off` (PR enumeration deliberately skipped via `--no-pr`/`--offline`). Sections 4, 7, 8 and 9 are informational — divergence counts, uncut-slice shapes, prose slice names, and browsing gaps, not defects — so they report under `info`, not `findings`. `uncut_slices`, `prose_slice_names` and `index_drift` belong there for the same reason they are kept out of `attention=`: an uncut slice is a shape `/plot-reslice` can repair, a prose slice name is a plan rename, and nothing depends on a symlink since the phase grouping became derived. `unread_branch_items` (section 24c) belongs under `findings`, not `info`, for the opposite reason — unlike every other `unread_*` count, it gates `/plot-deliver` and must never be presented as informational. Fill every count from the scan's `summary:` footer line — do not re-count section bodies.
