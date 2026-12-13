#!/usr/bin/env node
// The login that Review app's `plot/review` statuses carry, as `<slug>[bot]`.
// Read by the host adapter's `reviewWriter`; `checkedReview` judges a
// `pr-review` reading against it.
//
//   plot-review-writer.ts [bitbucket]
//       Prints the login and exits 0. Prints nothing and exits 0 where the
//       default branch's config declares no `Review app` key (the reading is
//       unchecked). Exits 4, naming the cause on stderr, where `origin/<default>`
//       does not exist, the key is malformed or resolves to a key file that cannot be
//       read, the JWT does not sign, or `GET /app` does not answer.
//
//       With `bitbucket`, reads `Review identity` instead, from the same
//       committed config: prints `review account` (the writer
//       `bitbucketReview` gives a status without the operator marker) where it
//       reads `separate`, nothing where it is absent, empty or `operator` (the
//       reading is unchecked, so a status written as the operator counts), and
//       exits 4 naming any other word, and prints nothing where no
//       `origin/<default>` ref exists. Bitbucket keeps no writer, so this is
//       the one check it has: under `separate`, a status that says it was
//       written as the operator is foreign.
//
// THE TRUST ANCHOR IS THE COMMITTED CONFIG ON THE DEFAULT BRANCH. `Review app`
// is read through `git show origin/<default>:CLAUDE.md`, then `AGENTS.md`, and
// never from the working tree: a desk or a PR head must not choose the login
// its own `plot/review` status is judged against. Nothing here fetches, so a
// `Review app` changed on the host since the last fetch reads the old value.
//
// The bot user id is not the App id and no status field names the integration,
// so the slug comes from `GET /app` with the App JWT. `GITHUB_API_URL` sets the
// API base, as in `plot-github-app.ts`.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { appJwt, appKeyPath, call, validAppId } from './plot-github-app.ts';

const refuse: (message: string) => never = (message) => {
  process.stderr.write(`plot-review-writer: ${message}\n`);
  process.exit(4);
};

const git = (...args: string[]) => {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
};

/** `origin/<default>`: the remote's HEAD where it is set, else `origin/main`, else `origin/master`. */
const defaultRef = () => {
  const head = git('symbolic-ref', '--short', 'refs/remotes/origin/HEAD')?.trim();
  return [head, 'origin/main', 'origin/master'].find((ref) => ref && git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`) !== null);
};

/** The value of `key` inside a `## Plot Config` section, or null. */
const configValueOf = (text: string, key: string) => {
  let inSection = false;
  const pattern = new RegExp(`^\\s*(?:[-*]\\s+)?(?:\\*\\*)?${key}:(?:\\*\\*)?\\s*(.*)$`, 'i');
  for (const line of text.split('\n')) {
    if (/^##\s/.test(line)) inSection = /^##\s+Plot Config\b/i.test(line);
    if (!inSection) continue;
    const m = pattern.exec(line);
    if (m) return m[1].replace(/`/g, '').replace(/\([^)]*\)/g, '').trim();
  }
  return null;
};

const ref = defaultRef();
const bitbucket = process.argv[2] === 'bitbucket';
// Bitbucket keeps no writer, and its reading was unchecked before `Review
// identity` existed, so no ref to read the key from answers unchecked.
if (!ref && bitbucket) process.exit(0);
if (!ref) refuse('no origin/<default> ref to read `Review app` from');

/** The committed value of `key` on `ref`: CLAUDE.md first, then AGENTS.md; null where neither declares it. */
const committed = (key: string) => {
  for (const file of ['CLAUDE.md', 'AGENTS.md']) {
    const text = git('show', `${ref}:${file}`);
    const value = text === null ? null : configValueOf(text, key);
    if (value !== null) return value;
  }
  return null;
};

if (bitbucket) {
  const identity = committed('Review identity') ?? '';
  const word = identity.toLowerCase();
  if (word === 'separate') process.stdout.write('review account\n');
  else if (word !== '' && word !== 'operator') refuse(`'Review identity' reads '${identity}' on ${ref}; it takes separate or operator`);
  process.exit(0);
}

const declared = committed('Review app');
if (declared === null || declared === '') process.exit(0);

const [appId, key] = declared.split(/\s+/);
if (!validAppId(appId)) refuse(`'Review app' needs <app id> [<key path>], read from ${ref}`);
const root = git('rev-parse', '--show-toplevel')?.trim() || '.';
const keyPath = appKeyPath('review', appId, key, process.env, os.homedir(), root);
try {
  fs.accessSync(keyPath, fs.constants.R_OK);
} catch {
  refuse(`'Review app' names a key file that cannot be read: ${keyPath}`);
}

let jwt;
try {
  jwt = appJwt({ appId, keyPath });
} catch {
  refuse(`App ${appId}'s key failed to sign a JWT`);
}
const app = await call<{ slug: string }>(jwt, 'GET', 'app');
if (app.status !== 200 || !app.body.slug) refuse(`GET /app did not name App ${appId} (HTTP ${app.status})`);
process.stdout.write(`${app.body.slug}[bot]\n`);
