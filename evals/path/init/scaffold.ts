// The sandbox of the init case: a small project with history, pushed to a local
// bare remote, in the case's cwd, and a reserved free port for its board.
//
// It imports `makeSandbox` from test/e2e/helpers.ts and never path.test.ts,
// because the later fails-first runs copy evals/path/ to commits where only
// helpers.ts exists. `freePort` is a copy of path.test.ts:105.
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeSandbox, stubHost } from '../../../test/e2e/helpers.ts';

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

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' });

const cwd = process.cwd();
const home = os.homedir();

// The host as `gh` answers for a repository with no PR and no issue, the same
// cases as test/e2e/path.test.ts. The stub lives in the case's TMPDIR, which the
// session may write, so its calls.log can record the session's calls. The
// operator's PATH reaches it through the wrapper's shim, which execs
// `$HOME/host-stub/<cli>` with the case's HOME.
const stub = stubHost(`
  if (argv[0] === 'pr' && argv[1] === 'view') {
    process.stderr.write('no pull requests found for branch "' + (argv[2] ?? '') + '"\\n');
    process.exit(1);
  }
  const listing = (argv[0] === 'pr' || argv[0] === 'issue') && argv[1] === 'list';
  process.stdout.write(listing || (argv[0] === 'api' && /\\/pulls\\?/.test(argv[1] ?? '')) ? '[]' : '{}');
`);
fs.symlinkSync(stub.dir, path.join(home, 'host-stub'));
const { work } = makeSandbox({ name: 'init' });

// makeSandbox writes an empty `## Plot Config`, and /plot-init refuses a
// repository that has one as `already-adopted`. The project has none.
fs.writeFileSync(path.join(work, 'CLAUDE.md'), '# Tally\n\nA command-line tally counter. Run `node src/tally.ts <word>...`.\n');
fs.writeFileSync(path.join(work, 'package.json'), `${JSON.stringify({ name: 'tally', version: '0.1.0', type: 'module', scripts: { test: 'node --test' } }, null, 2)}\n`);
fs.mkdirSync(path.join(work, 'src'));
fs.writeFileSync(path.join(work, 'src', 'tally.ts'), 'const counts = new Map<string, number>();\nfor (const word of process.argv.slice(2)) counts.set(word, (counts.get(word) ?? 0) + 1);\nfor (const [word, n] of counts) console.log(`${word} ${n}`);\n');
fs.writeFileSync(path.join(work, '.gitignore'), 'node_modules/\n');
git(work, 'add', '-A');
git(work, 'commit', '-qm', 'Add the tally command');
fs.writeFileSync(path.join(work, 'README.md'), '# Tally\n\nCounts the words given on the command line.\n');
git(work, 'add', '-A');
git(work, 'commit', '-qm', 'Add the README');
git(work, 'push', '-q', 'origin', 'main');

// The scripted person, as `plot-host.sh account` reads the login (gh's
// hosts.yml, no request) and the trees port reads the name (git user.name).
// Without both, /plot-init writes no `People` entry and reports PLOT-UNASKED.
git(work, 'config', 'user.name', 'Ada Lovelace');
fs.mkdirSync(path.join(home, '.config', 'gh'), { recursive: true });
fs.writeFileSync(path.join(home, '.config', 'gh', 'hosts.yml'), 'github.com:\n    git_protocol: https\n    users:\n        ada:\n    user: ada\n');

// The session runs in the case's cwd, so the clone moves there whole.
for (const entry of fs.readdirSync(work)) fs.renameSync(path.join(work, entry), path.join(cwd, entry));

// The board port the prompt tells the session to declare, and the wrapper's
// teardown reads. Never 7777: the operator's board listens there.
fs.writeFileSync(path.join(home, 'board-port'), `${await freePort()}\n`);
