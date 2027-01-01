// Contract test for WHERE an approval writes its `Approved:` record.
//
// The shipped plan template (`skills/plot/templates/plan.md`) ends `## Status`
// with an HTML comment that names the transition records. Until 2026-12-21 that
// comment held record-shaped placeholder lines:
//
//     <!-- Transition records — written by the workflow commands, not by hand:
//     - **Approved:** <date>, <who>, <channel>
//     - **Started:** <date>, <who>, <branch>   (one line per started branch)
//     -->
//
// Those lines are list items. `append_approved_line` scanned `## Status` for
// the last list item and appended after it, so on any plan written from the
// shipped template the record landed INSIDE the comment. The tests at the end
// of this file hold the template to no record-shaped line at all.
//
// THE FAILURE IS SILENT IN BOTH DIRECTIONS. The PR merges, the phase flips,
// the summary says `record=written`. But `plot-plan-meta.sh` reads the record
// from the document and not from the comment, so it answers
// `approved_raw: ""` for a plan approved seconds earlier — and the board, the
// release gate and `/plot-deliver` all read it through that parser. Reported
// against Plot 2.20.0 as a plugin install (#981) and reproduced here directly
// against the shipped template, 2026-09-25.
//
// `plot-deliver.sh:330` has shipped the guard since #597 (2026-09-01) with
// `deliver-record-outside-comments.test.ts`, which this file is modelled on.
// The assertion is the round trip, not the line number: approve, then ask
// `plot-plan-meta.sh` what the plan says. Nothing here re-implements either
// side, so a fix that satisfies this test is a fix a reader of the plan sees.
//
// THE TEMPLATE IS READ FROM DISK, not restated. A copy here would keep passing
// after the shipped template changed shape, which is the one way this test
// could go quiet while the defect came back.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { insertStatusRecord } from '../../packages/domain/src/rules/plan-record-edit.ts';
import { git, makeApproveSandbox, pushPlanHead } from './approve-sandbox.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.resolve(here, '../../skills/plot/scripts');
const approve = path.join(SCRIPTS, 'plot-approve.sh');
const meta = path.join(SCRIPTS, 'plot-plan-meta.sh');
const TEMPLATE = path.resolve(here, '../../skills/plot/templates/plan.md');
// The project's override, which `plot-plan-template.sh` prefers over the
// shipped template in this repository. Both are what `/plot-idea` copies.
const PROJECT_TEMPLATE = path.resolve(here, '../../.plot/templates/plan.md');

let stubDir: fs.PathLike, statePath: fs.PathOrFileDescriptor, tmp: fs.PathLike;

// The host CLI is PATH-stubbed the way approve.test.ts stubs it: `plot-host.sh`
// is the one place that talks to `gh`, so one stub intercepts every host call.
// Nothing about the PR is under test here — only where the record lands.
before(() => {
  stubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-approve-comment-stub-'));
  statePath = path.join(stubDir, 'state.json');
  fs.writeFileSync(statePath, JSON.stringify({ number: 42, state: 'OPEN', draft: false }));
  fs.writeFileSync(path.join(stubDir, 'gh'), `#!/usr/bin/env bash\nexec node ${JSON.stringify(path.join(stubDir, 'gh.mjs'))} "$@"\n`);
  fs.chmodSync(path.join(stubDir, 'gh'), 0o755);
  fs.writeFileSync(path.join(stubDir, 'gh.mjs'), `
import fs from 'node:fs';
const argv = process.argv.slice(2);
const state = JSON.parse(fs.readFileSync(${JSON.stringify(statePath)}, 'utf8'));
if (argv[0] === 'pr' && argv[1] === 'view') {
  process.stdout.write(JSON.stringify({
    number: state.number, state: state.state, isDraft: state.draft,
    url: 'https://example.invalid/pr/' + state.number, mergeCommit: null,
    // A GitHub PR names its head; the approval reads the plan there and
    // pr-merge pins the merge to it.
    headRefOid: state.headSha,
  }));
} else if (argv[0] === 'pr' && argv[1] === 'merge') {
  state.state = 'MERGED';
  fs.writeFileSync(${JSON.stringify(statePath)}, JSON.stringify(state));
  process.stdout.write('merged');
} else if (argv[0] === 'repo' && argv[1] === 'view') {
  process.stdout.write('main');
} else {
  process.stdout.write('{}');
}
`);
});

after(() => {
  fs.rmSync(stubDir, { recursive: true, force: true });
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

/**
 * Approve one plan for real and read back what landed on the default branch.
 *
 * NOT `--dry-run`: the dry run says what it WOULD write and never calls
 * `append_approved_line`, so it cannot see this defect at all.
 *
 * The plan is read from `origin/main` for the reason `plot-approve.sh` writes
 * it there: the working copy is not where the record lands.
 */
const approveAndRead = (planBody: string) => {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  const rel = 'docs/plans/2026-09-25-approve-me.md';
  const sandbox = makeApproveSandbox({
    prefix: 'plot-approve-comment-',
    claudeMd: '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n',
    planRel: rel,
    planBody,
    activeLinkName: null,
  });
  tmp = sandbox.tmp;
  const repo = sandbox.repo;

  // The approval reads the plan at the plan PR's head, so the head is a real
  // commit on origin that carries the plan, not a made-up sha.
  const headSha = pushPlanHead({ tmp, repo, planRel: rel, branch: 'idea/approve-me' });
  fs.writeFileSync(statePath, JSON.stringify({ number: 42, state: 'OPEN', draft: false, headSha }));
  // PLOT_REPO_ROOT IS SCRUBBED, and the sandbox is the point. Since
  // `config-takes-the-callers-root`, `plot-config.sh` prefers an exported
  // `PLOT_REPO_ROOT` over `git rev-parse`, so a run inheriting one from a
  // dispatched worker reads the HOST repo's `## Plot Config` rather than this
  // sandbox's. This test happens to use the same `Plan directory` as the repo
  // it lives in, so it would pass either way today — and would start reading
  // the wrong config the moment either changed. The env must not decide it.
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${stubDir}:${process.env.PATH}`, PLOT_HOST: 'github' };
  delete env.PLOT_REPO_ROOT;
  execFileSync('bash', [approve, '--who', 'Probe', 'approve-me'], {
    cwd: repo,
    encoding: 'utf8',
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  git(repo, 'fetch', '-q', 'origin', 'main');
  const text = git(repo, 'show', `origin/main:${rel}`);
  const readBack = path.join(tmp, 'read-back.md');
  fs.writeFileSync(readBack, text);
  const parsed = JSON.parse(execFileSync('bash', [meta, readBack], { encoding: 'utf8' }));
  return { parsed, text };
};

/**
 * The SHIPPED template, made approvable: the two ceremony answers filled in,
 * the `## Slices` branch placeholder filled, and a `## Branches` section
 * added. Everything else — crucially the trailing comment block — is the
 * template's own text, read from disk.
 *
 * THE `## Slices` PLACEHOLDER IS A BLANK LIKE THE OTHERS, and it is filled for
 * the same reason `<title>` is. The template's live line is
 * `- \`feature/<slug>\` — <description>` under `## Slices` with no `###`
 * heading, so a plan carrying it names a branch under no heading and
 * `slice-unnamed` refuses the approval — correctly, since that is the shape
 * `openSlicePr` later refuses and the board renders as `(unnamed)`. Leaving it
 * would make this test about the slice gate rather than about where the record
 * lands.
 */
const fromShippedTemplate = (templatePath = TEMPLATE) => {
  const template = fs.readFileSync(templatePath, 'utf8');
  assert.match(template, /<!-- Transition records/,
    'the shipped template no longer carries the comment block this test is about — '
    + 'if the comment was removed, re-read the plan before deleting this');
  assert.match(template, /^- `feature\/<slug>` — <description>$/m,
    'the template no longer carries the `## Slices` branch placeholder this helper fills — '
    + 'drop the replace below if it was removed, rather than leaving a no-op');
  return template
    .replace(/^# <title>$/m, '# Approve me')
    .replace(/^- \*\*Review:\*\* <!--.*-->$/m, '- **Review:** pr')
    .replace(/^- \*\*Impl:\*\* <!--.*-->$/m, '- **Impl:** own branches')
    .replace(/^- `feature\/<slug>` — <description>$/m, '### A named slice\n- `feature/filled` — the slice')
    + '\n## Branches\n\n### Wave one\n- `feature/alpha` — the first\n';
};

test('the Approved record lands where the parser reads it, not in the template comment', () => {
  const { parsed } = approveAndRead(fromShippedTemplate());
  assert.equal(parsed.phase, 'approved', 'the phase should flip');
  assert.notEqual(parsed.approved_raw, '',
    'the plan reports no Approved record — it was written into the template comment, '
    + 'where plot-plan-meta.sh cannot see it and no reader of the plan finds it');
});

test('the record sits before the template comment, so a reader finds it with the others', () => {
  const { text } = approveAndRead(fromShippedTemplate());
  const record = text.search(/- \*\*Approved:\*\* \d{4}-\d{2}-\d{2}/);
  const comment = text.indexOf('<!-- Transition records');
  assert.ok(record > 0, 'no Approved line was written at all');
  assert.ok(comment > 0, 'the template comment vanished — this test is asserting nothing');
  assert.ok(record < comment,
    'the Approved line sits after the comment opens, so it is inside it');
});

test('a plan with no comment block is unchanged', () => {
  // The other arm of the same function. The guard must not move the insertion
  // point for the shape that never had the bug.
  const { parsed, text } = approveAndRead(
    '# Approve me\n\n## Status\n\n- **Phase:** Draft\n- **Type:** bug\n'
    + '- **Review:** pr\n- **Impl:** own branches\n\n## Branches\n\n### Wave one\n- `feature/alpha` — the first\n');
  assert.notEqual(parsed.approved_raw, '', 'no record was written at all');
  const lines = text.split('\n');
  const at = lines.findIndex((l) => /^\s*[-*]\s*\*\*Approved:\*\*/.test(l));
  assert.equal(lines[at - 1], '- **Impl:** own branches',
    'the record should still append after the last list item in `## Status`');
});

test('an empty placeholder outside a comment is FILLED, not duplicated', () => {
  const { parsed, text } = approveAndRead(
    '# Approve me\n\n## Status\n\n- **Phase:** Draft\n- **Type:** bug\n'
    + '- **Review:** pr\n- **Impl:** own branches\n- **Approved:**\n'
    + '\n## Branches\n\n### Wave one\n- `feature/alpha` — the first\n');
  assert.notEqual(parsed.approved_raw, '', 'the placeholder was not filled');
  const lines = text.split('\n').filter((l) => /^\s*[-*]\s*\*\*Approved:\*\*/.test(l));
  assert.equal(lines.length, 1, 'the placeholder was appended to rather than filled');
});

test('a comment block AFTER the live list items still gets the record in the right place', () => {
  // `break` rather than depth-tracking, which is what plot-deliver.sh:330 does.
  // Depth-tracking would resume scanning past `-->` and place the record after
  // the comment; `break` stops at it and keeps the record above — with the
  // other live fields, where a reader looks.
  const { parsed, text } = approveAndRead(
    '# Approve me\n\n## Status\n\n- **Phase:** Draft\n- **Type:** bug\n'
    + '- **Review:** pr\n- **Impl:** own branches\n'
    + '<!-- Transition records — written by the workflow commands, not by hand:\n'
    + '- **Approved:** <date>, <who>, <channel>\n-->\n'
    + '\n## Branches\n\n### Wave one\n- `feature/alpha` — the first\n');
  assert.notEqual(parsed.approved_raw, '', 'the record is invisible to the parser');
  const record = text.search(/- \*\*Approved:\*\* \d{4}-\d{2}-\d{2}/);
  const comment = text.indexOf('<!-- Transition records');
  assert.ok(record > 0, 'no Approved line was written at all');
  assert.ok(record < comment, 'the record landed inside or below the comment');
});

// ONE RECORD PER TRANSITION, measured 2026-12-21 (#4353): after an in-session
// approval a plan held the real `Approved:` line and the template's
// `- **Approved:** <date>, <who>, <channel>` beside it, and after the start a
// `- **Started:** <date>, <who>, <branch>` beside the real one. A reader that
// takes the last `Approved:` line read the placeholder as the record. The
// template carries no record-shaped line, so a plan copied from it, with or
// without its comments, holds none.
const RECORD = (field: string) => new RegExp(`^[ \\t]*[-*][ \\t]*\\*\\*${field}:\\*\\*`, 'gm');
const outsideComments = (text: string) => text.replace(/<!--[\s\S]*?-->/g, '');
const readMeta = (text: string) => {
  const file = path.join(tmp as string, 'started-read-back.md');
  fs.writeFileSync(file, text);
  return JSON.parse(execFileSync('bash', [meta, file], { encoding: 'utf8' }));
};

for (const [name, templatePath] of [['shipped', TEMPLATE], ['project', PROJECT_TEMPLATE]] as const) {
  test(`approving a plan created from the ${name} template leaves one Approved: line and no <date> placeholder`, () => {
    const { parsed, text } = approveAndRead(fromShippedTemplate(templatePath));
    assert.equal(parsed.phase, 'approved', 'the phase should flip');
    const records = text.match(RECORD('Approved')) ?? [];
    assert.equal(records.length, 1,
      `the plan holds ${records.length} Approved: lines, comments included — a placeholder sits beside the record`);
    assert.match(parsed.approved_raw, /^\d{4}-\d{2}-\d{2}, Probe, /,
      'plot-plan-meta.sh does not answer the real approval record');
    const live = outsideComments(text);
    assert.doesNotMatch(live, /<date>/, 'a <date> placeholder is live in the approved plan');
    assert.doesNotMatch(live, /<who>/, 'a <who> placeholder is live in the approved plan');
  });

  test(`starting a plan created from the ${name} template leaves one Started: line and no <branch> placeholder`, () => {
    const { text } = approveAndRead(fromShippedTemplate(templatePath));
    const started = insertStatusRecord(text, 'Started', '2026-12-21, Probe, `feature/filled`');
    assert.equal(started.changed, true, 'the Started record had nowhere to go');
    const records = started.content.match(RECORD('Started')) ?? [];
    assert.equal(records.length, 1,
      `the plan holds ${records.length} Started: lines, comments included — a placeholder sits beside the record`);
    assert.doesNotMatch(outsideComments(started.content), /<branch>/, 'a <branch> placeholder is live in the started plan');
    const parsed = readMeta(started.content);
    assert.deepEqual(parsed.started_raw, ['2026-12-21, Probe, `feature/filled`']);
    assert.match(parsed.approved_raw, /^\d{4}-\d{2}-\d{2}, Probe, /, 'the start lost the approval record');
  });
}
