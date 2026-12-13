// Contract test for skills/plot/scripts/plot-sprint-release.sh — the facts
// behind the sprint/release gate.
//
// The script decides NOTHING. It reports a sprint's declared release target
// and the state of each MoSCoW item; /plot-release applies the rule (Must
// refuses, Should prompts, Could neither). So these tests pin the FACTS the
// rule reads, plus the one judgement the script does make: what counts as
// finished when the checkbox and the plan estate disagree.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'plot-sprint-release.sh');

// One MoSCoW item as the script reports it.
interface SprintItem {
  state: string;
  checked: boolean;
  delivered: boolean | string;
  slug: string;
  text: string;
  issues: string[];
  ticket: string;
}

// One sprint's facts.
interface SprintFacts {
  sprint: string;
  file: string;
  phase: string;
  release: string;
  must: SprintItem[];
  should: SprintItem[];
  could: SprintItem[];
}

// The script's whole answer: every sprint, and the single one mirrored at top level.
interface ReleaseFacts extends SprintFacts {
  sprints: SprintFacts[];
  note: string;
}

// A plan naming an issue, as `repo` writes it.
interface PlanSpec {
  slug: string;
  issue?: string;
  state?: string;
  ticket?: string;
}

interface RepoSpec {
  release?: string;
  must?: string[];
  should?: string[];
  could?: string[];
  delivered?: string[];
  active?: string[];
  withdrawn?: (string | [string, string])[];
  plans?: PlanSpec[];
  tracker?: string;
  activeSprint?: boolean;
  phase?: string;
  second?: { must: string[] };
}

let tmp: string;
function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { encoding: 'utf8', cwd });
}
function run(cwd: string, ...args: string[]): ReleaseFacts {
  return JSON.parse(execFileSync('bash', [script, ...args], { encoding: 'utf8', cwd }));
}

// A sprint repo: plans land in delivered/ or active/, items reference them by
// slug. `release` omitted → no `Release:` line at all, the pre-existing shape.
function repo({ release, must = [], should = [], could = [], delivered = [], active = [], withdrawn = [], plans = [], tracker, activeSprint = true, phase = 'Active', second }: RepoSpec = {}) {
  const w = fs.mkdtempSync(path.join(tmp, 'r-'));
  git(w, 'init', '-q', '-b', 'main');
  git(w, 'config', 'user.email', 'test@example.invalid');
  git(w, 'config', 'user.name', 'Plot Test');
  fs.writeFileSync(path.join(w, 'CLAUDE.md'),
    '## Plot Config\n\n- **Plan directory:** docs/plans/\n' +
    '- **Active index:** docs/plans/active/\n' +
    '- **Delivered index:** docs/plans/delivered/\n' +
    '- **Sprint directory:** docs/sprints/\n' +
    (tracker === undefined ? '' : `- **Tracker:** ${tracker}\n`));
  for (const d of ['docs/plans/active', 'docs/plans/delivered', 'docs/sprints/active']) {
    fs.mkdirSync(path.join(w, d), { recursive: true });
  }
  for (const slug of delivered) fs.writeFileSync(path.join(w, 'docs/plans/delivered', `${slug}.md`), '# ' + slug);
  for (const slug of active) fs.writeFileSync(path.join(w, 'docs/plans/active', `${slug}.md`), '# ' + slug);
  // A withdrawn plan is a REAL plan file in the plan directory, because the
  // phase is read from `State:` through `plot-plan-meta.sh` rather than from a
  // directory. `Rejected` and `Superseded` are one reading, so both are
  // constructible: `['alpha']` gives Rejected, `[['alpha','Superseded']]` the
  // other.
  for (const entry of withdrawn) {
    const [slug, state = 'Rejected'] = Array.isArray(entry) ? entry : [entry];
    fs.writeFileSync(
      path.join(w, 'docs/plans', `2026-08-20-${slug}.md`),
      `# ${slug}\n\n## Status\n\n- **State:** ${state}\n- **Type:** bug\n`,
    );
  }
  // A plan naming an issue: `{ slug, issue, state, ticket }`, where an absent
  // `state` writes no `State:` line and the plan's phase reads `NONE`. `ticket`
  // is frontmatter-only — it has no canonical `## Status` counterpart, so a
  // plan testing it omits `issue` to prove the frontmatter path alone resolves
  // the key.
  for (const { slug, issue, state, ticket } of plans) {
    const frontmatter = ticket === undefined ? '' : `---\nticket: ${ticket}\n---\n\n`;
    fs.writeFileSync(
      path.join(w, 'docs/plans', `2026-08-20-${slug}.md`),
      frontmatter + `# ${slug}\n\n## Status\n\n` + (state === undefined ? '' : `- **State:** ${state}\n`) +
        `- **Type:** feature\n` + (issue === undefined ? '' : `- **Issue:** ${issue}\n`),
    );
  }

  const tier = (name: string, items: string[]) => `### ${name}\n\n` + (items.length ? items.join('\n') + '\n' : '<!-- none -->\n') + '\n';
  const body =
    '# Sprint: Test\n\n> A goal.\n\n## Status\n\n' +
    `- **Phase:** ${phase}\n- **Start:** 2026-08-18\n- **End:** 2026-08-22\n` +
    (release === undefined ? '' : `- **Release:** ${release}\n`) +
    '\n## Sprint Goal\n\nProse.\n\n' +
    tier('Must Have', must) + tier('Should Have', should) + tier('Could Have', could) +
    tier('Deferred', []) +
    '## Retrospective\n\n## Notes\n\nSome note.\n';
  fs.writeFileSync(path.join(w, 'docs/sprints/2026-W34-demo.md'), body);
  if (activeSprint) fs.symlinkSync('../2026-W34-demo.md', path.join(w, 'docs/sprints/active/demo.md'));
  if (second) {
    fs.writeFileSync(path.join(w, 'docs/sprints/2026-W34-other.md'),
      body.replace('# Sprint: Test', '# Sprint: Other')
          .replace(/### Must Have\n\n[\s\S]*?\n\n### Should/, `### Must Have\n\n${second.must.join('\n')}\n\n### Should`));
    fs.symlinkSync('../2026-W34-other.md', path.join(w, 'docs/sprints/active/other.md'));
  }
  git(w, 'add', '-A');
  git(w, 'commit', '-qm', 'init');
  return w;
}

before(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-sr-')); });
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// --- The field itself -------------------------------------------------------

test('a sprint with no Release: reports an empty target — behaves exactly as today', () => {
  const w = repo({ must: ['- [ ] [alpha] Do alpha'], active: ['alpha'] });
  const r = run(w);
  assert.equal(r.release, '', 'no Release: line must read as no target');
  assert.equal(r.must.length, 1, 'items are still reported; only the target is absent');
});

test('a declared Release: is reported verbatim, and is never validated', () => {
  // The plan is explicit: 2.5.2 is named before it is cut, so the gate checks
  // Must Haves and never the version string. A typo is the release command's
  // problem, not the sprint's.
  for (const v of ['2.5.2', 'v3.0.0-rc.1', 'not-a-version', '2.5.2 (probably)']) {
    const w = repo({ release: v });
    assert.equal(run(w).release, v, `must pass through ${v} untouched`);
  }
});

test('a template placeholder is not a declared target', () => {
  const w = repo({ release: '<version>' });
  assert.equal(run(w).release, '', 'an unfilled placeholder behaves as absent');
});

test('Release: is read from ## Status, not from prose elsewhere in the file', () => {
  const w = repo({ must: [] });
  const f = path.join(w, 'docs/sprints/2026-W34-demo.md');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('Some note.', '- **Release:** 9.9.9 (mentioned in a note)'));
  assert.equal(run(w).release, '', 'a Release: outside ## Status is prose, not the target');
});

// --- What counts as finished ------------------------------------------------

test('unchecked with the plan still active is open', () => {
  const w = repo({ must: ['- [ ] [alpha] Do alpha'], active: ['alpha'] });
  assert.equal(run(w).must[0].state, 'open');
});

test('checked with the plan delivered is done', () => {
  const w = repo({ must: ['- [x] [alpha] Do alpha'], delivered: ['alpha'] });
  assert.equal(run(w).must[0].state, 'done');
});

test('unchecked with the plan delivered is done — bookkeeping lag, not a dispute', () => {
  // Measured against this repo's first real sprint: all four Must Haves were
  // unchecked with their plans in delivered/, because /plot-deliver moves the
  // plan and nobody re-ticks the box. A gate firing here would fire on every
  // live sprint, which is how --ignore-sprint becomes reflexive.
  const w = repo({ must: ['- [ ] [alpha] Do alpha'], delivered: ['alpha'] });
  assert.equal(run(w).must[0].state, 'done');
});

test('checked with the plan NOT delivered is disputed — the claim the estate denies', () => {
  // /plot-sprint close already calls this a false-positive completion. The
  // release gate must not be the more lenient of the two commands.
  const w = repo({ must: ['- [x] [alpha] Do alpha'], active: ['alpha'] });
  const r = run(w);
  assert.equal(r.must[0].state, 'disputed');
  assert.equal(r.must[0].checked, true);
  assert.equal(r.must[0].delivered, false);
});

// --- A withdrawn plan ------------------------------------------------------
//
// `State: Rejected` or `Superseded` means somebody decided the plan will not
// deliver. Measured 2026-09-07: unticked such an item read `open` and blocked
// the release forever over work nobody was doing; ticked it read `disputed`,
// which sends a reader to find a disagreement that is not there.

test('unchecked with the plan Rejected is withdrawn, not open', () => {
  const w = repo({ must: ['- [ ] [alpha] Do alpha'], withdrawn: ['alpha'] });
  const r = run(w);
  assert.equal(r.must[0].state, 'withdrawn');
  assert.equal(r.must[0].delivered, 'withdrawn');
});

test('checked with the plan Rejected is withdrawn, not disputed', () => {
  // The checkbox stops mattering: the box and the plan agree completely, so
  // there is no dispute to report.
  const w = repo({ must: ['- [x] [alpha] Do alpha'], withdrawn: ['alpha'] });
  assert.equal(run(w).must[0].state, 'withdrawn');
});

test('Superseded reads the same as Rejected — they differ in why, not in whether', () => {
  const w = repo({ must: ['- [ ] [alpha] Do alpha'], withdrawn: [['alpha', 'Superseded']] });
  assert.equal(run(w).must[0].state, 'withdrawn');
});

test('a withdrawn plan outranks the Delivered index, because it is asked first', () => {
  // A rejected plan is not in delivered/ either, so testing delivery first
  // would report `false` and lose the decision.
  const w = repo({ must: ['- [x] [alpha] Do alpha'], withdrawn: ['alpha'], delivered: ['alpha'] });
  assert.equal(run(w).must[0].state, 'withdrawn');
});

// --- A plan's issue keys -----------------------------------------------------
//
// `plan_delivery` reads phase and issues in one sed pass. A `\t` in that
// replacement is a literal `t` under BSD sed, which puts the whole line into
// `phase` and empties `issues` — so the separator is pinned in the source too,
// because a Linux run cannot reproduce the BSD reading.

test("a Must-have carries its plan's Jira key, and a rejected one still reads withdrawn", () => {
  const w = repo({
    tracker: 'jira https://example.atlassian.net PROJ',
    must: ['- [ ] [alpha] Do alpha', '- [ ] [beta] Do beta'],
    plans: [{ slug: 'alpha', issue: 'PROJ-1', state: 'Approved' }, { slug: 'beta', issue: 'PROJ-2', state: 'Rejected' }],
  });
  const r = run(w);
  assert.deepEqual(r.must.map((m: SprintItem) => [m.state, m.issues]), [['open', ['PROJ-1']], ['withdrawn', ['PROJ-2']]]);
});

test('a plan with no State: line keeps its Jira key', () => {
  const w = repo({
    tracker: 'jira https://example.atlassian.net PROJ',
    must: ['- [ ] [alpha] Do alpha'],
    plans: [{ slug: 'alpha', issue: 'PROJ-3' }],
  });
  assert.deepEqual(run(w).must[0].issues, ['PROJ-3']);
});

test("a plan's ticket: frontmatter survives the collector even where it names no Issue: line", () => {
  const w = repo({
    tracker: 'jira https://example.atlassian.net PROJ',
    must: ['- [ ] [alpha] Do alpha'],
    plans: [{ slug: 'alpha', ticket: 'PROJ-42' }],
  });
  const r = run(w);
  assert.deepEqual(r.must[0].issues, [], 'no Issue: line means no issues entry');
  assert.equal(r.must[0].ticket, 'PROJ-42');
});

test('a plan with neither an Issue: line nor ticket: frontmatter reports an empty ticket', () => {
  const w = repo({
    tracker: 'jira https://example.atlassian.net PROJ',
    must: ['- [ ] [alpha] Do alpha'],
    plans: [{ slug: 'alpha', state: 'Approved' }],
  });
  assert.equal(run(w).must[0].ticket, '');
});

test('no sed replacement in the collector writes \\t — BSD sed reads it as a literal t', () => {
  const src = fs.readFileSync(script, 'utf8');
  const offenders = src.split('\n').filter((l) => /\bsed\b/.test(l) || /^\s+sed /.test(l)).filter((l) => /\\[0-9]\\t|\\t\\[0-9]/.test(l));
  assert.deepEqual(offenders, []);
});

test('a struck-through reference still names its plan', () => {
  // `~~[slug]~~` is how this estate marks an item that LEFT the sprint. The
  // slug regex was anchored at `^\[`, so both such lines read as naming no plan
  // and were scored on their checkbox alone — one of them over a Rejected plan.
  const w = repo({ must: ['- [x] ~~[alpha]~~ Do alpha'], withdrawn: ['alpha'] });
  const r = run(w);
  assert.equal(r.must[0].slug, 'alpha');
  assert.equal(r.must[0].state, 'withdrawn');
});

test('a lightweight task without a slug is taken at its checkbox, and says so', () => {
  const w = repo({ must: ['- [x] Update the changelog by hand', '- [ ] Ask legal'] });
  const r = run(w);
  assert.equal(r.must[0].state, 'done');
  assert.equal(r.must[1].state, 'open');
  assert.equal(r.must[0].delivered, 'none', 'no slug means no lookup happened — reported, not implied');
  assert.equal(r.must[0].slug, '');
});

// --- The tiers stay distinct ------------------------------------------------

test('all three tiers are reported separately, so the caller can treat them differently', () => {
  const w = repo({
    must:   ['- [ ] [m1] Must one'],
    should: ['- [ ] [s1] Should one'],
    could:  ['- [ ] [c1] Could one'],
    active: ['m1', 's1', 'c1'],
  });
  const r = run(w);
  assert.equal(r.must.length, 1);
  assert.equal(r.should.length, 1);
  assert.equal(r.could.length, 1);
  assert.equal(r.must[0].slug, 'm1');
  assert.equal(r.should[0].slug, 's1');
  assert.equal(r.could[0].slug, 'c1');
});

test('Deferred items belong to no tier — moving an item there clears it from Must', () => {
  // Option 2 of /plot-sprint close moves incomplete must-haves to Deferred.
  // The plan names that as one of the three ways past the gate, so a deferred
  // item must not still count as an open Must Have.
  const w = repo({ must: [], active: ['alpha'] });
  const f = path.join(w, 'docs/sprints/2026-W34-demo.md');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8')
    .replace('### Deferred\n\n<!-- none -->', '### Deferred\n\n- [ ] [alpha] Do alpha'));
  const r = run(w);
  assert.equal(r.must.length, 0, 'a deferred item is not an open Must Have');
});

// --- Item text --------------------------------------------------------------

test('item text survives markdown, and the automation annotation is stripped', () => {
  const w = repo({
    must: ['- [ ] [alpha] Uses `backticks`, a "quote" and — a dash <!-- pr: #12, status: draft -->'],
    active: ['alpha'],
  });
  const r = run(w);
  assert.equal(r.must[0].text, '[alpha] Uses `backticks`, a "quote" and — a dash');
  assert.ok(!r.must[0].text.includes('<!--'), 'the annotation is machinery, not the item');
});

// --- Resolution -------------------------------------------------------------

test('the single active sprint is found without being named', () => {
  const w = repo({ release: '2.5.2' });
  assert.equal(run(w).release, '2.5.2');
  assert.equal(run(w).sprint, 'demo');
});

test('an explicit slug resolves a sprint that is not active', () => {
  const w = repo({ release: '2.5.2', activeSprint: false, phase: 'Closed' });
  const r = run(w, 'demo');
  assert.equal(r.release, '2.5.2');
  assert.equal(r.phase, 'Closed');
});

test('no active sprint is reported, never guessed', () => {
  const w = repo({ activeSprint: false });
  const r = run(w);
  assert.equal(r.release, '');
  assert.match(r.note, /no active sprint/);
  assert.equal(r.must.length, 0);
});

test('a slug naming no sprint reports that, and exits clean', () => {
  const w = repo({});
  const r = run(w, 'nonexistent');
  assert.match(r.note, /nonexistent/);
});

test('the phase is reported so the caller can tell an Active sprint from a Closed one', () => {
  // Only an ACTIVE sprint gates a release; the script reports the phase and
  // lets /plot-release decide, rather than filtering silently.
  const w = repo({ release: '2.5.2', phase: 'Planning' });
  assert.equal(run(w).phase, 'Planning');
});

// --- Two teams, one train ---------------------------------------------------

test('two active sprints targeting one release are both reported, not refused', () => {
  // The plan calls this legitimate — two teams, one train — so the script
  // answers to both rather than making the caller pick. The output is an
  // array for exactly this case.
  const w = repo({
    release: '2.5.2',
    must: ['- [ ] [alpha] Do alpha'],
    active: ['alpha', 'beta'],
    second: { must: ['- [ ] [beta] Do beta'] },
  });
  const r = run(w);
  assert.equal(r.sprints.length, 2, 'both active sprints are reported');
  const slugs = r.sprints.map((x: SprintFacts) => x.sprint).sort();
  assert.deepEqual(slugs, ['demo', 'other']);
  for (const sp of r.sprints) {
    assert.equal(sp.release, '2.5.2', 'each names its own target');
    assert.equal(sp.must.length, 1);
    assert.equal(sp.must[0].state, 'open');
  }
});

test('with many sprints nothing is mirrored to the top level — picking one would be answering "which?"', () => {
  const w = repo({ release: '2.5.2', must: ['- [ ] [alpha] Do alpha'], active: ['alpha'], second: { must: [] } });
  const r = run(w);
  assert.equal(r.sprint, '', 'no single sprint is promoted');
  assert.equal(r.must.length, 0, 'and no single sprint\'s items are either');
  assert.equal(r.sprints.length, 2, 'the facts are all still there, in the array');
});

test('the single-sprint case is mirrored at top level, so the common read needs no indexing', () => {
  const w = repo({ release: '2.5.2', must: ['- [ ] [alpha] Do alpha'], active: ['alpha'] });
  const r = run(w);
  assert.equal(r.sprints.length, 1);
  assert.equal(r.sprint, r.sprints[0].sprint);
  assert.equal(r.release, r.sprints[0].release);
  assert.deepEqual(r.must, r.sprints[0].must);
});

// --- Paths ------------------------------------------------------------------

test('the active symlink resolves to the real file, reported without an active/../ detour', () => {
  // /plot-sprint start creates `active/<slug>.md -> ../<week>-<slug>.md`, so
  // every active sprint arrives through a relative symlink. The path is
  // normalized textually rather than with `readlink -f`/`realpath`: those
  // differ between GNU and BSD — CI is Linux, most authors are on macOS — and
  // both would return an absolute path where every other path here is
  // repo-relative.
  const w = repo({ release: '2.5.2' });
  const r = run(w);
  assert.equal(r.file, 'docs/sprints/2026-W34-demo.md');
  assert.ok(!r.file.includes('..'), 'no unresolved parent segment');
  assert.ok(!path.isAbsolute(r.file), 'stays repo-relative like every other path');
});
