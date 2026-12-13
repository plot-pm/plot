// Contract test for `plot-review-writer.ts`: the `<slug>[bot]` login that
// `Review app` names, read from the pushed default branch and never from the
// working tree. `GET /app` is answered by a local server through GITHUB_API_URL.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'plot-review-writer.ts');

const made: string[] = [];
const tmp = (tag: string) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `plot-${tag}-`));
  made.push(d);
  return d;
};
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd, stdio: ['ignore', 'pipe', 'pipe'] });

let server: http.Server<typeof http.IncomingMessage,typeof http.ServerResponse>;
let apiUrl: string;
let keyPath: string;
before(async () => {
  const root = tmp('review-writer-key');
  keyPath = path.join(root, 'app.pem');
  execFileSync('openssl', ['genrsa', '-out', keyPath, '2048'], { stdio: 'ignore' });
  server = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/app') res.end(JSON.stringify({ slug: 'plot-review' }));
    else { res.statusCode = 404; res.end('{}'); }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  apiUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server?.close();
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
});

const config = (reviewApp: string|null) => `# Project\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n${reviewApp === null ? '' : `- **Review app:** ${reviewApp}\n`}`;

/** A clone whose `origin/main` holds `pushed` as CLAUDE.md; `work` is then written to the working tree only. */
const repo = ({ pushed, work = null, push = true }: { pushed: string | null; work?: string | null; push?: boolean }) => {
  const t = tmp('review-writer-repo');
  const origin = path.join(t, 'origin.git');
  const dir = path.join(t, 'repo');
  git(t, 'init', '--bare', '-q', '-b', 'main', origin);
  git(t, 'init', '-q', '-b', 'main', dir);
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), config(pushed));
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'init');
  if (push) {
    git(dir, 'remote', 'add', 'origin', origin);
    git(dir, 'push', '-q', 'origin', 'main');
    git(dir, 'fetch', '-q', 'origin');
  }
  if (work !== null) fs.writeFileSync(path.join(dir, 'CLAUDE.md'), config(work));
  return dir;
};

/** What `run` resolves with once the script exits. */
type WriterRun = { status: number | null; stdout: string; stderr: string };

const run = (cwd: string) => new Promise<WriterRun>((resolve) => {
  const child = spawn('node', [script], { cwd, env: { ...process.env, GITHUB_API_URL: apiUrl } });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  child.on('close', (status) => resolve({ status, stdout, stderr }));
});

test('prints <slug>[bot] for the Review app the pushed default branch declares', async () => {
  const r = await run(repo({ pushed: `1234 ${keyPath}` }));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'plot-review[bot]\n');
});

test('prints nothing and exits 0 where the pushed config declares no Review app', async () => {
  const r = await run(repo({ pushed: null }));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
});

test('a working-tree-only change does not choose the login: the pushed value is read', async () => {
  const r = await run(repo({ pushed: `1234 ${keyPath}`, work: null }));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'plot-review[bot]\n');
  const none = await run(repo({ pushed: null, work: `1234 ${keyPath}` }));
  assert.equal(none.status, 0, none.stderr);
  assert.equal(none.stdout, '', 'a desk that adds a Review app locally stays unchecked');
});

test('with no origin/<default> ref it exits 4 and names the cause', async () => {
  const r = await run(repo({ pushed: `1234 ${keyPath}`, push: false }));
  assert.equal(r.status, 4);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /no origin\/<default> ref/);
});

test('an unfetched push reads the old value', async () => {
  const dir = repo({ pushed: null });
  const other = path.join(tmp('review-writer-other'), 'clone');
  git(path.dirname(other), 'clone', '-q', git(dir, 'remote', 'get-url', 'origin').trim(), other);
  git(other, 'config', 'user.email', 't@example.com');
  git(other, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(other, 'CLAUDE.md'), config(`1234 ${keyPath}`));
  git(other, 'commit', '-q', '-am', 'declare the review app');
  git(other, 'push', '-q', 'origin', 'main');
  const before = await run(dir);
  assert.equal(before.stdout, '', 'nothing fetched: the old config still reads unchecked');
  git(dir, 'fetch', '-q', 'origin');
  const after = await run(dir);
  assert.equal(after.stdout, 'plot-review[bot]\n');
});

test('a Review app naming an unreadable key file exits 4', async () => {
  const r = await run(repo({ pushed: `1234 ${path.join(os.tmpdir(), 'plot-no-such-key.pem')}` }));
  assert.equal(r.status, 4);
  assert.match(r.stderr, /key file that cannot be read/);
});

/** `run` with a config home holding the key for App `id`. */
const runWithFolder = (cwd: string, id: string) => {
  const xdg = tmp('review-writer-xdg');
  fs.mkdirSync(path.join(xdg, 'plot'));
  fs.copyFileSync(keyPath, path.join(xdg, 'plot', `plot-review.${id}.private-key.pem`));
  return new Promise<WriterRun>((resolve) => {
    const child = spawn('node', [script], { cwd, env: { ...process.env, GITHUB_API_URL: apiUrl, XDG_CONFIG_HOME: xdg } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
};

test('an id-only Review app line resolves its key from the config folder', async () => {
  const r = await runWithFolder(repo({ pushed: '1234' }), '1234');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'plot-review[bot]\n');
});

test('a working-tree Review app with another id does not replace the pushed one', async () => {
  // The folder holds a key for 1234 only: a read of the working tree's 9999 would refuse.
  const r = await runWithFolder(repo({ pushed: '1234', work: '9999' }), '1234');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'plot-review[bot]\n');
});

// --- Bitbucket: `Review identity` ------------------------------------------
//
// Bitbucket keeps no writer. A status written as the operator says so in its
// description, and `bitbucket` mode answers the writer `Review identity`
// trusts: `review account` under `separate`, nothing otherwise (unchecked, so
// a status written as the operator counts).

/** A clone whose `origin/main` declares `pushed` as `Review identity`; `work` is written to the working tree only. */
const identityRepo = ({ pushed, work = null }: { pushed: string | null; work?: string | null }) => {
  const dir = repo({ pushed: null });
  const line = (value: string | null) => `# Project\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n${value === null ? '' : `- **Review identity:** ${value}\n`}`;
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), line(pushed));
  git(dir, 'commit', '-q', '--allow-empty', '-am', 'declare the review identity');
  git(dir, 'push', '-q', 'origin', 'main');
  git(dir, 'fetch', '-q', 'origin');
  if (work !== null) fs.writeFileSync(path.join(dir, 'CLAUDE.md'), line(work));
  return dir;
};

const runBitbucket = (cwd: string) => new Promise<WriterRun>((resolve) => {
  const child = spawn('node', [script, 'bitbucket'], { cwd, env: { ...process.env, GITHUB_API_URL: apiUrl } });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  child.on('close', (status) => resolve({ status, stdout, stderr }));
});

test('bitbucket: Review identity: separate answers the review account', async () => {
  const r = await runBitbucket(identityRepo({ pushed: 'separate' }));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'review account\n');
});

test('bitbucket: an absent key, or operator, answers nothing: a status written as the operator counts', async () => {
  for (const pushed of [null, 'operator', 'Operator']) {
    const r = await runBitbucket(identityRepo({ pushed }));
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '', String(pushed));
  }
});

test('bitbucket: a word other than separate or operator exits 4 naming it', async () => {
  const r = await runBitbucket(identityRepo({ pushed: 'seperate' }));
  assert.equal(r.status, 4);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /'Review identity' reads 'seperate'/);
});

test('bitbucket: the working tree does not choose the identity: the pushed value is read', async () => {
  const loose = await runBitbucket(identityRepo({ pushed: 'separate', work: 'operator' }));
  assert.equal(loose.stdout, 'review account\n', 'a desk cannot loosen the check');
  const strict = await runBitbucket(identityRepo({ pushed: null, work: 'separate' }));
  assert.equal(strict.stdout, '');
});

test('bitbucket: the Review app key is not read and GET /app is not asked', async () => {
  const r = await runBitbucket(repo({ pushed: `1234 ${path.join(os.tmpdir(), 'plot-no-such-key.pem')}` }));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
});

test('bitbucket: with no origin/<default> ref it answers nothing: no committed config declares separate', async () => {
  // GitHub mode refuses here, because a Review app login is a real writer
  // check. Bitbucket keeps no writer, and before `Review identity` existed its
  // reading was unchecked without reading config; a missing ref keeps that.
  const r = await runBitbucket(repo({ pushed: null, push: false }));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
});
