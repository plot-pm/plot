// Contract tests for skill prose that a bundle answer depends on: a skill step
// that names a `plot-ask.mjs` question must name how it branches on the answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(here, '..', '..');

const read = (p: string) => readFileSync(path.join(repoRoot, p), 'utf8');

/** The text of a `### ` section, from its heading to the next `### ` or `## ` heading. */
const step = (text: string, title: string) => {
  const lines = text.split('\n');
  const start = lines.findIndex((l: string) => l.startsWith('### ') && l.slice(4).trim() === title);
  if (start < 0) return '';
  const end = lines.findIndex((l: string, i: number) => i > start && /^#{2,3} /.test(l));
  return lines.slice(start, end < 0 ? undefined : end).join('\n');
};

const preflight = step(read('skills/plot-implement/SKILL.md'), '2. Staleness Preflight');

/** The bullet of the step whose first line names shape drift, with its sub-bullets. */
const shapeBullet = (() => {
  const lines = preflight.split('\n');
  const start = lines.findIndex((l: string) => l.startsWith('- **Shape drift:**'));
  if (start < 0) return '';
  const end = lines.findIndex((l: string, i: number) => i > start && /^\S/.test(l));
  return lines.slice(start, end < 0 ? undefined : end).join('\n');
})();

test('plot-implement step 2 has a shape-drift bullet that names plot-ask.mjs shape-drift', () => {
  assert.notEqual(preflight, '', 'step 2 "Staleness Preflight" not found');
  assert.notEqual(shapeBullet, '', 'step 2 holds no "- **Shape drift:**" bullet');
  assert.match(shapeBullet, /plot-ask\.mjs shape-drift <slug>/);
});

test('plot-implement step 2 stops on shape drift under PLOT_UNATTENDED=1 with the PLOT-UNASKED line', () => {
  const drift = shapeBullet.split('\n').find((l: string) => /`drift <changes>`/.test(l)) ?? '';
  assert.match(drift, /PLOT_UNATTENDED=1/);
  assert.match(drift, /stop/i);
  assert.match(drift, /PLOT-UNASKED/);
  assert.match(preflight, /PLOT-UNASKED: How should this plan's drift be handled\?/);
});

test('plot-implement step 2 says no-reading and clean do not stop the preflight', () => {
  const noReading = shapeBullet.split('\n').find((l: string) => /`no-reading`/.test(l)) ?? '';
  assert.match(noReading, /does not stop/);
  const clean = shapeBullet.split('\n').find((l: string) => /`clean`:/.test(l)) ?? '';
  assert.match(clean, /does not stop/);
});

test('plot-implement step 2 branches on the exit code and reads unaskable as no answer, never clean', () => {
  assert.match(shapeBullet, /exit code/);
  const unaskable = shapeBullet.split('\n').find((l: string) => /`unaskable <why>`/.test(l)) ?? '';
  assert.match(unaskable, /Exit 2/);
  assert.match(unaskable, /never read it as `clean`/);
});

// The shape gates described where an author meets them. Each refusal word a
// skill names must be a word `ApproveRefusal` holds, so a grep finds both.
const approveRefusals = (() => {
  const src = read('packages/domain/src/workflows/approve.ts');
  const m = src.match(/export type ApproveRefusal =([\s\S]*?);/);
  return new Set([...(m?.[1] ?? '').matchAll(/'([a-z-]+)'/g)].map((x) => x[1]));
})();

const challenge = read('skills/challenge-the-plan/SKILL.md');
const shapes = read('skills/feature-shapes/SKILL.md');
const approve = read('skills/plot-approve/SKILL.md');

test('challenge-the-plan names shape-h, shape-o-examples-absent and the PLOT-UNASKED stop for a disagreement', () => {
  assert.match(challenge, /`shape-h`/);
  assert.match(challenge, /`shape-o-examples-absent`/);
  assert.match(
    challenge,
    /`PLOT-UNASKED: The author's letter and the juror's letter disagree — which letter does the plan carry\? — stopped — [^`]+`/,
  );
});

test('feature-shapes names the levels on, disagree and all and the two readings that move them', () => {
  const factory = shapes.slice(shapes.indexOf('## Shape Gates in the Plot Factory'));
  assert.notEqual(shapes.indexOf('## Shape Gates in the Plot Factory'), -1);
  assert.match(factory, /without Plot/);
  for (const level of ['`on`', '`disagree`', '`all`']) assert.ok(factory.includes(level), `factory half does not name ${level}`);
  assert.match(factory, /kappa 0\.70 or more over at least 50 plans/);
  assert.match(factory, /at least 64 plans/);
  assert.match(factory, /jwloka/);
});

test('plot-approve names the person arm, shape-o-expert-unnamed and shape-o-examples-absent', () => {
  assert.match(approve, /`shape-o-expert-unnamed`/);
  assert.match(approve, /`shape-o-examples-absent`/);
  assert.match(approve, /author V, juror O on <sha>/);
  assert.match(approve, /`review-human`/);
});

test('each shape refusal word the three skills name is a word ApproveRefusal holds', () => {
  assert.ok(approveRefusals.has('shape-h'), 'ApproveRefusal could not be read');
  // Words that start with `shape-` and name a command, a lens or a file, not a refusal.
  const notRefusals = new Set(['shape-tally', 'shape-and-slices', 'shape-drift', 'shape-round']);
  for (const [name, text] of [['challenge-the-plan', challenge], ['feature-shapes', shapes], ['plot-approve', approve]]) {
    for (const [, word] of text.matchAll(/`(shape-[a-z]+(?:-[a-z]+)*)`/g)) {
      if (notRefusals.has(word)) continue;
      assert.ok(approveRefusals.has(word), `${name} names \`${word}\`, which ApproveRefusal does not hold`);
    }
  }
});

// PHASE 7B STATES THE TEST IT RUNS (#2650). It claimed a moved branch without
// comparing the remote tip to HEAD, reported a rejected push as uncommitted
// edits, and cited `needs-design.ts` line numbers that move with every edit.
test('challenge-the-plan Phase 7b compares REMOTE_NOW to HEAD and names a rejected push', () => {
  const phase = step(challenge, 'Phase 7b: Push to a plan PR branch');
  assert.notEqual(phase, '', 'Phase 7b must exist');
  assert.match(phase, /\[ "\$REMOTE_NOW" = "\$\(git rev-parse HEAD\)" \]/, 'step 1 must compare REMOTE_NOW to HEAD');
  assert.match(phase, /git merge-base --is-ancestor "\$REMOTE_NOW" HEAD/, 'step 1 must ask whether HEAD contains REMOTE_NOW');
  assert.match(phase, /plan-pr-push-rejected: the round is committed in <worktree path>;\s+origin\/\$BRANCH moved after the fetch/,
    'a rejected push must be reported by its own message');
  assert.doesNotMatch(phase, /needs-design\.ts:\d/, 'Phase 7b must cite no needs-design.ts line number');
});

// APPROVAL READIES A DRAFT PLAN PR (2026-12-19). Under `Review: pr`, `none` or
// `ballot`, `approve.ts` runs `pr-ready` on an open draft PR and then merges it;
// the skill said the same command refused a draft.
test('plot-approve says no draft PR is refused', () => {
  for (const phrase of [/refuses a draft/, /PR that is draft/, /A draft PR, a closed PR/, /non-draft state/]) {
    assert.doesNotMatch(approve, phrase);
  }
});

test('plot-approve step 3 says approval takes a draft plan PR out of draft', () => {
  const effect = step(approve, '3. Effect and Record the Approval');
  assert.notEqual(effect, '', 'step 3 "Effect and Record the Approval" not found');
  assert.match(effect, /marks an open draft plan PR ready/);
});

// THE CLAIM IS A COMMIT OF ITS OWN (finding 3, docs/domain/model/README.md). A
// pushed ref with no commit of its own is accepted again by a second session:
// `claim-push.sh` lines 2 and 3. The block builds what `Refs.claimBranch`
// builds and pushes it as an exclusive create.
test('plot-implement step 3 claims with an empty commit, a nonce and an exclusive push', () => {
  const setup = step(read('skills/plot-implement/SKILL.md'), "3. Branch Setup — per the plan's recorded answers");
  assert.notEqual(setup, '', 'step 3 must exist');
  const claim = setup.split('```bash').find((block) => block.includes('THE CLAIM'));
  assert.ok(claim, 'step 3 must hold a bash block marked THE CLAIM');
  assert.match(claim, /git commit-tree "origin\/\$DEFAULT_BRANCH\^\{tree\}" -p "origin\/\$DEFAULT_BRANCH"/);
  assert.match(claim, /-m "plot: claim \$BRANCH" -m "claim-id: /);
  assert.match(claim, /git push --force-with-lease="refs\/heads\/\$BRANCH:" origin "\$CLAIM:refs\/heads\/\$BRANCH"/);
  assert.doesNotMatch(claim, /git push -u origin "\$BRANCH"/, 'the claim must not push a bare ref');
});
