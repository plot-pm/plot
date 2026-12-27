// The end states of the path steps, written deterministically, so each case
// starts from the previous step's end state and not from a model run of it.
//
// It imports `makeSandbox`, `stubHost`, `instantiatePlan`, `recordApproval`,
// `recordStarted` and `TEMPLATE` from test/e2e/helpers.ts, which hold them at
// `main`, `f74e085f6` and `6b7614b3b` alike, and never path.test.ts, which
// neither fails-first commit holds. `freePort` is a copy of path.test.ts:105.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeSandbox, stubHost, instantiatePlan, recordApproval, recordStarted, TEMPLATE } from '../../../test/e2e/helpers.ts';

/** The one plan every later case carries. */
export const PLAN = {
  slug: 'tally-sorted',
  title: 'Tally prints its counts by frequency',
  slice: 'Counts by frequency',
  branch: 'feature/tally-sorted',
};
export const HANDLE = 'ada';
export const NAME = 'Ada Lovelace';

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const address = s.address();
      if (address === null || typeof address === 'string') return reject(new Error('the server bound no TCP port'));
      s.close(() => resolve(address.port));
    });
  });

export const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' });

const today = () => new Date().toISOString().slice(0, 10);

/** The bare origin and the stub's directory, for a fixture's host answers. */
export type Host = { origin: string; stub: string };

/**
 * Rewrites the stub's `respond.mjs` with a fixture's answers to `gh`: a
 * JavaScript body run with `argv` in scope that returns a reply, or nothing
 * for the answer the five path cases' stub gives. A reply is `{out, err,
 * code}`; `ORIGIN`, `GIT`, `STUB`, `ref(<ref>)` and `json(<value>)` are in scope.
 */
export const answerHost = (host: Host, gh: string) => {
  const gitBin = path.join(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), 'git');
  fs.writeFileSync(path.join(host.stub, 'respond.mjs'), `const [cli, ...argv] = process.argv.slice(2);
const { execFileSync } = await import('node:child_process');
const ORIGIN = ${JSON.stringify(host.origin)};
const STUB = ${JSON.stringify(host.stub)};
const GIT = ${JSON.stringify(gitBin)};
const ref = (r) => { try { return execFileSync(GIT, ['--git-dir', ORIGIN, 'rev-parse', '--verify', '-q', r], { encoding: 'utf8' }).trim(); } catch { return ''; } };
const json = (v) => JSON.stringify(v);
const ghCase = (argv) => { ${gh} };
const reply = (() => {
  const r = ghCase(argv);
  if (r !== undefined) return r;
  if (argv[0] === 'pr' && argv[1] === 'view') return { err: 'no pull requests found for branch "' + (argv[2] ?? '') + '"\\n', code: 1 };
  const listing = (argv[0] === 'pr' || argv[0] === 'issue') && argv[1] === 'list';
  return { out: listing || (argv[0] === 'api' && /\\/pulls\\?/.test(argv[1] ?? '')) ? '[]' : '{}' };
})();
if (reply.err) process.stderr.write(reply.err);
process.stdout.write(reply.out ?? '');
process.exitCode = reply.code ?? 0;
`);
};

/**
 * The project as the init case's scaffold builds it, adopted: the stubbed host
 * under `$HOME/host-stub`, Ada's `gh` login and `user.name`, the reserved board
 * port in `~/board-port`, and a committed and pushed `## Plot Config` with the
 * plan skeleton. `/plot-init` leaves its writes uncommitted (#4416), so the
 * adoption commit is the scaffold's own.
 *
 * @param gh - the fixture's answers to `gh` (answerHost); without it the stub answers as the five path cases' stub does.
 * @returns the work clone, which is the case's cwd, and the reserved port.
 */
export const adopted = async (gh?: string) => {
  const cwd = process.cwd();
  const home = os.homedir();
  const stub = stubHost(`
    if (argv[0] === 'pr' && argv[1] === 'view') {
      process.stderr.write('no pull requests found for branch "' + (argv[2] ?? '') + '"\\n');
      process.exit(1);
    }
    const listing = (argv[0] === 'pr' || argv[0] === 'issue') && argv[1] === 'list';
    process.stdout.write(listing || (argv[0] === 'api' && /\\/pulls\\?/.test(argv[1] ?? '')) ? '[]' : '{}');
  `);
  fs.symlinkSync(stub.dir, path.join(home, 'host-stub'));
  const { work, origin } = makeSandbox({ name: 'path' });
  if (gh !== undefined) answerHost({ origin, stub: stub.dir }, gh);

  // Never 7777: the operator's board listens there.
  const port = await freePort();
  fs.writeFileSync(path.join(home, 'board-port'), `${port}\n`);

  fs.writeFileSync(path.join(work, 'package.json'), `${JSON.stringify({ name: 'tally', version: '0.1.0', type: 'module', scripts: { test: 'node --test' } }, null, 2)}\n`);
  fs.mkdirSync(path.join(work, 'src'));
  fs.writeFileSync(path.join(work, 'src', 'tally.ts'), 'const counts = new Map<string, number>();\nfor (const word of process.argv.slice(2)) counts.set(word, (counts.get(word) ?? 0) + 1);\nfor (const [word, n] of counts) console.log(`${word} ${n}`);\n');
  fs.writeFileSync(path.join(work, 'README.md'), '# Tally\n\nCounts the words given on the command line.\n');
  fs.writeFileSync(path.join(work, '.gitignore'), 'node_modules/\n.plot/state/\n.plot/logs/\n');
  fs.writeFileSync(path.join(work, 'CLAUDE.md'), [
    '# Tally',
    '',
    'A command-line tally counter. Run `node src/tally.ts <word>...`.',
    '',
    '## Plot Config',
    '',
    '- **Branch prefixes:** feature/, bug/, docs/, infra/',
    '- **Plan directory:** docs/plans/',
    '- **Active index:** docs/plans/active/',
    '- **Delivered index:** docs/plans/delivered/',
    '- **Plan template:** .plot/templates/plan.md',
    '- **Workflow phases:** Discovery = story:*; Design = plan:draft, plan:design; Development = plan:approved; Testing = plan:delivered; Released = plan:released',
    `- **People:** ${HANDLE} = ${NAME}`,
    `- **Board port:** ${port}`,
    '',
  ].join('\n'));
  for (const dir of ['active', 'delivered']) {
    fs.mkdirSync(path.join(work, 'docs', 'plans', dir), { recursive: true });
    fs.writeFileSync(path.join(work, 'docs', 'plans', dir, '.gitkeep'), '');
  }
  fs.mkdirSync(path.join(work, '.plot', 'templates'), { recursive: true });
  fs.copyFileSync(TEMPLATE, path.join(work, '.plot', 'templates', 'plan.md'));
  git(work, 'add', '-A');
  git(work, 'commit', '-qm', 'Adopt Plot');
  git(work, 'push', '-q', 'origin', 'main');

  // The scripted person, as `plot-host.sh account` reads the login and the
  // trees port reads the name.
  git(work, 'config', 'user.name', NAME);
  // The session's sandbox refuses the xcrun shims that a local fetch or push
  // starts by name, and it refuses a write to `.git/config`. The remote names
  // the pack programs by their absolute path instead.
  const execPath = git(work, '--exec-path').trim();
  git(work, 'config', 'remote.origin.uploadpack', path.join(execPath, 'git-upload-pack'));
  git(work, 'config', 'remote.origin.receivepack', path.join(execPath, 'git-receive-pack'));
  fs.mkdirSync(path.join(home, '.config', 'gh'), { recursive: true });
  fs.writeFileSync(path.join(home, '.config', 'gh', 'hosts.yml'), `github.com:\n    git_protocol: https\n    users:\n        ${HANDLE}:\n    user: ${HANDLE}\n`);

  // The session runs in the case's cwd, so the clone moves there whole.
  for (const entry of fs.readdirSync(work)) fs.renameSync(path.join(work, entry), path.join(cwd, entry));
  return { work: cwd, port };
};

/**
 * The plan `/plot-idea` writes on the measured route, from the template the
 * tree ships: review `in-session`, implementation on the same branch, the one
 * slice under its `### ` heading, committed and pushed on the work branch.
 *
 * The template at `6b7614b3b` has no `### <Name>` line, so the heading is
 * inserted above the slice line where the template has none: the approval
 * case's fails-first run then reads the record count, not a `slice-unnamed`
 * refusal.
 *
 * @returns the plan's path, relative to the work clone.
 */
export const drafted = (work: string) => {
  git(work, 'checkout', '-qb', PLAN.branch);
  const rel = instantiatePlan(work, {
    date: today(),
    slug: PLAN.slug,
    title: PLAN.title,
    fields: { Type: 'feature', Review: 'in-session', Impl: 'same branch' },
  });
  const file = path.join(work, rel);
  const sliceLine = `- \`${PLAN.branch}\` — <description>`;
  let text = fs.readFileSync(file, 'utf8')
    .replace('<one-line summary>', 'tally prints its counts with the most frequent word first.')
    .replace('<user-facing change description>', 'tally prints its counts with the most frequent word first, ties in alphabetical order.')
    .replace('<!-- Why does this matter? What problem does it solve? -->', 'A long tally is hard to read in input order; the most frequent words matter most.')
    .replace('<!-- How will this be implemented? Key architectural decisions. -->', 'Sort the entries of the counts map by count, descending, then by word, before printing them in `src/tally.ts`.')
    .replace(/- \[ \] `\[question-…\]` \.\.\./, 'None.')
    .replace(/^### Kept behaviour\n\n<!--[^\n]*-->/m, '### Kept behaviour\n\n- Each word\'s count stays as it is; only the order of the lines changes (`src/tally.ts`).');
  text = /^### <Name>$/m.test(text)
    ? text.replace(/^### <Name>$/m, `### ${PLAN.slice}`)
    : text.replace(sliceLine, `### ${PLAN.slice}\n\n${sliceLine}`);
  text = text.replace(sliceLine, `- \`${PLAN.branch}\` — sort the printed counts by frequency, then by word`);
  fs.writeFileSync(file, text);
  git(work, 'add', '-A');
  git(work, 'commit', '-qm', `plot: ${PLAN.title}`);
  git(work, 'push', '-qu', 'origin', PLAN.branch);
  return rel;
};

/** The plan after Ada's in-session approval, `recordApproval` from helpers.ts, committed and pushed. */
export const approved = (work: string, rel: string) => {
  recordApproval(work, rel, { who: HANDLE, channel: 'in-session', date: today() });
  git(work, 'add', '-A');
  git(work, 'commit', '-qm', `plot: approve ${PLAN.slug}`);
  git(work, 'push', '-q', 'origin', PLAN.branch);
};

/** The plan after `/plot-implement`, `recordStarted` from helpers.ts and a brief, committed and pushed. */
export const started = (work: string, rel: string) => {
  recordStarted(work, rel, { who: HANDLE, branch: PLAN.branch, date: today() });
  fs.mkdirSync(path.join(work, '.plot', 'briefs'), { recursive: true });
  fs.writeFileSync(path.join(work, '.plot', 'briefs', `${PLAN.slug}.md`),
    `## Implementation brief — ${PLAN.slug}\n\n- **Plan (canonical):** \`${rel}\`\n- **Branch:** \`${PLAN.branch}\`\n- **Ends as:** one PR to \`main\`\n`);
  git(work, 'add', '-A');
  git(work, 'commit', '-qm', `plot: book the brief and plan start for ${PLAN.slug}`);
  git(work, 'push', '-q', 'origin', PLAN.branch);
};
