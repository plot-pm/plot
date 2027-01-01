// Contract test for skills/plot/scripts/plot-detect-repo.sh — the adoption
// probe. It answers "what is this repo like?" so /plot-init can PROPOSE
// settings rather than interview the user about things already visible.
//
// It is strictly READ-ONLY: a probe that edits the repo it is inspecting
// would be unusable as the first thing a stranger runs.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const detect = path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'plot-detect-repo.sh');

let tmp: string;
function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { encoding: 'utf8', cwd });
}
function probe(cwd: string, env = process.env) {
  return JSON.parse(execFileSync('bash', [detect], { encoding: 'utf8', cwd, env }));
}
/** A repo with the given files, committed. */
function repoWith(files: Record<string, string>, { remote, commits = [] }: { remote?: string; commits?: string[] } = {}) {
  const r = fs.mkdtempSync(path.join(tmp, 'repo-'));
  git(r, 'init', '-q', '-b', 'main');
  git(r, 'config', 'user.email', 'test@example.invalid');
  git(r, 'config', 'user.name', 'Plot Test');
  git(r, 'config', 'commit.gpgsign', 'false');
  for (const [p, content] of Object.entries(files)) {
    fs.mkdirSync(path.join(r, path.dirname(p)), { recursive: true });
    fs.writeFileSync(path.join(r, p), content);
  }
  git(r, 'add', '-A');
  git(r, 'commit', '-qm', commits[0] ?? 'init');
  for (const c of commits.slice(1)) git(r, 'commit', '-q', '--allow-empty', '-m', c);
  if (remote) git(r, 'remote', 'add', 'origin', remote);
  return r;
}

before(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-init-')); });
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('detect: reports the git host from the origin URL', () => {
  const gh = repoWith({ 'a.txt': 'x' }, { remote: 'git@github.com:acme/thing.git' });
  assert.equal(probe(gh).git_host, 'github');
  const bb = repoWith({ 'a.txt': 'x' }, { remote: 'https://bitbucket.org/acme/thing.git' });
  assert.equal(probe(bb).git_host, 'bitbucket');
  const none = repoWith({ 'a.txt': 'x' });
  assert.equal(probe(none).git_host, '');
});

test('detect: PLOT_HOST names the host only where origin names none', () => {
  // A stub `gh` that answers nothing keeps the default-branch question off the network.
  const bin = fs.mkdtempSync(path.join(tmp, 'bin-'));
  fs.writeFileSync(path.join(bin, 'gh'), '#!/usr/bin/env bash\nexit 1\n');
  fs.chmodSync(path.join(bin, 'gh'), 0o755);
  const { PLOT_HOST: _unset, ...base } = process.env;
  const env = (host?: string) => ({ ...base, PATH: `${bin}:${base.PATH}`, ...(host === undefined ? {} : { PLOT_HOST: host }) });
  const local = repoWith({ 'a.txt': 'x' }, { remote: repoWith({ 'b.txt': 'y' }) });
  assert.equal(probe(local, env('github')).git_host, 'github');
  assert.equal(probe(local, env()).git_host, '');
  assert.equal(probe(local, env('gitlab')).git_host, '', 'a word plot-host.sh cannot drive names no host');
  const gh = repoWith({ 'a.txt': 'x' }, { remote: 'git@github.com:acme/thing.git' });
  assert.equal(probe(gh, env('bitbucket')).git_host, 'github');
  const selfhosted = repoWith({ 'a.txt': 'x' }, { remote: 'https://git.example.com/team/x.git' });
  assert.equal(probe(selfhosted, env('github')).git_host, '', 'a URL naming a host keeps deciding');
});

test('detect: finds Definition-of-Done candidates in package.json scripts', () => {
  const r = repoWith({
    'package.json': JSON.stringify({
      scripts: { test: 'vitest', lint: 'eslint .', build: 'tsc', unrelated: 'echo hi' },
    }),
  });
  const d = probe(r);
  assert.ok(d.dod_candidates.includes('test'), 'test is a DoD candidate');
  assert.ok(d.dod_candidates.includes('lint'));
  assert.ok(!d.dod_candidates.includes('unrelated'), 'only recognised gate names');
});

test('detect: counts the ticket prefix it saw, and does not decide it', () => {
  // THE COUNT IS THE READING AND THE SCHEME IS THE PROPOSAL. This file used
  // to hold `awk '$1 >= 2'`, so *one occurrence is not a scheme* was a
  // threshold no test could reach. It is `proposeTicket`'s now — asserted in
  // packages/domain/test/stack.test.ts — and what is asserted here is that
  // the probe reports what it measured.
  const r = repoWith({ 'a.txt': 'x' }, {
    commits: ['QUACDS-12 first thing', 'QUACDS-13 second thing', 'no ticket here'],
  });
  const d = probe(r);
  assert.equal(d.ticket_prefix, 'QUACDS');
  assert.equal(d.ticket_prefix_count, 2, 'the count travels with the prefix');
  assert.equal(d.subjects_read, 3, 'and the sample it was read from');

  // A repo without tickets must report absence, not guess.
  const plain = repoWith({ 'a.txt': 'x' }, { commits: ['just a commit'] });
  assert.equal(probe(plain).ticket_prefix, '');
  assert.equal(probe(plain).ticket_prefix_count, 0);

  // A SINGLE stray key is REPORTED, with its count of one. The probe no
  // longer suppresses it — suppressing was the decision — and the rule is
  // what refuses to propose from one occurrence.
  const stray = repoWith({ 'a.txt': 'x' }, {
    commits: ['ONEOFF-1 mentioned once', 'normal commit', 'another normal one'],
  });
  assert.equal(probe(stray).ticket_prefix, 'ONEOFF');
  assert.equal(probe(stray).ticket_prefix_count, 1,
    'one occurrence is reported as one, and the rule decides what that means');
});

test('detect: counts every prefix on a subject line, not only the leftmost match', () => {
  // `UTF-8` is the leftmost match on the first subject. A reading that keeps
  // only that match loses this line's QUACDS and reports a count of one.
  const r = repoWith({ 'a.txt': 'x' }, {
    commits: ['Fix UTF-8 decoding for QUACDS-12', 'QUACDS-13 more'],
  });
  const d = probe(r);
  assert.equal(d.ticket_prefix, 'QUACDS');
  assert.equal(d.ticket_prefix_count, 2);
});

test('detect: a match starting mid-token does not discard the rest of the line', () => {
  const r = repoWith({ 'a.txt': 'x' }, { commits: ['xFOO-1 QUACDS-2'] });
  const d = probe(r);
  assert.equal(d.ticket_prefix, 'QUACDS', 'FOO starts mid-token and is not a prefix');
  assert.equal(d.ticket_prefix_count, 1);
});

test('detect: a prefix longer than ten characters is not counted', () => {
  const r = repoWith({ 'a.txt': 'x' }, { commits: ['ABCDEFGHIJK-1 one', 'ABCDEFGHIJK-2 two'] });
  assert.equal(probe(r).ticket_prefix, '');
  assert.equal(probe(r).ticket_prefix_count, 0);
});

test('detect: finds the prefix with an awk that has no interval expressions, as mawk 1.3.4', () => {
  // mawk 1.3.4, the default awk of Ubuntu 22.04 and Debian 12, matches nothing
  // with `{n,m}` (#2704). The stub refuses any program that carries one and
  // passes every other call to the real awk.
  const realAwk = execFileSync('bash', ['-c', 'command -v awk'], { encoding: 'utf8' }).trim();
  const bin = fs.mkdtempSync(path.join(tmp, 'bin-'));
  fs.writeFileSync(path.join(bin, 'awk'), [
    '#!/usr/bin/env bash',
    'for a in "$@"; do',
    `  if printf '%s' "$a" | grep -qE '\\{[0-9]+(,[0-9]*)?\\}'; then echo "awk: no intervals: $a" >&2; exit 2; fi`,
    'done',
    `exec ${JSON.stringify(realAwk)} "$@"`,
    '',
  ].join('\n'), { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  const r = repoWith({ 'a.txt': 'x' }, { commits: ['QUACDS-12 first thing', 'QUACDS-13 second thing'] });
  git(r, 'branch', 'bug/QUACDS-14-fix-thing');
  const d = probe(r, env);
  assert.equal(d.ticket_prefix, 'QUACDS');
  assert.equal(d.ticket_prefix_count, 2);
  assert.equal(d.branch_ticket_prefix, 'QUACDS');
});

test('detect: counts the ticket prefix it saw in branch names, a different population than commit subjects', () => {
  // A repository that squash-merges on Bitbucket can carry a Jira key in every
  // branch name and in none of its commit subjects (the merge commit's subject
  // is written by the host, not the author) — so this reads refs/heads AND
  // refs/remotes, never commit subjects, and never decides whether the count
  // makes a scheme.
  const r = repoWith({ 'a.txt': 'x' });
  git(r, 'branch', 'bug/QUACDS-12-fix-thing');
  git(r, 'branch', 'feature/QUACDS-13-add-thing');
  git(r, 'branch', 'docs/no-ticket-here');
  const d = probe(r);
  assert.equal(d.branch_ticket_prefix, 'QUACDS');
  assert.equal(d.branch_ticket_prefix_count, 2, 'the count travels with the prefix');
  assert.equal(d.branches_read, 4, 'main plus the two ticket branches plus the ticket-free one');

  const plain = repoWith({ 'a.txt': 'x' });
  git(plain, 'branch', 'feature/no-ticket-here');
  assert.equal(probe(plain).branch_ticket_prefix, '');
  assert.equal(probe(plain).branch_ticket_prefix_count, 0);
});

test('detect: counts a branch naming the prefix twice in its own name once, not twice', () => {
  // A branch name mentioning its ticket twice — e.g. a rename that kept the
  // old slug as a suffix — is one branch, not two occurrences of the prefix.
  const r = repoWith({ 'a.txt': 'x' });
  git(r, 'branch', 'feature/QUACDS-12-fix-related-to-QUACDS-34');
  git(r, 'branch', 'bug/QUACDS-56-other');
  const d = probe(r);
  assert.equal(d.branch_ticket_prefix, 'QUACDS');
  assert.equal(d.branch_ticket_prefix_count, 2, 'two branches, not three occurrences');
});

test('detect: counts a pushed branch once, not once per local and remote copy', () => {
  // One Jira-keyed branch checked out locally AND mirrored on origin is one
  // branch. Counted per ref it reads as 2, which clears the two-occurrence bar
  // `proposeTicket` sets for a scheme — so one branch would propose a tracker.
  const r = repoWith({ 'a.txt': 'x' });
  git(r, 'branch', 'bug/QUACDS-12-fix-thing');
  git(r, 'update-ref', 'refs/remotes/origin/bug/QUACDS-12-fix-thing', 'HEAD');
  git(r, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(r, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  const d = probe(r);
  assert.equal(d.branch_ticket_prefix, 'QUACDS');
  assert.equal(d.branch_ticket_prefix_count, 1, 'the local and origin copies are one branch');
  assert.equal(d.branches_read, 2, 'main and the ticket branch; origin/HEAD is no branch');
});

test('detect: lists pre-existing planning systems without judging them', () => {
  const r = repoWith({
    'docs/plans/2026-01-01-old.md': '# old',
    'docs/stories/README.md': '# stories',
    '.omc/notes.md': 'x',
  });
  const d = probe(r);
  assert.ok(d.existing_systems.includes('docs/plans'));
  assert.ok(d.existing_systems.includes('docs/stories'));
  assert.ok(d.existing_systems.includes('.omc'));
});

test('detect: names the hub doc, and reports both when both exist', () => {
  assert.equal(probe(repoWith({ 'CLAUDE.md': '# hub' })).hub_docs, 'CLAUDE.md');
  assert.equal(probe(repoWith({ 'AGENTS.md': '# hub' })).hub_docs, 'AGENTS.md');
  const both = probe(repoWith({ 'CLAUDE.md': '# a', 'AGENTS.md': '# b' })).hub_docs;
  assert.match(both, /CLAUDE\.md/);
  assert.match(both, /AGENTS\.md/);
  assert.equal(probe(repoWith({ 'x.txt': 'x' })).hub_docs, '');
});

test('detect: reports whether Plot Config already exists', () => {
  assert.equal(probe(repoWith({ 'CLAUDE.md': '# hub\n' })).has_plot_config, false);
  assert.equal(
    probe(repoWith({ 'CLAUDE.md': '# hub\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n' }))
      .has_plot_config, true);
});

test('detect: counts each commit notation and names no winner', () => {
  // Arlo-style notations differ per repo (F: vs F -). An adopted reviewer
  // agent that checks the wrong one flags correct commits as violations — so
  // the probe measures how many subjects match each, and `proposeCommitStyle`
  // decides which wins and whether any clears the bar.
  const colon = repoWith({ 'a.txt': 'x' }, { commits: ['F: fix the thing', 'R: rename it'] });
  assert.equal(probe(colon).commit_style_counts.colon, 2);
  assert.equal(probe(colon).commit_style_counts.dash, 0);
  const dash = repoWith({ 'a.txt': 'x' }, { commits: ['F - fix the thing', 'R - rename it'] });
  assert.equal(probe(dash).commit_style_counts.dash, 2);
  const conv = repoWith({ 'a.txt': 'x' }, { commits: ['feat: a thing', 'fix: another'] });
  assert.equal(probe(conv).commit_style_counts.conventional, 2);
});

test('detect: reports no style word at all', () => {
  // The field left behind is the second answer this removes. A collector that
  // stops deciding must also stop reporting the decision.
  const d = probe(repoWith({ 'a.txt': 'x' }, { commits: ['feat: a thing', 'fix: another'] }));
  assert.ok(!('commit_style' in d), 'commit_style is the rule\'s answer, not the probe\'s');
  assert.ok(!('language_hint' in d), 'language_hint likewise');
});

test('detect: is read-only — the probed repo is untouched', () => {
  const r = repoWith({ 'a.txt': 'x', 'package.json': '{"scripts":{"test":"vitest"}}' });
  const before = git(r, 'status', '--porcelain');
  probe(r);
  assert.equal(git(r, 'status', '--porcelain'), before);
  assert.equal(git(r, 'status', '--porcelain').trim(), '', 'nothing may be created');
});

test('detect: survives a repo with nothing in it', () => {
  // The first thing a stranger runs must not crash on a bare repo.
  const r = fs.mkdtempSync(path.join(tmp, 'bare-'));
  git(r, 'init', '-q', '-b', 'main');
  const d = probe(r);
  assert.equal(d.git_host, '');
  assert.deepEqual(d.dod_candidates, []);
  assert.equal(d.hub_docs, '');
});

test('detect: counts German word occurrences, not lines', () => {
  // `grep -c` counts matching LINES, so a hub doc with several German words
  // on one line scored 1 and was reported as English. The count is the
  // reading; `proposeLanguage` turns it into `de` or `en`, and answers
  // neither where there was no hub doc to sample at all.
  const de = repoWith({
    'CLAUDE.md': '# Hub\n\nUnd nicht mehr, das sollte werden und muss.\n',
  });
  assert.ok(probe(de).german_words >= 3,
    `expected several German words, got ${probe(de).german_words}`);
  const en = repoWith({
    'CLAUDE.md': '# Hub\n\nThis project uses the following conventions.\n',
  });
  assert.equal(probe(en).german_words, 0);
  // No hub doc is not the same reading as an English one.
  assert.equal(probe(repoWith({ 'x.txt': 'x' })).german_words, 0);
  assert.equal(probe(repoWith({ 'x.txt': 'x' })).hub_docs, '');
});

test('detect: a hostname merely containing "github" is not GitHub', () => {
  // The globs were substring matches: `*bitbucket.*` matched
  // git.mybitbucket.internal.example.com, and a path segment could spoof the
  // host entirely. A detector that calls itself conservative must not guess
  // from a substring — the value feeds a proposal the user is asked to trust.
  const spoof = repoWith({ 'a.txt': 'x' },
    { remote: 'https://evil.example.com/notgithub.com.evil/x.git' });
  assert.equal(probe(spoof).git_host, '', 'a path segment must not decide the host');
  const selfhosted = repoWith({ 'a.txt': 'x' },
    { remote: 'https://git.mybitbucket.internal.example.com/team/x.git' });
  assert.equal(probe(selfhosted).git_host, '', 'a self-hosted lookalike is not bitbucket.org');
  // Real ones still resolve, in each supported URL form.
  assert.equal(probe(repoWith({ 'a.txt': 'x' }, { remote: 'git@github.com:a/b.git' })).git_host, 'github');
  assert.equal(probe(repoWith({ 'a.txt': 'x' }, { remote: 'https://bitbucket.org/a/b.git' })).git_host, 'bitbucket');
});

test('detect: Bitbucket\'s SSH hostnames (ssh. from 2026-11-12, altssh. on port 443) are Bitbucket', () => {
  // `git remote get-url` expands `insteadOf`, so a user with a global rewrite
  // sees the new host before touching their remotes.
  for (const remote of [
    'git@ssh.bitbucket.org:a/b.git',
    'ssh://git@ssh.bitbucket.org/a/b.git',
    'ssh://git@ssh.bitbucket.org:22/a/b.git',
    'ssh://git@altssh.bitbucket.org:443/a/b.git',
    'ssh://git@bitbucket.org/a/b.git',
  ]) {
    assert.equal(probe(repoWith({ 'a.txt': 'x' }, { remote })).git_host, 'bitbucket', remote);
  }
  // The anchoring holds for the new names too.
  for (const remote of [
    'git@ssh.bitbucket.org.evil.example.com:a/b.git',
    'git@notssh.bitbucket.org:a/b.git',
    'ssh://git@altssh.bitbucket.org.evil.example.com:443/a/b.git',
    'https://evil.example.com/ssh.bitbucket.org/b.git',
  ]) {
    assert.equal(probe(repoWith({ 'a.txt': 'x' }, { remote })).git_host, '', remote);
  }
});

test('detect: finds quality gates in workspace packages, not only the root', () => {
  // A monorepo root often carries no gates of its own. Reading only the root
  // reports "no quality gates" — and the Definition of Done is the single
  // question /plot-init insists on, so an empty answer there is the worst
  // possible miss.
  const r = repoWith({
    'package.json': JSON.stringify({ workspaces: ['packages/*'], scripts: { postinstall: 'x' } }),
    'packages/api/package.json': JSON.stringify({ scripts: { test: 'vitest', lint: 'eslint .' } }),
  });
  const d = probe(r);
  assert.ok(d.dod_candidates.includes('test'), `expected test among ${JSON.stringify(d.dod_candidates)}`);
  assert.ok(d.dod_candidates.includes('lint'));
});

test('detect: reads the Jenkins host a self-describing doc names', () => {
  // THE SLUG HALF OF `Jenkins instance`, and the half that is measurable. The
  // container path is a fact about the Jenkins job tree, so adoption asks it.
  const r = repoWith({
    'README.md':
      '# quaweb-website\n' +
      'Builds: https://jenkins.example.com/job/quaweb/\n' +
      'See jenkins.example.com for status.\n',
    '.build/pipelines/website/release/Jenkinsfile': 'pipeline {}\n',
  });
  assert.equal(probe(r).jenkins_host, 'jenkins.example.com');
});

test('detect: a repository naming no Jenkins reports no host', () => {
  // The normal case. A `Jenkinsfile` says Jenkins builds this without saying
  // WHICH Jenkins, so an empty reading is what adoption asks from.
  const r = repoWith({
    'README.md': '# thing\nNothing about CI here.\n',
    'Jenkinsfile': 'pipeline {}\n',
  });
  assert.equal(probe(r).jenkins_host, '');
});

test('detect: the host is read from self-describing files, never every markdown', () => {
  // MEASURED 2026-09-09 ON PLOT ITSELF. A `*.md` corpus reported
  // `jenkins.example.com` for a repository that runs no
  // Jenkins, read out of a plan citing the host as another repo's example. A
  // proposal from that reading points the connector at a stranger's server,
  // which answers `NOT reachable` — indistinguishable from a Jenkins that is
  // down.
  const r = repoWith({
    'README.md': '# thing\nNo CI named here.\n',
    'docs/plans/a-plan.md': 'Measured in quaweb: jenkins.example.com\n',
  });
  assert.equal(probe(r).jenkins_host, '',
    'a hostname quoted as evidence in a plan is not this repository\'s Jenkins');
});

test('detect: the most repeated host wins where a doc names two', () => {
  const r = repoWith({
    'README.md':
      'Primary: jenkins-main.example.dev\n' +
      'Also jenkins-main.example.dev again.\n' +
      'Legacy was jenkins-old.example.dev once.\n',
  });
  assert.equal(probe(r).jenkins_host, 'jenkins-main.example.dev');
});

test('detect: an untracked Jenkins hostname cannot answer for the repository', () => {
  // BOUNDED BY GIT, never a tree walk — the same rule the Jenkinsfile search
  // takes. An unstaged fixture is not the repository describing itself.
  const r = repoWith({ 'README.md': '# thing\n' });
  fs.writeFileSync(path.join(r, 'README.local.md'), 'jenkins-ghost.example.dev\n');
  assert.equal(probe(r).jenkins_host, '');
});

// --- the host's default branch, beside the local one ----------------------
//
// `origin/HEAD` is a CACHE WRITTEN AT CLONE TIME. Reported 2026-09-24: a clone
// whose GitHub default had moved to `develop` kept `origin/HEAD → main`, and
// every Plot reading downstream was wrong in the same direction, silently.
//
// THE TESTS STUB `gh`, NOT `plot-host.sh`. The probe reaches the adapter by
// path, so a stub on PATH exercises the real adapter underneath — which is what
// makes the disagree case below discriminating. A stubbed `plot-host.sh` would
// pass equally against a probe that had simply read `origin/HEAD` twice.
//
// THE STUB DIR GOES FIRST AND THE REAL PATH STAYS. Total PATH replacement is
// what boardprobe.test.ts does, and it is right there because that probe only
// needs `gh`/`bb`/`jen`. Here the subject is a whole adapter: measured
// 2026-09-25, an isolated PATH carrying a hand-listed toolset lost `dirname`,
// so the probe could not resolve the adapter's own path, never asked, and
// reported `unknown` — the test failed for a reason that had nothing to do with
// the code under test, in the reassuring direction. A whitelist one entry short
// is not isolation.
//
// PREPENDING IS SAFE HERE BECAUSE THE STUB IS ALWAYS PRESENT. The CI-vs-macOS
// failure that argued for replacement was about a CLI expected to be ABSENT: a
// real `/usr/bin/gh` answered where the test wanted nothing. Every case below
// stubs `gh` with a file of its own, so a real `gh` further down PATH is
// shadowed and never reached.
function stubGh(body: string) {
  const dir = fs.mkdtempSync(path.join(tmp, 'ghstub-'));
  fs.writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env bash\n${body}\n`);
  fs.chmodSync(path.join(dir, 'gh'), 0o755);
  return dir;
}
/** Probe `cwd` with `stubDir` ahead of the real PATH. */
function probeWith(cwd: string, stubDir: string) {
  return JSON.parse(execFileSync('bash', [detect], {
    encoding: 'utf8',
    cwd,
    env: { ...process.env, PATH: `${stubDir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  }));
}

test('detect: reports the host default branch beside the local one when they agree', () => {
  const r = repoWith({ 'a.txt': 'x' }, { remote: 'git@github.com:acme/thing.git' });
  const d = probeWith(r, stubGh(`printf '%s' main`));
  assert.equal(d.host_default_branch, 'main');
  assert.equal(d.host_default_branch_status, 'ok');
  assert.equal(d.default_branch, 'main', 'the local reading keeps its value');
});

test('detect: reports BOTH answers where the host and origin/HEAD disagree', () => {
  // THE REPORTED CASE, and the one an implementation reading `origin/HEAD` twice
  // passes the agree test with. The local reading is `main` (the branch this
  // fixture is on) and the host says `develop`; both survive into the report,
  // because the proposal /plot-init makes has to name each of them.
  const r = repoWith({ 'a.txt': 'x' }, { remote: 'git@github.com:acme/thing.git' });
  const d = probeWith(r, stubGh(`printf '%s' develop`));
  assert.equal(d.host_default_branch, 'develop', "the host's answer is the host's");
  assert.equal(d.default_branch, 'main', 'and the local reading is NOT overwritten');
  assert.equal(d.host_default_branch_status, 'ok');
  // AND THE PROBE STILL DECIDES NOTHING. No `default_branch_stale`, no `agree`,
  // no proposed key — that is the second answer the 2026-09-08 split removed
  // from this file, and `/plot-init` is where the comparison belongs.
  assert.ok(!('default_branch_stale' in d), 'the probe reports; it does not judge');
  assert.ok(!('default_branch_agrees' in d));
});

test('detect: a host that cannot be asked reports unknown, never the local answer', () => {
  // THE FAILURE DIRECTION IS THE WHOLE POINT. An implementation that falls back
  // to `origin/HEAD` here passes every other test in this block and quietly
  // reintroduces the silence: two equal readings read as *the host confirms*,
  // and nobody investigates a green light.
  const r = repoWith({ 'a.txt': 'x' }, { remote: 'git@github.com:acme/thing.git' });
  const d = probeWith(r, stubGh(`echo "gh: could not connect" >&2; exit 1`));
  assert.equal(d.host_default_branch_status, 'unknown');
  assert.notEqual(d.host_default_branch, d.default_branch,
    'an unasked host must not read as one that agreed');
  assert.equal(d.default_branch, 'main', 'the local reading is untouched by the failure');
});

test('detect: a host answering nothing at all is unknown, not an empty agreement', () => {
  // READ THE EXIT CODE, NOT THE EMPTINESS OF STDOUT — and then read both. A `gh`
  // exiting 0 with no output is the shape that made the adapter's own Bitbucket
  // fallback dead code for months.
  const r = repoWith({ 'a.txt': 'x' }, { remote: 'git@github.com:acme/thing.git' });
  const d = probeWith(r, stubGh(`exit 0`));
  assert.equal(d.host_default_branch_status, 'unknown');
  assert.equal(d.host_default_branch, '');
});

test('detect: no git host means no question was asked', () => {
  // A repository with no remote. The adapter would GUESS `github` and say so on
  // stderr, so asking would spend a lookup nobody requested and report an answer
  // about a host this repository does not have.
  const r = repoWith({ 'a.txt': 'x' });
  const d = probe(r);
  assert.equal(d.git_host, '');
  assert.equal(d.host_default_branch_status, 'unknown');
  assert.equal(d.host_default_branch, '');
});

test('detect: default_branch keeps reading origin/HEAD, else the current branch', () => {
  // THE FIELD'S CONTRACT IS UNCHANGED, and this pins it because nothing did.
  // Wave 2 compares the two readings, so a silent change to either half would
  // move a comparison neither slice would show.
  const r = repoWith({ 'a.txt': 'x' }, { remote: 'git@github.com:acme/thing.git' });
  assert.equal(probe(r).default_branch, 'main', 'the current branch, with no origin/HEAD');
  git(r, 'checkout', '-q', '-b', 'some-feature');
  assert.equal(probe(r).default_branch, 'some-feature',
    'still the local reading, whatever the host would say');
});
