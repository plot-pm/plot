import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseSprintFile, collectSprints } from '../../src/server/board.ts';

// EVERY TEMP PATH THIS FILE CREATES, REMOVED BY THE EXACT NAME `mkdtempSync`
// RETURNED. This file created sandboxes and removed none, so each run left them
// in `TMPDIR`; `scripts/owned-run.sh` now fails a run that does.
//
// `rmTree` rather than a raw recursive `fs.rmSync`: CI's *A teardown does not
// race a child* step allows exactly ONE such call under `packages/board/test/`,
// and it is `rmTree`'s own body. `rmTree` also retries ENOTEMPTY/EBUSY/EPERM,
// which is what a teardown racing a still-running child throws.
//
// Never a glob and never a prefix sweep over the shared temp directory.
import { rmTree } from '../helpers.ts';
const trackTemp = <T extends string>(dir: T): T => {
  trackedTempPaths.push(dir);
  return dir;
};
const trackedTempPaths: string[] = [];
afterAll(() => {
  for (const dir of trackedTempPaths) {
    try { rmTree(dir); } catch { /* a sandbox already gone is the wanted state */ }
  }
});


/**
 * Write a sprint file into a fresh temp dir and return its absolute path.
 * Sprint files carry a `## Status` block with a `Phase:` — without it
 * `parseSprintFile` returns null, so every fixture supplies one.
 */
function writeSprint(body: string): string {
  const dir = trackTemp(fs.mkdtempSync(path.join(os.tmpdir(), 'sprint-members-')));
  const abs = path.join(dir, '2026-W40-fixture.md');
  fs.writeFileSync(abs, body, 'utf8');
  return abs;
}

const STATUS = `## Status\n\n- **Phase:** Active\n- **Release:** 9.9.0\n`;

describe('parseSprintFile — members', () => {
  it("reads this repo's own W35 file: every checkbox line, deduplicated by slug", async () => {
    // The case the whole plan exists for: a plan carrying several waves takes one
    // checkbox line per wave, and the member list must collapse them to one
    // entry. `the-wave-is-a-thing-the-board-can-hold` is the live example —
    // four lines, one plan.
    //
    // ASSERTED AS A RELATION, NOT A NUMBER. An earlier version pinned `19`,
    // which was true on the day it was written and false the moment the sprint
    // legitimately gained two plans — it failed for a reason that was not a
    // regression, and the fix was to edit the number, which teaches nobody
    // anything. What this file is FOR is that duplicates collapse, so it
    // asserts exactly that: fewer members than lines, every slug distinct, and
    // the known multi-wave plan present exactly once.
    const abs = path.resolve(
      __dirname,
      '../../../../docs/sprints/2026-W35-the-board-tells-the-truth-in-every-section.md',
    );
    const card = parseSprintFile(abs);
    expect(card).not.toBeNull();
    const members = card!.members;
    // Fewer members than checkbox lines: at least one plan was collapsed.
    const lines = fs.readFileSync(abs, 'utf8').split('\n')
      .filter((l) => /^- \[[ x]\] \[/.test(l)).length;
    expect(members.length).toBeLessThan(lines);
    // Every slug distinct — the collapse is complete, not partial.
    expect(new Set(members.map((m) => m.slug)).size).toBe(members.length);
    // The live multi-wave plan appears exactly once, however many waves it has.
    expect(members.filter((m) => m.slug === 'the-wave-is-a-thing-the-board-can-hold'))
      .toHaveLength(1);
    // Every member carries a slug and a tier.
    for (const m of members) {
      expect(m.slug).toBeTruthy();
      expect(['must', 'should', 'could', 'deferred']).toContain(m.tier);
    }
    // The four-wave plan is one member, at its Must tier.
    const wave = members.filter((m) => m.slug === 'the-wave-is-a-thing-the-board-can-hold');
    expect(wave).toHaveLength(1);
    expect(wave[0].tier).toBe('must');
    // A known Should and a known Could land under the right tier.
    expect(members.find((m) => m.slug === 'a-split-plan-says-it-is-split')?.tier).toBe('should');
    expect(members.find((m) => m.slug === 'loose-checks-what-it-promises')?.tier).toBe('could');
  });

  it('parses both `- [ ]` and `- [x]` — a ticked item is still a member', async () => {
    const abs = writeSprint(
      `# Sprint: Fixture\n\n${STATUS}\n### Must Have\n\n- [ ] [open-one] open\n- [x] [done-one] ticked\n`,
    );
    const card = parseSprintFile(abs)!;
    expect(card.members.map((m) => m.slug)).toEqual(['open-one', 'done-one']);
    expect(card.members.find((m) => m.slug === 'done-one')?.checked).toBe(true);
    expect(card.members.find((m) => m.slug === 'open-one')?.checked).toBe(false);
  });

  it('distinguishes `### Deferred` items from Must/Should/Could', async () => {
    const abs = writeSprint(
      `# Sprint: Fixture\n\n${STATUS}\n` +
        `### Must Have\n\n- [ ] [m] must\n\n` +
        `### Should Have\n\n- [ ] [s] should\n\n` +
        `### Could Have\n\n- [ ] [c] could\n\n` +
        `### Deferred\n\n- [ ] [d] deferred\n`,
    );
    const card = parseSprintFile(abs)!;
    expect(card.members.find((m) => m.slug === 'm')?.tier).toBe('must');
    expect(card.members.find((m) => m.slug === 's')?.tier).toBe('should');
    expect(card.members.find((m) => m.slug === 'c')?.tier).toBe('could');
    expect(card.members.find((m) => m.slug === 'd')?.tier).toBe('deferred');
  });

  it('a `### Deferred` line under prose (not a checkbox) is not a member', async () => {
    // The W35 file's Deferred section is prose bullets, not `- [ ] [slug]`; only
    // checkbox members are read.
    const abs = writeSprint(
      `# Sprint: Fixture\n\n${STATUS}\n### Deferred\n\n- **Renaming Endgame.** prose, no slug\n`,
    );
    expect(parseSprintFile(abs)!.members).toEqual([]);
  });

  it('a sprint file with no members yields an empty list, not an error', async () => {
    const abs = writeSprint(`# Sprint: Empty\n\n${STATUS}\n## Notes\n\nnothing here\n`);
    const card = parseSprintFile(abs)!;
    expect(card.members).toEqual([]);
  });

  it('dedupes a slug repeated across waves to one member, first tier wins', async () => {
    // A plan sliced into waves lists its slug once per wave; the sprint contains
    // it once. First occurrence (highest tier, read top-down) wins.
    const abs = writeSprint(
      `# Sprint: Fixture\n\n${STATUS}\n` +
        `### Must Have\n\n- [ ] [w] Wave one\n- [ ] [w] Wave two\n\n` +
        `### Should Have\n\n- [ ] [w] Wave three\n`,
    );
    const card = parseSprintFile(abs)!;
    const w = card.members.filter((m) => m.slug === 'w');
    expect(w).toHaveLength(1);
    expect(w[0].tier).toBe('must');
  });

  it('marks every parsed member known:true — the file cannot tell what exists', async () => {
    const abs = writeSprint(
      `# Sprint: Fixture\n\n${STATUS}\n### Must Have\n\n- [ ] [anything] x\n`,
    );
    expect(parseSprintFile(abs)!.members[0].known).toBe(true);
  });

  // --- A BARE ITEM IS A MEMBER ---------------------------------------------
  //
  // The third of three readers of one sprint format. A bare `- [ ] task` was an
  // item to `plot-sprint-release.sh` and not a member here, so the board dropped
  // the lightweight form the skill documents. Measured on this estate
  // 2026-09-25: five such lines across two live sprint files.
  //
  // THE ORACLE ABOVE BAKES THE BRACKET IN on purpose — `:45` filters
  // `/^- \[[ x]\] \[/` because its subject is this repo's own W35 file, which
  // contains no bare line. These cases sit beside it rather than rewriting it.

  it('reads a bare `- [ ] task` as a member carrying its text', async () => {
    const abs = writeSprint(
      `# Sprint: Fixture\n\n${STATUS}\n### Must Have\n\n- [ ] rename the deploy step\n`,
    );
    const members = parseSprintFile(abs)!.members;
    expect(members).toHaveLength(1);
    expect(members[0]).toMatchObject({
      slug: '',
      text: 'rename the deploy step',
      tier: 'must',
      checked: false,
    });
  });

  it('keeps every bare member of an all-bare sprint', async () => {
    // THE COUNT IS THE ASSERTION. With the bracket optional and the dedup left
    // keyed on the captured slug, all eight collide on `''` and one survives.
    const must = Array.from({ length: 8 }, (_, i) => `- [ ] task ${i}`).join('\n');
    const abs = writeSprint(`# Sprint: Fixture\n\n${STATUS}\n### Must Have\n\n${must}\n`);
    expect(parseSprintFile(abs)!.members).toHaveLength(8);
  });

  it('counts two identical bare lines as two members', async () => {
    // The key must not be the item text.
    const abs = writeSprint(
      `# Sprint: Fixture\n\n${STATUS}\n### Must Have\n\n- [ ] same\n- [ ] same\n`,
    );
    expect(parseSprintFile(abs)!.members).toHaveLength(2);
  });

  it('mixes bare and linked members in one tier', async () => {
    const abs = writeSprint(
      `# Sprint: Fixture\n\n${STATUS}\n### Must Have\n\n` +
        `- [ ] rename the deploy step\n- [x] [a-plan] the linked one\n- [ ] update the runbook\n`,
    );
    const members = parseSprintFile(abs)!.members;
    expect(members).toHaveLength(3);
    expect(members.map((m) => m.slug)).toEqual(['', 'a-plan', '']);
    expect(members[1].checked).toBe(true);
  });

  it('a prose bullet is still not a member, bracket or no bracket', async () => {
    // THE PROPERTY THE MANDATORY BRACKET USED TO ENFORCE BY ACCIDENT. What
    // makes a member is the CHECKBOX, so a `- **Renaming Endgame.**` bullet is
    // still excluded — by the anchor rather than by the second bracket.
    const abs = writeSprint(
      `# Sprint: Fixture\n\n${STATUS}\n### Deferred\n\n` +
        `- **Renaming Endgame.** prose, no slug\n- plain bullet\n`,
    );
    expect(parseSprintFile(abs)!.members).toEqual([]);
  });
});

describe('collectSprints — a slug naming no plan is reported, not dropped', () => {
  /** Build a sprint directory holding `<file>` and return its repoRoot + sprintDir. */
  const withSprintDir = (fileName: string, body: string): { repoRoot: string; sprintDir: string } => {
    const repoRoot = trackTemp(fs.mkdtempSync(path.join(os.tmpdir(), 'sprint-collect-')));
    const sprintDir = path.join(repoRoot, 'docs/sprints');
    fs.mkdirSync(sprintDir, { recursive: true });
    fs.writeFileSync(path.join(sprintDir, fileName), body, 'utf8');
    return { repoRoot, sprintDir: 'docs/sprints' };
  };

  it('flags a member whose slug matches no known plan, keeping it in the list', async () => {
    const { repoRoot, sprintDir } = withSprintDir(
      '2026-W40-fixture.md',
      `# Sprint: Fixture\n\n${STATUS}\n### Must Have\n\n- [ ] [real-plan] here\n- [ ] [ghost-plan] renamed away\n`,
    );
    const sprints = await collectSprints(repoRoot, sprintDir, new Set(['real-plan']));
    expect(sprints).toHaveLength(1);
    const byslug = Object.fromEntries(sprints[0].members.map((m) => [m.slug, m]));
    // The ghost is present, flagged — never silently absent.
    expect(byslug['ghost-plan']).toBeDefined();
    expect(byslug['ghost-plan'].known).toBe(false);
    expect(byslug['real-plan'].known).toBe(true);
  });

  it('leaves every member known when no plan set is supplied (back-compat)', async () => {
    const { repoRoot, sprintDir } = withSprintDir(
      '2026-W40-fixture.md',
      `# Sprint: Fixture\n\n${STATUS}\n### Must Have\n\n- [ ] [any] x\n`,
    );
    const sprints = await collectSprints(repoRoot, sprintDir);
    expect(sprints[0].members[0].known).toBe(true);
  });

  it('does NOT flag a bare item unknown — it names no plan to look up', async () => {
    // A BARE ITEM IS NOT AN UNKNOWN PLAN. `known: false` means *the sprint
    // lists a plan the board cannot find*, which earns the `?` badge. A line
    // naming no plan never made that claim, so flagging it would report a
    // missing plan that was never named — the separation `scoreItem` draws
    // between `no-plan-named` and a failed lookup.
    const { repoRoot, sprintDir } = withSprintDir(
      '2026-W40-fixture.md',
      `# Sprint: Fixture\n\n${STATUS}\n### Must Have\n\n` +
        `- [ ] [real-plan] here\n- [ ] rename the deploy step\n- [ ] [ghost-plan] renamed away\n`,
    );
    const sprints = await collectSprints(repoRoot, sprintDir, new Set(['real-plan']));
    const members = sprints[0].members;
    expect(members).toHaveLength(3);
    const bare = members.find((m) => m.slug === '')!;
    expect(bare.known).toBe(true);
    expect(bare.text).toBe('rename the deploy step');
    // The genuine ghost is still flagged — the exemption is for `''` alone.
    expect(members.find((m) => m.slug === 'ghost-plan')!.known).toBe(false);
  });
});

describe('collectSprints — the sprint files decide, not the active/ index', () => {
  /** A sprint directory holding one `2026-W51-fixture.md` in `state`, with no `active/` link. */
  const unlinked = (state: string): { repoRoot: string; sprintDir: string } => {
    const repoRoot = trackTemp(fs.mkdtempSync(path.join(os.tmpdir(), 'sprint-unlinked-')));
    const sprintDir = path.join(repoRoot, 'docs/sprints');
    fs.mkdirSync(sprintDir, { recursive: true });
    fs.writeFileSync(
      path.join(sprintDir, '2026-W51-fixture.md'),
      `# Sprint: Fixture\n\n## Status\n\n- **State:** ${state}\n\n### Must Have\n\n- [ ] [a-plan] x\n`,
      'utf8',
    );
    return { repoRoot, sprintDir: 'docs/sprints' };
  };

  it('returns one card with phase Planning for a Planning file with no active/ link', async () => {
    const { repoRoot, sprintDir } = unlinked('Planning');
    const sprints = await collectSprints(repoRoot, sprintDir);
    expect(sprints.map((s) => [s.slug, s.phase])).toEqual([['fixture', 'Planning']]);
  });

  it('returns one card with phase Committed for a Committed file with no active/ link', async () => {
    const { repoRoot, sprintDir } = unlinked('Committed');
    expect((await collectSprints(repoRoot, sprintDir)).map((s) => s.phase)).toEqual(['Committed']);
  });

  it('returns none for a Closed file', async () => {
    const { repoRoot, sprintDir } = unlinked('Closed');
    expect(await collectSprints(repoRoot, sprintDir)).toEqual([]);
  });

  it('reads an Active sprint linked under active/ once, by its dated file', async () => {
    const { repoRoot, sprintDir } = unlinked('Active');
    fs.mkdirSync(path.join(repoRoot, sprintDir, 'active'));
    fs.symlinkSync('../2026-W51-fixture.md', path.join(repoRoot, sprintDir, 'active', 'fixture.md'));
    expect((await collectSprints(repoRoot, sprintDir)).map((s) => [s.slug, s.phase])).toEqual([['fixture', 'Active']]);
  });
});
