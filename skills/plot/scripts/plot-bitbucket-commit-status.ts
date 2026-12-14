#!/usr/bin/env node
// The Bitbucket half of `plot-host.sh commit-status`. plot-host.sh checks the
// backend, resolves the workspace/repo slug from `origin`, and runs this file
// once:
//
//   plot-bitbucket-commit-status.ts <workspace/repo|""> <sha> <state> <context> <description> <url>
//       Exits 1 where an argument is missing or empty, except workspace/repo
//       which may be empty — that is `unsupported`, not a bad argument. Exits
//       4, naming every variable it read, where no credential resolves (see
//       WHICH ACCOUNT WRITES below), and where `Review identity` holds a word
//       other than `separate` or `operator`. Exits 4 naming `unsupported`
//       where the workspace/repo slug is empty, or where `state` is not one
//       of the three this op maps (success/failure/pending — `error`
//       included). Exits 3 where the write reaches the API and the API
//       refuses it, or where the request times out. Exits 0 on a 2xx write.
//
// WHICH ACCOUNT WRITES. First a dedicated review account:
// BITBUCKET_REVIEW_USER / BITBUCKET_REVIEW_APP_PASSWORD, modelled on
// plot-host.sh's JIRA_EMAIL/JIRA_API_TOKEN pair — the environment wins, this
// repository's `.env` is read only where both are unset (the worktree's, then
// the main checkout's), and the source is named on stderr. The password may be
// a Bitbucket App password (bitbucket.org/account/settings/app-passwords/) with
// the account's username, or an Atlassian API token with the account's EMAIL
// as BITBUCKET_REVIEW_USER: the write is HTTP Basic `user:password`, and
// Bitbucket's API takes either pair under Basic auth. Atlassian is retiring App
// passwords; the variable keeps its name so an existing setup keeps working.
//
// Where neither BITBUCKET_REVIEW_* variable is set anywhere, the status is
// written as THE OPERATOR — the credential Plot's own Bitbucket host calls
// already use, resolved the same way as `readCredential` in
// packages/domain/src/adapters/host/bitbucket-api.ts: BB_ACCESS_TOKEN (sent as
// Bearer) from the environment, else the worktree's `.env`, else the main
// checkout's; otherwise BB_EMAIL and BB_TOKEN (an Atlassian API token, sent as
// Basic) from the environment where both are set, else from the first `.env`
// holding both. Never from `bb`'s own config or keychain. The fallback is never
// silent: stderr names it and the source of the credential, and the status's
// description gains the suffix ` (operator account)` (OPERATOR_MARKER), which
// `bitbucketReview` (packages/domain/src/rules/bitbucket-pr-reading.ts) strips
// back off and reports as the status's writer, so a caller comparing a
// description it wrote (`run <id>`) reads it unchanged.
//
// `Review identity: separate` in `## Plot Config` restores the strict rule: no
// fallback, exit 4 where the dedicated pair is missing. The same key makes the
// writer check refuse a `plot/review` status that carries the operator marker.
// Absent, empty or `operator` = the fallback above.
//
// No credential value ever reaches stdout, stderr, a child process's argv
// (`plot-config.sh` and `git` are asked with no secret), or budget.tsv: only
// variable names and sources are printed. A small team without a second
// account gets fleet review this way; a team that wants the review account
// separate from the people declares the key.
//
// Bitbucket's build-status API:
//   POST /2.0/repositories/{workspace}/{repo_slug}/commit/{revision}/statuses/build
//   body { state, key, name, description, url }
// GitHub's state vocabulary (success|failure|error|pending) does not match
// Bitbucket's (SUCCESSFUL|FAILED|INPROGRESS|STOPPED) one for one. This maps
// three of the four: success→SUCCESSFUL, failure→FAILED, pending→INPROGRESS.
// `error` is decided OUT, not merely unmapped: Bitbucket's nearest words both
// mean something else — FAILED is a build that ran and failed, STOPPED is one
// a person cancelled — and no caller in this repository has ever written
// `error` (checked 2026-10-16: every write here is `success` or `failure`).
// Guessing a state nothing calls with would be inventing a contract no test
// could ever exercise honestly, so `error` stays refused by name alongside
// any other word this op does not expect.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const API_BASE = (process.env.BITBUCKET_API_BASE || 'https://api.bitbucket.org/2.0').replace(/\/+$/, '');

// 10s: long enough for a normal write, short enough that a hung API does not
// hold a caller (a PR merge gate, a desk loop) indefinitely.
const FETCH_TIMEOUT_MS = 10_000;

const refuse: (code: number, message: string) => never = (code, message) => {
  process.stderr.write(`plot-host: commit-status — ${message}\n`);
  process.exit(code);
};

// GitHub's vocabulary in, Bitbucket's out. `error` is deliberately absent —
// see the header comment — and refused the same way an unrecognised word is.
const STATE_MAP: Record<string, string> = { success: 'SUCCESSFUL', failure: 'FAILED', pending: 'INPROGRESS' };

const repoRoot = () => {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  } catch {
    return '.';
  }
};

// `.env` is untracked, so it lives only in the MAIN checkout — a fleet desk or
// a scratch worktree under `Worktree root` has none of its own, and
// `repoRoot()` there answers with the WORKTREE. Returns `{ path, label }` for
// a readable candidate (worktree `.env` first, then the main checkout's), or
// `null` where neither location has one. NO UPWARD WALK past either location.
//
// `--git-common-dir`'s parent is the main checkout root only for a standard
// `git worktree add` checkout; where the command fails, prints nothing, or
// its parent directory does not exist, this falls through to "no main
// checkout .env" rather than inventing a path.
const envFileCandidate = () => {
  const worktreePath = path.join(repoRoot(), '.env');
  if (fs.existsSync(worktreePath)) {
    try {
      fs.accessSync(worktreePath, fs.constants.R_OK);
      return { path: worktreePath, label: '.env' };
    } catch {
      // fall through to the main-checkout candidate
    }
  }

  let common;
  try {
    common = execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
  if (!common) return null;
  const parent = path.dirname(common);
  if (!fs.existsSync(parent)) return null;
  const mainPath = path.join(parent, '.env');
  try {
    fs.accessSync(mainPath, fs.constants.R_OK);
  } catch {
    return null;
  }
  return { path: mainPath, label: "the main checkout's .env" };
};

// `read_env_var`'s shape in JS: first assignment of NAME in the file, quotes
// and trailing whitespace stripped, an `export ` prefix tolerated.
const readEnvVar = (name: string, file: string) => {
  const re = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${name}=(.*)$`, 'm');
  const found = re.exec(file);
  if (!found) return '';
  return found[1]
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .replace(/^'(.*)'$/, '$1');
};

/** Loads BITBUCKET_REVIEW_USER/BITBUCKET_REVIEW_APP_PASSWORD from `.env` only where both are unset. */
const loadEnvFile = () => {
  if (process.env.BITBUCKET_REVIEW_USER || process.env.BITBUCKET_REVIEW_APP_PASSWORD) return;
  const candidate = envFileCandidate();
  if (!candidate) return;
  let text;
  try {
    text = fs.readFileSync(candidate.path, 'utf8');
  } catch {
    return;
  }
  const user = readEnvVar('BITBUCKET_REVIEW_USER', text);
  const password = readEnvVar('BITBUCKET_REVIEW_APP_PASSWORD', text);
  if (!user || !password) return; // both or neither — half a Basic credential authenticates nothing
  process.env.BITBUCKET_REVIEW_USER = user;
  process.env.BITBUCKET_REVIEW_APP_PASSWORD = password;
  process.stderr.write(`plot-host: BITBUCKET_REVIEW_USER and BITBUCKET_REVIEW_APP_PASSWORD read from ${candidate.label}\n`);
};

/** The suffix a status written as the operator carries in its description; `bitbucketReview` strips it. */
const OPERATOR_MARKER = ' (operator account)';

/**
 * `Review identity` from `## Plot Config`, asked through plot-config.sh (no
 * secret in its argv): `separate` or `operator`; absent or empty reads
 * `operator`; any other word exits 4 naming it, so a typo never loosens the
 * rule silently.
 */
const reviewIdentity = () => {
  let value = '';
  try {
    value = execFileSync('bash', [path.join(path.dirname(fileURLToPath(import.meta.url)), 'plot-config.sh'), 'get', 'Review identity', ''], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    value = '';
  }
  const word = value.toLowerCase();
  if (word === '' || word === 'operator') return 'operator';
  if (word === 'separate') return 'separate';
  return refuse(4, `'Review identity' reads '${value}'; it takes separate or operator`);
};

/** Every readable `.env` location, worktree first, as `{ label, text }`. */
const envFileTexts = () => {
  const found: { label: string; text: string }[] = [];
  const worktreePath = path.join(repoRoot(), '.env');
  const seen = new Set<string>();
  const add = (file: string, label: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    try {
      found.push({ label, text: fs.readFileSync(file, 'utf8') });
    } catch {
      // unreadable or absent: not a source
    }
  };
  add(worktreePath, '.env');
  try {
    const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (common) add(path.join(path.resolve(path.dirname(common)), '.env'), "the main checkout's .env");
  } catch {
    // no main checkout to read
  }
  return found;
};

/**
 * The operator's Bitbucket credential, resolved as the in-process client's
 * `readCredential` resolves it: BB_ACCESS_TOKEN (Bearer) wins from any source,
 * then BB_EMAIL and BB_TOKEN (Basic) as a pair. `{ header, what, from }`, or
 * null where none resolves. `what` and `from` name variables and a source only.
 */
const operatorCredential = () => {
  const files = envFileTexts();
  const envToken = process.env.BB_ACCESS_TOKEN || '';
  if (envToken) return { header: `Bearer ${envToken}`, what: 'BB_ACCESS_TOKEN', from: 'the environment' };
  for (const { label, text } of files) {
    const token = readEnvVar('BB_ACCESS_TOKEN', text);
    if (token) return { header: `Bearer ${token}`, what: 'BB_ACCESS_TOKEN', from: label };
  }
  const basic = (email: string, token: string) => `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;
  const email = process.env.BB_EMAIL || '';
  const token = process.env.BB_TOKEN || '';
  if (email && token) return { header: basic(email, token), what: 'BB_EMAIL and BB_TOKEN', from: 'the environment' };
  for (const { label, text } of files) {
    const fileEmail = readEnvVar('BB_EMAIL', text);
    const fileToken = readEnvVar('BB_TOKEN', text);
    if (fileEmail && fileToken) return { header: basic(fileEmail, fileToken), what: 'BB_EMAIL and BB_TOKEN', from: label };
  }
  return null;
};

/**
 * `{ header, operator }`: the dedicated review account where its pair is set;
 * else, unless `Review identity: separate`, the operator's credential with
 * `operator: true` and a stderr line naming it; else exit 4 naming every
 * variable that was read.
 */
const credential = () => {
  loadEnvFile();
  const user = process.env.BITBUCKET_REVIEW_USER || '';
  const password = process.env.BITBUCKET_REVIEW_APP_PASSWORD || '';
  if (user && password) {
    return { header: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`, operator: false };
  }
  const dedicated =
    'BITBUCKET_REVIEW_USER and BITBUCKET_REVIEW_APP_PASSWORD (a username and App password, or an email and Atlassian API token) ' +
    "in the environment or this repository's .env";
  if (user || password || reviewIdentity() === 'separate') {
    const why = user || password ? 'half of the dedicated pair is set, so the operator fallback is not taken; ' : "'Review identity: separate' is declared; ";
    return refuse(4, `${why}needs ${dedicated}`);
  }
  const op = operatorCredential();
  if (op === null) {
    return refuse(
      4,
      `needs ${dedicated}, or the operator's BB_ACCESS_TOKEN, or BB_EMAIL and BB_TOKEN, in the environment or .env`,
    );
  }
  process.stderr.write(
    `plot-host: commit-status writes as the operator account (${op.what} read from ${op.from}); ` +
      "set BITBUCKET_REVIEW_USER and BITBUCKET_REVIEW_APP_PASSWORD for a separate review account, or declare 'Review identity: separate'\n",
  );
  return { header: op.header, operator: true };
};

const [workspaceRepo, sha, state, context, description, targetUrl] = process.argv.slice(2);
const required = [sha, state, context, description, targetUrl];
if (process.argv.slice(2).length !== 6 || required.some((a) => !a)) {
  refuse(1, 'usage: commit-status <workspace/repo|""> <sha> <state> <context> <description> <url>, none but the first empty');
}

const cred = credential();

const mapped = STATE_MAP[state];
if (!mapped) {
  refuse(4, `unsupported — state '${state}' has no Bitbucket mapping (only success/failure/pending are called here)`);
}

if (!workspaceRepo || !workspaceRepo.includes('/')) {
  refuse(4, 'unsupported — could not resolve a workspace/repo slug from the origin remote');
}
const [workspace, repoSlug] = workspaceRepo.split('/');

const url =
  `${API_BASE}/repositories/${encodeURIComponent(workspace)}/${encodeURIComponent(repoSlug)}` +
  `/commit/${encodeURIComponent(sha)}/statuses/build`;
let response;
try {
  response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: cred.header,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      state: mapped,
      key: context,
      name: context,
      description: cred.operator ? `${description}${OPERATOR_MARKER}` : description,
      url: targetUrl,
    }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
} catch (err) {
  if (typeof err === 'object' && err !== null && 'name' in err && err.name === 'TimeoutError') {
    refuse(3, `timed out after ${FETCH_TIMEOUT_MS}ms writing ${context} on ${sha}`);
  }
  refuse(3, `could not reach ${API_BASE} to write the build status`);
}
if (response.status < 200 || response.status >= 300) {
  refuse(3, `HTTP ${response.status} writing ${context} on ${sha}`);
}
