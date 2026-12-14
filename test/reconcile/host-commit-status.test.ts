// `plot-host.sh commit-status` — write a GitHub commit status as a GitHub App
// installation, never as the signed-in `gh` user; write a Bitbucket build
// status as a dedicated account's App password, never as the signed-in `bb`
// identity.
//
// Tracer slice of docs/plans/2026-10-14-a-pr-cannot-merge-until-its.md. Each
// test names the implementation it catches.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Every directory this file creates, removed after its last test by the exact
// path mkdtempSync returned — never by a glob over the shared temp directory.
const made: string[] = [];
const servers: Server[] = [];
const scratch = (prefix: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};
after(() => {
  for (const server of servers) server.close();
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const here = path.dirname(fileURLToPath(import.meta.url));
const adapter = path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'plot-host.sh');
const INSTALLATION_TOKEN = 'installation-token-abc';

/**
 * A stand-in for the GitHub API. Records every request and answers the three
 * routes the op calls; `statusCode` sets the statuses write's answer.
 */
const fakeGitHub = async ({ statusCode = 201 } = {}) => {
  const requests: { method: string|undefined; url: string; auth: string; body: string; }[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url!, auth: req.headers.authorization || '', body });
      const reply = (code: number, json: { id?: number; token?: string; message?: string; }) => {
        res.writeHead(code, { 'content-type': 'application/json' });
        res.end(JSON.stringify(json));
      };
      if (req.method === 'GET' && req.url === '/repos/octo/repo/installation') return reply(200, { id: 999 });
      if (req.method === 'POST' && req.url === '/app/installations/999/access_tokens') {
        return reply(201, { token: INSTALLATION_TOKEN });
      }
      if (req.method === 'POST' && req.url!.startsWith('/repos/octo/repo/statuses/')) return reply(statusCode, {});
      return reply(404, { message: 'unexpected route' });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests };
};

/**
 * A scratch repo with an origin remote, an RSA test key, and a PATH stub dir.
 * `gh` answers repo view; `node` and `curl` log their argv to `calls` — `node`
 * then runs the real interpreter — so a test can read every argv a child got.
 */
const sandbox = ({ withKey = true } = {}) => {
  const root = scratch('plot-host-commit-status-');
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'remote', 'add', 'origin', 'git@github.com:octo/repo.git']);

  const keyPath = path.join(root, 'review-app-key.pem');
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  if (withKey) fs.writeFileSync(keyPath, privateKey, { mode: 0o600 });
  const configLine = withKey ? `- **Review app:** 123456 ${keyPath}\n` : '';
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), `## Plot Config\n\n${configLine}`);

  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  const calls = path.join(root, 'calls');
  const stub = (name: string, tail: string) => {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${calls}"\n${tail}\n`);
    fs.chmodSync(path.join(bin, name), 0o755);
  };
  stub('gh', 'echo "octo/repo"');
  stub('node', `exec "${process.execPath}" "$@"`);
  stub('curl', 'exit 1');

  return { root, bin, calls, publicKey };
};

/** What a `plot-host.sh commit-status` run ended with. */
type CommandRun = { code: number | null; out: string; err: string };

const commitStatus = (box: { root: string; bin: string }, args: string[], api: string, extra: NodeJS.ProcessEnv = {}) =>
  new Promise<CommandRun>((resolve) => {
    const child = spawn('bash', [adapter, 'commit-status', ...args], {
      cwd: box.root,
      env: { ...process.env, PATH: `${box.bin}:${process.env.PATH}`, PLOT_HOST: 'github', GITHUB_API_URL: api, ...extra },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => {
      out += d;
    });
    child.stderr.on('data', (d) => {
      err += d;
    });
    child.on('close', (code) => resolve({ code, out: out.trim(), err }));
  });

const callLog = (box: { calls: string }) => (fs.existsSync(box.calls) ? fs.readFileSync(box.calls, 'utf8') : '');

const ARGS = ['deadbeef', 'success', 'plot/review', 'build is green', 'https://example.com/run/1'];

test('commit-status: no Review app key exits 4 and names the key', async () => {
  // CATCHES a default App or a silent success where the config is absent —
  // the brief's refusal requirement.
  const box = sandbox({ withKey: false });
  const api = await fakeGitHub();
  const got = await commitStatus(box, ARGS, api.url);
  assert.equal(got.code, 4);
  assert.match(got.err, /Review app/);
  assert.doesNotMatch(callLog(box), /^gh /m, 'no gh call before the refusal');
  assert.equal(api.requests.length, 0, 'no API call before the refusal');
});

test('commit-status: a Review app key file that cannot be read exits 4 and names the path', async () => {
  // CATCHES treating "key configured" and "key resolves" as the same check —
  // the brief calls this out explicitly as a shortcut a naive implementation
  // would miss. The relative path resolves against the repository root.
  const box = sandbox();
  fs.writeFileSync(
    path.join(box.root, 'CLAUDE.md'),
    '## Plot Config\n\n- **Review app:** 123456 .secrets/does-not-exist.pem\n',
  );
  const api = await fakeGitHub();
  const got = await commitStatus(box, ARGS, api.url);
  assert.equal(got.code, 4);
  assert.match(got.err, /\.secrets\/does-not-exist\.pem/);
  assert.equal(api.requests.length, 0);
});

test('commit-status: reads the App id/key from ## Plot Config, not PLOT_REVIEW_APP_ID', async () => {
  // CATCHES a shortcut that reads an env var or a hardcoded App instead —
  // works on one machine, fails everywhere else, per the brief. The JWT's
  // `iss` must be the configured id, and its signature must verify against
  // the configured key.
  const box = sandbox();
  const api = await fakeGitHub();
  const got = await commitStatus(box, ARGS, api.url, {
    PLOT_REVIEW_APP_ID: '999999',
  });
  assert.equal(got.code, 0, got.err);
  const jwt = api.requests[0].auth.replace(/^Bearer /, '');
  const [header, payload, signature] = jwt.split('.');
  assert.equal(JSON.parse(Buffer.from(payload, 'base64url').toString()).iss, '123456');
  const verified = createVerify('RSA-SHA256')
    .update(`${header}.${payload}`)
    .verify(box.publicKey, Buffer.from(signature, 'base64url'));
  assert.ok(verified, 'the JWT is not signed with the configured key');
});

test('commit-status: PLOT_REVIEW_APP_KEY overrides the key path on the config line', async () => {
  // Step 1 of the key lookup beats step 2: an unreadable env path refuses and names itself.
  const box = sandbox();
  const api = await fakeGitHub();
  const got = await commitStatus(box, ARGS, api.url, { PLOT_REVIEW_APP_KEY: '/nonexistent/path.pem' });
  assert.equal(got.code, 4);
  assert.match(got.err, /\/nonexistent\/path\.pem/);
  assert.equal(api.requests.length, 0);
});

test('commit-status: writes the status using the installation token, never the bearer JWT', async () => {
  // CATCHES the minting bug the brief calls out: GitHub's statuses API
  // rejects a bare App JWT, so a caller that reuses the JWT for the write
  // would only fail against the real API.
  const box = sandbox();
  const api = await fakeGitHub();
  const got = await commitStatus(box, ARGS, api.url);
  assert.equal(got.code, 0, got.err);
  const write = api.requests.find((r) => r.url.includes('/statuses/'));
  assert.ok(write, 'no call reached the statuses endpoint');
  assert.equal(write.auth, `Bearer ${INSTALLATION_TOKEN}`);
  for (const r of api.requests.filter((x) => !x.url.includes('/statuses/'))) {
    assert.equal(r.auth.split('.').length, 3, `${r.url} was not authenticated with the App JWT`);
  }
});

test('commit-status: neither the JWT nor the installation token appears in any child process argv', async () => {
  // CATCHES a credential passed as a command-line argument (for example
  // `curl -H "Authorization: Bearer $token"`), which `ps` shows to every local
  // user. The stubs log the argv of every `gh`, `node` and `curl` the op runs.
  const box = sandbox();
  const api = await fakeGitHub();
  const got = await commitStatus(box, ARGS, api.url);
  assert.equal(got.code, 0, got.err);
  const log = callLog(box);
  assert.match(log, /^node .*plot-commit-status\.ts --repo octo\/repo deadbeef/m, 'the argv log did not record the op');
  const jwt = api.requests[0].auth.replace(/^Bearer /, '');
  assert.ok(jwt.length > 0);
  assert.ok(!log.includes(jwt), 'the App JWT appeared in a child argv');
  assert.ok(!log.includes(INSTALLATION_TOKEN), 'the installation token appeared in a child argv');
  assert.ok(!got.err.includes(jwt) && !got.err.includes(INSTALLATION_TOKEN), 'a credential reached stderr');
  assert.ok(!got.out.includes(jwt) && !got.out.includes(INSTALLATION_TOKEN), 'a credential reached stdout');
});

test('commit-status: a backend with no arm (neither github nor bitbucket) exits 4', async () => {
  const box = sandbox();
  const api = await fakeGitHub();
  const got = await commitStatus(box, ARGS, api.url, { PLOT_HOST: 'gitlab' });
  assert.equal(got.code, 4);
  assert.equal(callLog(box), '', 'no gh, bb or node call on an unaskable backend');
  assert.equal(api.requests.length, 0);
});

test('commit-status: posts state, context, description and target_url on the given sha', async () => {
  const box = sandbox();
  const api = await fakeGitHub();
  const got = await commitStatus(box, ARGS, api.url);
  assert.equal(got.code, 0, got.err);
  const write = api.requests.find((r) => r.url.includes('/statuses/'))!;
  assert.equal(write.url, '/repos/octo/repo/statuses/deadbeef');
  assert.deepEqual(JSON.parse(write.body), {
    state: 'success',
    context: 'plot/review',
    description: 'build is green',
    target_url: 'https://example.com/run/1',
  });
});

test('commit-status: a failed statuses write exits 3 and names the context', async () => {
  const box = sandbox();
  const api = await fakeGitHub({ statusCode: 422 });
  const got = await commitStatus(box, ARGS, api.url);
  assert.equal(got.code, 3);
  assert.match(got.err, /HTTP 422 writing plot\/review on deadbeef/);
});

test('commit-status: an origin remote naming no owner/repo refuses before any API call', async () => {
  // CATCHES the uninformative "could not resolve owner/repo" refusal: with no
  // origin remote the slug is empty, the call exits 3 and nothing is asked.
  const box = sandbox();
  execFileSync('git', ['-C', box.root, 'remote', 'remove', 'origin']);
  const api = await fakeGitHub();
  const got = await commitStatus(box, ARGS, api.url);
  assert.equal(got.code, 3);
  assert.match(got.err, /could not resolve owner\/repo/);
  assert.equal(api.requests.length, 0, 'no API call once the repo lookup failed');
});

test('commit-status: the repo is read from the origin remote and gh is never asked', async () => {
  const box = sandbox();
  const api = await fakeGitHub();
  await commitStatus(box, ARGS, api.url);
  assert.doesNotMatch(callLog(box), /^gh /m);
});

test('commit-status: a missing argument exits 1 before gh or the API is asked', async () => {
  const box = sandbox();
  const api = await fakeGitHub();
  const got = await commitStatus(box, ARGS.slice(0, 4), api.url);
  assert.equal(got.code, 1);
  assert.doesNotMatch(callLog(box), /^gh /m);
  assert.equal(api.requests.length, 0);
});

// --- Bitbucket -------------------------------------------------------------
//
// Same op, a different host: a build status via Basic auth as a dedicated
// account (BITBUCKET_REVIEW_USER / BITBUCKET_REVIEW_APP_PASSWORD), never as
// whichever identity `bb` is signed in as on this machine. No `bb` call is
// made at all — the write goes through `fetch` inside the Node helper.

/**
 * A stand-in for the Bitbucket API. Records every request and answers the
 * build-status route; `statusCode` sets its answer.
 */
const fakeBitbucket = async ({ statusCode = 201 } = {}) => {
  const requests: { method: string|undefined; url: string; auth: string; body: string; }[] = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url!, auth: req.headers.authorization || '', body });
      const reply = (code: number, json: { type?: string; error?: { message: string; }; }) => {
        res.writeHead(code, { 'content-type': 'application/json' });
        res.end(JSON.stringify(json));
      };
      if (req.method === 'POST' && /^\/repositories\/[^/]+\/[^/]+\/commit\/deadbeef\/statuses\/build$/.test(req.url!)) {
        return reply(statusCode, {});
      }
      return reply(404, { type: 'error', error: { message: 'unexpected route' } });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests };
};

/**
 * A scratch repo with a bitbucket.org origin remote and a PATH stub dir.
 * `bb` logs its argv and exits 1 (never called on the happy path); `node` logs
 * argv then runs the real interpreter. No `curl` stub: the write goes through
 * `fetch` inside the Node process, not a child.
 */
/** The options of a Bitbucket sandbox: a `.env` body to write, the origin remote, and the Plot Config lines. */
type BbSandboxOptions = { withEnv?: { dotenv?: string }; remote?: string; config?: string };

const bbSandbox = ({ withEnv = {}, remote = 'git@bitbucket.org:myws/myrepo.git', config = '' }: BbSandboxOptions = {}) => {
  const root = scratch('plot-host-commit-status-bb-');
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'remote', 'add', 'origin', remote]);
  fs.writeFileSync(path.join(root, 'CLAUDE.md'), `## Plot Config\n\n${config}`);
  if (withEnv.dotenv) fs.writeFileSync(path.join(root, '.env'), withEnv.dotenv);

  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  const calls = path.join(root, 'calls');
  const stub = (name: string, tail: string) => {
    fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${calls}"\n${tail}\n`);
    fs.chmodSync(path.join(bin, name), 0o755);
  };
  stub('bb', 'exit 1');
  stub('node', `exec "${process.execPath}" "$@"`);

  return { root, bin, calls };
};

const bbCommitStatus = (box: { root: string; bin: string }, args: string[], api: string, extra: NodeJS.ProcessEnv = {}) =>
  new Promise<CommandRun>((resolve) => {
    const child = spawn('bash', [adapter, 'commit-status', ...args], {
      cwd: box.root,
      env: {
        ...process.env,
        PATH: `${box.bin}:${process.env.PATH}`,
        PLOT_HOST: 'bitbucket',
        BITBUCKET_API_BASE: api,
        // The operator's own credential stays out unless a test names it, so
        // a developer's shell never decides which account a test writes as.
        BB_ACCESS_TOKEN: '',
        BB_EMAIL: '',
        BB_TOKEN: '',
        ...extra,
      },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => {
      out += d;
    });
    child.stderr.on('data', (d) => {
      err += d;
    });
    child.on('close', (code) => resolve({ code, out: out.trim(), err }));
  });

const BB_CRED = { BITBUCKET_REVIEW_USER: 'review-bot', BITBUCKET_REVIEW_APP_PASSWORD: 'app-pw-secret' };

test('commit-status (bitbucket): no credential exits 4 naming both variables, before any API call', async () => {
  // CATCHES a default/no-op success where the credential is absent — the
  // brief's refusal requirement, mirrored from the GitHub arm's "no Review
  // app key" test.
  const box = bbSandbox();
  const api = await fakeBitbucket();
  const got = await bbCommitStatus(box, ARGS, api.url, {
    BITBUCKET_REVIEW_USER: '',
    BITBUCKET_REVIEW_APP_PASSWORD: '',
  });
  assert.equal(got.code, 4);
  assert.match(got.err, /BITBUCKET_REVIEW_USER/);
  assert.match(got.err, /BITBUCKET_REVIEW_APP_PASSWORD/);
  assert.doesNotMatch(callLog(box), /^bb /m, 'no bb call before the refusal');
  assert.equal(api.requests.length, 0, 'no API call before the refusal');
});

test('commit-status (bitbucket): reads the credential from this repository\'s .env when the environment is unset', async () => {
  const box = bbSandbox({ withEnv: { dotenv: `BITBUCKET_REVIEW_USER=${BB_CRED.BITBUCKET_REVIEW_USER}\nBITBUCKET_REVIEW_APP_PASSWORD=${BB_CRED.BITBUCKET_REVIEW_APP_PASSWORD}\n` } });
  const api = await fakeBitbucket();
  const got = await bbCommitStatus(box, ARGS, api.url, {
    BITBUCKET_REVIEW_USER: '',
    BITBUCKET_REVIEW_APP_PASSWORD: '',
  });
  assert.equal(got.code, 0, got.err);
  const write = api.requests[0];
  const expected = `Basic ${Buffer.from(`${BB_CRED.BITBUCKET_REVIEW_USER}:${BB_CRED.BITBUCKET_REVIEW_APP_PASSWORD}`).toString('base64')}`;
  assert.equal(write.auth, expected);
});

/**
 * A `bbSandbox` extended with a `git worktree add` off the same scratch repo.
 * `.env` is untracked, so it exists only where `withEnv.dotenv`/`worktreeEnv`
 * write it — the main root, the worktree, or both.
 */
const bbWorktreeSandbox = ({ withEnv = {}, worktreeEnv, remote = 'git@bitbucket.org:myws/myrepo.git', config = '' }: BbSandboxOptions & { worktreeEnv?: string } = {}) => {
  const box = bbSandbox({ withEnv, remote, config });
  execFileSync('git', ['-C', box.root, 'config', 'user.email', 't@t']);
  execFileSync('git', ['-C', box.root, 'config', 'user.name', 't']);
  fs.writeFileSync(path.join(box.root, 'seed.txt'), 'seed\n');
  execFileSync('git', ['-C', box.root, 'add', 'seed.txt']);
  execFileSync('git', ['-C', box.root, 'commit', '-q', '-m', 'seed']);

  const worktreesParent = scratch('plot-host-commit-status-bb-wt-parent-');
  const worktree = path.join(worktreesParent, 'wt');
  execFileSync('git', ['-C', box.root, 'worktree', 'add', '-q', '-b', 'wt-branch', worktree]);
  if (worktreeEnv !== undefined) fs.writeFileSync(path.join(worktree, '.env'), worktreeEnv);

  return { ...box, worktree };
};

test('commit-status (bitbucket): a worktree with no .env reads the main checkout\'s, and the source is named', async () => {
  const box = bbWorktreeSandbox({ withEnv: { dotenv: `BITBUCKET_REVIEW_USER=${BB_CRED.BITBUCKET_REVIEW_USER}\nBITBUCKET_REVIEW_APP_PASSWORD=${BB_CRED.BITBUCKET_REVIEW_APP_PASSWORD}\n` } });
  const api = await fakeBitbucket();
  const got = await bbCommitStatus({ ...box, root: box.worktree }, ARGS, api.url, {
    BITBUCKET_REVIEW_USER: '',
    BITBUCKET_REVIEW_APP_PASSWORD: '',
  });
  assert.equal(got.code, 0, got.err);
  const write = api.requests[0];
  const expected = `Basic ${Buffer.from(`${BB_CRED.BITBUCKET_REVIEW_USER}:${BB_CRED.BITBUCKET_REVIEW_APP_PASSWORD}`).toString('base64')}`;
  assert.equal(write.auth, expected);
  assert.match(got.err, /read from the main checkout's \.env/);
});

test('commit-status (bitbucket): the worktree\'s own .env wins over the main checkout\'s', async () => {
  const worktreeCred = { BITBUCKET_REVIEW_USER: 'worktree-bot', BITBUCKET_REVIEW_APP_PASSWORD: 'worktree-pw-secret' };
  const box = bbWorktreeSandbox({
    withEnv: { dotenv: `BITBUCKET_REVIEW_USER=${BB_CRED.BITBUCKET_REVIEW_USER}\nBITBUCKET_REVIEW_APP_PASSWORD=${BB_CRED.BITBUCKET_REVIEW_APP_PASSWORD}\n` },
    worktreeEnv: `BITBUCKET_REVIEW_USER=${worktreeCred.BITBUCKET_REVIEW_USER}\nBITBUCKET_REVIEW_APP_PASSWORD=${worktreeCred.BITBUCKET_REVIEW_APP_PASSWORD}\n`,
  });
  const api = await fakeBitbucket();
  const got = await bbCommitStatus({ ...box, root: box.worktree }, ARGS, api.url, {
    BITBUCKET_REVIEW_USER: '',
    BITBUCKET_REVIEW_APP_PASSWORD: '',
  });
  assert.equal(got.code, 0, got.err);
  const write = api.requests[0];
  const expected = `Basic ${Buffer.from(`${worktreeCred.BITBUCKET_REVIEW_USER}:${worktreeCred.BITBUCKET_REVIEW_APP_PASSWORD}`).toString('base64')}`;
  assert.equal(write.auth, expected, 'the worktree\'s own pair wins');
  assert.match(got.err, /read from \.env/);
  assert.doesNotMatch(got.err, /read from the main checkout's \.env/);
});

test('commit-status (bitbucket): neither the worktree nor the main checkout has a credential — exits 4 naming both variables', async () => {
  const box = bbWorktreeSandbox();
  const api = await fakeBitbucket();
  const got = await bbCommitStatus({ ...box, root: box.worktree }, ARGS, api.url, {
    BITBUCKET_REVIEW_USER: '',
    BITBUCKET_REVIEW_APP_PASSWORD: '',
  });
  assert.equal(got.code, 4);
  assert.match(got.err, /BITBUCKET_REVIEW_USER/);
  assert.match(got.err, /BITBUCKET_REVIEW_APP_PASSWORD/);
  assert.equal(api.requests.length, 0, 'no API call before the refusal');
});

test('commit-status (bitbucket): never shells out through bb — the write is a direct API call under a dedicated account', async () => {
  // CATCHES routing the write through the already-authenticated `bb` CLI,
  // which the brief explicitly forbids: that would write as whoever is
  // signed into `bb` on this machine, the exact indistinguishable-from-a-human
  // credential this op exists to avoid.
  const box = bbSandbox();
  const api = await fakeBitbucket();
  const got = await bbCommitStatus(box, ARGS, api.url, BB_CRED);
  assert.equal(got.code, 0, got.err);
  assert.doesNotMatch(callLog(box), /^bb /m, 'bb was called for the write');
  assert.equal(api.requests.length, 1);
  assert.equal(api.requests[0].auth, `Basic ${Buffer.from('review-bot:app-pw-secret').toString('base64')}`);
});

test('commit-status (bitbucket): resolves the workspace/repo from every SSH form of origin, ports included', async () => {
  // Bitbucket Cloud moves Git over SSH to ssh.bitbucket.org on 2026-11-12;
  // altssh.bitbucket.org:443 is the fallback where port 22 is blocked. A port
  // left in the URL would read `443` as the workspace.
  for (const remote of [
    'git@ssh.bitbucket.org:myws/myrepo.git',
    'ssh://git@ssh.bitbucket.org/myws/myrepo.git',
    'ssh://git@altssh.bitbucket.org:443/myws/myrepo.git',
  ]) {
    const box = bbSandbox({ remote });
    const api = await fakeBitbucket();
    const got = await bbCommitStatus(box, ARGS, api.url, BB_CRED);
    assert.equal(got.code, 0, `${remote}: ${got.err}`);
    assert.equal(api.requests.length, 1, remote);
  }
});

test('commit-status (bitbucket): an scp-style remote keeps a numeric workspace, a scheme\'d one drops its port', async () => {
  // `git@bitbucket.org:12345/repo.git` has no port: the colon starts the path.
  // The old port strip deleted `12345`, left an empty slug and exited 4.
  for (const remote of [
    'git@bitbucket.org:12345/repo.git',
    'ssh://git@bitbucket.org:22/acme/repo.git',
  ]) {
    const box = bbSandbox({ remote });
    const api = await fakeBitbucket();
    const got = await bbCommitStatus(box, ARGS, api.url, BB_CRED);
    assert.equal(got.code, 0, `${remote}: ${got.err}`);
    assert.equal(api.requests.length, 1, remote);
    const slug = remote.includes('12345') ? '12345/repo' : 'acme/repo';
    assert.ok(api.requests[0].url.includes(`/repositories/${slug}/`), `${remote}: ${api.requests[0].url}`);
  }
});

test('commit-status (bitbucket): the credential never appears in stdout, stderr, or any child process argv', async () => {
  const box = bbSandbox();
  const api = await fakeBitbucket();
  const got = await bbCommitStatus(box, ARGS, api.url, BB_CRED);
  assert.equal(got.code, 0, got.err);
  const log = callLog(box);
  assert.ok(!log.includes(BB_CRED.BITBUCKET_REVIEW_APP_PASSWORD), 'the app password appeared in a child argv');
  assert.ok(!got.err.includes(BB_CRED.BITBUCKET_REVIEW_APP_PASSWORD), 'the app password reached stderr');
  assert.ok(!got.out.includes(BB_CRED.BITBUCKET_REVIEW_APP_PASSWORD), 'the app password reached stdout');
});

test('commit-status (bitbucket): maps success/failure to SUCCESSFUL/FAILED and matches key to context', async () => {
  const box = bbSandbox();
  const api = await fakeBitbucket();
  const got = await bbCommitStatus(box, ARGS, api.url, BB_CRED);
  assert.equal(got.code, 0, got.err);
  assert.deepEqual(JSON.parse(api.requests[0].body), {
    state: 'SUCCESSFUL',
    key: 'plot/review',
    name: 'plot/review',
    description: 'build is green',
    url: 'https://example.com/run/1',
  });

  const failArgs = ['deadbeef', 'failure', 'plot/review', 'build is red', 'https://example.com/run/1'];
  const failed = await bbCommitStatus(box, failArgs, api.url, BB_CRED);
  assert.equal(failed.code, 0, failed.err);
  assert.equal(JSON.parse(api.requests[1].body).state, 'FAILED');
});

test('commit-status (bitbucket): maps pending to INPROGRESS and posts state: "INPROGRESS"', async () => {
  // CATCHES the gap #1713 names: a caller passing `pending` used to exit 4 as
  // `unsupported`. A green suite with this test absent (and the old "pending
  // exits 4" test still present) means the mapping was never added.
  const box = bbSandbox();
  const api = await fakeBitbucket();
  const pendingArgs = ['deadbeef', 'pending', 'plot/review', 'build is running', 'https://example.com/run/1'];
  const got = await bbCommitStatus(box, pendingArgs, api.url, BB_CRED);
  assert.equal(got.code, 0, got.err);
  assert.equal(JSON.parse(api.requests[0].body).state, 'INPROGRESS');
});

test('commit-status (bitbucket): error has no Bitbucket mapping and is refused by name, like any other unexpected state', async () => {
  // THE DECISION #1713 LEAVES OPEN, closed here: Bitbucket's nearest words to
  // GitHub's `error` (FAILED, STOPPED) both mean something else, and no
  // caller in this repository ever writes `error`, so it stays refused
  // rather than guessed. See plot-bitbucket-commit-status.ts's header
  // comment for the reasoning.
  const box = bbSandbox();
  const api = await fakeBitbucket();
  const errorArgs = ['deadbeef', 'error', 'plot/review', 'build errored', 'https://example.com/run/1'];
  const got = await bbCommitStatus(box, errorArgs, api.url, BB_CRED);
  assert.equal(got.code, 4);
  assert.match(got.err, /unsupported/);
  assert.equal(api.requests.length, 0, 'no API call for a state this op cannot map');
});

test('commit-status (bitbucket): a state this op does not expect exits naming unsupported, not a guess', async () => {
  const box = bbSandbox();
  const api = await fakeBitbucket();
  const madeUpArgs = ['deadbeef', 'queued', 'plot/review', 'build is queued', 'https://example.com/run/1'];
  const got = await bbCommitStatus(box, madeUpArgs, api.url, BB_CRED);
  assert.equal(got.code, 4);
  assert.match(got.err, /unsupported/);
  assert.equal(api.requests.length, 0, 'no API call for a state this op cannot map');
});

test('commit-status (bitbucket): an unresolvable workspace/repo exits naming unsupported, not a 404', async () => {
  // CATCHES falling through to the API with an empty/garbage path and reading
  // its 404 as the generic write-failure path.
  const box = bbSandbox();
  execFileSync('git', ['-C', box.root, 'remote', 'set-url', 'origin', 'git@example.com:not-bitbucket.git']);
  const api = await fakeBitbucket();
  const got = await bbCommitStatus(box, ARGS, api.url, BB_CRED);
  assert.equal(got.code, 4);
  assert.match(got.err, /unsupported/);
  assert.equal(api.requests.length, 0);
});

test('commit-status (bitbucket): a failed build-status write exits 3 and names the context', async () => {
  const box = bbSandbox();
  const api = await fakeBitbucket({ statusCode: 422 });
  const got = await bbCommitStatus(box, ARGS, api.url, BB_CRED);
  assert.equal(got.code, 3);
  assert.match(got.err, /HTTP 422 writing plot\/review on deadbeef/);
});

test('commit-status (bitbucket): an API that never answers exits 3 naming the timeout, inside the timeout', async () => {
  // CATCHES a timeout constant declared but never passed to `fetch` — without
  // this test, that half-wiring still passes every other case.
  const server = createServer(() => {}); // never responds, never closes the socket
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  const box = bbSandbox();
  const start = Date.now();
  const got = await bbCommitStatus(box, ARGS, `http://127.0.0.1:${(server.address() as AddressInfo).port}`, BB_CRED);
  const elapsed = Date.now() - start;
  assert.equal(got.code, 3);
  assert.match(got.err, /timed out/);
  assert.ok(elapsed < 20_000, `expected the helper to exit well inside its own timeout, took ${elapsed}ms`);
});

test('commit-status (bitbucket): a workspace, repo or sha containing "/" or "?" reaches the API as an encoded path segment', async () => {
  // Asserts the recorded REQUEST PATH, not the helper's return — the brief's
  // own warning that a naive patch passes without this.
  const requests: { method: string | undefined; url: string | undefined }[] = [];
  const server = createServer((req, res) => {
    requests.push({ method: req.method, url: req.url });
    res.writeHead(201, { 'content-type': 'application/json' });
    res.end('{}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  const box = bbSandbox({ remote: 'git@bitbucket.org:my-ws/odd%20repo.git' });
  const oddShaArgs = ['sha/with?odd', 'success', 'plot/review', 'build is green', 'https://example.com/run/1'];
  const got = await bbCommitStatus(box, oddShaArgs, `http://127.0.0.1:${(server.address() as AddressInfo).port}`, BB_CRED);
  assert.equal(got.code, 0, got.err);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/repositories/my-ws/odd%2520repo/commit/sha%2Fwith%3Fodd/statuses/build');
});

test('commit-status (bitbucket): a trailing slash on the origin URL still resolves the workspace/repo slug', async () => {
  const box = bbSandbox({ remote: 'git@bitbucket.org:myws/myrepo/' });
  const api = await fakeBitbucket();
  const got = await bbCommitStatus(box, ARGS, api.url, BB_CRED);
  assert.equal(got.code, 0, got.err);
  assert.equal(api.requests.length, 1);
  assert.equal(api.requests[0].url, '/repositories/myws/myrepo/commit/deadbeef/statuses/build');
});

test('commit-status (bitbucket): a missing argument exits 1 before the credential or the API is asked', async () => {
  const box = bbSandbox();
  const api = await fakeBitbucket();
  const got = await bbCommitStatus(box, ARGS.slice(0, 4), api.url, BB_CRED);
  assert.equal(got.code, 1);
  assert.equal(api.requests.length, 0);
});

// --- Bitbucket: the operator fallback -------------------------------------
//
// Where neither BITBUCKET_REVIEW_* variable is set, the status is written with
// the operator's credential that Plot's Bitbucket host calls use (BB_ACCESS_TOKEN,
// else BB_EMAIL and BB_TOKEN), named on stderr and marked in the description.
// `Review identity: separate` restores the refusal.

const OPERATOR = { BB_EMAIL: 'operator@example.com', BB_TOKEN: 'atlassian-api-token-secret' };
const OPERATOR_BASIC = `Basic ${Buffer.from(`${OPERATOR.BB_EMAIL}:${OPERATOR.BB_TOKEN}`).toString('base64')}`;
const NO_DEDICATED = { BITBUCKET_REVIEW_USER: '', BITBUCKET_REVIEW_APP_PASSWORD: '' };

test('commit-status (bitbucket): the dedicated account wins over the operator credential, unmarked and with no notice', async () => {
  const box = bbSandbox();
  const api = await fakeBitbucket();
  const got = await bbCommitStatus(box, ARGS, api.url, { ...BB_CRED, ...OPERATOR, BB_ACCESS_TOKEN: 'access-token-secret' });
  assert.equal(got.code, 0, got.err);
  assert.equal(api.requests[0].auth, `Basic ${Buffer.from('review-bot:app-pw-secret').toString('base64')}`);
  assert.equal(JSON.parse(api.requests[0].body).description, 'build is green');
  assert.doesNotMatch(got.err, /operator account/);
});

test('commit-status (bitbucket): with no dedicated pair, writes as the operator (BB_EMAIL and BB_TOKEN), says so, and marks the description', async () => {
  const box = bbSandbox();
  const api = await fakeBitbucket();
  const got = await bbCommitStatus(box, ARGS, api.url, { ...NO_DEDICATED, ...OPERATOR });
  assert.equal(got.code, 0, got.err);
  assert.equal(api.requests.length, 1);
  assert.equal(api.requests[0].auth, OPERATOR_BASIC, 'an email and Atlassian API token, sent as Basic');
  assert.deepEqual(JSON.parse(api.requests[0].body), {
    state: 'SUCCESSFUL',
    key: 'plot/review',
    name: 'plot/review',
    description: 'build is green (operator account)',
    url: 'https://example.com/run/1',
  });
  assert.match(got.err, /plot-host: commit-status writes as the operator account \(BB_EMAIL and BB_TOKEN read from the environment\)/);
});

test('commit-status (bitbucket): BB_ACCESS_TOKEN wins over the email pair, as in the host client, and is sent as Bearer', async () => {
  const box = bbSandbox();
  const api = await fakeBitbucket();
  const got = await bbCommitStatus(box, ARGS, api.url, { ...NO_DEDICATED, ...OPERATOR, BB_ACCESS_TOKEN: 'access-token-secret' });
  assert.equal(got.code, 0, got.err);
  assert.equal(api.requests[0].auth, 'Bearer access-token-secret');
  assert.match(got.err, /operator account \(BB_ACCESS_TOKEN read from the environment\)/);
  assert.match(JSON.parse(api.requests[0].body).description, / \(operator account\)$/);
});

test('commit-status (bitbucket): the operator pair is read from the main checkout\'s .env where the environment has none', async () => {
  const box = bbWorktreeSandbox({ withEnv: { dotenv: `BB_EMAIL=${OPERATOR.BB_EMAIL}\nBB_TOKEN=${OPERATOR.BB_TOKEN}\n` } });
  const api = await fakeBitbucket();
  const got = await bbCommitStatus({ ...box, root: box.worktree }, ARGS, api.url, NO_DEDICATED);
  assert.equal(got.code, 0, got.err);
  assert.equal(api.requests[0].auth, OPERATOR_BASIC);
  assert.match(got.err, /operator account \(BB_EMAIL and BB_TOKEN read from the main checkout's \.env\)/);
});

test('commit-status (bitbucket): a dedicated pair in .env still wins over the operator in the environment', async () => {
  const box = bbSandbox({ withEnv: { dotenv: `BITBUCKET_REVIEW_USER=${BB_CRED.BITBUCKET_REVIEW_USER}\nBITBUCKET_REVIEW_APP_PASSWORD=${BB_CRED.BITBUCKET_REVIEW_APP_PASSWORD}\n` } });
  const api = await fakeBitbucket();
  const got = await bbCommitStatus(box, ARGS, api.url, { ...NO_DEDICATED, ...OPERATOR });
  assert.equal(got.code, 0, got.err);
  assert.equal(api.requests[0].auth, `Basic ${Buffer.from('review-bot:app-pw-secret').toString('base64')}`);
  assert.equal(JSON.parse(api.requests[0].body).description, 'build is green');
});

test('commit-status (bitbucket): half a dedicated pair refuses rather than falling back to the operator', async () => {
  const box = bbSandbox();
  const api = await fakeBitbucket();
  const got = await bbCommitStatus(box, ARGS, api.url, { BITBUCKET_REVIEW_USER: 'review-bot', BITBUCKET_REVIEW_APP_PASSWORD: '', ...OPERATOR });
  assert.equal(got.code, 4);
  assert.match(got.err, /half of the dedicated pair/);
  assert.equal(api.requests.length, 0);
});

test('commit-status (bitbucket): Review identity: separate restores exit 4 with the operator credential present', async () => {
  const box = bbSandbox({ config: '- **Review identity:** separate\n' });
  const api = await fakeBitbucket();
  const got = await bbCommitStatus(box, ARGS, api.url, { ...NO_DEDICATED, ...OPERATOR, BB_ACCESS_TOKEN: 'access-token-secret' });
  assert.equal(got.code, 4);
  assert.match(got.err, /Review identity: separate/);
  assert.match(got.err, /BITBUCKET_REVIEW_USER/);
  assert.match(got.err, /BITBUCKET_REVIEW_APP_PASSWORD/);
  assert.doesNotMatch(got.err, /writes as the operator account/);
  assert.equal(api.requests.length, 0, 'no API call before the refusal');
});

test('commit-status (bitbucket): Review identity: separate keeps the dedicated account working', async () => {
  const box = bbSandbox({ config: '- **Review identity:** separate\n' });
  const api = await fakeBitbucket();
  const got = await bbCommitStatus(box, ARGS, api.url, { ...BB_CRED, ...OPERATOR });
  assert.equal(got.code, 0, got.err);
  assert.equal(api.requests[0].auth, `Basic ${Buffer.from('review-bot:app-pw-secret').toString('base64')}`);
});

test('commit-status (bitbucket): Review identity: operator is the default, and an unknown word exits 4 naming it', async () => {
  const declared = bbSandbox({ config: '- **Review identity:** operator\n' });
  const api = await fakeBitbucket();
  const ok = await bbCommitStatus(declared, ARGS, api.url, { ...NO_DEDICATED, ...OPERATOR });
  assert.equal(ok.code, 0, ok.err);
  assert.equal(api.requests[0].auth, OPERATOR_BASIC);

  const typo = bbSandbox({ config: '- **Review identity:** seperate\n' });
  const api2 = await fakeBitbucket();
  const got = await bbCommitStatus(typo, ARGS, api2.url, { ...NO_DEDICATED, ...OPERATOR });
  assert.equal(got.code, 4);
  assert.match(got.err, /'Review identity' reads 'seperate'/);
  assert.equal(api2.requests.length, 0);
});

test('commit-status (bitbucket): no dedicated pair and no operator credential exits 4 naming every variable', async () => {
  const box = bbSandbox();
  const api = await fakeBitbucket();
  const got = await bbCommitStatus(box, ARGS, api.url, NO_DEDICATED);
  assert.equal(got.code, 4);
  for (const name of ['BITBUCKET_REVIEW_USER', 'BITBUCKET_REVIEW_APP_PASSWORD', 'BB_ACCESS_TOKEN', 'BB_EMAIL', 'BB_TOKEN']) {
    assert.match(got.err, new RegExp(name));
  }
  assert.equal(api.requests.length, 0);
});

test('commit-status (bitbucket): the operator credential never appears in stdout, stderr, a child argv or any file the run leaves', async () => {
  const state = scratch('plot-host-commit-status-bb-state-');
  const extras: { BB_EMAIL?: string; BB_TOKEN?: string; BB_ACCESS_TOKEN?: string }[] = [OPERATOR, { BB_ACCESS_TOKEN: 'access-token-secret' }];
  for (const extra of extras) {
    const box = bbSandbox();
    const api = await fakeBitbucket();
    const got = await bbCommitStatus(box, ARGS, api.url, { ...NO_DEDICATED, ...extra, XDG_STATE_HOME: state, PLOT_STATE_DIR: state });
    assert.equal(got.code, 0, got.err);
    const secrets = [extra.BB_TOKEN, extra.BB_ACCESS_TOKEN, extra.BB_EMAIL].filter((secret): secret is string => Boolean(secret));
    const left: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.name === '.git') continue;
        if (entry.isDirectory()) walk(full);
        else left.push(fs.readFileSync(full, 'utf8'));
      }
    };
    walk(box.root);
    walk(state);
    for (const secret of secrets) {
      assert.ok(!got.out.includes(secret), 'a credential reached stdout');
      assert.ok(!got.err.includes(secret), 'a credential reached stderr');
      assert.ok(!callLog(box).includes(secret), 'a credential appeared in a child argv');
      assert.ok(!left.some((text) => text.includes(secret)), 'a credential was written to a file (budget.tsv included)');
    }
  }
});

