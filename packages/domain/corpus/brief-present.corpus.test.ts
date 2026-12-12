import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { refsGit } from '../src/adapters/refs/refs-git.ts';
import { shellContext } from '../src/adapters/scripts.ts';
import { readBrief } from '../src/workflows/brief-ref.ts';
import { compareField, describingAs, type Disagreement, type Sides } from './compare.ts';

/**
 * A RULE-VERSUS-SHELL COMPARISON: does `readBrief`, the read fleetd's queue
 * world makes, answer what `plot-dispatch.sh`'s `brief_present` answers, with
 * `State branch` declared, over four placements of one brief?
 *
 * The pair exists on purpose: the queue asks once per claimable slice per
 * tick, and the hand-over asks once per dispatch. Neither side is
 * authoritative; on a disagreement the branch stops.
 *
 * THE CORPUS IS CONSTRUCTED. A bare origin holds `main` and `plot/state`, and
 * a clone fetches both. The brief is non-empty in every placement, because the
 * shell also refuses a zero-byte brief and the rule does not ask.
 *
 * The shell side runs the four functions `brief_path`, `rec_ref`, `brief_ref`
 * and `brief_present`, cut from `plot-dispatch.sh` by name, since sourcing the
 * whole script runs it.
 */

const ROOT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const DISPATCH = `${ROOT}/skills/plot/scripts/plot-dispatch.sh`;
const SCRIPT_DIR = `${ROOT}/skills/plot/scripts`;
const STATE_KEY = 'plot/state';
const BRANCH = 'feature/the-queue-reads-a-brief';

const SIDES: Sides = { left: 'rule', right: 'shell' };
const report = describingAs(SIDES);

const git = (cwd: string, ...args: string[]): void => {
  execFileSync('git', args, { cwd, stdio: 'ignore' });
};

/** The four shell functions, cut from `plot-dispatch.sh` by their opening lines. */
const shellFunctions = (): string => {
  const lines = readFileSync(DISPATCH, 'utf8').split('\n');
  const oneLine = (name: string): string => {
    const found = lines.find((line) => line.startsWith(`${name}() {`));
    if (found === undefined) throw new Error(`plot-dispatch.sh defines no ${name}`);
    return found;
  };
  const start = lines.findIndex((line) => line.startsWith('brief_present() {'));
  if (start < 0) throw new Error('plot-dispatch.sh defines no brief_present');
  const end = lines.findIndex((line, i) => i > start && line === '}');
  return [oneLine('brief_path'), oneLine('rec_ref'), oneLine('brief_ref'), ...lines.slice(start, end + 1)].join('\n');
};

/** The shell's answer in `cwd`: `present`, `absent`, or `unread` where the program failed. */
const shell = (cwd: string): string => {
  const program = `${shellFunctions()}\nif brief_present "$1"; then echo present; else echo absent; fi`;
  const env: NodeJS.ProcessEnv = { ...process.env, script_dir: SCRIPT_DIR, STATE_KEY, MAIN: 'main' };
  delete env.PLOT_REPO_ROOT;
  const run = spawnSync('bash', ['-c', program, 'corpus', BRANCH], { cwd, encoding: 'utf8', env });
  const out = run.stdout.trim();
  return run.status === 0 && out !== '' ? out : 'unread';
};

/** The rule's answer in `cwd`. */
const rule = async (cwd: string): Promise<string> => {
  const reading = await readBrief(refsGit(shellContext(cwd)), { stateBranch: STATE_KEY, defaultBranch: 'main' }, BRANCH, '');
  return reading.present ? 'present' : 'absent';
};

let dir: string;
let placements: Array<{ subject: string; cwd: string; expected: string }>;

/** A clone whose origin books the brief on `main` and on the state branch as asked. */
const estate = (name: string, onMain: boolean, onState: boolean): string => {
  const root = join(dir, name);
  mkdirSync(root);
  const bare = join(root, 'origin.git');
  const author = join(root, 'author');
  const local = join(root, 'local');
  git(root, 'init', '-q', '--bare', '-b', 'main', bare);
  git(root, 'clone', '-q', bare, author);
  git(author, 'config', 'user.email', 't@t');
  git(author, 'config', 'user.name', 't');
  const book = (): void => {
    mkdirSync(join(author, '.plot/briefs'), { recursive: true });
    writeFileSync(join(author, '.plot/briefs/the-queue-reads-a-brief.md'), '# Brief\n');
    git(author, 'add', '.plot/briefs/the-queue-reads-a-brief.md');
  };
  git(author, 'commit', '-q', '--allow-empty', '-m', 'init');
  git(author, 'checkout', '-q', '-b', STATE_KEY);
  if (onState) book();
  git(author, 'commit', '-q', '--allow-empty', '-m', 'state');
  git(author, 'push', '-q', 'origin', STATE_KEY);
  git(author, 'checkout', '-q', 'main');
  if (onMain) book();
  git(author, 'commit', '-q', '--allow-empty', '-m', 'main');
  git(author, 'push', '-q', 'origin', 'main');
  git(root, 'clone', '-q', bare, local);
  return local;
};

beforeAll(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'brief-present-corpus-')));
  placements = [
    { subject: 'default branch only', cwd: estate('main-only', true, false), expected: 'present' },
    { subject: 'state ref only', cwd: estate('state-only', false, true), expected: 'present' },
    { subject: 'both', cwd: estate('both', true, true), expected: 'present' },
    { subject: 'neither', cwd: estate('neither', false, false), expected: 'absent' },
  ];
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('readBrief against plot-dispatch.sh brief_present', () => {
  it('agrees on every placement', async () => {
    const found: Disagreement[] = [];
    for (const { subject, cwd } of placements) {
      compareField(found, `the-queue-reads-a-brief (${subject})`, 'placement', await rule(cwd), shell(cwd));
    }
    expect(found.map(report)).toEqual([]);
  });

  it('answers each placement its own presence, so agreement is not vacuous', async () => {
    const answers: Array<[string, string]> = [];
    for (const { subject, cwd } of placements) answers.push([subject, await rule(cwd)]);
    expect(answers).toEqual(placements.map(({ subject, expected }) => [subject, expected]));
  });
});
