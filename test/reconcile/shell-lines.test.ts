// Contract test for scripts/check-shell-lines.sh: the shell under skills/ may
// shrink and may not grow. Each case runs the script in a real throwaway git
// repository with a bare remote, so the merge-base and range logic is the
// thing under test and a mocked count could not pass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, '..', '..', 'scripts', 'check-shell-lines.sh');

const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

const A = 'skills/x/a.sh';
const B = 'skills/x/b.sh';

/** `n` counted lines, plus a comment and a blank line that must not count. */
const body = (n: any) => `# comment\n\n${Array.from({ length: n }, (_, i) => `echo ${i}`).join('\n')}\n`;

const write = (work: string, file: string, n: number) => {
  mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
  writeFileSync(path.join(work, file), body(n));
};

const commit = (work: string, msg: string) => {
  git(work, 'add', '-A');
  git(work, 'commit', '-q', '-m', msg);
  return git(work, 'rev-parse', 'HEAD');
};

/** A clone of a bare remote whose `main` holds a.sh with 10 and b.sh with 5 counted lines. */
const fixture = () => {
  const root = mkdtempSync(path.join(tmpdir(), 'plot-shell-lines-'));
  const remote = path.join(root, 'remote.git');
  const work = path.join(root, 'work');
  git(root, 'init', '-q', '--bare', '-b', 'main', remote);
  git(root, 'clone', '-q', remote, work);
  git(work, 'config', 'user.name', 'Fixture');
  git(work, 'config', 'user.email', 'fixture@example.com');
  write(work, A, 10);
  write(work, B, 5);
  commit(work, 'initial');
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  git(work, 'fetch', '-q', '--no-tags', 'origin', 'main:refs/remotes/origin/main');
  return { root, work, start: git(work, 'rev-parse', 'HEAD') };
};

const run = (work: string, args: any[], env = {}) => {
  const r = spawnSync('bash', [script, ...args], { cwd: work, encoding: 'utf8', env: { ...process.env, ...env } });
  return { status: r.status, out: r.stdout + r.stderr };
};

const withFixture = (fn: { ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work,start }: { work: any; start: any; }): void; ({ work,start }: { work: any; start: any; }): void; ({ work,root }: { work: any; root: any; }): void; ({ work,start }: { work: any; start: any; }): void; ({ work,start }: { work: any; start: any; }): void; ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work }: { work: any; }): void; ({ work,start }: { work: any; start: any; }): void; ({ work }: { work: any; }): void; (arg0: { root: string; work: string; start: string; }): void; }) => () => {
  const f = fixture();
  try {
    fn(f);
  } finally {
    rmSync(f.root, { recursive: true, force: true });
  }
};

test('pr: growth over the merge base fails and states the offset rule', withFixture(({ work }) => {
  git(work, 'checkout', '-q', '-b', 'feature');
  write(work, A, 13);
  commit(work, 'grow');
  const r = run(work, ['pr']);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /3 lines over/);
  assert.match(r.out, /remove at least 3 lines/);
  assert.match(r.out, /packages\/domain/);
}));

test('pr: a growth refusal tells the reader to fetch the default branch and re-run first', withFixture(({ work }) => {
  git(work, 'checkout', '-q', '-b', 'feature');
  write(work, A, 13);
  commit(work, 'grow');
  const r = run(work, ['pr']);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /git fetch --no-tags origin main:refs\/remotes\/origin\/main/);
  assert.match(r.out, /merge base [0-9a-f]+/);
  assert.ok(r.out.indexOf('re-run this gate') > -1, r.out);
  assert.ok(r.out.indexOf('re-run this gate') < r.out.indexOf('remove at least'), r.out);
}));

test('pr: a net-zero change passes', withFixture(({ work }) => {
  git(work, 'checkout', '-q', '-b', 'feature');
  write(work, A, 13);
  write(work, B, 2);
  commit(work, 'move three lines');
  const r = run(work, ['pr']);
  assert.equal(r.status, 0, r.out);
}));

test('pr: a shrinking change passes', withFixture(({ work }) => {
  git(work, 'checkout', '-q', '-b', 'feature');
  write(work, A, 4);
  commit(work, 'shrink');
  assert.equal(run(work, ['pr']).status, 0);
}));

test('pr: main moving on does not charge the branch for main\'s growth', withFixture(({ work }) => {
  git(work, 'checkout', '-q', '-b', 'feature');
  write(work, B, 4);
  commit(work, 'shrink on the branch');
  git(work, 'checkout', '-q', 'main');
  write(work, A, 30);
  commit(work, 'main grows');
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  git(work, 'fetch', '-q', '--no-tags', 'origin', 'main:refs/remotes/origin/main');
  git(work, 'checkout', '-q', 'feature');
  assert.equal(run(work, ['pr']).status, 0);
}));

test('pr: an exact revert of a commit that grew the shell passes', withFixture(({ work }) => {
  write(work, A, 20);
  const grew = commit(work, 'grow');
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  git(work, 'fetch', '-q', '--no-tags', 'origin', 'main:refs/remotes/origin/main');
  git(work, 'checkout', '-q', '-b', 'rollback');
  git(work, 'revert', '--no-edit', grew);
  // the subject is deliberately not "Revert": the tree is what is recognised
  git(work, 'commit', '-q', '--amend', '-m', 'roll slice 4 back');
  const r = run(work, ['pr']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /reverses/);
}));

test('pr: a hand-written "Revert" with the wrong tree fails', withFixture(({ work }) => {
  write(work, A, 20);
  commit(work, 'grow');
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  git(work, 'fetch', '-q', '--no-tags', 'origin', 'main:refs/remotes/origin/main');
  git(work, 'checkout', '-q', '-b', 'rollback');
  write(work, A, 10);
  write(work, B, 25);
  commit(work, 'Revert "grow"');
  const r = run(work, ['pr']);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /10 lines over/);
}));

test('push: a range whose first commit grows and second shrinks more passes as one range', withFixture(({ work, start }) => {
  write(work, A, 30);
  commit(work, 'grow');
  write(work, A, 4);
  commit(work, 'shrink more');
  const r = run(work, ['push', start]);
  assert.equal(r.status, 0, r.out);
}));

test('push: a growing range fails and names the start', withFixture(({ work, start }) => {
  write(work, A, 12);
  commit(work, 'one');
  write(work, B, 9);
  commit(work, 'two');
  const r = run(work, ['push', start]);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /6 lines over push start/);
  assert.doesNotMatch(r.out, /git fetch/);
}));

test('push fetches a before SHA absent locally but present on origin', withFixture(({ work, root }) => {
  // A second clone commits and pushes without `work` ever fetching it, so
  // the SHA exists on origin but not in work's object database until the
  // gate's own `git fetch` brings it in. A second, unrelated branch keeps
  // the commit reachable from a ref, since a bare push updates main only.
  const other = path.join(root, 'other');
  git(root, 'clone', '-q', path.join(root, 'remote.git'), other);
  git(other, 'config', 'user.name', 'Fixture');
  git(other, 'config', 'user.email', 'fixture@example.com');
  git(other, 'checkout', '-q', '-b', 'side');
  write(other, B, 6); // net-zero vs the fixture's starting count (10 + 5 = 15)
  const unfetched = commit(other, 'reshuffle');
  git(other, 'push', '-q', 'origin', 'HEAD:refs/heads/side');
  write(work, A, 13);
  commit(work, 'grow');
  const r = run(work, ['push', unfetched]);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /push start/);
  assert.doesNotMatch(r.out, /HEAD\^1/);
}));

test('push falls back to HEAD^1 when the before SHA is absent everywhere', withFixture(({ work, start }) => {
  write(work, A, 20);
  commit(work, 'grow');
  const bogus = '1'.repeat(40);
  const r = run(work, ['push', bogus]);
  assert.notEqual(r.status, 0);
  assert.match(r.out, new RegExp(`before SHA '${bogus}' is not in this clone; the range starts at HEAD\\^1`));
  assert.ok(start);
}));

test('an unreadable base fails and names it', withFixture(({ work, start }) => {
  git(work, 'update-ref', '-d', 'refs/remotes/origin/main');
  const pr = run(work, ['pr']);
  assert.notEqual(pr.status, 0);
  assert.match(pr.out, /refs\/remotes\/origin\/main is absent/);
  const unknown = run(work, ['push', '0'.repeat(40)]);
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.out, /HEAD has no parent/);
  const none = run(work, ['push']);
  assert.notEqual(none.status, 0);
  assert.match(none.out, /before SHA/);
  assert.ok(start);
}));

test('no environment variable changes the answer', withFixture(({ work }) => {
  git(work, 'checkout', '-q', '-b', 'feature');
  write(work, A, 13);
  commit(work, 'grow');
  const plain = run(work, ['pr']);
  const odd = run(work, ['pr'], { CI: '', PLOT_UNATTENDED: '1', HOME: '/nonexistent/odd home', PLOT_SHELL_LINES_ALLOW: '99' });
  assert.equal(plain.status, 1);
  assert.equal(odd.status, plain.status);
  assert.equal(odd.out, plain.out);
}));

test('the count skips comments and blanks, and --per-file lists largest first', withFixture(({ work }) => {
  const r = run(work, ['--per-file']);
  assert.equal(r.status, 0, r.out);
  const lines = r.out.split('\n');
  assert.match(lines[0], /^\s+10 skills\/x\/a\.sh$/);
  assert.match(lines[1], /^\s+5 skills\/x\/b\.sh$/);
  assert.match(r.out, /total: 15 lines/);
  assert.match(r.out, /scripts\/\*\.sh .*: 0 lines/);
}));

test('the gate passes on this repository and says its count or its revert path', () => {
  const repo = path.join(here, '..', '..');
  const r = spawnSync('git', ['rev-parse', '--verify', '-q', 'refs/remotes/origin/main'], { cwd: repo });
  if (r.status !== 0) return; // no origin/main in this clone: nothing to compare
  const out = run(repo, ['pr']);
  assert.equal(out.status, 0, out.out);
  // A branch that exactly reverses one commit passes on the gate's revert path, which prints no count.
  assert.match(out.out, /\d{5} lines now|reverses [0-9a-f]+ exactly, which passes/);
});

/** Writes `text` as the whole content of `file`, so a case controls the exact shape of each line. */
const writeRaw = (work: string, file: string, text: string|NodeJS.ArrayBufferView<ArrayBufferLike>) => {
  mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
  writeFileSync(path.join(work, file), text);
};

const C = 'skills/x/c.sh';
const echoes = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `echo ${from + i}`);

/** Puts `base` on main as c.sh, branches, and returns the repo ready for the branch's rewrite. */
const withBase = (work: any, base: any[]) => {
  writeRaw(work, C, base.join('\n') + '\n');
  commit(work, 'add c.sh');
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  git(work, 'fetch', '-q', '--no-tags', 'origin', 'main:refs/remotes/origin/main');
  git(work, 'checkout', '-q', '-b', 'feature');
};

test('pr: joining statements with ; and adding shell does not pay for the growth', withFixture(({ work }) => {
  withBase(work, echoes(1, 6));
  writeRaw(work, C, ['echo 1; echo 2', 'echo 3; echo 4', 'echo 5; echo 6', ...echoes(7, 9)].join('\n') + '\n');
  commit(work, 'join and grow');
  const r = run(work, ['pr']);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /3 lines over/);
  assert.match(r.out, /joining[^\n]*not a payment/i);
}));

test('pr: joining statements with && and adding shell does not pay for the growth', withFixture(({ work }) => {
  withBase(work, echoes(1, 6));
  writeRaw(work, C, ['echo 1 && echo 2', 'echo 3 && echo 4', 'echo 5 || echo 6', ...echoes(7, 9)].join('\n') + '\n');
  commit(work, 'join and grow');
  const r = run(work, ['pr']);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /3 lines over/);
}));

test('pr: folding then/fi onto one line and adding shell does not pay for the growth', withFixture(({ work }) => {
  const block = (n: any) => [`if test ${n}; then`, `  echo ${n}`, 'fi'];
  withBase(work, [1, 2, 3].flatMap(block));
  writeRaw(work, C, [...[1, 2, 3].map((n) => `if test ${n}; then echo ${n}; fi`), ...echoes(7, 12)].join('\n') + '\n');
  commit(work, 'fold and grow');
  const r = run(work, ['pr']);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /6 lines over/);
}));

test('pr: folding a case arm onto one line and adding shell does not pay for the growth', withFixture(({ work }) => {
  withBase(work, ['case "$1" in', '  a)', '    echo a', '    ;;', '  b)', '    echo b', '    ;;', 'esac']);
  writeRaw(work, C, ['case "$1" in', '  a) echo a ;;', '  b) echo b ;;', 'esac', ...echoes(1, 4)].join('\n') + '\n');
  commit(work, 'fold and grow');
  const r = run(work, ['pr']);
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /4 lines over/);
}));

test('pr: a separator inside quotes or after a backslash is not a second command', withFixture(({ work }) => {
  withBase(work, ['echo a', 'echo b', 'find . -name x -exec rm {} +']);
  writeRaw(work, C, ['echo "a; b && c || d"', "echo 'x; y'", 'find . -name x -exec echo {} \; # one; two'].join('\n') + '\n');
  commit(work, 'quote the separators');
  const r = run(work, ['pr']);
  assert.equal(r.status, 0, r.out);
}));

test('pr: splitting a joined line is a neutral change', withFixture(({ work }) => {
  withBase(work, ['echo 1; echo 2', 'echo 3 && echo 4']);
  writeRaw(work, C, ['echo 1', 'echo 2', 'echo 3', 'echo 4'].join('\n') + '\n');
  commit(work, 'split');
  const r = run(work, ['pr']);
  assert.equal(r.status, 0, r.out);
}));

test('--per-file total equals the count the gate compares', withFixture(({ work }) => {
  withBase(work, echoes(1, 3));
  writeRaw(work, C, ['echo 1; echo 2', 'if x; then echo y; fi', 'case $1 in a) echo a ;; esac', 'echo "q; r"'].join('\n') + '\n');
  commit(work, 'mixed shapes');
  const gate = run(work, ['pr']).out.match(/pr: (\d+) lines now/);
  const perFile = run(work, ['--per-file']).out;
  assert.ok(gate, 'the gate prints its count');
  assert.match(perFile, new RegExp(`total: ${gate[1]} lines`));
  const listed = perFile.split('\n').filter((l) => /^\s+\d+ skills\//.test(l)).reduce((s, l) => s + Number(l.trim().split(/\s+/)[0]), 0);
  assert.equal(listed, Number(gate[1]));
}));

/** `feature` cut from `sprint`, which grew a.sh by 20 lines over main; origin/sprint holds that tip. */
const cutFromSprint = (work: any) => {
  git(work, 'checkout', '-q', '-b', 'sprint');
  write(work, A, 30);
  commit(work, 'sprint grows');
  git(work, 'push', '-q', 'origin', 'HEAD:refs/heads/sprint');
  git(work, 'fetch', '-q', '--no-tags', 'origin', 'sprint:refs/remotes/origin/sprint');
  git(work, 'checkout', '-q', '-b', 'feature');
};

test('pr <base>: a branch cut from a feature branch counts only its own lines', withFixture(({ work }) => {
  cutFromSprint(work);
  write(work, B, 4);
  commit(work, 'shrink on the slice');
  const r = run(work, ['pr', 'origin/sprint']);
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /refs\/remotes\/origin\/sprint|origin\/sprint|merge base/);
}));

test('pr <base>: the slice\'s own growth over its base is counted and refused', withFixture(({ work }) => {
  cutFromSprint(work);
  write(work, B, 8);
  commit(work, 'slice grows');
  const r = run(work, ['pr', 'origin/sprint']);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /3 lines over/);
  assert.match(r.out, /git fetch --no-tags origin sprint:refs\/remotes\/origin\/sprint'/);
}));

test('pr: with no base argument the same branch is compared with the default branch', withFixture(({ work }) => {
  cutFromSprint(work);
  const r = run(work, ['pr']);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /20 lines over/);
}));

test('pr: an absent sprint base names its own explicit-refspec fetch', withFixture(({ work }) => {
  const r = run(work, ['pr', 'origin/sprint/x']);
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /origin\/sprint\/x is absent/);
  assert.match(r.out, /git fetch --no-tags origin sprint\/x:refs\/remotes\/origin\/sprint\/x/);
}));

test('pr: growth against a SHA base prints no fetch', withFixture(({ work, start }) => {
  git(work, 'checkout', '-q', '-b', 'feature');
  write(work, A, 13);
  commit(work, 'grow');
  const r = run(work, ['pr', start]);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /3 lines over/);
  assert.doesNotMatch(r.out, /git fetch/);
}));

test('pr: growth against a local branch base prints no fetch', withFixture(({ work }) => {
  git(work, 'checkout', '-q', '-b', 'feature');
  write(work, A, 13);
  commit(work, 'grow');
  const r = run(work, ['pr', 'main']);
  assert.notEqual(r.status, 0);
  assert.match(r.out, /3 lines over/);
  assert.doesNotMatch(r.out, /git fetch/);
}));
