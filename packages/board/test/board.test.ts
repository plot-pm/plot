// Integration tests for the shipped board artifact: build a scratch repo, hit
// GET /api/board, assert the Board JSON. Covers the contract fields, the
// headline fix (frontmatter-format plans now render), story + sprint discovery,
// and the walker's symlink / missing-dir edge cases.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, fetchBoard, makeRepo, rmTree, type RunningServer } from './helpers.ts';
import type { Board } from '../src/contract/schema.ts';

// ── Plan / sprint / story fixtures ───────────────────────────────────────────

const DRAFT = `# Add webhook support
## Status
- **Phase:** Draft
- **Type:** feature
`;

const APPROVED = `# Sync board columns
## Status
- **Phase:** Approved
- **Type:** feature
- **Sprint:** alpha-week
- **Story:** kanban-board
## Approval
- **Assignee:** octocat
`;

const DELIVERED = `# Add sprint support
## Status
- **Phase:** Delivered
- **Type:** feature
## Approval
- **Assignee:** eins78
`;

// The headline fix: a frontmatter-only plan the OLD board silently dropped.
const FRONTMATTER = `---
status: Approved
type: bug
title: Frontmatter plan renders now
sprint: alpha-week
---
# This H1 is only a fallback
`;

const REJECTED = `# A rejected idea
## Status
- **Phase:** Rejected
- **Type:** docs
`;

// `sprint-support` is a real plan in this repo (the DELIVERED fixture above);
// `ghost-plan` names nothing, so buildBoard must flag it known:false, not drop
// it. The four-heading tier map and the checkbox/tick reading are covered by
// the unit suite; here the point is the end-to-end payload carries the members
// and the known-plan join has run.
const SPRINT = `# Sprint: Alpha week
## Status
- **Phase:** Active
- **Release:** 4.2.0

### Must Have

- [ ] [sprint-support] a real plan, listed
- [x] [ghost-plan] renamed away, still reported
`;

const STORY = `---
title: Kanban board
status: active
---
# Kanban board
`;

const APPROVED_STARTED = `# Started work
## Status
- **Phase:** Approved
- **Type:** infra
- **Started:** 2026-07-31, alice, \`infra/started-work\`
`;

// A plan in the Design phase — written, but a question approval cannot answer
// still stands, so someone is running a spike. Its own phase, not approved-and-
// unstarted, and it belongs in the Design column its name promises.
const DESIGN = `# Spike the sync protocol
## Status
- **Phase:** Design
- **Type:** feature
- **Design:** 2026-03-20, jwloka, tracer bullet under way
`;

// ── Rich repo: contract fields, phase mapping, discovery ─────────────────────

describe('board: contract fields + frontmatter visibility', () => {
  let tmp: string, server: RunningServer;

  before(async () => {
    tmp = makeRepo({
      plans: [
        { name: '2026-01-15-webhook-support.md', content: DRAFT },
        { name: '2026-03-15-board-sync.md', content: APPROVED },
        { name: '2026-02-11-sprint-support.md', content: DELIVERED },
        { name: '2026-04-01-frontmatter-plan.md', content: FRONTMATTER },
        { name: '2026-05-01-rejected-idea.md', content: REJECTED },
        { name: '2026-03-20-sync-spike.md', content: DESIGN },
      ],
      sprints: [{ name: '2026-W18-alpha-week.md', content: SPRINT }],
      stories: [{ dir: 'kanban-board', file: 'STORY-kanban-board.md', content: STORY }],
    });
    server = await startServer(tmp);
  });

  after(() => {
    server?.kill();
    if (tmp) rmTree(tmp);
  });

  it('returns the 4 plan phase columns of the default map, in order', async () => {
    const board = await fetchBoard(server.port);
    assert.deepEqual(
      board.columns.map((c: { phase: any; }) => c.phase),
      ['Design', 'Development', 'Testing', 'Released'],
    );
  });

  it('parses with no planRefAgeSeconds when there is no fleet to read one from', async () => {
    const board = await fetchBoard(server.port);
    assert.ok(
      board.planRefAgeSeconds === null || board.planRefAgeSeconds === undefined,
      'a board with no scripts dir configured must not fabricate an age',
    );
  });

  it('frontmatter-format plan appears in its phase column (headline fix)', async () => {
    const board = await fetchBoard(server.port);
    // An approved plan with no Started record is Development now, not Design —
    // work waiting for an agent, beside the Start button that offers it.
    const development = board.columns.find((c: { phase: string; }) => c.phase === 'Development');
    assert.ok(development);
    const approved = development.cards;
    const fm = approved.find((c: { slug: string; }) => c.slug === 'frontmatter-plan');
    assert.ok(fm, 'frontmatter plan must render (it was invisible before)');
    assert.equal(fm.title, 'Frontmatter plan renders now', 'frontmatter title wins over H1');
    assert.equal(fm.type, 'bug');
    assert.equal(fm.sprint, 'alpha-week');
  });

  it('a Design-phase plan lands in the Design column, and only there', async () => {
    // The column its name promises: a plan in the Design phase is design in
    // progress — a spike, a tracer bullet, a spec against reality. It is the
    // Design column's only member now that approved-unstarted work went to
    // Development, and a column is a partition.
    const board = await fetchBoard(server.port);
    const designColumn = board.columns.find((c: { phase: string; }) => c.phase === 'Design');
    assert.ok(designColumn);
    const design = designColumn.cards;
    const spike = design.find((c: { slug: string; }) => c.slug === 'sync-spike');
    assert.ok(spike, 'a Design-phase plan belongs in the Design column');
    assert.equal(spike.title, 'Spike the sync protocol');
    // ...and nowhere else.
    const elsewhere = board.columns
      .filter((c: { phase: string; }) => c.phase !== 'Design')
      .flatMap((c: { cards: any[]; }) => c.cards.map((x: { slug: any; }) => x.slug));
    assert.ok(!elsewhere.includes('sync-spike'), 'a column is a partition');
  });

  it('extracts title / type / sprint / story / assignee from a canonical plan', async () => {
    const board = await fetchBoard(server.port);
    const development = board.columns.find((c: { phase: string; }) => c.phase === 'Development');
    assert.ok(development);
    const approved = development.cards;
    const card = approved.find((c: { slug: string; }) => c.slug === 'board-sync');
    assert.ok(card);
    assert.equal(card.title, 'Sync board columns');
    assert.equal(card.type, 'feature');
    assert.equal(card.sprint, 'alpha-week');
    assert.equal(card.story, 'kanban-board');
    assert.equal(card.assignee, 'octocat');
    assert.equal(card.path, 'docs/plans/2026-03-15-board-sync.md');
  });

  it('maps phases to columns and omits non-board phases (Rejected)', async () => {
    const board = await fetchBoard(server.port);
    const byPhase = Object.fromEntries(board.columns.map((c: { phase: any; cards: any[]; }) => [c.phase, c.cards.map((x: { slug: any; }) => x.slug)]));
    assert.ok(byPhase.Design.includes('webhook-support'), 'a Draft plan lands in Design, where the default map puts plan:draft');
    assert.ok(!byPhase.Development.includes('webhook-support'), 'and not also in Development — a column is a partition');
    assert.equal(byPhase.Discovery, undefined, 'Discovery holds stories, so the plans board has no such column');
    assert.equal(byPhase.Testing[0], 'sprint-support', 'Delivered belongs to Testing alone');
    const all = board.columns.flatMap((c: { cards: any[]; }) => c.cards.map((x: { slug: any; }) => x.slug));
    assert.ok(!all.includes('rejected-idea'), 'rejected plan must not appear on the board');
  });

  it('discovers active sprints', async () => {
    const board = await fetchBoard(server.port);
    assert.equal(board.sprints.length, 1);
    assert.deepEqual(board.sprints[0], {
      slug: 'alpha-week',
      title: 'Alpha week',
      phase: 'Active',
      // The target release, read from the sprint file's `- **Release:** x.y.z`.
      release: '4.2.0',
      // Empty because this fixture carries no `## Sprint Goal` and no dates —
      // the server reads all three and reports "" when the section is absent,
      // rather than omitting the key. Asserted so a sprint that DOES carry them
      // cannot start reporting them silently.
      goal: '',
      start: '',
      end: '',
      // No `- **Owner:**` line: "" rather than an omitted key.
      ownerHandle: '',
      // A sprint file naming no dates has no timebox to show. `none` and ''
      // rather than a placeholder: hand-written sprint files predate the
      // fields, and absence must render as absence rather than as an error or
      // a guessed range.
      timebox: 'none',
      timeboxLabel: '',
      members: [
        // `sprint-support` is a plan the board found; `ghost-plan` is not, and is
        // flagged rather than dropped. A `- [x]` item is still a member.
        //
        // `text` is the line's own wording, carried for every member since
        // 2026-09-25: an item that names no plan has no slug to render, so
        // without it a bare member reaches the modal as an empty row.
        { slug: 'sprint-support', text: 'a real plan, listed', tier: 'must', checked: false, known: true },
        { slug: 'ghost-plan', text: 'renamed away, still reported', tier: 'must', checked: true, known: false },
      ],
    });
  });

  it('discovers stories with title + status + the path that makes them openable', async () => {
    const board = await fetchBoard(server.port);
    assert.equal(board.stories.length, 1);
    // `path` is repo-relative and carried rather than reconstructed: the slug is
    // both a directory name and part of the filename, so rebuilding it client
    // side would encode that convention twice.
    const { facts, ...fields } = board.stories[0];
    assert.deepEqual(fields, {
      slug: 'kanban-board',
      title: 'Kanban board',
      status: 'active',
      declaredStatus: 'active',
      issue: '',
      // The fixture's story lives only in the working tree, not on a ref.
      committed: false,
      archived: false,
      author: '',
      created: '',
      updated: '',
      objective: '',
      design: '',
      plans: [{ slug: 'board-sync', title: 'Sync board columns', phase: 'approved', sprint: 'alpha-week' }],
      sprints: [{ slug: 'alpha-week', planCount: 1 }],
      path: 'docs/stories/kanban-board/STORY-kanban-board.md',
      designDocs: [],
      hasOpenPoints: false,
      hasSessionLog: false,
    });
    // The card facts: a live story with one plan, assigned to nobody.
    assert.ok(facts);
    assert.equal(facts.identity.kind, 'story');
    assert.deepEqual(facts.progress.state, { value: { kind: 'story', status: 'active' } });
    assert.deepEqual(facts.progress.work, { unit: 'plans', done: { value: 0 }, total: 1 });
    assert.deepEqual(facts.ownership.assignees, { value: [] });
  });
});

// ── Edge cases: missing dirs, symlink dedup, broken symlinks ─────────────────

describe('board: missing optional dirs', () => {
  let tmp: string, server: RunningServer;
  before(async () => {
    tmp = makeRepo({ plans: [{ name: '2026-01-15-webhook-support.md', content: DRAFT }] });
    server = await startServer(tmp);
  });
  after(() => {
    server?.kill();
    if (tmp) rmTree(tmp);
  });

  it('serves a valid empty-ish board when sprints/stories dirs are absent', async () => {
    const board = await fetchBoard(server.port);
    assert.ok(board.generatedAt);
    assert.equal(board.columns.length, 4);
    assert.deepEqual(board.sprints, []);
    assert.deepEqual(board.stories, []);
    const design = board.columns.find((c: { phase: string; }) => c.phase === 'Design');
    assert.ok(design);
    assert.equal(design.cards[0].slug, 'webhook-support');
  });
});

describe('board: symlink dedup + broken symlink tolerance', () => {
  let tmp: string, server: RunningServer;
  before(async () => {
    tmp = makeRepo({
      plans: [{ name: '2026-03-15-board-sync.md', content: APPROVED }],
      active: ['2026-03-15-board-sync.md'],
      brokenActive: ['2026-01-01-deleted.md'],
    });
    server = await startServer(tmp);
  });
  after(() => {
    server?.kill();
    if (tmp) rmTree(tmp);
  });

  it('counts a plan symlinked from active/ exactly once, ignoring broken links', async () => {
    const board = await fetchBoard(server.port);
    const all = board.columns.flatMap((c: { cards: any; }) => c.cards);
    assert.equal(all.length, 1, 'plan counted once despite the active/ symlink');
    assert.equal(all[0].slug, 'board-sync');
    assert.equal(all[0].path, 'docs/plans/2026-03-15-board-sync.md', 'reported under canonical path');
  });
});

describe('board: a directory named *.md is ignored, not fed to the parser', () => {
  let tmp: string, server: RunningServer;
  before(async () => {
    tmp = makeRepo({ plans: [{ name: '2026-03-15-board-sync.md', content: APPROVED }] });
    // A directory whose name ends in .md would pass the extension check; the
    // walker must skip it (isFile guard) rather than hand plot-plan-meta.sh a
    // directory (awk: "Is a directory") and 500 the whole board.
    fs.mkdirSync(path.join(tmp, 'docs/plans', '2026-04-01-not-a-plan.md'));
    server = await startServer(tmp);
  });
  after(() => {
    server?.kill();
    if (tmp) rmTree(tmp);
  });

  it('still serves the real plan and does not error on the .md directory', async () => {
    const board = await fetchBoard(server.port);
    const all = board.columns.flatMap((c: { cards: any; }) => c.cards);
    assert.equal(all.length, 1, 'the real plan is served; the .md directory is skipped');
    assert.equal(all[0].slug, 'board-sync');
  });
});

// ── Ready vs In-progress: both are Development; the started flag tells them ──
//
// Approved no longer splits across two COLUMNS — Design is its own phase now,
// and an approved plan is Development whether or not a branch has started. The
// Ready-vs-In-progress distinction survives as the card's `started` FLAG, which
// the Ready badge and Start button key on; it just no longer moves the column.

describe('board: Approved is Development, Ready or In progress, via the started flag', () => {
  let tmp: string, server: RunningServer;

  before(async () => {
    tmp = makeRepo({
      plans: [
        { name: '2026-07-01-ready-plan.md', content: APPROVED },
        { name: '2026-07-02-started-plan.md', content: APPROVED_STARTED },
        { name: '2026-07-03-draft-plan.md', content: DRAFT },
      ],
    });
    server = await startServer(tmp);
  });

  after(() => {
    server?.kill();
    if (tmp) rmTree(tmp);
  });

  it('an Approved plan with no Started record is Development, flagged not-started', async () => {
    // The substantive change: an approved plan nobody has begun is Development,
    // NOT Design — work waiting for an agent, beside the Start button. The card
    // still carries `started: false` so the Ready badge and button know it.
    const board = await fetchBoard(server.port);
    const dev = board.columns.find((c: { phase: string; }) => c.phase === 'Development');
    assert.ok(dev);
    const ready = dev.cards.find((c: { slug: string; }) => c.slug === 'ready-plan');
    assert.ok(ready, 'a Ready plan is Development now, not Design');
    assert.equal(ready.started, false);

    // ...and it must NOT appear in Design: Design is design in progress, and a
    // plan waiting for an agent is not being designed.
    const design = board.columns.find((c: { phase: string; }) => c.phase === 'Design');
    assert.ok(design);
    assert.ok(!design.cards.some((c: { slug: string; }) => c.slug === 'ready-plan'));
  });

  it('an Approved plan WITH a Started record is in Development', async () => {
    const board = await fetchBoard(server.port);
    const dev = board.columns.find((c: { phase: string; }) => c.phase === 'Development');
    assert.ok(dev);
    const started = dev.cards.find((c: { slug: string; }) => c.slug === 'started-plan');
    assert.ok(started, 'work in flight is agent-led and belongs in Development');
    assert.equal(started.started, true);
  });

  it('a Draft plan sits in Design and carries no started flag', async () => {
    // `started` is the Ready-vs-In-progress flag on an approved card only. A
    // Draft plan is in neither column — it is still being shaped — and must
    // carry no flag that implies otherwise.
    const board = await fetchBoard(server.port);
    const design = board.columns.find((c: { phase: string; }) => c.phase === 'Design');
    assert.ok(design);
    const card = design.cards.find((c: { slug: string; }) => c.slug === 'draft-plan');
    assert.ok(card, 'a Draft plan belongs in Design');
    assert.equal(card.started, undefined);
  });

  it('reports a release checklist count, or null when there is none', async () => {
    // The Testing column asks what is left before signoff. The fixture has no
    // docs/releases/, so null is the right answer — never a guessed 0/0.
    const board = await fetchBoard(server.port);
    assert.equal(board.checklist, null);
  });
});

describe('board: the checklist badge reads the newest release by version', () => {
  let tmp: string, server: RunningServer;
  before(async () => {
    tmp = makeRepo({ plans: [{ name: '2026-01-15-webhook-support.md', content: DRAFT }] });
    const releases = path.join(tmp, 'docs/releases');
    fs.mkdirSync(releases, { recursive: true });
    fs.writeFileSync(path.join(releases, 'v2.9.0-checklist.md'), '- [x] a\n- [ ] b\n', 'utf8');
    fs.writeFileSync(path.join(releases, 'v2.19.0-checklist.md'), '- [x] a\n- [x] b\n- [ ] c\n- [ ] d\n- [ ] e\n', 'utf8');
    server = await startServer(tmp);
  });
  after(() => {
    server?.kill();
    if (tmp) rmTree(tmp);
  });

  it('counts v2.19.0-checklist.md, not v2.9.0, which sorts after it as text', async () => {
    const board = await fetchBoard(server.port);
    assert.deepEqual(board.checklist, { done: 2, total: 5 });
  });
});

// The card carries the PR numbers a plan names, and NO url it made up itself.
// A scratch repo has no git remote and no host CLI to ask, which is precisely
// the condition under which a board that templated addresses would produce a
// confident, wrong link — so this suite pins the honest answer.
const WITH_PRS = `# Ship the widget

## Status
- **Phase:** Approved
- **Type:** feature

## Branches

- \`feature/widget-core\` → #113
- \`feature/widget-ui\` → #114
`;

describe('board: PR numbers reach the card, links never get invented', () => {
  let tmp: string, server: RunningServer;
  before(async () => {
    tmp = makeRepo({ plans: [
      { name: '2026-08-16-ship-the-widget.md', content: WITH_PRS },
      { name: '2026-08-16-no-prs-here.md', content: DRAFT },
    ] });
    server = await startServer(tmp);
  });
  after(() => {
    server?.kill();
    if (tmp) rmTree(tmp);
  });

  it('carries every PR number the plan names, in order', async () => {
    // Before this change plot-plan-meta.sh parsed `prs` and board.ts dropped
    // them on the floor — the numbers existed and nothing carried them.
    const board = await fetchBoard(server.port);
    const card = board.columns
      .flatMap((c: { cards: any; }) => c.cards)
      .find((c: { slug: string; }) => c.slug === 'ship-the-widget');
    assert.ok(card, 'the plan should render as a card');
    assert.deepEqual(card.prs.map((p: { number: any; }) => p.number), [113, 114]);
  });

  it('leaves url empty rather than composing one from a number', async () => {
    // The assertion that matters: with no host to ask, every url is "". A
    // board that knew how to build a github.com address would fail here, and
    // would ship broken links to every GitHub Enterprise and self-hosted
    // Bitbucket user.
    const board = await fetchBoard(server.port);
    const card = board.columns
      .flatMap((c: { cards: any; }) => c.cards)
      .find((c: { slug: string; }) => c.slug === 'ship-the-widget');
    assert.deepEqual(card.prs.map((p: { url: any; }) => p.url), ['', '']);
  });

  it('gives a plan with no PRs an empty list, not a missing field', async () => {
    // A consumer should be able to map over `prs` unconditionally. Absent would
    // make "names no PRs" and "older board" indistinguishable at the boundary.
    const board = await fetchBoard(server.port);
    const card = board.columns
      .flatMap((c: { cards: any; }) => c.cards)
      .find((c: { slug: string; }) => c.slug === 'no-prs-here');
    assert.ok(card, 'the PR-less plan should render as a card');
    assert.deepEqual(card.prs, []);
  });
});

// The interrogation count travels from the plan file, through the helper, onto
// the card — and its ABSENCE travels just as deliberately.
//
// The block below is the real shape `/plot:challenge-the-plan` writes: a
// multi-line HTML comment, which the parser otherwise treats as non-content.
// That is why this is asserted end-to-end rather than at the schema alone.
const INTERROGATED = `# A well-questioned draft

## Status
- **Phase:** Draft
- **Type:** feature

<!-- CHALLENGE-THE-PLAN-METADATA
{
  "round": 3,
  "questionHistory": [
    {"q": "Does the badge appear past Discovery?", "a": "No — the count is history once the plan is approved", "category": "ux-happyPath"}
  ],
  "deferredItems": [],
  "categoriesCovered": {
    "ux": {"happyPath": true}
  }
}
END-CHALLENGE-THE-PLAN-METADATA -->
`;

const INTERROGATED_APPROVED = `# A well-questioned approved plan

## Status
- **Phase:** Approved
- **Type:** feature

<!-- CHALLENGE-THE-PLAN-METADATA
{
  "round": 4
}
END-CHALLENGE-THE-PLAN-METADATA -->
`;

describe('board: a card carries its interrogation round, or carries nothing', () => {
  let tmp: string, server: RunningServer;
  before(async () => {
    tmp = makeRepo({ plans: [
      { name: '2026-08-17-questioned-draft.md', content: INTERROGATED },
      { name: '2026-08-17-questioned-approved.md', content: INTERROGATED_APPROVED },
      { name: '2026-08-17-never-questioned.md', content: DRAFT },
    ] });
    server = await startServer(tmp);
  });
  after(() => {
    server?.kill();
    if (tmp) rmTree(tmp);
  });

  const cardOf = (board: Board, slug: string) =>
    board.columns.flatMap((c: { cards: any; }) => c.cards).find((c: { slug: any; }) => c.slug === slug);

  it('reads the round out of the real metadata block', async () => {
    const board = await fetchBoard(server.port);
    const card = cardOf(board, 'questioned-draft');
    assert.ok(card, 'the plan should render as a card');
    assert.equal(card.rounds, 3);
  });

  it('omits rounds entirely for a plan with no block', async () => {
    // Absent, never 0 — the two are opposite claims about the plan, and the
    // card must not be able to render the wrong one.
    const board = await fetchBoard(server.port);
    const card = cardOf(board, 'never-questioned');
    assert.ok(card, 'the plan should render as a card');
    assert.equal(card.rounds, undefined);
    assert.equal('rounds' in card, false);
  });

  it('still carries the count on a non-Draft, non-Design card — the BADGE is what is Draft-and-Design-only', async () => {
    // The server reports what the plan records; whether to SHOW it is a display
    // decision (roundsBadgeText), kept on the client where the other badge
    // rules live. Splitting it the other way would put a display rule in the
    // data layer and make the field mean different things per column.
    const board = await fetchBoard(server.port);
    const card = cardOf(board, 'questioned-approved');
    assert.ok(card, 'the plan should render as a card');
    assert.equal(card.rounds, 4);
    assert.notEqual(card.phase, 'Design');
  });

  it('does not disturb the neighbouring fields', async () => {
    // plot-plan-meta.sh is the plan-format contract: the block must cost the
    // plan nothing else.
    const board = await fetchBoard(server.port);
    const card = cardOf(board, 'questioned-draft');
    assert.equal(card.title, 'A well-questioned draft');
    assert.equal(card.type, 'feature');
    assert.equal(card.phase, 'Design');
  });
});
