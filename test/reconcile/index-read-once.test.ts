// Contract test for the index the reconcile sweep reads ONCE.
//
// The defect: `symlinked_from` answered *does a symlink in this index point at
// this plan?* by walking the whole directory and forking `readlink` + `sed` per
// link, and it was called twice per plan. Over 297 plans and 366 links that is
// 130,128 forks per sweep. Two more sites walked the same directories: section
// 4's `active/` loop and section 5's dangling-link loop.
//
// THE FORK COUNT IS THE DELIVERABLE, NOT THE SPEEDUP. Two replacements were
// written while this was planned and both were slower than they looked — one
// forked a subshell per lookup (53.3 s), one forked per link (22.7 s). Neither
// is distinguishable from the fast shape by reading the diff, and a Done-when
// saying *faster* would have passed on both. So `forks are bounded` below
// counts process creations through a PATH shim, which is load-independent,
// where a timing assertion is flaky by construction: a fork costs 38 ms on a
// loaded machine and nearer 2 ms on an idle one.
//
// The other four tests are the rules a three-lens panel established by building
// fixtures. Each is a case where a WRONG index still produces a byte-identical
// report on the estate this was measured on, so a before/after diff passes and
// the index is broken anyway.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const scripts = path.join(here, '..', '..', 'skills', 'plot', 'scripts');
const scan = path.join(scripts, 'plot-reconcile-scan.sh');

let tmp: string, repo: string, report: string, forkLog: string;

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });

// A shim directory ahead of the real PATH. Every call to one of the shimmed
// commands appends a line to `log`, then execs the real binary, so the scan
// behaves identically and the count is exact.
const makeShim = (shimDir: string, log: string) => {
  fs.mkdirSync(shimDir, { recursive: true });
  for (const cmd of ['readlink', 'basename', 'awk']) {
    const real = execFileSync('bash', ['-lc', `command -v ${cmd} || true`],
      { encoding: 'utf8' }).trim().split('\n').filter((p) => p && !p.startsWith(shimDir))[0];
    if (!real) continue;
    fs.writeFileSync(path.join(shimDir, cmd),
      `#!/bin/sh\necho "${cmd} $*" >> "${log}"\nexec ${real} "$@"\n`);
    fs.chmodSync(path.join(shimDir, cmd), 0o755);
  }
};

const plan = (slug: string, _date: string, state: string) =>
  `# ${slug}\n\n## Status\n\n- **State:** ${state}\n- **Type:** feature\n\n`
  + `## Slices\n\n### One (Branch: feature/${slug})\n\n- \`feature/${slug}\` — work\n`;

before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-index-'));
  const origin = path.join(tmp, 'origin.git');
  repo = path.join(tmp, 'repo');
  git(tmp, 'init', '--bare', '-q', '-b', 'main', origin);
  git(tmp, 'clone', '-q', origin, repo);
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'config', 'user.name', 'Plot Test');
  git(repo, 'config', 'commit.gpgsign', 'false');

  fs.writeFileSync(path.join(repo, 'CLAUDE.md'),
    '## Plot Config\n\n- **Plan directory:** plans/\n- **Active index:** plans/active/\n'
    + '- **Delivered index:** plans/delivered/\n');
  const plans = path.join(repo, 'plans');
  const active = path.join(plans, 'active');
  const delivered = path.join(plans, 'delivered');
  fs.mkdirSync(active, { recursive: true });
  fs.mkdirSync(delivered, { recursive: true });

  const write = (date: string, slug: string, state: string) =>
    fs.writeFileSync(path.join(plans, `${date}-${slug}.md`), plan(slug, date, state));

  // --- RULE 1: `*.md` IS A FILTER ------------------------------------------
  // `symlinked_from` globbed `"$dir"/*.md`, so a link whose NAME does not end
  // `.md` was invisible whatever it pointed at. A bare `ls -l "$dir"` applies
  // no filter and answers *linked* where the old code answers *not linked* —
  // shrinking `index_drift=` and, where the phase disagrees, emitting a section
  // 1 row naming a path that is not an index entry. These directories are
  // demonstrably not curated: the real `plans/active/` holds `.omc`.
  //
  // This plan is Draft and its ONLY link is a non-`.md` name in active/. The
  // filter must hide that link, so the plan reads as linked from NOWHERE.
  write('2026-01-01', 'filtered-out', 'Draft');
  fs.symlinkSync('../2026-01-01-filtered-out.md', path.join(active, 'filtered-out.txt'));
  // A directory in the index, which is what `.omc` is on the real estate.
  fs.mkdirSync(path.join(active, '.omc'), { recursive: true });

  // --- RULE 2: FIRST MATCH WINS --------------------------------------------
  // The walk returned the first glob match and stopped. Three plans on the real
  // estate carry two links each within `delivered/`; all three are delivered
  // and therefore NOT in drift, so a byte-identity diff passes while the index
  // prints the wrong link path. Here the plan is DRAFT with both links in
  // `delivered/`, which forces the drift row to print — and the row names the
  // link, so last-wins is visible as `zz-` instead of `aa-`.
  write('2026-01-02', 'two-links', 'Draft');
  fs.symlinkSync('../2026-01-02-two-links.md', path.join(delivered, 'aa-two-links.md'));
  fs.symlinkSync('../2026-01-02-two-links.md', path.join(delivered, 'zz-two-links.md'));

  // --- RULE 3: THE LINK PATH IS PRINTED, NOT A BOOLEAN ---------------------
  // Section 1's `fix:` names the link file. An index keyed only by target
  // answers *is it linked?* and loses *which link*.
  write('2026-01-03', 'wrong-index', 'Delivered');
  fs.symlinkSync('../2026-01-03-wrong-index.md', path.join(active, 'wrong-index.md'));

  // --- RULE 4 / dangling: `ls -l` shows a link that resolves to nothing -----
  // `[ -L ]` accepted it, so it must still be reported — at attention level,
  // because a broken pointer is not a browsing gap. The message prints what
  // `readlink` printed, which is the RAW target and not its basename.
  write('2026-01-04', 'present', 'Approved');
  fs.symlinkSync('../2026-01-04-present.md', path.join(active, 'present.md'));
  fs.symlinkSync('../2026-01-99-vanished.md', path.join(active, 'dangling.md'));

  // A plan linked from BOTH indexes — 83 such on the real estate. Two separate
  // indexes must each answer for their own directory.
  write('2026-01-05', 'both', 'Approved');
  fs.symlinkSync('../2026-01-05-both.md', path.join(active, 'both.md'));
  fs.symlinkSync('../2026-01-05-both.md', path.join(delivered, 'both.md'));

  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'plans and index');
  git(repo, 'push', '-q', 'origin', 'main');

  // --- The fork counter ----------------------------------------------------
  // A shim directory ahead of the real PATH. Every call to one of the commands
  // the old walkers forked appends a line, then execs the real binary — so the
  // scan behaves identically and the count is exact. It catches a fork from ANY
  // site, which is what makes it a gate on the whole sweep rather than on one
  // function.
  const shimDir = path.join(tmp, 'shim');
  forkLog = path.join(tmp, 'forks.log');
  makeShim(shimDir, forkLog);

  report = execFileSync('bash', [scan, '--offline'], {
    encoding: 'utf8',
    cwd: repo,
    env: { ...process.env, PATH: `${shimDir}${path.delimiter}${process.env.PATH}` },
  });
});

after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('index: forks are bounded — the per-plan lookup creates no process', () => {
  // THE REGRESSION THIS LOCKS. The old shape forked `readlink` once per link
  // examined, twice per plan, plus a `basename` per plan. With 6 plans and 7
  // links that is dozens here and 130,128 on the real estate; the replacement
  // reads both directories with one `ls` each and forks NEITHER command.
  //
  // `readlink` is pinned at ZERO because all three walkers were its only
  // callers in this path: the per-plan lookup, section 4's `active/` loop and
  // section 5's dangling loop. One re-introduced `readlink` anywhere in the
  // index path fails this line.
  //
  // `basename` is pinned at the count the OTHER sections spend, not at zero.
  // The shim measured six per-plan `basename` forks still in the sweep when
  // this slice landed — `:979`, `:1233`, `:1369`, `:1429`, `:1506`, `:2196` —
  // which scale exactly as the one this slice removed did, roughly 1,800 forks
  // on a 297-plan estate. They belong to sections this slice does not touch and
  // removing them here would widen its scope past the plan's Done-when, so they
  // are recorded as a ceiling that a NEW per-plan fork would break, and filed
  // as a finding rather than fixed silently.
  const lines = fs.existsSync(forkLog)
    ? fs.readFileSync(forkLog, 'utf8').trim().split('\n').filter(Boolean)
    : [];
  const readlinks = lines.filter((l) => l.startsWith('readlink ')).length;
  assert.equal(readlinks, 0,
    `no site may fork readlink; the index is read once:\n${lines.join('\n')}`);
  // Six plans in this fixture. The ceiling is per-plan forks from the sections
  // left alone, and it must not grow: the phase/symlink loop contributes none.
  const basenames = lines.filter((l) => l.startsWith('basename ')).length;
  assert.ok(basenames <= 8,
    `the index path must fork nothing per plan or per link, saw ${basenames}:\n`
    + lines.join('\n'));
  // The phase/symlink loop visits EVERY plan; sections 2 and 3 filter first
  // (approved-only, and not docs/infra), so they call `basename` for a subset.
  // With six plans, a loop that still forked would push the bare-form count to
  // six or more. Three is what the surviving sections spend here.
  const bare = lines.filter((l) => /^basename plans\/[^ ]+\.md$/.test(l)).length;
  assert.ok(bare < 6,
    `the phase/symlink loop forks no basename per plan; only the filtered `
    + `sections do, saw ${bare} of 6 plans:\n${lines.join('\n')}`);
});

test('index: a non-`.md` link is invisible — the glob is a filter', () => {
  // RULE 1. Dropping the filter makes this plan read as linked from `active/`,
  // which removes its `index_drift=` row. That is a SILENT change: the count
  // shrinks and nothing says why.
  const idx = report.slice(report.indexOf('== 9.'));
  assert.match(idx, /2026-01-01-filtered-out\.md/,
    `a plan whose only link is named .txt is linked from nowhere:\n${idx}`);
  // And the link must never be named as if it were an index entry.
  assert.doesNotMatch(report, /filtered-out\.txt/,
    'a non-`.md` link is not an index entry and must not be printed as one');
});

test('index: the FIRST link wins, not the last', () => {
  // RULE 2. Both links point at one plan. `[ -n "${IDX[$t]:-}" ] || IDX[$t]=$l`
  // keeps `aa-`; an unconditional `IDX[$t]=$l` keeps `zz-` and the report names
  // a different file in a command a person is invited to run.
  const section = report.slice(report.indexOf('== 1.'), report.indexOf('== 2.'));
  assert.match(section, /aa-two-links\.md/,
    `first-wins: the drift row must name the first link:\n${section}`);
  assert.doesNotMatch(section, /zz-two-links\.md/,
    `last-wins would name the second link:\n${section}`);
});

test('index: a drift row prints the link PATH in its fix command', () => {
  // RULE 3. An index keyed only by target basename answers *is it linked?* and
  // cannot produce this line at all.
  const section = report.slice(report.indexOf('== 1.'), report.indexOf('== 2.'));
  assert.match(section, /fix: git rm plans\/active\/wrong-index\.md/,
    `the fix must name the link file, not just the plan:\n${section}`);
});

test('index: a dangling link is still reported, with the target readlink prints', () => {
  // The index is built from `ls -l`, which shows a link whose target does not
  // exist exactly as `[ -L ]` accepted it. Storing the basename instead of the
  // raw target would change this message — and with zero dangling links on the
  // estate, a before/after diff cannot catch that.
  const section = report.slice(report.indexOf('== 5.'), report.indexOf('== 6.'));
  assert.match(section, /plans\/active\/dangling\.md — symlink target missing: \.\.\/2026-01-99-vanished\.md/,
    `the dangling link keeps its path and its raw target:\n${section}`);
  assert.match(report, /attention=1/,
    'a broken pointer is attention-level, not convenience');
});

test('index: a plan linked from both directories is seen in both', () => {
  // Two separate indexes, one per directory — 83 plans on the real estate are
  // linked from both, and a single merged index would answer one question for
  // two directories. Each index answering for its own directory is what makes
  // the plan visible to the double-link drift case (#2284) at all: it reads
  // `in_active` and `in_delivered` as two non-empty answers, one per index.
  const drift = report.slice(report.indexOf('== 1.'), report.indexOf('== 2.'));
  assert.match(drift, /2026-01-05-both\.md — phase 'Approved' but linked in both plans\/active\/ and plans\/delivered\//,
    `an Approved plan linked from both directories is double-link drift:\n${drift}`);
  const idx = report.slice(report.indexOf('== 9.'));
  assert.doesNotMatch(idx, /2026-01-05-both\.md/,
    `a plan linked from both indexes is not unlinked:\n${idx}`);
});

test('index: the index runs under bash 3.2, not only parses', () => {
  // `mergequeue.test.ts` greps for `declare -A` and the other bash 4 spellings,
  // and that gate caught the first version of this index. A grep proves the
  // syntax and not the RUN: an index is a data structure, and getting the same
  // answers out of a string-and-parameter-expansion one under the interpreter
  // macOS actually ships is the property that matters.
  //
  // Skipped rather than failed where no 3.2 exists — Linux CI has none, and a
  // test that fails for being on the wrong machine teaches nothing. The grep
  // gate covers CI; this covers a Mac, which is where the defect lands.
  const legacy = '/bin/bash';
  const version = (() => {
    try {
      return execFileSync(legacy, ['-c', 'echo $BASH_VERSION'], { encoding: 'utf8' }).trim();
    } catch { return ''; }
  })();
  if (!version.startsWith('3.')) return; // no stock 3.2 here; the grep gate stands

  const out = execFileSync(legacy, [scan, '--offline'], { encoding: 'utf8', cwd: repo });
  // The same four rules, re-asserted through the old interpreter. Anything that
  // silently answered differently there — an unsupported expansion degrading to
  // empty, say — changes one of these.
  assert.match(out, /aa-two-links\.md/, `first-wins under bash ${version}:\n${out}`);
  assert.doesNotMatch(out, /zz-two-links\.md/, `not last-wins under bash ${version}`);
  assert.match(out, /fix: git rm plans\/active\/wrong-index\.md/,
    `the link path under bash ${version}:\n${out}`);
  assert.match(out, /2026-01-01-filtered-out\.md/,
    `the *.md filter under bash ${version}:\n${out}`);
  assert.match(out, /attention=1/, `the dangling link under bash ${version}`);
});

test('index: an absent index directory produces no error and no finding', () => {
  // The Done-when names this case. A repo whose `delivered/` has never been
  // created must sweep cleanly — `[ -d ]` guards the read and the glob's
  // no-match is swallowed.
  const bare = path.join(tmp, 'bare');
  git(tmp, 'clone', '-q', path.join(tmp, 'origin.git'), bare);
  fs.rmSync(path.join(bare, 'plans', 'delivered'), { recursive: true, force: true });
  const out = execFileSync('bash', [scan, '--offline'], { encoding: 'utf8', cwd: bare });
  assert.match(out, /^summary: /m, `the sweep completes:\n${out}`);
  assert.doesNotMatch(out, /No such file or directory/,
    `a missing index directory is silent, not an error:\n${out}`);
});

// --- The index join -------------------------------------------------------
// Section 1 takes each plan's `active/` and `delivered/` link from one `awk`
// join run before its loop. A per-plan search over the index text grows with
// the square of the match position: 4.9 s for entry 941 of an 83,737-byte
// delivered index, measured 2026-12-30.

const CONFIG = '## Plot Config\n\n- **Plan directory:** plans/\n- **Active index:** plans/active/\n'
  + '- **Delivered index:** plans/delivered/\n- **Sprint directory:** sprints/\n';

// A plan file with an optional `Sprint:` field.
const sprintPlan = (slug: string, state: string, sprint: string | null) =>
  `# ${slug}\n\n## Status\n\n- **State:** ${state}\n- **Type:** feature\n`
  + (sprint === null ? '' : `- **Sprint:** ${sprint}\n`)
  + `\n## Slices\n\n### One (Branch: feature/${slug})\n\n- \`feature/${slug}\` — work\n`;

// A committed and pushed repository under `tmp` with the given files and
// symlinks. Each link is [link path, target], relative to the repository.
const fixture = (name: string, files: Record<string, string>, links: [string, string][]) => {
  const origin = path.join(tmp, `${name}.git`);
  const dir = path.join(tmp, name);
  git(tmp, 'init', '--bare', '-q', '-b', 'main', origin);
  git(tmp, 'clone', '-q', origin, dir);
  git(dir, 'config', 'user.email', 'test@example.invalid');
  git(dir, 'config', 'user.name', 'Plot Test');
  git(dir, 'config', 'commit.gpgsign', 'false');
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), CONFIG);
  fs.mkdirSync(path.join(dir, 'plans', 'active'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'plans', 'delivered'), { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  }
  for (const [link, target] of links) fs.symlinkSync(target, path.join(dir, link));
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'fixture');
  git(dir, 'push', '-q', 'origin', 'main');
  return dir;
};

// The text from one `== <n>.` heading to the next.
const section = (out: string, n: string) => {
  const start = out.indexOf(`== ${n}.`);
  assert.ok(start >= 0, `section ${n} is in the report:\n${out}`);
  const end = out.indexOf('\n== ', start + 1);
  return out.slice(start, end < 0 ? undefined : end);
};

const sweep = (dir: string, env: NodeJS.ProcessEnv = process.env) =>
  execFileSync('bash', [scan, '--offline'], { encoding: 'utf8', cwd: dir, env, maxBuffer: 64 * 1024 * 1024 });

test('index join: 1200 plans in delivered/ — the first, the middle and the last are read', () => {
  // An off-by-one in the join, or a join that stops early, loses one of the
  // three Draft plans. Each is linked only from `delivered/`, so each must
  // print its own drift row naming its own link.
  const files: Record<string, string> = {};
  const links: [string, string][] = [];
  const drafts = new Set([1, 600, 1200]);
  for (let i = 1; i <= 1200; i++) {
    const slug = `p${String(i).padStart(4, '0')}`;
    files[`plans/2026-03-01-${slug}.md`] = plan(slug, '2026-03-01', drafts.has(i) ? 'Draft' : 'Delivered');
    links.push([`plans/delivered/${slug}.md`, `../2026-03-01-${slug}.md`]);
  }
  const out = sweep(fixture('scale', files, links));
  const drift = section(out, '1');
  for (const slug of ['p0001', 'p0600', 'p1200']) {
    assert.match(drift,
      new RegExp(`2026-03-01-${slug}\\.md — phase 'Draft' but symlink in plans/delivered/`),
      `the Draft plan ${slug} is in drift:\n${drift}`);
    assert.match(drift, new RegExp(`plans/delivered/${slug}\\.md`),
      `the drift row names the link of ${slug}:\n${drift}`);
  }
  assert.equal((drift.match(/phase 'Draft' but symlink in/g) ?? []).length, 3,
    `only the three Draft plans are in drift:\n${drift}`);
  assert.doesNotMatch(section(out, '12'), /2026-03-01-p\d{4}\.md/,
    'every plan is linked, so no plan reads as unlinked');
});

test('index join: the section 1 loop searches no index text', () => {
  // A swap of `${s#*pat}` for `${s%%pat*}`, `case`, or `grep` over the index
  // text stays quadratic or forks once per plan.
  const src = fs.readFileSync(scan, 'utf8');
  const start = src.indexOf('while IFS="$US" read -r f st raw_phase');
  const end = src.indexOf('done <<< "$plan_link_rows"', start);
  assert.ok(start >= 0 && end > start, 'the section 1 loop reads the joined rows');
  const loop = src.slice(start, end);
  for (const banned of ['${IDX_ACTIVE#', '${IDX_DELIVERED#', '${IDX_ACTIVE%', '${IDX_DELIVERED%',
    'case "$IDX_ACTIVE"', 'case "$IDX_DELIVERED"', '"$IDX_ACTIVE"', '"$IDX_DELIVERED"']) {
    assert.ok(!loop.includes(banned), `the section 1 loop holds no ${banned}`);
  }
});

test('index join: 2N plans start as many awk processes as N', () => {
  // Other sections start `awk` per `active/` link and per sprint member, so
  // the count is compared, not fixed. The N extra plans are linked only in
  // `delivered/`, belong to no sprint and name no branch with a ref: an `awk`
  // started once per plan shows as a difference.
  const awks = (name: string, n: number) => {
    const files: Record<string, string> = {
      'plans/2026-04-01-live.md': plan('live', '2026-04-01', 'Approved'),
    };
    const links: [string, string][] = [['plans/active/live.md', '../2026-04-01-live.md']];
    for (let i = 1; i <= n; i++) {
      const slug = `d${String(i).padStart(3, '0')}`;
      files[`plans/2026-04-02-${slug}.md`] = plan(slug, '2026-04-02', 'Delivered');
      links.push([`plans/delivered/${slug}.md`, `../2026-04-02-${slug}.md`]);
    }
    const dir = fixture(name, files, links);
    const log = path.join(tmp, `${name}.forks.log`);
    const shim = path.join(tmp, `${name}-shim`);
    sweep(dir, { ...process.env, PATH: `${shim}${path.delimiter}${process.env.PATH}` });
    return fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.startsWith('awk ')).length;
  };
  makeShim(path.join(tmp, 'n-shim'), path.join(tmp, 'n.forks.log'));
  makeShim(path.join(tmp, '2n-shim'), path.join(tmp, '2n.forks.log'));
  const n = awks('n', 8);
  const twoN = awks('2n', 16);
  assert.ok(n > 0, 'the shim sees the join');
  assert.equal(twoN, n, `awk count over 2N plans (${twoN}) equals the count over N plans (${n})`);
});

test('index join: plans with a Sprint: field and links in both indexes keep their sprint findings', () => {
  // Appending the two link fields to `plan_rows` would land them in the last
  // field of the loops that read it, and the sprint map would read a sprint
  // name that is not the plan's own. Every plan here is linked from both
  // indexes, so a plan whose Sprint: agrees with its sprint stays silent in
  // section 11 only if the join leaves `plan_rows` as it is.
  const slugs = ['agrees', 'unset', 'other', 'shipped'];
  const files: Record<string, string> = {
    'plans/2026-05-01-agrees.md': sprintPlan('agrees', 'Approved', 's-one'),
    'plans/2026-05-02-unset.md': sprintPlan('unset', 'Approved', null),
    'plans/2026-05-03-other.md': sprintPlan('other', 'Approved', 's-two'),
    'plans/2026-05-04-shipped.md': sprintPlan('shipped', 'Delivered', 's-one'),
    'sprints/2026-W05-s-one.md': '# Sprint: S One\n\n## Status\n\n- **Phase:** Active\n\n### Must Have\n\n'
      + slugs.map((s) => `- [ ] [${s}] item\n`).join('') + '- [ ] [no-such-plan] item\n',
  };
  const links: [string, string][] = [];
  slugs.forEach((s, i) => {
    links.push([`plans/active/${s}.md`, `../2026-05-0${i + 1}-${s}.md`]);
    links.push([`plans/delivered/${s}.md`, `../2026-05-0${i + 1}-${s}.md`]);
  });
  const dir = fixture('sprints', files, links);
  // Section 2: the branch of an Approved plan is merged into main.
  git(dir, 'checkout', '-qb', 'feature/agrees');
  fs.writeFileSync(path.join(dir, 'work.txt'), 'work\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'work');
  git(dir, 'push', '-q', 'origin', 'feature/agrees');
  git(dir, 'checkout', '-q', 'main');
  git(dir, 'merge', '-q', '--ff-only', 'feature/agrees');
  git(dir, 'push', '-q', 'origin', 'main');

  const out = sweep(dir);
  assert.match(section(out, '2'), /2026-05-01-agrees\.md — impl branch merged to main, plan still Approved/,
    `section 2 names the merged Approved plan:\n${section(out, '2')}`);
  assert.match(section(out, '6'), /2026-05-04-shipped\.md — delivered, but no PR annotation/,
    `section 6 names the Delivered plan:\n${section(out, '6')}`);
  const nine = section(out, '9');
  assert.match(nine, /2026-W05-s-one → \[no-such-plan\] — sprint member names no plan/, nine);
  assert.equal((nine.match(/sprint member names no plan/g) ?? []).length, 1, nine);
  const ten = section(out, '10');
  assert.match(ten, /unset — listed by sprint 's-one' but plan has no Sprint: field/, ten);
  assert.equal((ten.match(/listed by sprint/g) ?? []).length, 1, ten);
  const eleven = section(out, '11');
  assert.match(eleven, /other — listed by sprint 's-one' but plan Sprint: says 's-two'$/m, eleven);
  assert.equal((eleven.match(/listed by sprint/g) ?? []).length, 1,
    `only the plan naming another sprint is a mismatch:\n${eleven}`);
});
