// Contract test for skills/plot/scripts/plot-host.sh — the Git-host adapter.
// Uses PATH-stubbed gh/bb executables: each stub records its argv and emits
// canned JSON, so the tests pin (a) backend resolution and (b) the exact
// argument mapping + output normalization per backend, fully offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { generateKeyPairSync } from 'node:crypto';
import { fileURLToPath, URL, URL, URL, URL, URL } from 'node:url';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, chmodSync, existsSync, rmSync, cpSync, readdirSync, symlinkSync, type PathOrFileDescriptor, type PathOrFileDescriptor } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { WithImplicitCoercion } from 'node:buffer';
import type { WithImplicitCoercion } from 'node:buffer';
import type { WithImplicitCoercion } from 'node:buffer';

// EVERY TEMP PATH THIS FILE CREATES, REMOVED BY THE EXACT NAME `mkdtempSync`
// RETURNED. Measured 2026-09-30: one clean run of this file, 266 of 266 green,
// left **365 entries** in an empty TMPDIR — 40 creation sites against 10
// cleanups, and the ten that existed ran only on the paths their own case
// happened to hold.
//
// One `process.on('exit')` rather than 40 `t.after` calls: a new case that
// builds a sandbox is covered without remembering to add anything, which is the
// way this file came to leak. It is idempotent with the cleanups already here —
// `force: true` makes a second removal a no-op — so those stay where they are
// and keep naming their own case's intent.
//
// Never a glob and never a prefix sweep over the shared temp directory: on
// 2026-09-30 a probe's `rm -rf "$(getconf DARWIN_USER_TEMP_DIR)"tmp.*` removed
// every `tmp.*` entry an operator had.
// A FUNCTION DECLARATION HOLDING ITS OWN STATE, because `before()` hooks and
// helpers ABOVE this point call it. A function declaration is hoisted whole,
// but a `const` it closes over stays in the temporal dead zone until the
// module reaches it — measured here as `ReferenceError: Cannot access
// 'tempPaths' before initialization`. The list hangs off the function object,
// which exists from the first line of the module.
function trackTemp(dir: string) {
  (trackTemp.paths ??= []).push(dir);
  return dir;
}
process.on('exit', () => {
  for (const dir of trackTemp.paths ?? []) rmSync(dir, { recursive: true, force: true });
});

// Every spawn here that spreads `process.env` without `budgetEnvFor` inherits
// this private budget home, so a direct `node --test` run outside
// `owned-run.sh` never appends to the operator's `~/.plot/state/budget.tsv`.
// `budgetEnvFor` and `jenkinsHome` still override it per stub.
process.env.PLOT_BUDGET_HOME = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-budget-')));

const here = path.dirname(fileURLToPath(import.meta.url));
const adapter = path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'plot-host.sh');
// The `fields` filter every Bitbucket listing request carries (`BB_LIST_FIELDS`).
const BB_FIELDS = 'next,size,page,pagelen,values.id,values.title,values.state,values.draft,values.updated_on,values.links.html.href,values.author.nickname,values.source.branch.name,values.source.commit.hash,values.destination.branch.name,values.merge_commit.hash';
const BB_ALL_STATES = 'state=OPEN&state=MERGED&state=DECLINED';

// `fail` makes a stub exit non-zero with a chosen stderr message — the ONLY
// way to reproduce the case this adapter now has to tell apart, because `gh`
// exits 1 for a lookup miss AND for a transport failure and puts the whole
// difference in its stderr. Measured against a real gh on 2026-08-17.
// `ghFail: ''` is a REAL case, not an absent one — a CLI that fails and says
// nothing — so the switch is `!= null`, never truthiness. Reading '' as "do not
// fail" would silently turn that test into an assertion about success.
//
// The bb stub now also handles the capability check: it responds to `--version`
// with a Quatico-style version (no sha), and accepts `--help --json` without
// error. This is because the adapter now checks bb's --json capability before
// any PR call, and the old stub shape failed that check silently.
// The Bitbucket `mergeable` fold runs `git fetch origin <base>` for an OPEN
// row, and this suite runs inside a real checkout: a `git` in every stub
// directory refuses `fetch`, so no case reaches the network or moves the
// checkout's `origin/<base>`. Every other git call goes to the real git.
const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
const offlineGit = (dir: string) => {
  writeFileSync(path.join(dir, 'git'),
    `#!/usr/bin/env bash\n[ "\$1" = fetch ] && { echo 'fatal: offline in host.test.ts' >&2; exit 128; }\nexec "${realGit}" "$@"\n`);
  chmodSync(path.join(dir, 'git'), 0o755);
};

function makeStubs({ ghJson = '{}', bbJson = '{}', ghFail = null, bbFail = null, bbReviewSha = null, bbReviewDescription = '' } = {}) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-')));
  offlineGit(dir);
  const ghStub = (json: string, fail: string|null) => {
    const argvFile = path.join(dir, 'gh.argv');
    const body = fail != null
      ? `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > "${argvFile}"\n` +
        (fail === '' ? '' : `printf '%s\\n' '${fail.replace(/'/g, `'\\''`)}' >&2\n`) +
        `exit 1\n`
      : `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > "${argvFile}"\n` +
        `printf '%s' '${json.replace(/'/g, `'\\''`)}'\n`;
    writeFileSync(path.join(dir, 'gh'), body);
    chmodSync(path.join(dir, 'gh'), 0o755);
    return argvFile;
  };
  const bbStub = (json: string, fail: string|null) => {
    const argvFile = path.join(dir, 'bb.argv');
    // bb stub handles the capability check: --version (Quatico-style) and --help --json
    const body = fail != null
      ? `#!/usr/bin/env bash
if [[ "\$*" == *"--version"* ]]; then echo "bb version 1.9.0"; exit 0; fi
if [[ "\$*" == *"--help"* ]]; then echo "bb pr list help"; exit 0; fi
printf '%s\\n' "$@" > "${argvFile}"
${fail === '' ? '' : `printf '%s\\n' '${fail.replace(/'/g, `'\\''`)}' >&2`}
exit 1
`
      : `#!/usr/bin/env bash
if [[ "\$*" == *"--version"* ]]; then echo "bb version 1.9.0"; exit 0; fi
if [[ "\$*" == *"--help"* ]]; then echo "bb pr list help"; exit 0; fi
printf '%s\\n' "$@" > "${argvFile}"
# The plain listing is \`bb api …/pullrequests?state=<S>&pagelen=50\`, and the
# per-branch query is \`bb api …/pullrequests?q=…&pagelen=50\` — either way
# \`bb api\` returns the raw page, so the canned rows arrive under \`values\`.
if [[ "\$*" == *"api "*"/pullrequests?state="* || "\$*" == *"api "*"/pullrequests?q="* ]]; then
  printf '{"values":%s}' '${json.replace(/'/g, `'\\''`)}'
  exit 0
fi
${bbReviewSha == null ? '' : `# pr-review's two paged reads: a green plot/review status on the fixture's
# head, and no comments — so a caller asking whether review passed gets a
# real answer instead of the raw PR object this stub otherwise returns for
# any unmatched call.
if [[ "\$*" == *"/commit/${bbReviewSha}/statuses"* ]]; then
  printf '%s' '${JSON.stringify({ values: [{ key: 'plot/review', state: 'SUCCESSFUL', description: bbReviewDescription }] }).replace(/'/g, `'\\''`)}'
  exit 0
fi
if [[ "\$*" == *"/comments"* ]]; then
  printf '{"values":[]}'
  exit 0
fi
`}
printf '%s' '${json.replace(/'/g, `'\\''`)}'
`;
    writeFileSync(path.join(dir, 'bb'), body);
    chmodSync(path.join(dir, 'bb'), 0o755);
    return argvFile;
  };
  return { dir, ghArgv: ghStub(ghJson, ghFail), bbArgv: bbStub(bbJson, bbFail) };
}

// `pr-merge` on GitHub mints a Merger App token before calling `gh` where
// `## Plot Config` declares a `Merger app` key; with none, it merges as the
// signed-in `gh` identity. This layers a declared key onto a fresh
// `makeStubs()` sandbox, so the App path runs: a repo-root CLAUDE.md naming a
// throwaway RSA key, and `PLOT_REPO_ROOT` pointed at it so `plot-config.sh`
// reads it instead of this repository's own.
//
// The token mint itself is faked by PATH-stubbing `node`, not by a real HTTP
// server: `run`/`runAllowFail` block the event loop synchronously
// (`execFileSync`/`spawnSync`), so a server living in THIS process can never
// accept the connection a nested `fetch()` makes back into it — measured
// directly as a hang with the child already exited and node itself still
// stuck. A call naming `plot-merger-token.ts` is answered with a canned
// token and no network; any other `node "$here/..."` call (there are several
// elsewhere in plot-host.sh) `exec`s the real interpreter untouched.
function makeMergerStubs(opts: { ghJson?: string|undefined; bbJson?: string|undefined; ghFail?: null|undefined; bbFail?: null|undefined; bbReviewSha?: null|undefined; bbReviewDescription?: string|undefined; }|undefined) {
  const stubs = makeStubs(opts);
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const keyPath = path.join(stubs.dir, 'merger-app-key.pem');
  writeFileSync(keyPath, privateKey, { mode: 0o600 });
  writeFileSync(path.join(stubs.dir, 'CLAUDE.md'), `## Plot Config\n\n- **Merger app:** 999000 ${keyPath}\n`);
  writeFileSync(
    path.join(stubs.dir, 'node'),
    `#!/usr/bin/env bash\ncase "$1" in\n  */plot-merger-token.ts) echo -n "merger-installation-token" ;;\n  *) exec "${process.execPath}" "$@" ;;\nesac\n`,
    { mode: 0o755 },
  );
  return { ...stubs, env: { PLOT_REPO_ROOT: stubs.dir } };
}

// A `gh` answering the REST calls `pr-merge` makes on GitHub: the PUT merge
// (`put`: ok | 409 | 405), the same-repo head-ref read and the ref DELETE
// (`del`: ok | fail). Every call appends one argv line to the returned log, and
// the GH_TOKEN it received goes to `gh.env-token`. Any other call, `pr merge`
// and `api graphql` included, exits 9 and shows in the log.
const mergeGhStub = (stubs: { env?: { PLOT_REPO_ROOT: any; }; dir: any; ghArgv?: string; bbArgv?: string; }, { put = 'ok', del = 'ok' } = {}) => {
  const log = path.join(stubs.dir, 'merge-calls');
  writeFileSync(path.join(stubs.dir, 'gh'),
    `#!/usr/bin/env bash\n` +
    `echo "$*" >> "${log}"\n` +
    `printf '%s' "\${GH_TOKEN-unset}" > "${stubs.dir}/gh.env-token"\n` +
    `case "$*" in\n` +
    `  "api -X PUT "*) case "${put}" in\n` +
    `    ok) echo '{"merged":true}' ;;\n` +
    `    409) echo 'gh: Head branch was modified. Review and try the merge again. (HTTP 409)' >&2; exit 1 ;;\n` +
    `    405) echo 'gh: Pull Request is not mergeable (HTTP 405)' >&2; exit 1 ;;\n` +
    `  esac ;;\n` +
    `  "api repos/{owner}/{repo}/pulls/5 --jq "*) echo feature/x ;;\n` +
    `  "api -X DELETE "*) [ "${del}" = ok ] || { echo 'gh: Reference does not exist (HTTP 422)' >&2; exit 1; } ;;\n` +
    `  *) exit 9 ;;\n` +
    `esac\n`);
  chmodSync(path.join(stubs.dir, 'gh'), 0o755);
  return log;
};
const mergeCallsOf = (log: string|number|URL|Buffer<ArrayBufferLike>) => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []);

// A `bb` stub that REFUSES what the real `bb` refuses. The permissive stub above
// swallows any argument, which is how `--state all` stayed pinned as correct in
// this file for months while every real Bitbucket call failed: the test proved
// the adapter SENT the flag, never that `bb` understood it.
//
// Measured against bb 1.0.0 on 2026-08-18:
//   --state accepts open|merged|declined|superseded — no `all`, no `closed`
//   --limit does not exist at all
//
// It appends one line per invocation (`>>`) rather than overwriting, because
// `--state all` is expected to become SEVERAL calls; an overwriting stub would
// show only the last and hide a missing one.
//
// Also handles the capability check (--version, --help --json) like the
// adapter now expects.
// A STATE MAY ALSO FAIL, which is the shape #912 is made of. A `perState`
// value may be either a payload string or `{ fail: '<stderr text>', code: N }`.
// One request asks every state it names (`state=OPEN&state=MERGED`, or
// `(state="OPEN" OR state="MERGED")` inside `q=`), so the stub answers the
// asked states' payloads joined in the order asked, and fails the whole
// request where any asked state fails.
function makeStrictBbStub({ json = '[]', perState = null, version = 'bb version 1.9.0' } = {}) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-bb-')));
  const callsFile = path.join(dir, 'bb.calls');
  const quote = (s: unknown) => s.replace(/'/g, `'\\''`);
  const cases = perState
    ? Object.entries(perState)
        .map(([s, v]) =>
          typeof v === 'object' && v !== null && v.fail !== undefined
            ? `    ${s}) echo '${quote(v.fail)}' >&2; exit ${v.code ?? 1} ;;`
            : `    ${s}) printf '%s' '${quote(v)}' ;;`)
        .join('\n')
    : '';
  const body = `#!/usr/bin/env bash
# Handle capability check
if [[ "$*" == *"--version"* ]]; then echo '${version}'; exit 0; fi
if [[ "$*" == *"--help"* ]]; then echo "bb pr list help"; exit 0; fi
printf '%s\\n' "$*" >> "${callsFile}"
states=""
page=0
while [ $# -gt 0 ]; do
  case "$1" in
    --state) states="$2"; shift 2 ;;
    --limit) echo "unknown flag: --limit" >&2; exit 1 ;;
    # The plain listing: \`bb api …/pullrequests?state=<S1>&state=<S2>&pagelen=50\`.
    # Its states are Bitbucket's upper-case words, and its answer is a raw page.
    */pullrequests\\?state=*)
      for kv in \$(printf '%s' "\${1#*\\?}" | tr '&' ' '); do case "\$kv" in state=*) states="\$states \${kv#state=}" ;; esac; done; page=1; shift ;;
    # The per-branch query: \`bb api …/pullrequests?q=%28state=%22<S1>%22 OR …%29…\`.
    # The \`=\` inside the \`q=\` clauses is a literal bash character, never
    # passed through \`url_encode\` — only its value is — so each state word
    # sits between a literal \`state=%22\` and the next \`%22\`.
    */pullrequests\\?q=*)
      q="\${1#*\\?q=}"; q="\${q%%&*}"
      while [[ "\$q" == *state=%22* ]]; do q="\${q#*state=%22}"; states="\$states \${q%%%22*}"; done; page=1; shift ;;
    *) shift ;;
  esac
done
states="\$(printf '%s' "\${states:-open}" | tr '[:upper:]' '[:lower:]')"
one() {
${cases ? `case "$1" in\n${cases}\n    *) printf '%s' '[]' ;;\nesac` : `printf '%s' '${json.replace(/'/g, `'\\''`)}'`}
}
out=""
for state in \$states; do
  case "$state" in
    open|merged|declined|superseded) ;;
    *) echo "error: invalid --state '\${state}' (must be open, merged, declined, or superseded)" >&2; exit 1 ;;
  esac
  part="\$(one "\$state")" || exit \$?
  ${cases ? '' : 'out="$part"; break'}
  out="\$(jq -c -n --argjson a "\${out:-[]}" --argjson b "\$part" '\$a + \$b')"
done
if [ "$page" = 1 ]; then printf '{"values":%s}' "\${out:-[]}"; else printf '%s' "\${out:-[]}"; fi
`;
  writeFileSync(path.join(dir, 'bb'), body);
  chmodSync(path.join(dir, 'bb'), 0o755);
  return { dir, callsFile };
}

// A `gh` stub that tells the THREE call shapes apart and records every one of
// them. The existing `makeStubs` overwrites a single argv file and answers any
// argv with one canned payload, which cannot express this wave's question:
// the fallback makes up to two gh calls (`api rate_limit`, then either
// `pr view` or `api repos/...`), and the whole contract is about WHICH ones
// happened. An overwriting stub would show only the last and hide the choice.
//
// It appends one line per invocation (`>>`), like `makeStrictBbStub`, so a test
// can assert both what WAS called and what was NOT.
//
// WHO THE RECORD IS KEYED BY, in the tests that seed one.
//
// `budget_account` reads `gh`'s own config file and answers `unknown` where it
// cannot; `PLOT_BUDGET_ACCOUNT` is the override both it and the seeder read, so
// the key is stated once here rather than depending on whatever the machine
// running the suite happens to be logged in as.
const BUDGET_ACCOUNT = 'test-account';

// `graphqlRemaining` defaults to a full budget: a stub that had to be told
// "budget available" for every unrelated test would make the cheap path opt-in,
// which is the inverse of the contract under test.
//
// THE BUDGET IS EXPRESSED AS A RECORD, NOT AS `rate_limit`, AND THAT IS THE
// SLICE. These numbers used to reach the adapter only through the
// `gh api rate_limit` payload the stub emitted — the endpoint measured
// 2026-09-01 reporting 5000/5000 used 0 while the same account's response
// header read `Remaining: 1236, Used: 3764`, and reproduced 2026-09-02 reading
// 5000 against a header's 2732. So a test seeding it was pinning a gate that
// could not fire against a real host.
//
// It now writes the budget record every spender appends to — one line per
// bucket, `actual`, timestamped now — and points `PLOT_BUDGET_HOME` at it. The
// stub still answers `rate_limit`, because the `rate-limit` OP still reports
// it; nothing routes on it any more.
function makeStubsRateAware({
  graphqlRemaining = 5000,
  coreRemaining = 5000,
  graphqlJson = '{}',
  restJson = '{}',
  checkRunsJson = '{"total_count":0,"check_runs":[]}',
  statusJson = '{"total_count":0,"statuses":[]}',
  rateFail = null,
  restFail = null,
} = {}) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-rate-')));
  const callsFile = path.join(dir, 'gh.calls');
  // The record lives beside the stubs and is passed through `PLOT_BUDGET_HOME`,
  // the one override both the shell appender and `budget-file.ts` read.
  const budgetHome = path.join(dir, 'budget-home');
  mkdirSync(budgetHome, { recursive: true });
  // `rateFail` means the budget CANNOT BE READ, and an unreadable budget is an
  // empty record rather than a record of zeroes — the two answer `unknown` and
  // `spent`, and #485's rule is that only the second may take the fallback.
  if (rateFail == null) {
    const at = Date.now();
    writeFileSync(
      path.join(budgetHome, 'budget.tsv'),
      [
        `b1\tgithub\t${BUDGET_ACCOUNT}\tcore\t${at - 1000}\t1\t5000\t${coreRemaining}\t-\tactual`,
        `b1\tgithub\t${BUDGET_ACCOUNT}\tgraphql\t${at}\t1\t5000\t${graphqlRemaining}\t-\tactual`,
        '',
      ].join('\n'),
    );
  }
  const q = (v: string) => String(v).replace(/'/g, `'\\''`);
  const rateBody = rateFail != null
    ? `printf '%s\\n' '${q(rateFail)}' >&2; exit 1`
    : `printf '%s' '${q(JSON.stringify({
        resources: {
          graphql: { remaining: graphqlRemaining, limit: 5000, reset: 1787858250 },
          core: { remaining: coreRemaining, limit: 5000, reset: 1787858165 },
        },
      }))}'`;
  const restBody = restFail != null
    ? `printf '%s\\n' '${q(restFail)}' >&2; exit 1`
    : `printf '%s' '${q(restJson)}'`;
  const body = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "${callsFile}"
case "$1 $2" in
  "api rate_limit") ${rateBody} ;;
  "api graphql") ${rateBody} ;;
  *)
    case "$1" in
      api) case "$2" in
        */check-runs*) printf '%s' '${q(checkRunsJson)}' ;;
        */commits/*/status*) printf '%s' '${q(statusJson)}' ;;
        *) ${restBody} ;;
      esac ;;
      pr) printf '%s' '${q(graphqlJson)}' ;;
      repo) printf '%s' '{"defaultBranchRef":{"name":"main"},"nameWithOwner":"owner/repo"}' ;;
      *) printf '%s' '{}' ;;
    esac ;;
esac
`;
  writeFileSync(path.join(dir, 'gh'), body);
  chmodSync(path.join(dir, 'gh'), 0o755);
  return { dir, callsFile, budgetHome };
}

const callsOf = (file: string|number|URL|Buffer<ArrayBufferLike>) =>
  existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean) : [];

// Like `run`, but for the cases where the adapter is expected to FAIL: returns
// the exit code and both streams instead of throwing, so a test can assert the
// code, the silence on stdout, and the message on stderr as three separate
// facts. The first two are the contract; the third is what makes it useful.
// THE RECORD IS NEVER THE OPERATOR'S. Every run is pointed at a budget home
// inside the stub's own directory — its seeded one where it has one, an empty
// one otherwise — so a suite run on a real machine neither reads that machine's
// spend nor appends a hundred lines of test traffic to it.
//
// `PLOT_BUDGET_ACCOUNT` is stated for the same reason: without it the key would
// be whatever `gh` config the machine holds, and a seeded record would be
// keyed to an account the adapter then does not ask about.
const budgetEnvFor = (stubs: { dir: any; ghArgv?: string; bbArgv?: string; callsFile?: string; budgetHome?: any; }) => ({
  PLOT_BUDGET_HOME: stubs.budgetHome ?? path.join(stubs.dir, 'budget-home'),
  PLOT_BUDGET_ACCOUNT: BUDGET_ACCOUNT,
});

function runAllowFail(args: string[], { env = {}, stubs }: { env: { PLOT_HOST: string; PLOT_TRACKER: string; }|{ PLOT_HOST: string; LANG: string; LC_ALL: string; }|{ PLOT_REPO_ROOT: any; PLOT_HOST: string; }|{ PLOT_REPO_ROOT: any; PLOT_HOST: string; }|{ PLOT_HOST: string; PLOT_REPO_ROOT: any; GH_TOKEN: string; }|{ PLOT_HOST: string; PLOT_REPO_ROOT: any; }|{ PLOT_HOST: string; PLOT_REPO_ROOT: any; XDG_CONFIG_HOME: string; }|{ PLOT_HOST: string; PLOT_REPO_ROOT: any; }|{ PLOT_REPO_ROOT: any; PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_REPO_ROOT: any; PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; PLOT_CI: string; JENKINS_INSTANCE: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_HOST_FORCE_REST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; PLOT_TRACKER: string; }|{ PLOT_HOST: string; PLOT_TRACKER: string; }|{ PLOT_HOST: string; PLOT_TRACKER: string; }|{ PLOT_HOST: string; PLOT_TRACKER: string; }|{ PLOT_HOST: string; PLOT_TRACKER: string; }|{ PLOT_HOST: string; PLOT_TRACKER: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; PLOT_TRACKER: string; }|{ PLOT_HOST: string; PLOT_TRACKER: string; }|{ PLOT_HOST: string; PLOT_TRACKER: string; }|{ PLOT_HOST: string; PLOT_TRACKER: string; }|{ PLOT_HOST: string; PLOT_TRACKER: string; }|{ PLOT_HOST: string; PLOT_TRACKER: string; }|{ PLOT_HOST: string; PLOT_TRACKER: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }; stubs: { dir: any; ghArgv: string; bbArgv: string; }|{ env: { PLOT_REPO_ROOT: any; }; dir: any; ghArgv: string; bbArgv: string; }|{ dir: any; callsFile: string; budgetHome: string; }|{ dir: any; ghArgv: string; bbArgv: string; callsFile: string; }|{ dir: any; callsFile: string; }|{ dir: any; ghArgv: string; }|{ dir: any; calls: () => string[][]; }|{ dir: any; calls: () => string[][]; }|{ dir: any; callsFile: string; }|{ dir: any; }; }) {
  const res = spawnSync('bash', [adapter, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${stubs.dir}:${process.env.PATH}`,
      ...budgetEnvFor(stubs),
      ...env,
    },
  });
  return { code: res.status, stdout: res.stdout, stderr: res.stderr };
}

function run(args: string[], { env = {}, stubs }: { env: { PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; PLOT_HOST_FORCE_REST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_REPO_ROOT: any; PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_REPO_ROOT: any; PLOT_HOST: string; }|{ PLOT_REPO_ROOT: any; PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; PLOT_HOST_FORCE_REST: string; }|{ PLOT_HOST: string; PLOT_HOST_FORCE_REST: string; }|{ PLOT_HOST: string; PLOT_HOST_FORCE_REST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; PLOT_REPO_ROOT: any; }|{ PLOT_HOST: string; PLOT_REPO_ROOT: any; }|{ PLOT_HOST: string; PLOT_BUDGET_OFF: string; }|{ PLOT_HOST: string; PLOT_BUDGET_OFF: string; }|{ PLOT_HOST: string; PLOT_REPO_ROOT: any; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; PLOT_CI: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; PLOT_HOST_FORCE_REST: string; }|{ PLOT_HOST: string; PLOT_HOST_FORCE_REST: string; }|{ PLOT_HOST: string; PLOT_HOST_FORCE_REST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; PLOT_HOST_FORCE_REST: string; }|{ PLOT_HOST: string; PLOT_HOST_FORCE_REST: string; }|{ PLOT_HOST: string; PLOT_HOST_FORCE_REST: string; }|{ PLOT_HOST: string; PLOT_HOST_FORCE_REST: string; }|{ PLOT_HOST: string; PLOT_HOST_FORCE_REST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_BUDGET_HOME: any; PLOT_BUDGET_ACCOUNT: string; PLOT_HOST: string; }|{ PLOT_BUDGET_HOME: any; PLOT_BUDGET_ACCOUNT: string; PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; PLOT_TRACKER: string; }|{ PLOT_HOST: string; PLOT_TICKET_PREFIXES: string; }|{ PLOT_HOST: string; PLOT_HOST_OTHER: string; }|{ PLOT_HOST: string; PLOT_HOST_OTHER: string; }|{ PLOT_HOST: string; PLOT_HOST_OTHER: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }; stubs: any; }) {
  return execFileSync('bash', [adapter, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${stubs.dir}:${process.env.PATH}`,
      ...budgetEnvFor(stubs),
      ...env,
    },
  });
}

/** One REST `pulls` row, as the `pr-merged` family reads it; `over` replaces any field. */
const restRow = (over = {}) => ({
  number: 1, title: '', state: 'closed', draft: false, html_url: 'u', updated_at: '2026-01-01T00:00:00Z',
  merged_at: null, merge_commit_sha: null, user: { login: 'a' }, head: { ref: 'b', sha: null }, base: { ref: 'main' },
  ...over,
});

const argvOf = (file: string|number|URL|Buffer<ArrayBufferLike>) => (existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : null);

test('host: PLOT_HOST env resolves the backend', () => {
  const stubs = makeStubs();
  assert.equal(run(['backend'], { env: { PLOT_HOST: 'bitbucket' }, stubs }).trim(), 'bitbucket');
  assert.equal(run(['backend'], { env: { PLOT_HOST: 'github' }, stubs }).trim(), 'github');
});

test('host: backend infers the host from the remote when nothing declares one', () => {
  // THE KEY IS A DECLARATION AND THE REMOTE IS EVIDENCE. `Git host` still wins;
  // this covers only the case where nobody said, which answered `github`
  // unconditionally until 2026-09-11 — so a Bitbucket repository that forgot
  // the key got GitHub's answer.
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-remote-')));
  execFileSync('git', ['init', '-q', '.'], { cwd: dir });
  execFileSync('git', ['remote', 'add', 'origin', 'git@bitbucket.org:x/y.git'], { cwd: dir });
  const out = execFileSync('bash', [adapter, 'backend'], { cwd: dir, encoding: 'utf8' });
  assert.equal(out.trim(), 'bitbucket');
  rmSync(dir, { recursive: true, force: true });
});

test('host: backend infers Bitbucket from the SSH hostnames Bitbucket Cloud uses from 2026-11-12', () => {
  for (const remote of [
    'git@ssh.bitbucket.org:x/y.git',
    'ssh://git@ssh.bitbucket.org/x/y.git',
    'ssh://git@altssh.bitbucket.org:443/x/y.git',
  ]) {
    const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-sshhost-')));
    execFileSync('git', ['init', '-q', '.'], { cwd: dir });
    execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: dir });
    const out = execFileSync('bash', [adapter, 'backend'], { cwd: dir, encoding: 'utf8' });
    assert.equal(out.trim(), 'bitbucket', remote);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('host: backend says so when nothing names a host', () => {
  // IT REPORTS AND DOES NOT REFUSE, and that is a measurement rather than a
  // preference. An earlier version exited 4 here and five contract tests went
  // red: a sandbox repository with no remote is a legitimate, common shape —
  // six suites build one — and every op needing a host in such a repo was
  // relying on this default. Refusing at the resolver punishes a caller for a
  // question it never asked.
  //
  // WHAT CHANGES IS THAT THE GUESS STOPS BEING SILENT. The value is still
  // usable so the exit stays 0; the provenance is not certain, so it is said.
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-noremote-')));
  execFileSync('git', ['init', '-q', '.'], { cwd: dir });
  const res = spawnSync('bash', [adapter, 'backend'], { cwd: dir, encoding: 'utf8' });
  assert.equal(res.status, 0, 'a caller that needs a host still gets one');
  assert.equal(res.stdout.trim(), 'github');
  assert.match(res.stderr, /no 'Git host' key and no remote names one/,
    'the guess announces itself');
  rmSync(dir, { recursive: true, force: true });
});

test('host: pr-state github maps gh --json and normalizes', () => {
  const stubs = makeStubs({
    ghJson: '{"number":7,"state":"OPEN","isDraft":true,"url":"https://example.test/pr/7","baseRefName":"main"}',
  });
  const out = JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.deepEqual(out, {
    number: 7, state: 'OPEN', draft: true, url: 'https://example.test/pr/7', mergeCommit: '',
    head: '', headSha: '', base: 'main', checks: 'none', ciChecks: 'none', checkRuns: [], checksSha: '', mergeable: 'unknown', mergedAt: '',
  });
  assert.deepEqual(argvOf(stubs.ghArgv),
    ['pr', 'view', '7', '--json', 'number,state,isDraft,url,mergeCommit,headRefName,headRefOid,baseRefName,statusCheckRollup,mergeable,mergeStateStatus,mergedAt']);
});

// The merge controller reads `head` to admit a repair PR and to refuse a
// release PR (#3058). An absent `head` read as '' and refused PR #3057.
test('host: pr-state names the head branch on github, over GraphQL and REST', () => {
  const gql = makeStubs({
    ghJson: '{"number":7,"state":"OPEN","isDraft":false,"url":"u","headRefName":"bug/main-repair-6a321aee0df2"}',
  });
  assert.equal(JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs: gql })).head,
    'bug/main-repair-6a321aee0df2');
  const rest = makeStubsRateAware({
    restJson: JSON.stringify({
      number: 7, state: 'open', draft: false, html_url: 'u', merged: false,
      merge_commit_sha: null, head: { ref: 'changeset-release/main', sha: 'c'.repeat(40) },
    }),
  });
  assert.equal(JSON.parse(run(['pr-state', '7'], {
    env: { PLOT_HOST: 'github', PLOT_HOST_FORCE_REST: '1' }, stubs: rest,
  })).head, 'changeset-release/main');
});

test('host: pr-state names the head branch on bitbucket', () => {
  const stubs = makeStubs({
    bbJson: '{"id":5,"state":"OPEN","source":{"branch":{"name":"bug/main-repair-6a321aee0df2"},"commit":{"hash":"sha-head"}},'
      + '"links":{"html":{"href":"https://example.test/pr/5"}},"destination":{"branch":{"name":"main"}}}',
  });
  const out = JSON.parse(run(['pr-state', '5'], { env: { PLOT_HOST: 'bitbucket' }, stubs }));
  assert.equal(out.head, 'bug/main-repair-6a321aee0df2', 'source.branch.name, from the payload already fetched');
});

// The desk's early merge reads `pr-state`'s `mergeable` (worker-loop.ts
// readPass). Each row is [gh payload fields, word]; `pr-list --rich` reads the
// same fold.
const MERGEABLE_FOLD_CASES = [
  [{ mergeable: 'CONFLICTING' }, 'conflicting'],
  [{ mergeable: 'UNKNOWN', mergeStateStatus: 'DIRTY' }, 'conflicting'],
  [{ mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' }, 'mergeable'],
  [{ mergeable: 'UNKNOWN' }, 'unknown'],
];

for (const [fields, word] of MERGEABLE_FOLD_CASES) {
  test(`host: pr-state github reads ${JSON.stringify(fields)} as mergeable ${word}`, () => {
    const state = makeStubs({
      ghJson: JSON.stringify({ number: 7, state: 'OPEN', isDraft: false, url: 'u', ...fields }),
    });
    assert.equal(JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs: state })).mergeable, word, 'pr-state');
    const list = makeStubs({
      ghJson: JSON.stringify([{ number: 7, title: 't', state: 'OPEN', headRefName: 'feature/x', isDraft: false, url: 'u', ...fields }]),
    });
    const rows = run(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs: list }).trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(rows[0].mergeable, word, 'pr-list --rich');
  });
}

test('host: pr-state github names the head and the checks read for it', () => {
  const sha = 'a'.repeat(40);
  const stubs = makeStubs({
    ghJson: `{"number":7,"state":"OPEN","isDraft":false,"url":"u","headRefOid":"${sha}",`
      + '"statusCheckRollup":[{"conclusion":"SUCCESS"},{"conclusion":"","status":"IN_PROGRESS"}]}',
  });
  const pending = JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(pending.headSha, sha);
  assert.equal(pending.checksSha, sha);
  assert.equal(pending.checks, 'pending', 'one running check is not green');
  const green = makeStubs({
    ghJson: `{"number":7,"state":"OPEN","isDraft":false,"url":"u","headRefOid":"${sha}",`
      + '"statusCheckRollup":[{"conclusion":"SUCCESS"}]}',
  });
  assert.equal(JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs: green })).checks, 'green');
});

// The merge controller requires each `Merge checks` name to have a completed
// success on the head, which the folded word cannot say: a job with no check
// run yet is absent from the rollup, and the rest of it still reads green.
test('host: pr-state reports every rollup item as a check run, on both GitHub transports', () => {
  const sha = 'a'.repeat(40);
  const graphql = makeStubs({
    ghJson: `{"number":7,"state":"OPEN","isDraft":false,"url":"u","headRefOid":"${sha}",`
      + '"statusCheckRollup":[{"name":"build","status":"COMPLETED","conclusion":"SUCCESS","detailsUrl":"x","startedAt":"2026-11-07T07:41:02Z"},{"context":"plot/review","state":"SUCCESS"}]}',
  });
  const out = JSON.parse(run(['pr-state', '7', '--with-checks'], { env: { PLOT_HOST: 'github' }, stubs: graphql }));
  assert.equal(out.checks, 'green', 'a rollup with no validate item still reads green');
  assert.deepEqual(out.checkRuns, [
    { name: 'build', status: 'COMPLETED', conclusion: 'SUCCESS', at: '2026-11-07T07:41:02Z' },
    { name: 'plot/review', status: 'SUCCESS', conclusion: '', at: '' },
  ]);
  const rest = makeStubsRateAware({
    graphqlRemaining: 0,
    coreRemaining: 4997,
    restJson: JSON.stringify({ number: 7, state: 'open', draft: false, html_url: 'u', merged: false, head: { ref: 'f', sha }, base: { ref: 'main' } }),
    checkRunsJson: JSON.stringify({ total_count: 1, check_runs: [{ name: 'validate', status: 'in_progress', conclusion: null, started_at: '2026-11-07T07:41:02Z' }] }),
    statusJson: JSON.stringify({ total_count: 1, statuses: [{ context: 'validate', state: 'success', created_at: '2026-11-07T07:41:05Z' }] }),
  });
  assert.deepEqual(JSON.parse(run(['pr-state', '7', '--with-checks'], { env: { PLOT_HOST: 'github' }, stubs: rest })).checkRuns, [
    { name: 'validate', status: 'IN_PROGRESS', conclusion: '', at: '2026-11-07T07:41:02Z' },
    { name: 'validate', status: 'SUCCESS', conclusion: '', at: '2026-11-07T07:41:05Z' },
  ]);
});

test("host: pr-state reports the rollup's checks without plot/review", () => {
  const sha = 'a'.repeat(40);
  const only = makeStubs({
    ghJson: `{"number":7,"state":"OPEN","isDraft":false,"url":"u","headRefOid":"${sha}",`
      + '"statusCheckRollup":[{"context":"plot/review","state":"SUCCESS"}]}',
  });
  const out = JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs: only }));
  assert.equal(out.checks, 'green', 'plot/review alone folds to green in the full rollup');
  assert.equal(out.ciChecks, 'none', 'and to none once plot/review is excluded');
  const both = makeStubs({
    ghJson: `{"number":7,"state":"OPEN","isDraft":false,"url":"u","headRefOid":"${sha}",`
      + '"statusCheckRollup":[{"context":"plot/review","state":"SUCCESS"},{"name":"validate","status":"COMPLETED","conclusion":"SUCCESS"}]}',
  });
  assert.equal(JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs: both })).ciChecks, 'green');
  const bb = makeStubs({
    bbJson: '{"id":5,"state":"OPEN","source":{"branch":{"name":"b"},"commit":{"hash":"h"}},'
      + '"links":{"html":{"href":"u"}},"destination":{"branch":{"name":"main"}}}',
  });
  assert.equal(JSON.parse(run(['pr-state', '5'], { env: { PLOT_HOST: 'bitbucket' }, stubs: bb })).ciChecks, undefined, 'bitbucket reports none');
});

// The fold is an allow-list: green needs every item finished with an accepted
// result. Each row is [rollup, word]; pr-state and pr-list --rich read one fold.
const CHECK_FOLD_CASES = [
  [[{ status: 'COMPLETED', conclusion: 'SUCCESS' }], 'green'],
  [[{ status: 'COMPLETED', conclusion: 'NEUTRAL' }], 'green'],
  [[{ status: 'COMPLETED', conclusion: 'SKIPPED' }], 'green'],
  [[{ state: 'SUCCESS' }], 'green'],
  [[{ conclusion: 'SUCCESS' }, { conclusion: 'NEUTRAL' }, { conclusion: 'SKIPPED' }, { state: 'SUCCESS' }], 'green'],
  [[{ conclusion: 'STARTUP_FAILURE' }], 'failing'],
  [[{ conclusion: 'STALE' }], 'failing'],
  [[{ status: 'COMPLETED', conclusion: 'A_WORD_NOBODY_KNOWS' }], 'failing'],
  [[{ state: 'EXPECTED' }], 'pending'],
  [[{ conclusion: '', status: 'REQUESTED' }], 'pending'],
  [[{ conclusion: 'SUCCESS' }, { conclusion: 'STARTUP_FAILURE' }], 'failing'],
  [[{ conclusion: 'SUCCESS' }, { state: 'EXPECTED' }], 'pending'],
  [[{ conclusion: 'STALE' }, { conclusion: '', status: 'REQUESTED' }], 'failing'],
];

for (const [rollup, word] of CHECK_FOLD_CASES) {
  test(`host: check fold reads ${JSON.stringify(rollup)} as ${word}`, () => {
    const state = makeStubs({
      ghJson: JSON.stringify({ number: 7, state: 'OPEN', isDraft: false, url: 'u', headRefOid: 'a'.repeat(40), statusCheckRollup: rollup }),
    });
    assert.equal(JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs: state })).checks, word, 'pr-state');
    const list = makeStubs({
      ghJson: JSON.stringify([{
        number: 7, title: 't', state: 'OPEN', headRefName: 'feature/x', isDraft: false,
        statusCheckRollup: rollup.map((item: any, i: any) => ({ name: `c${i}`, ...item })),
        mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: null, url: 'u',
      }]),
    });
    const row = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs: list }));
    assert.equal(row.checks, word, 'pr-list --rich');
    assert.equal(row.failing_checks.length > 0, word === 'failing', 'failing_checks names a check exactly when the fold says failing');
  });
}

test('host: pr-merge github pins the merge with the PUT sha', () => {
  const sha = 'a'.repeat(40);
  const stubs = makeMergerStubs();
  const log = mergeGhStub(stubs);
  run(['pr-merge', '5', '--match-head', sha], { env: { PLOT_HOST: 'github', ...stubs.env }, stubs });
  assert.deepEqual(mergeCallsOf(log), [`api -X PUT repos/{owner}/{repo}/pulls/5/merge -f merge_method=merge -f sha=${sha}`]);
});

// A 409 IS GITHUB'S ANSWER FOR A HEAD THAT MOVED, and it must reach the caller as
// the same `head-moved` refusal Bitbucket gives. A 405 is a different answer (the
// PR is not mergeable) and keeps the host's own words, so a caller never reads
// "head moved" for a PR that merely has a conflict.
test('host: pr-merge github reads a 409 as head-moved and a 405 as the host\'s own refusal', () => {
  const sha = 'a'.repeat(40);
  const moved = makeMergerStubs();
  mergeGhStub(moved, { put: '409' });
  const r409 = runAllowFail(['pr-merge', '5', '--match-head', sha], { env: { PLOT_HOST: 'github', ...moved.env }, stubs: moved });
  assert.equal(r409.code, 1);
  assert.match(r409.stderr, /head-moved/);
  const blocked = makeMergerStubs();
  mergeGhStub(blocked, { put: '405' });
  const r405 = runAllowFail(['pr-merge', '5', '--match-head', sha], { env: { PLOT_HOST: 'github', ...blocked.env }, stubs: blocked });
  assert.equal(r405.code, 1);
  assert.match(r405.stderr, /not mergeable/);
  assert.doesNotMatch(r405.stderr, /head-moved/);
});

// THE MERGER APP IS OPT-IN THROUGH ITS KEY. With no `Merger app` key in
// `## Plot Config`, `pr-merge` merges as the signed-in `gh` identity, pinned
// as before, and says so in one stderr line. `gh` here records the GH_TOKEN it
// received: the caller's own value must arrive untouched, because an empty
// override would sign the merge out.
test('host: pr-merge github with no Merger app key merges as the signed-in gh identity and says so once', () => {
  const stubs = makeStubs();
  writeFileSync(path.join(stubs.dir, 'gh'),
    `#!/usr/bin/env bash\n` +
    `printf '%s\\n' "$@" > "${stubs.ghArgv}"\n` +
    `printf '%s' "\${GH_TOKEN-unset}" > "${stubs.dir}/gh.env-token"\n`);
  chmodSync(path.join(stubs.dir, 'gh'), 0o755);
  const sha = 'a'.repeat(40);
  const res = runAllowFail(['pr-merge', '5', '--match-head', sha],
    { env: { PLOT_HOST: 'github', PLOT_REPO_ROOT: stubs.dir, GH_TOKEN: 'ambient-token' }, stubs });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(argvOf(stubs.ghArgv), ['api', '-X', 'PUT', 'repos/{owner}/{repo}/pulls/5/merge', '-f', 'merge_method=merge', '-f', `sha=${sha}`]);
  assert.equal(readFileSync(path.join(stubs.dir, 'gh.env-token'), 'utf8'), 'ambient-token');
  const notices = res.stderr.split('\n').filter((line) => line.includes('Merger app'));
  assert.deepEqual(notices, ['plot-host: pr-merge — Merger app not configured — merging as the signed-in gh identity']);
});

// A DECLARED KEY THAT CANNOT BE USED IS NOT AN ABSENT ONE. Falling back to the
// signed-in identity here would merge past the ruleset under a key somebody
// configured (#1730), so the refusal names the key and no merge reaches `gh`.
test('host: pr-merge github with a declared but unreadable Merger app key refuses with exit 4 and merges nothing', () => {
  const stubs = makeStubs();
  writeFileSync(path.join(stubs.dir, 'CLAUDE.md'),
    `## Plot Config\n\n- **Merger app:** 999000 ${path.join(stubs.dir, 'no-such-key.pem')}\n`);
  const res = runAllowFail(['pr-merge', '5', '--match-head', 'a'.repeat(40)],
    { env: { PLOT_HOST: 'github', PLOT_REPO_ROOT: stubs.dir }, stubs });
  assert.equal(res.code, 4);
  assert.match(res.stderr, /'Merger app' names a key file that cannot be read/);
  const argv = argvOf(stubs.ghArgv) ?? [];
  assert.ok(!argv.includes('merge'), 'no pr merge call reached gh');
});

test('host: pr-merge github with an id-only Merger app line and no key in the config folder refuses with exit 4 and merges nothing', () => {
  const stubs = makeStubs();
  writeFileSync(path.join(stubs.dir, 'CLAUDE.md'), '## Plot Config\n\n- **Merger app:** 999000\n');
  const res = runAllowFail(['pr-merge', '5', '--match-head', 'a'.repeat(40)],
    { env: { PLOT_HOST: 'github', PLOT_REPO_ROOT: stubs.dir, XDG_CONFIG_HOME: path.join(stubs.dir, 'no-such-xdg') }, stubs });
  assert.equal(res.code, 4);
  assert.match(res.stderr, /plot-merger\.999000\.private-key\.pem/);
  const argv = argvOf(stubs.ghArgv) ?? [];
  assert.ok(!argv.includes('merge'), 'no pr merge call reached gh');
});

// ONE CREDENTIAL, TWO JOBS, IS THE CASE THE PLAN FORBIDS. A Writer app key and
// a Merger app key naming the same App id would let the bypass-listed identity
// merge — the exact combined-credential shortcut the plan's decisions section
// rules out. The real `plot-merger-token.ts` runs here (no `node` PATH-stub):
// its App-id comparison sits ahead of the network exchange, so the refusal
// fires with no `fetch` ever attempted and nothing to fake.
test('host: pr-merge github refuses where Writer app and Merger app name the same App id', () => {
  const stubs = makeStubs();
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const keyPath = path.join(stubs.dir, 'shared-app-key.pem');
  writeFileSync(keyPath, privateKey, { mode: 0o600 });
  writeFileSync(path.join(stubs.dir, 'CLAUDE.md'),
    `## Plot Config\n\n- **Merger app:** 999000 ${keyPath}\n- **Writer app:** 999000 ${keyPath}\n`);
  const res = runAllowFail(['pr-merge', '5', '--match-head', 'a'.repeat(40)],
    { env: { PLOT_HOST: 'github', PLOT_REPO_ROOT: stubs.dir }, stubs });
  assert.equal(res.code, 4, 'one App id behind both keys must be refused');
  assert.match(res.stderr, /name the same App id/);
  const argv = argvOf(stubs.ghArgv) ?? [];
  assert.ok(!argv.includes('merge'), 'no pr merge call reached gh');
});

// NEITHER TOKEN REACHES A CHILD'S ARGV, STDERR, OR A LOG LINE — the invariant
// `plot-github-app.ts` states in its own header and `commit-status`'s test of
// the same shape already pins for the Review app. `gh` here echoes its own
// environment so the test can see what it actually received: the installation
// token in GH_TOKEN, and never on its command line.
test('host: pr-merge github passes the merger token through the environment, never argv, and it reaches no log', () => {
  const stubs = makeMergerStubs();
  writeFileSync(path.join(stubs.dir, 'gh'),
    `#!/usr/bin/env bash\n` +
    `printf '%s\\n' "$@" > "${stubs.ghArgv}"\n` +
    `printf '%s' "\${GH_TOKEN:-}" > "${stubs.dir}/gh.env-token"\n`);
  chmodSync(path.join(stubs.dir, 'gh'), 0o755);
  const sha = 'a'.repeat(40);
  const res = runAllowFail(['pr-merge', '5', '--match-head', sha], { env: { PLOT_HOST: 'github', ...stubs.env }, stubs });
  assert.equal(res.code, 0);

  const envToken = readFileSync(path.join(stubs.dir, 'gh.env-token'), 'utf8');
  assert.equal(envToken, 'merger-installation-token', 'gh must receive the installation token through its environment');

  const argv = argvOf(stubs.ghArgv) ?? [];
  assert.ok(!argv.includes('merger-installation-token'), 'the installation token must never appear in gh argv');
  assert.ok(!res.stderr.includes('merger-installation-token'), 'the installation token must never appear in stderr');
});

// Bitbucket Cloud's merge endpoint takes no head precondition (measured
// 2026-10-18, recorded in the plan's Notes), so the pin is enforced by
// re-reading the head immediately before merging. Both halves need their own
// test: a passing case alone would not catch a refusal that never fires, and
// a refusing case alone would not catch one that always fires.
test('host: pr-merge bitbucket refuses head-moved and merges nothing', () => {
  const movedSha = 'b'.repeat(40);
  const stubs = makeStubs({
    bbJson: `{"id":5,"state":"OPEN","source":{"branch":{"name":"feature/x"},"commit":{"hash":"${movedSha}"}},"destination":{"branch":{"name":"main"}},"links":{"html":{"href":"https://example.test/pr/5"}}}`,
  });
  const res = runAllowFail(['pr-merge', '5', '--match-head', 'a'.repeat(40)],
    { env: { PLOT_HOST: 'bitbucket' }, stubs });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /head-moved/);
  assert.notDeepEqual(argvOf(stubs.bbArgv), ['pr', 'merge', '5'], 'the merge call must never run');
});

test('host: pr-merge bitbucket merges a matching head', () => {
  const sha = 'a'.repeat(40);
  const stubs = makeStubs({
    bbJson: `{"id":5,"state":"OPEN","source":{"branch":{"name":"feature/x"},"commit":{"hash":"${sha}"}},"destination":{"branch":{"name":"main"}},"links":{"html":{"href":"https://example.test/pr/5"}}}`,
  });
  run(['pr-merge', '5', '--match-head', sha],
    { env: { PLOT_HOST: 'bitbucket' }, stubs });
  assert.deepEqual(argvOf(stubs.bbArgv), ['pr', 'merge', '5']);
});

// Bitbucket reports `source.commit.hash` as a 12-character short hash, and a
// caller pins the 40-character sha it read from git. The arm matches by prefix
// under the domain's `sameCommit` rule: both hex, case ignored, the shorter at
// least seven characters.
const bbPrWithHead = (hash: string) =>
  `{"id":5,"state":"OPEN","source":{"branch":{"name":"feature/x"},"commit":{"hash":"${hash}"}},"destination":{"branch":{"name":"main"}},"links":{"html":{"href":"https://example.test/pr/5"}}}`;
const bbFullSha = '66836536f8c9' + 'a'.repeat(28);

test('host: pr-merge bitbucket merges a 12-character head against the full 40-character pin', () => {
  const stubs = makeStubs({ bbJson: bbPrWithHead('66836536F8C9') });
  run(['pr-merge', '5', '--squash', '--match-head', bbFullSha],
    { env: { PLOT_HOST: 'bitbucket' }, stubs });
  assert.deepEqual(argvOf(stubs.bbArgv), ['pr', 'merge', '5', '--squash']);
});

test('host: pr-merge bitbucket refuses a 12-character head that the 40-character pin does not extend', () => {
  const stubs = makeStubs({ bbJson: bbPrWithHead('66836536f8c9') });
  const res = runAllowFail(['pr-merge', '5', '--match-head', '66836536f8c8' + 'a'.repeat(28)],
    { env: { PLOT_HOST: 'bitbucket' }, stubs });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /head-moved/);
  assert.notDeepEqual(argvOf(stubs.bbArgv)?.slice(0, 2), ['pr', 'merge'], 'the merge call must never run');
});

test('host: pr-merge bitbucket refuses a pin shorter than seven characters', () => {
  const stubs = makeStubs({ bbJson: bbPrWithHead('66836536f8c9') });
  const res = runAllowFail(['pr-merge', '5', '--match-head', '668365'],
    { env: { PLOT_HOST: 'bitbucket' }, stubs });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /head-moved/);
  assert.notDeepEqual(argvOf(stubs.bbArgv)?.slice(0, 2), ['pr', 'merge'], 'the merge call must never run');
});

// A TRANSPORT FAILURE AND A LOOKUP MISS ARE TWO ANSWERS, AND THEY USED TO BE
// ONE. Both make `gh` exit 1; before this the adapter caught both with a single
// `|| echo '{"state":"NONE"}'` and exited 0. On 2026-08-17 GitHub returned 503
// all afternoon and every branch read as having no PR — wrong in the reassuring
// direction, which is the worst one.
test('host: a transport failure exits non-zero and prints nothing on stdout', () => {
  const stubs = makeStubs({ ghFail: 'error connecting to api.github.com: 503 Service Unavailable' });
  const res = runAllowFail(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.notEqual(res.code, 0, 'a failure the adapter could not classify must not exit 0');
  assert.equal(res.stdout.trim(), '', 'stdout must be empty — a parseable NONE would be a false answer');
  assert.match(res.stderr, /503/, "the host's own words reach the caller");
});

// The PAIRING that matters: a fix that exits non-zero on "no PR found" breaks
// every caller that branches on `state`, and passes the assertion above.
test('host: a lookup miss still exits 0 with state NONE', () => {
  const stubs = makeStubs({ ghFail: 'no pull requests found for branch "feature/nope"' });
  const res = runAllowFail(['pr-state', 'feature/nope'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 0, 'a miss is an ANSWER, not a failure');
  assert.deepEqual(JSON.parse(res.stdout), {
    number: 0, state: 'NONE', draft: false, url: '', mergeCommit: '',
  });
});

// AN ABSENT CLI IS A TRANSPORT FAILURE WEARING A MISS'S WORDS. The shell says
// `bash: gh: command not found` when the binary is gone, and `is_lookup_miss`
// matched that on its bare `not found` alternative — so `pr-merged` answered
// `not-merged` where `plot-pr-merged.sh` answered `unaskable` about the same
// branch. Measured 2026-09-06 with `gh` off PATH.
//
// The DIRECTION is why it matters: `not-merged` reads to `rules/landed.ts` as
// `none` — the host spoke and said nothing merged — so `mayRemove` may permit a
// removal, where `unaskable` refuses. `plot-release-refs.sh` deletes remote refs
// on that answer and a deleted ref is not re-creatable.
test('host: an absent CLI is not a lookup miss', () => {
  const stubs = makeStubs({ ghFail: 'bash: gh: command not found' });
  const res = runAllowFail(['pr-merged', 'feature/nope'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.stdout.trim(), 'unknown', 'an absent binary cannot answer not-merged');
});

// THE DEFECT ISSUE #2825 TRACED TO. `miss_or_unknown` read empty stderr as a
// lookup miss and answered `not-merged` — so a `gh` that failed and said
// nothing at all told `plot-reap.sh` the same thing a genuine "no PR for this
// branch" would, and `--yes` deleted a branch whose host call had simply gone
// silent. `unknown` is the one answer that keeps silence from reading as
// permission.
test('host: pr-merged answers unknown, not not-merged, for empty stderr', () => {
  const stubs = makeStubs({ ghFail: '' });
  const res = runAllowFail(['pr-merged', 'feature/nope'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 0, 'unknown is an answer, not a failure');
  assert.equal(res.stdout.trim(), 'unknown', 'empty stderr is not a lookup miss');
});

// SILENCE PRINTS NOTHING (#2862). The else branch echoed `${1:+…}` to stderr,
// which wrote one empty line where the host had said nothing at all.
test('host: pr-merged writes nothing to stderr for empty stderr, and answers unknown', () => {
  const stubs = makeStubs({ ghFail: '' });
  const res = runAllowFail(['pr-merged', 'feature/nope'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.stdout.trim(), 'unknown');
  assert.equal(res.stderr, '', 'an empty host message must not become an empty stderr line');
});

// ONE PHRASE LIST (#2862). `miss_or_unknown` (pr-merged) and `is_lookup_miss`
// (pr-state) read `PR_MISS_RE`, so a miss one recognises the other recognises,
// whatever the case and whatever the caller's locale.
for (const [label, phrase, lang] of [
  ['the plain miss', 'no pull requests found for branch "feature/nope"', 'C'],
  ['a case-changed miss', 'No Pull Requests Found for branch "feature/nope"', 'C'],
  ['a miss in a localised caller', 'Could not find any pull request for branch "feature/größe"', 'de_DE.UTF-8'],
]) {
  test(`host: pr-merged and pr-state classify ${label} alike`, () => {
    const env = { PLOT_HOST: 'github', LANG: lang, LC_ALL: lang };
    const merged = runAllowFail(['pr-merged', 'feature/nope'], { env, stubs: makeStubs({ ghFail: phrase }) });
    assert.equal(merged.stdout.trim(), 'not-merged', `pr-merged must read a miss:\n${merged.stderr}`);
    const state = runAllowFail(['pr-state', 'feature/nope'], { env, stubs: makeStubs({ ghFail: phrase }) });
    assert.equal(state.code, 0, state.stderr);
    assert.equal(JSON.parse(state.stdout).state, 'NONE', 'pr-state must read the same miss');
  });
}

// `is_lookup_miss`'s bare `not found` alternative matches this message too —
// it is a repository the token cannot see, not a branch with no PR — and
// `pr-merged` must not read it as `not-merged`: that answer is what tells a
// caller the branch is safe to delete.
test('host: pr-merged answers unknown for "repository not found", not a genuine miss', () => {
  const stubs = makeStubs({ ghFail: 'GraphQL: Could not resolve to a Repository with the name \'x/y\'. (repository) HTTP 404: Not Found' });
  const res = runAllowFail(['pr-merged', 'feature/nope'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.stdout.trim(), 'unknown', '"not found" alone does not name a missing PR');
});

// THE REGRESSION GUARD: narrowing the miss phrasing must not turn a genuine
// "no PR for this branch" answer into `unknown` — that would make every
// unmerged branch unsweepable.
test('host: pr-merged still answers not-merged for a genuine PR lookup miss', () => {
  const stubs = makeStubs({ ghFail: 'no pull requests found for branch "feature/nope"' });
  const res = runAllowFail(['pr-merged', 'feature/nope'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.stdout.trim(), 'not-merged', 'a genuine miss still answers not-merged');
});

// `plot-deliver --branch <name>` delivers a plan whose slice PRs merged into an
// integration branch rather than the default branch. The slice check reads the
// PR's `mergedAt` and asks with no base filter, so such a PR reads as merged.
test('host: pr-merged reads a PR merged into an integration branch as merged, and asks with no base filter', () => {
  const stubs = makeStubs({ ghJson: JSON.stringify([
    restRow({ number: 1, merged_at: '2026-11-07T10:00:00Z', base: { ref: 'sprint/card-alignment' } }),
  ]) });
  const res = runAllowFail(['pr-merged', 'feature/one-card-grammar'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.stdout.trim(), 'merged');
  assert.deepEqual(argvOf(stubs.ghArgv), [
    'api', 'repos/{owner}/{repo}/pulls?state=all&per_page=100&page=1&head={owner}:feature/one-card-grammar', '--include',
  ]);
});

// `pr-merged-heads` sends the reaper to a weaker reading when it answers
// empty, so a silent CLI failure must fail rather than read as a lookup miss.
test('host: pr-merged-heads prints only the heads of merged PRs', () => {
  const stubs = makeStubs({ ghJson: JSON.stringify([
    restRow({ number: 2, merged_at: '2026-10-01T00:00:00Z', head: { ref: 'feature/x', sha: 'aaa111' } }),
    restRow({ number: 1, merged_at: null, head: { ref: 'feature/x', sha: 'bbb222' } }),
  ]) });
  const out = run(['pr-merged-heads', 'feature/x'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(out.trim(), 'aaa111');
  assert.deepEqual(argvOf(stubs.ghArgv), [
    'api', 'repos/{owner}/{repo}/pulls?state=all&per_page=100&page=1&head={owner}:feature/x', '--include',
  ]);
});

test('host: pr-merged-heads fails on a silent CLI failure, and answers empty on a lookup miss', () => {
  const silent = runAllowFail(['pr-merged-heads', 'feature/x'],
    { env: { PLOT_HOST: 'github' }, stubs: makeStubs({ ghFail: '' }) });
  assert.equal(silent.code, 3, 'silence is not an empty answer');
  assert.equal(silent.stdout.trim(), '');

  const miss = runAllowFail(['pr-merged-heads', 'feature/x'],
    { env: { PLOT_HOST: 'github' }, stubs: makeStubs({ ghFail: 'no pull requests found for branch "feature/x"' }) });
  assert.equal(miss.code, 0);
  assert.equal(miss.stdout.trim(), '');
});

// The branch filter is now the HOST's, via \`bb_branch_query\`'s \`q=\` — the stub
// answers as the real endpoint would, with only the asked branch's row, not a
// second branch's row this code would have to filter out itself.
test('host: pr-merged-heads on bitbucket matches the branch and reads source.commit.hash', () => {
  const stubs = makeStubs({ bbJson: JSON.stringify([
    { source: { branch: { name: 'feature/x' }, commit: { hash: 'ccc333' } } },
  ]) });
  const out = run(['pr-merged-heads', 'feature/x'], { env: { PLOT_HOST: 'bitbucket' }, stubs });
  assert.equal(out.trim(), 'ccc333');
});

// Bitbucket runs the same rule through the same helper — one place decides, so
// the two backends cannot drift into disagreeing about what silence means.
test('host: bitbucket separates the two the same way', () => {
  const miss = makeStubs({ bbFail: 'no pull requests found' });
  const missRes = runAllowFail(['pr-state', '9'], { env: { PLOT_HOST: 'bitbucket' }, stubs: miss });
  assert.equal(missRes.code, 0);
  assert.equal(JSON.parse(missRes.stdout).state, 'NONE');

  const down = makeStubs({ bbFail: 'could not resolve host: api.bitbucket.org' });
  const downRes = runAllowFail(['pr-state', '9'], { env: { PLOT_HOST: 'bitbucket' }, stubs: down });
  assert.notEqual(downRes.code, 0);
  assert.equal(downRes.stdout.trim(), '');
});

// An UNRECOGNISED message reports "cannot ask" rather than "no PR". The rule is
// an allowlist of miss-phrasings, not a blocklist of failures: a blocklist goes
// stale into SILENCE the first time the CLI rewords itself, and silence here is
// indistinguishable from a branch that genuinely has no PR.
test('host: an unrecognised failure is treated as transport, not as a miss', () => {
  const stubs = makeStubs({ ghFail: 'something nobody has seen before' });
  const res = runAllowFail(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.notEqual(res.code, 0, 'unknown failures must fail loudly, never quietly answer NONE');
});

// The THIRD case, and the one that is neither: a failure carrying no diagnostic
// at all. It reads as a miss — a transport failure is loud by nature, while
// silence is what a miss looks like through a CLI that does not explain itself.
// Asserted so the exception cannot be removed as an oversight: doing so would
// give every caller of a quiet or wrapped CLI a permanent "cannot ask".
test('host: a failure with no message at all still reads as a miss', () => {
  const stubs = makeStubs({ ghFail: '' });
  const res = runAllowFail(['pr-state', 'feature/nope'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 0);
  assert.equal(JSON.parse(res.stdout).state, 'NONE');
});

test('host: pr-state bitbucket normalizes DECLINED to CLOSED', () => {
  const stubs = makeStubs({
    bbJson: '{"id":9,"state":"DECLINED","links":{"html":{"href":"https://example.test/pr/9"}},'
      + '"destination":{"branch":{"name":"develop"}}}',
  });
  const out = JSON.parse(run(['pr-state', '9'], { env: { PLOT_HOST: 'bitbucket' }, stubs }));
  assert.deepEqual(out, {
    number: 9, state: 'CLOSED', draft: false, url: 'https://example.test/pr/9', mergeCommit: '', head: '', headSha: '', base: 'develop',
    checks: 'unknown', checksSha: '', mergeable: 'unknown', mergedAt: '',
  });
});

// Bitbucket Cloud's REST API has no field or endpoint that reports a pull
// request's merge-conflict status (measured 2026-10-20 against the PR object,
// its diffstat, and its statuses, over a sample of 20 PRs on a real repo). So
// `mergeable` is always `unknown` there, explicitly carried rather than
// omitted — a reader must not need to know that absence means unknown.
test('host: pr-state bitbucket always answers mergeable unknown, key present', () => {
  const stubs = makeStubs({
    bbJson: '{"id":9,"state":"OPEN","links":{"html":{"href":"https://example.test/pr/9"}},'
      + '"source":{"branch":{"name":"feature/y"}}}',
  });
  const out = JSON.parse(run(['pr-state', '9'], { env: { PLOT_HOST: 'bitbucket' }, stubs }));
  assert.ok('mergeable' in out, 'the key is present even though Bitbucket cannot answer it');
  assert.equal(out.mergeable, 'unknown');
});

// THE NAIVE-IMPLEMENTATION TRAP: a payload that merely LOOKS like it could
// answer mergeability (`state: MERGED`, a populated `merge_commit`) must not
// be read as a verdict. Only a real conflict-reporting endpoint — which
// Bitbucket does not have — may ever produce anything but `unknown`.
test('host: pr-state bitbucket does not infer mergeable from state or merge_commit', () => {
  const stubs = makeStubs({
    bbJson: '{"id":9,"state":"MERGED","links":{"html":{"href":"https://example.test/pr/9"}},'
      + '"merge_commit":{"hash":"abc1234"},"source":{"branch":{"name":"feature/y"}}}',
  });
  const out = JSON.parse(run(['pr-state', '9'], { env: { PLOT_HOST: 'bitbucket' }, stubs }));
  assert.equal(out.mergeable, 'unknown', 'a merged PR is not evidence of a clean merge check');
});

// --- pr-state: both arms answer with the same KEY SET ----------------------
//
// `pr-state` was the one op whose Bitbucket arm dropped a key its GitHub arm
// emits: every GitHub path carried `mergeCommit`, all four Bitbucket paths
// omitted it. `plot-reconcile-scan.sh` reads it as `.mergeCommit // empty`, and
// `jq` cannot tell an ABSENT key from an empty one — so on Bitbucket every
// delivered plan reported `no merge commit → cannot resolve`, which reads as a
// host that answered rather than an arm that never asked.
//
// THE ASSERTION IS OVER KEYS, NOT VALUES. A value test has to be told that
// `mergeCommit` should be there, which is the knowledge that went missing in
// the first place; deriving the expectation from the GitHub arm is what stops
// the next added key from drifting the same way.

// The keys a merge reads — the head and the checks read for it — are
// carried only where the host names a head. Bitbucket cannot pin a merge, so its
// arm leaves them out and a reader takes absent as not known.
const MERGE_KEYS = new Set(['headSha', 'checks', 'checksSha', 'ciChecks', 'checkRuns']);
const keysOf = (json: string) => Object.keys(JSON.parse(json)).filter((k) => !MERGE_KEYS.has(k)).sort();

test('host: pr-state returns the same key set on both backends — merged PR', () => {
  const gh = makeStubs({
    ghJson: '{"number":7,"state":"MERGED","isDraft":false,"url":"https://example.test/pr/7",'
      + '"mergeCommit":{"oid":"abc1234"}}',
  });
  const bb = makeStubs({
    bbJson: '{"id":7,"state":"MERGED","links":{"html":{"href":"https://example.test/pr/7"}},'
      + '"merge_commit":{"hash":"def5678"}}',
  });
  const ghOut = run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs: gh });
  const bbOut = run(['pr-state', '7'], { env: { PLOT_HOST: 'bitbucket' }, stubs: bb });

  assert.deepEqual(keysOf(bbOut), keysOf(ghOut),
    'a caller reading .mergeCommit must not be able to tell the backends apart');
  assert.equal(JSON.parse(ghOut).mergeCommit, 'abc1234');
  assert.equal(JSON.parse(bbOut).mergeCommit, 'def5678',
    'Bitbucket names it merge_commit.hash, in the payload already fetched');
});

// The UNMERGED half of the contract: `""`, never absent and never null. This is
// the value `plot-reconcile-scan.sh` treats as "no merge commit" — the same
// word the GitHub arm gives for an open PR.
test('host: pr-state bitbucket gives mergeCommit "" for an unmerged PR', () => {
  const stubs = makeStubs({
    bbJson: '{"id":4,"state":"OPEN","links":{"html":{"href":"https://example.test/pr/4"}}}',
  });
  const out = JSON.parse(run(['pr-state', '4'], { env: { PLOT_HOST: 'bitbucket' }, stubs }));
  assert.equal(out.mergeCommit, '', 'an open PR has no merge commit, and says so with ""');
  assert.ok('mergeCommit' in out, 'the key is present even when the value is empty');
});

// The NUMERIC-MISS path. `host_miss_or_fail` prints a literal, and the literal
// is a fourth copy of the shape — so it gets its own assertion rather than
// riding on the success path's.
test('host: pr-state bitbucket numeric miss carries mergeCommit too', () => {
  const stubs = makeStubs({ bbFail: 'no pull requests found' });
  const res = runAllowFail(['pr-state', '9'], { env: { PLOT_HOST: 'bitbucket' }, stubs });
  assert.equal(res.code, 0);
  assert.deepEqual(JSON.parse(res.stdout), {
    number: 0, state: 'NONE', draft: false, url: '', mergeCommit: '',
  });
});

// `gh pr create` spends GraphQL. On 2026-11-13 it failed three times at 0 of
// 5000 GraphQL while REST held more than 4600 of 5000, so the GitHub arm opens
// the PR with `POST pulls` and prints its `html_url`, the line every caller
// reads. The owner/repo is the origin remote's, never `{owner}/{repo}`.
const originSlug = execFileSync(realGit, ['config', '--get', 'remote.origin.url'], { encoding: 'utf8' })
  .trim().replace(/\.git\/?$/, '').replace(/^.*[:/]([^/:]+\/[^/:]+)$/, '$1');

test('host: pr-create github opens the PR over REST with every field and prints its html_url', () => {
  const stubs = makeStubs({ ghJson: '{"number":42,"html_url":"https://github.com/o/r/pull/42"}' });
  const out = run(['pr-create', '--title', 'T', '--body', 'B `x`\nline two', '--base', 'main', '--head', 'feature/x'],
    { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(out, 'https://github.com/o/r/pull/42\n', 'the URL is the whole of stdout, as `gh pr create` printed it');
  assert.deepEqual(argvOf(stubs.ghArgv), [
    'api', '-X', 'POST', `repos/${originSlug}/pulls`,
    '-f', 'title=T', '-f', 'head=feature/x', '-f', 'base=main', '-f', 'body=B `x`', 'line two', '-F', 'draft=false',
    '--include',
  ]);
  assert.ok(!argvOf(stubs.ghArgv).includes('pr'), '`gh pr create` is GraphQL and must never run');
});

test('host: pr-create github sends --draft as the boolean draft=true', () => {
  const stubs = makeStubs({ ghJson: '{"html_url":"https://github.com/o/r/pull/43"}' });
  const out = run(['pr-create', '--title', 'T', '--body', 'B', '--base', 'main', '--head', 'feature/x', '--draft'],
    { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(out.trim(), 'https://github.com/o/r/pull/43');
  const argv = argvOf(stubs.ghArgv);
  assert.equal(argv[argv.indexOf('-F') + 1], 'draft=true');
});

test('host: pr-create github fills a missing --base from default-branch and a missing --head from the current branch', () => {
  const stubs = makeStubs({ ghJson: '{"html_url":"https://github.com/o/r/pull/44"}' });
  const repo = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-create-')));
  execFileSync(realGit, ['init', '-q', '-b', 'feature/here', repo]);
  execFileSync(realGit, ['-C', repo, 'remote', 'add', 'origin', 'git@github.com:acme/widgets.git']);
  writeFileSync(path.join(stubs.dir, 'gh'),
    `#!/usr/bin/env bash\nif [ "$1" = repo ]; then echo trunk; exit 0; fi\nprintf '%s\\n' "$@" > "${stubs.ghArgv}"\n` +
    `printf '%s' '{"html_url":"https://github.com/o/r/pull/44"}'\n`);
  const res = spawnSync('bash', [adapter, 'pr-create', '--title', 'T', '--body', 'B'], {
    cwd: repo, encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, ...budgetEnvFor(stubs), PLOT_HOST: 'github' },
  });
  assert.equal(res.status, 0, res.stderr);
  const argv = argvOf(stubs.ghArgv);
  assert.equal(argv[3], 'repos/acme/widgets/pulls', 'the origin remote names the repository');
  assert.ok(argv.includes('head=feature/here'), argv.join(' '));
  assert.ok(argv.includes('base=trunk'), argv.join(' '));
});

test('host: pr-create github exits non-zero with the host\'s words and prints no URL when the POST fails', () => {
  const stubs = makeStubs({ ghFail: 'gh: Validation Failed: A pull request already exists for o:feature/x. (HTTP 422)' });
  const res = runAllowFail(['pr-create', '--title', 'T', '--body', 'B', '--base', 'main', '--head', 'feature/x'],
    { env: { PLOT_HOST: 'github' }, stubs });
  assert.notEqual(res.code, 0);
  assert.equal(res.stdout, '', 'a failed create prints no URL');
  assert.match(res.stderr, /A pull request already exists/);
});

test('host: pr-create bitbucket uses bb with same surface', () => {
  const stubs = makeStubs();
  run(['pr-create', '--title', 'T', '--draft'], { env: { PLOT_HOST: 'bitbucket' }, stubs });
  assert.deepEqual(argvOf(stubs.bbArgv), ['pr', 'create', '--title', 'T', '--body', '', '--draft']);
});

test('host: pr-merge github defaults to a merge commit, maps --squash, and deletes the branch with its own DELETE', () => {
  const sha = 'a'.repeat(40);
  const stubs = makeMergerStubs();
  const log = mergeGhStub(stubs);
  run(['pr-merge', '5', '--squash', '--delete-branch', '--match-head', sha], { env: { PLOT_HOST: 'github', ...stubs.env }, stubs });
  const calls = mergeCallsOf(log);
  assert.equal(calls[0], `api -X PUT repos/{owner}/{repo}/pulls/5/merge -f merge_method=squash -f sha=${sha}`);
  assert.equal(calls.at(-1), 'api -X DELETE repos/{owner}/{repo}/git/refs/heads/feature/x');
  assert.equal(calls.length, 3, 'the PUT, the head-ref read and the DELETE');
  const plain = makeMergerStubs();
  const plainLog = mergeGhStub(plain);
  run(['pr-merge', '5', '--match-head', sha], { env: { PLOT_HOST: 'github', ...plain.env }, stubs: plain });
  assert.deepEqual(mergeCallsOf(plainLog), [`api -X PUT repos/{owner}/{repo}/pulls/5/merge -f merge_method=merge -f sha=${sha}`]);
});

// THE BRANCH DELETE IS CLEANUP AFTER A MERGE THAT LANDED. A failure warns once
// and exits 0, because failing here would tell a caller the merge did not happen.
test('host: pr-merge github warns and exits 0 when the branch delete fails after the merge', () => {
  const stubs = makeMergerStubs();
  const log = mergeGhStub(stubs, { del: 'fail' });
  const res = runAllowFail(['pr-merge', '5', '--delete-branch', '--match-head', 'a'.repeat(40)], { env: { PLOT_HOST: 'github', ...stubs.env }, stubs });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.stderr.split('\n').filter((line) => line.includes('was not deleted')).length, 1);
  assert.ok(mergeCallsOf(log).some((line) => line.startsWith('api -X DELETE ')), 'the DELETE was attempted');
});

// THE NAIVE FIX ONLY CHECKS THE EXIT CODE. A implementation that calls `gh pr
// merge` first and fails afterwards would also exit 1 here — the merge already
// happened by the time the failure is reported. Asserting `argvOf` is null
// proves `gh` was never invoked, which is the actual bug (#1730: merged four
// seconds after opening because no pin was sent).
test('host: pr-merge github refuses with no --match-head, and calls no gh', () => {
  const stubs = makeStubs();
  const res = runAllowFail(['pr-merge', '5'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /--match-head/);
  assert.equal(argvOf(stubs.ghArgv), null, 'nothing reached gh');
});

// Bitbucket's merge endpoint takes no head precondition, so an unpinned call
// has no way to know the head it is about to merge still matches what the
// caller last read — the same gap #1730 found on GitHub, closed there by the
// --match-head-commit refusal above. Asserting argvOf is null (not just the
// exit code) proves bb was never invoked, matching the github refusal test.
test('host: pr-merge bitbucket refuses with no --match-head, and calls no bb', () => {
  const stubs = makeStubs();
  const res = runAllowFail(['pr-merge', '5', '--squash', '--delete-branch'],
    { env: { PLOT_HOST: 'bitbucket' }, stubs });
  assert.equal(res.code, 1);
  assert.match(res.stderr, /--match-head/);
  assert.equal(argvOf(stubs.bbArgv), null, 'nothing reached bb');
});

test('host: pr-list bitbucket flattens to number/title/state/head/headSha/draft', () => {
  const stubs = makeStubs({
    bbJson: '[{"id":3,"title":"A","state":"OPEN","draft":true,"source":{"branch":{"name":"feature/a"},"commit":{"hash":"0123456789ab"}}}]',
  });
  const out = JSON.parse(run(['pr-list'], { env: { PLOT_HOST: 'bitbucket' }, stubs }));
  // `author` is `""` where the host names none; this payload carries no author.
  assert.deepEqual(out, {
    number: 3, title: 'A', state: 'OPEN', head: 'feature/a', draft: true, url: '', updatedAt: '',
    headSha: '0123456789ab', mergedAt: '', author: '', base: '',
  });
  assert.deepEqual(argvOf(stubs.bbArgv), ['api', `/repositories/{ws}/{repo}/pullrequests?state=OPEN&pagelen=50&fields=${BB_FIELDS}`]);
});

test('host: pr-state lookup miss yields state NONE, exit 0', () => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-')));
  writeFileSync(path.join(dir, 'gh'), '#!/usr/bin/env bash\nexit 1\n');
  chmodSync(path.join(dir, 'gh'), 0o755);
  const out = JSON.parse(execFileSync('bash', [adapter, 'pr-state', 'feature/nope'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  }));
  assert.equal(out.state, 'NONE');
});

test('host: a spawn that spreads process.env alone writes the file\'s own budget record, never HOME\'s', () => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-')));
  const home = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-home-')));
  writeFileSync(path.join(dir, 'gh'), '#!/usr/bin/env bash\nexit 1\n');
  chmodSync(path.join(dir, 'gh'), 0o755);
  execFileSync('bash', [adapter, 'pr-state', 'feature/nope'], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, PATH: `${dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(existsSync(path.join(home, '.plot', 'state', 'budget.tsv')), false);
  assert.ok(existsSync(path.join(process.env.PLOT_BUDGET_HOME, 'budget.tsv')));
});

test('host: invalid PLOT_HOST exits nonzero without calling either CLI', () => {
  const stubs = makeStubs();
  assert.throws(() =>
    run(['pr-state', '7'], { env: { PLOT_HOST: 'gitlab' }, stubs }));
  assert.equal(argvOf(stubs.ghArgv), null);
  assert.equal(argvOf(stubs.bbArgv), null);
});

test('host: Git host config key resolves the backend (bb alias too)', () => {
  const stubs = makeStubs();
  // config comes from a CLAUDE.md ## Plot Config in cwd
  const repo = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-cfg-')));
  writeFileSync(path.join(repo, 'CLAUDE.md'),
    '## Plot Config\n\n- **Git host:** bitbucket\n');
  const out = execFileSync('bash', [adapter, 'backend'], {
    cwd: repo, encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: '' },
  });
  assert.equal(out.trim(), 'bitbucket');
});

test('host: bb pr-state by branch resolves via pr-list filter (hit and miss)', () => {
  const stubs = makeStubs({
    bbJson: '[{"id":4,"state":"OPEN","source":{"branch":{"name":"feature/a"}},"destination":{"branch":{"name":"main"}},"links":{"html":{"href":"https://example.test/pr/4"}}}]',
  });
  const hit = JSON.parse(run(['pr-state', 'feature/a'], { env: { PLOT_HOST: 'bitbucket' }, stubs }));
  assert.deepEqual(hit, {
    number: 4, state: 'OPEN', draft: false, url: 'https://example.test/pr/4', mergeCommit: '', head: 'feature/a', headSha: '', base: 'main',
    checks: 'unknown', checksSha: '', mergeable: 'unknown', mergeableReason: 'no head commit for this pull request', mergedAt: '',
  });
  // NOT `--state all`: bb has no such state. See the strict-stub tests below.
  assert.ok(
    argvOf(stubs.bbArgv).every((a) => a !== 'all'),
    'pr-state must not send GitHub\'s `all` to bb',
  );
  // The branch is now part of the REQUEST (`q=` filters on it), so a stub that
  // answers every call identically cannot express a miss — the real endpoint
  // would answer a different branch with no rows. A fresh stub with an empty
  // page stands in for that.
  const missStubs = makeStubs({ bbJson: '[]' });
  const miss = JSON.parse(run(['pr-state', 'feature/nope'], { env: { PLOT_HOST: 'bitbucket' }, stubs: missStubs }));
  assert.equal(miss.state, 'NONE');
});

// `gh pr edit` spends GraphQL. On 2026-11-14 `pr-body` failed twice with
// "GraphQL: API rate limit already exceeded" while REST held budget, so the
// GitHub arm replaces the body with `PATCH pulls/<n>`, as `pr-create` posts.
test('host: pr-body github replaces the body over REST and prints its html_url', () => {
  const stubs = makeStubs({ ghJson: '{"number":4,"html_url":"https://github.com/o/r/pull/4"}' });
  const out = run(['pr-body', '4', '--body', 'new `text`\nline two'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(out, 'https://github.com/o/r/pull/4\n');
  assert.deepEqual(argvOf(stubs.ghArgv),
    ['api', '-X', 'PATCH', `repos/${originSlug}/pulls/4`, '-f', 'body=new `text`', 'line two', '--include']);
  assert.ok(!argvOf(stubs.ghArgv).includes('edit'), '`gh pr edit` is GraphQL and must never run');
});

test('host: pr-body github exits non-zero with the host\'s words when the PATCH fails', () => {
  const stubs = makeStubs({ ghFail: 'gh: Not Found (HTTP 404)' });
  const res = runAllowFail(['pr-body', '4', '--body', 'B'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.notEqual(res.code, 0);
  assert.equal(res.stdout, '');
  assert.match(res.stderr, /Not Found/);
});

test('host: pr-body bitbucket maps to bb pr edit --body', () => {
  const stubs = makeStubs();
  run(['pr-body', '4', '--body', 'new text'], { env: { PLOT_HOST: 'bitbucket' }, stubs });
  assert.deepEqual(argvOf(stubs.bbArgv), ['pr', 'edit', '4', '--body', 'new text']);
});

test('host: pr-body with no flag prints the body, over REST on github and from description on bitbucket', () => {
  const gh = makeStubs({ ghJson: '{"number":4,"body":"why `this` branch\\nline two"}' });
  assert.equal(run(['pr-body', '4'], { env: { PLOT_HOST: 'github' }, stubs: gh }), 'why `this` branch\nline two\n');
  assert.deepEqual(argvOf(gh.ghArgv), ['api', `repos/${originSlug}/pulls/4`, '--include']);
  const empty = makeStubs({ ghJson: '{"number":4,"body":null}' });
  assert.equal(run(['pr-body', '4'], { env: { PLOT_HOST: 'github' }, stubs: empty }), '\n');
  const bb = makeStubs({ bbJson: '{"id":4,"description":"bb text"}' });
  assert.equal(run(['pr-body', '4'], { env: { PLOT_HOST: 'bitbucket' }, stubs: bb }), 'bb text\n');
  assert.deepEqual(argvOf(bb.bbArgv), ['pr', 'view', '4', '--json']);
});

test('host: pr-body read exits non-zero with the host\'s words when the GET fails', () => {
  const stubs = makeStubs({ ghFail: 'gh: Not Found (HTTP 404)' });
  const res = runAllowFail(['pr-body', '4'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.notEqual(res.code, 0);
  assert.match(res.stderr, /Not Found/);
});

// A long inline `--body` was refused by a hook for agents in isolated
// worktrees, so both body-writing ops read the body from a file as well.
test('host: pr-body and pr-create read --body-file as the body', () => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-body-file-')));
  const file = path.join(dir, 'body.md');
  writeFileSync(file, 'from `file`\nline two\n');
  const bodyStubs = makeStubs({ ghJson: '{"html_url":"https://github.com/o/r/pull/4"}' });
  run(['pr-body', '4', '--body-file', file], { env: { PLOT_HOST: 'github' }, stubs: bodyStubs });
  assert.ok(argvOf(bodyStubs.ghArgv).includes('body=from `file`'), argvOf(bodyStubs.ghArgv).join(' '));
  const createStubs = makeStubs({ ghJson: '{"html_url":"https://github.com/o/r/pull/5"}' });
  run(['pr-create', '--title', 'T', '--body-file', file, '--base', 'main', '--head', 'feature/x'],
    { env: { PLOT_HOST: 'github' }, stubs: createStubs });
  assert.ok(argvOf(createStubs.ghArgv).includes('body=from `file`'), argvOf(createStubs.ghArgv).join(' '));
  const bbStubs = makeStubs();
  run(['pr-body', '4', '--body-file', file], { env: { PLOT_HOST: 'bitbucket' }, stubs: bbStubs });
  assert.deepEqual(argvOf(bbStubs.bbArgv), ['pr', 'edit', '4', '--body', 'from `file`', 'line two']);
});

test('host: an unreadable --body-file refuses and calls no host', () => {
  for (const args of [['pr-body', '4'], ['pr-create', '--title', 'T', '--base', 'main', '--head', 'feature/x']]) {
    const stubs = makeStubs({ ghJson: '{"html_url":"x"}' });
    const res = runAllowFail([...args, '--body-file', '/nonexistent/plot-body.md'], { env: { PLOT_HOST: 'github' }, stubs });
    assert.notEqual(res.code, 0, args[0]);
    assert.match(res.stderr, /cannot read \/nonexistent\/plot-body\.md/, args[0]);
    assert.ok(!existsSync(stubs.ghArgv), `${args[0]} called the host`);
  }
});

// `bb pr update --ready` does not exist on any shipped bb version (#3089);
// `bb pr edit <n> --ready` does. A stub that exits 1 on `pr update` and 0 on
// `pr edit <n> --ready` proves the adapter sends the call that works, not
// just that it sends a well-formed one.
test('host: pr-ready maps to bb pr edit <n> --ready, not bb pr update', () => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-pr-ready-')));
  offlineGit(dir);
  const argvFile = path.join(dir, 'bb.argv');
  writeFileSync(path.join(dir, 'bb'), `#!/usr/bin/env bash
printf '%s\\n' "$@" > "${argvFile}"
if [[ "$1" == "pr" && "$2" == "update" ]]; then
  echo "unknown pr command: update" >&2
  exit 1
fi
exit 0
`);
  chmodSync(path.join(dir, 'bb'), 0o755);
  const stubs = { dir, bbArgv: argvFile };
  const res = execFileSync('bash', [adapter, 'pr-ready', '4'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res, '');
  assert.deepEqual(argvOf(stubs.bbArgv), ['pr', 'edit', '4', '--ready']);
});

test('host: pr-close maps to gh pr close on github and bb pr close on bitbucket', () => {
  const gh = makeStubs();
  run(['pr-close', '4'], { env: { PLOT_HOST: 'github' }, stubs: gh });
  assert.deepEqual(argvOf(gh.ghArgv), ['pr', 'close', '4']);
  const bb = makeStubs();
  run(['pr-close', '4'], { env: { PLOT_HOST: 'bitbucket' }, stubs: bb });
  assert.deepEqual(argvOf(bb.bbArgv), ['pr', 'close', '4']);
});

// --- pr-list --rich: check state for the agent view ------------------------
//
// The board needs to tell "a person is the blocker" from "a machine is busy".
// That distinction lives entirely in how the rollup is collapsed, so it is
// pinned here rather than in the board: the adapter is the one place that
// talks to the host (Principle 3), and a board that guessed would be wrong on
// a different host.

const richGh = (rollup: string, extra = '', merge = '') =>
  `[{"number":7,"title":"T","state":"OPEN","headRefName":"feature/x","isDraft":false,` +
  `"statusCheckRollup":${rollup},"reviewDecision":${extra || '""'},` +
  `${merge || '"mergeable":"MERGEABLE","mergeStateStatus":"CLEAN"'}}]`;

test('host: pr-list --rich reports an EMPTY rollup as none, not green', () => {
  // The case that motivated the field: GitHub starts no workflows for bot PRs
  // until a human approves the run. "none" says a person is the blocker;
  // "green" would claim a passing CI that never ran.
  const stubs = makeStubs({ ghJson: richGh('[]') });
  const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(out.checks, 'none');
});

test('host: a RUNNING check reports pending, not green', () => {
  // The defect this replaces, and it pointed the reassuring way: GitHub sends
  // `conclusion: ""` for a check still running — an EMPTY STRING, not null —
  // and the reader was `(.conclusion // .state)`. jq's `//` substitutes only
  // null and false, so `$c` stayed `""`, matched none of the three tests, and
  // fell through to `green`.
  //
  // A running CI therefore read as a passed CI, permanently: measured on the
  // release PR while its `validate` job was in progress. WAITING ON A MACHINE
  // was empty for the same reason, every time it was looked at.
  //
  // The field is `status` besides — `state` never existed on a rollup entry, so
  // the fallback pointed nowhere even when it fired.
  const running = '[{"name":"validate","conclusion":"","status":"IN_PROGRESS"}]';
  const stubs = makeStubs({ ghJson: richGh(running) });
  const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(out.checks, 'pending');
});

test('host: an empty conclusion on a CONCLUDED check still reads its status', () => {
  // The pairing: a fix that simply preferred `.status` would report every
  // finished check by the word GitHub uses for its lifecycle (`COMPLETED`)
  // rather than by its outcome, turning failures green. The conclusion wins
  // wherever it says anything.
  const failed = '[{"name":"validate","conclusion":"FAILURE","status":"COMPLETED"}]';
  const stubs = makeStubs({ ghJson: richGh(failed) });
  const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(out.checks, 'failing');
});

test('host: pr-list --rich collapses the rollup to one of four states', () => {
  const cases = [
    ['[{"conclusion":"SUCCESS"}]', 'green'],
    ['[{"conclusion":null,"state":"PENDING"}]', 'pending'],
    ['[{"conclusion":null,"state":"IN_PROGRESS"}]', 'pending'],
    ['[{"conclusion":"FAILURE"}]', 'failing'],
  ];
  for (const [rollup, expected] of cases) {
    const stubs = makeStubs({ ghJson: richGh(rollup) });
    const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs }));
    assert.equal(out.checks, expected, `${rollup} must read as ${expected}`);
  }
});

test('host: one red check among green ones counts red, not pending', () => {
  const stubs = makeStubs({
    ghJson: richGh('[{"conclusion":"SUCCESS"},{"conclusion":"FAILURE"},{"conclusion":null,"state":"PENDING"}]'),
  });
  const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(out.checks, 'failing',
    'a failure anywhere outranks both green and still-running siblings');
});

test('host: ACTION_REQUIRED is failing, not pending — a human is the blocker', () => {
  // The same situation as an empty rollup seen from the other side: the run
  // exists but waits on a person. Calling it "pending" would file it under
  // "waiting on a machine", where nobody looks.
  const stubs = makeStubs({ ghJson: richGh('[{"conclusion":null,"state":"ACTION_REQUIRED"}]') });
  const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(out.checks, 'failing');
});

test('host: pr-list --rich carries review state without interpreting it', () => {
  const stubs = makeStubs({ ghJson: richGh('[{"conclusion":"SUCCESS"}]', '"APPROVED"') });
  const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(out.review, 'APPROVED');
  assert.equal(out.checks, 'green', 'review state must not affect the check verdict');

  // A repo that does not review through the host emits "" — informational, and
  // no consumer may turn it into a gate. Approved is approved either way.
  const none = makeStubs({ ghJson: richGh('[{"conclusion":"SUCCESS"}]', 'null') });
  const out2 = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs: none }));
  assert.equal(out2.review, '');
});

test('host: bitbucket --rich says unknown rather than inventing a verdict', () => {
  // `bb pr list` carries no check rollup. An honest gap beats a guess: the
  // consumer renders "unavailable", never green.
  const stubs = makeStubs({
    bbJson: '[{"id":9,"title":"T","state":"OPEN","source":{"branch":{"name":"feature/y"}}}]',
  });
  const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'bitbucket' }, stubs }));
  assert.equal(out.checks, 'unknown');
  assert.equal(out.head, 'feature/y', 'the plain fields still normalize');
});

// --- pr-list --rich: mergeability, so `conflicts` is not `no checks` --------
//
// The distinction the board could not draw. GitHub starts no workflow for a PR
// that does not merge cleanly, so a conflicting PR reports an EMPTY rollup —
// `checks:"none"`, exactly like a bot PR whose run awaits a human click. One
// wants a rebase, the other a click, and `checks` alone cannot say which.
// Measured live on PR #149 and PR #160.

test('host: pr-list --rich reports CONFLICTING mergeability', () => {
  // The live shape from PR #149 and #160: mergeable=CONFLICTING,
  // mergeStateStatus=DIRTY, and a genuinely EMPTY rollup — GitHub does not
  // start CI for a conflicting PR. `checks` alone reads this as "none".
  const stubs = makeStubs({
    ghJson: richGh('[]', '', '"mergeable":"CONFLICTING","mergeStateStatus":"DIRTY"'),
  });
  const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(out.mergeable, 'conflicting');
  assert.equal(out.checks, 'none',
    'checks stays honest about the empty rollup — mergeable is the field that says why');
});

test('host: a clean PR reports mergeable, and a conflict is not implied by an empty rollup', () => {
  // The pairing that matters: if every empty rollup reported `conflicting`,
  // the fix would be the same defect mirrored — a workflow awaiting a human
  // click would be sent for a rebase it does not need.
  const stubs = makeStubs({ ghJson: richGh('[]') });
  const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(out.checks, 'none');
  assert.equal(out.mergeable, 'mergeable',
    'an empty rollup on a cleanly-merging branch is not a conflict');
});

test('host: mergeability GitHub has not computed yet is unknown, not clean', () => {
  // GitHub computes mergeability lazily: a PR opened seconds ago legitimately
  // reports UNKNOWN. Absent is not false — reading it as clean would claim a
  // merge nobody has tested.
  const stubs = makeStubs({
    ghJson: richGh('[{"conclusion":"SUCCESS"}]', '', '"mergeable":"UNKNOWN","mergeStateStatus":"UNKNOWN"'),
  });
  const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(out.mergeable, 'unknown');
});

test('host: DIRTY corroborates a conflict even where mergeable does not say so', () => {
  // `mergeStateStatus` needs a scope some tokens lack, so it is consulted to
  // CORROBORATE and never to overrule. Where it IS present and says DIRTY, the
  // conflict is real regardless of what the lazier field has computed.
  const stubs = makeStubs({
    ghJson: richGh('[]', '', '"mergeable":"UNKNOWN","mergeStateStatus":"DIRTY"'),
  });
  const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(out.mergeable, 'conflicting');
});

test('host: bitbucket reports unknown mergeability rather than claiming clean', () => {
  // The precedent two lines away in the adapter: `bb pr list` carries no
  // mergeability verdict, and the honest answer is that it cannot say. A
  // consumer must never render this as clean.
  const stubs = makeStubs({
    bbJson: '[{"id":9,"title":"T","state":"OPEN","source":{"branch":{"name":"feature/y"}}}]',
  });
  const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'bitbucket' }, stubs }));
  assert.equal(out.mergeable, 'unknown');
});

test('host: pr-list without --rich carries no verdict, and never invents one', () => {
  // THIS ASSERTED FIVE KEYS UNTIL 2026-10-02, and the contract genuinely
  // changed: `--rich-open`'s terminal rows come through this arm, and a terminal
  // row must carry every field a rich row carries. So `draft`, `url` and
  // `updatedAt` are asked here too.
  //
  // WHAT IT STILL GUARANTEES IS THE EXPENSIVE HALF. The point of the plain arm
  // is that it asks the host for no VERDICT — `statusCheckRollup` is the per-row
  // resolution that cost 36 s of a 43 s full read, and `mergeable` and
  // `reviewDecision` ride with it. The three fields added are scalar columns on
  // the PR node: measured 2026-09-21, `number,updatedAt` over 937 PRs is
  // 4715 ms against 5417 ms for the base fields and 18 842 ms for the rollup.
  //
  // THE ASSERTION IS THEREFORE ABOUT WHAT IS ABSENT, not about a key count. An
  // added field cannot break a caller that reads fields by name; a verdict
  // appearing here would mean the cheap call had quietly become the dear one.
  const stubs = makeStubs({ ghJson: richGh('[{"conclusion":"SUCCESS"}]') });
  const out = JSON.parse(run(['pr-list'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.deepEqual(Object.keys(out).sort(),
    ['author', 'base', 'draft', 'head', 'headSha', 'mergedAt', 'number', 'state', 'title', 'updatedAt', 'url']);
  // `headSha` and `mergedAt` are scalar columns too, and `""` where the host omits them.
  // NO VERDICT, AND ABSENT RATHER THAN `unknown`: this arm did not ask, and a
  // word here would be a claim. `--rich-open` fills them in as `unknown` for
  // the rows it emits, which is a different statement made one layer up.
  for (const verdict of ['checks', 'mergeable', 'review', 'failing_checks']) {
    assert.ok(!(verdict in out), `the plain arm asks no verdict: ${verdict}`);
  }
  // The fields every existing caller already read are untouched.
  assert.equal(out.number, 7);
  assert.equal(out.head, 'feature/x');
  assert.equal(out.state, 'OPEN');
});

test('host: pr-list --rich names WHICH checks failed', () => {
  // `checks:"failing"` names a symptom and withholds which machine produced it.
  // On 2026-08-17 a markdown-only branch failed `validate` because the
  // Playwright CDN answered 403, and reaching that sentence took ten minutes of
  // opening logs — from a payload that already held the check name.
  //
  // The names come from the SAME response `checks` is computed from: no extra
  // call, no new permission, just a field that was being thrown away.
  const stubs = makeStubs({
    ghJson: JSON.stringify([{
      number: 5, title: 't', state: 'OPEN', headRefName: 'feature/x', isDraft: false,
      statusCheckRollup: [
        { name: 'validate', conclusion: 'FAILURE' },
        { name: 'lint', conclusion: 'SUCCESS' },
      ],
      mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: null,
      url: 'https://example.test/pr/5',
    }]),
  });
  const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(out.checks, 'failing');
  assert.deepEqual(out.failing_checks, ['validate']);
});

test('host: pr-list --rich reports no names when nothing failed', () => {
  // [] here means *nothing failed*, and `checks` says so too. The two fields
  // answer different questions and must be read together — an empty list is
  // never on its own a claim that the branch is green.
  const stubs = makeStubs({
    ghJson: JSON.stringify([{
      number: 6, title: 't', state: 'OPEN', headRefName: 'feature/y', isDraft: false,
      statusCheckRollup: [{ name: 'validate', conclusion: 'SUCCESS' }],
      mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: null,
      url: 'https://example.test/pr/6',
    }]),
  });
  const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(out.checks, 'green');
  assert.deepEqual(out.failing_checks, []);
});

test('host: pr-list --rich on bitbucket reports no names rather than inventing them', () => {
  // Bitbucket carries no check rollup at all, so `checks` is already `unknown`.
  // An honest gap beats an invented answer, and [] must render as *unavailable*
  // rather than as *nothing failed*.
  const stubs = makeStubs({
    bbJson: JSON.stringify([{
      id: 3, title: 't', state: 'OPEN', source: { branch: { name: 'feature/z' } },
      links: { html: { href: 'https://example.test/pr/3' } },
    }]),
  });
  const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'bitbucket' }, stubs }));
  assert.equal(out.checks, 'unknown');
  assert.deepEqual(out.failing_checks, []);
});

// --- runs / run-for-sha: dispatched on the CI system ----------------------
//
// Both arms gated on `be` — the GIT HOST — until 2026-09-08. `CI` and
// `Git host` are independent `## Plot Config` keys, so that gate answered a
// question nobody asked: a Bitbucket team building on Jenkins got silence, and
// a GitHub team building on Jenkins got GitHub Actions runs for a repository
// whose CI is not GitHub Actions. These tests pin the dispatch, and pin that a
// backend with no arm exits 4 rather than printing an empty list.
//
// EVERY `runs` TEST NOW DECLARES `PLOT_CI`. That is the change of contract, not
// test noise: the op reads the CI key, and a repository that declares none is
// answering a different question from one whose CI holds no runs.

test('host: runs reports a branch OWN recent runs, newest first', () => {
  // The third line of the evidence a failing check is reported with. What
  // proved the 2026-08-17 `403` transient was the history — the same branch had
  // been green two minutes earlier — and a real failure presents identically,
  // which is exactly why this reports and never concludes.
  const stubs = makeStubs({
    ghJson: JSON.stringify([
      { workflowName: 'CI', conclusion: 'failure', status: 'completed', startedAt: '2026-08-17T10:19:00Z', url: 'u2' },
      { workflowName: 'CI', conclusion: 'success', status: 'completed', startedAt: '2026-08-17T10:17:00Z', url: 'u1' },
    ]),
  });
  const out = run(['runs', 'feature/x', '--limit', '2'],
    { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs })
    .trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(out.map((r) => r.conclusion), ['failure', 'success']);
  assert.equal(out[0].startedAt, '2026-08-17T10:19:00Z');
  assert.deepEqual(argvOf(stubs.ghArgv), [
    'run', 'list', '--branch', 'feature/x', '--limit', '2',
    '--json', 'workflowName,conclusion,status,startedAt,url',
  ]);
});

test('host: runs reports an in-flight run by its status, never as a conclusion', () => {
  // A run still going has no conclusion. Reporting "" would read as a verdict
  // nobody reached; the status is what is true about it.
  const stubs = makeStubs({
    ghJson: JSON.stringify([
      { workflowName: 'CI', conclusion: null, status: 'in_progress', startedAt: '2026-08-17T10:20:00Z', url: 'u3' },
    ]),
  });
  const out = JSON.parse(run(['runs', 'feature/x'],
    { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs }).trim());
  assert.equal(out.conclusion, 'in_progress');
});

test('host: runs matches a github-actions arm carrying a trailing note', () => {
  // ALL FOUR CALL SITES HAD THE BUG, not three. This arm matched a bare
  // `github-actions)` and missed `github-actions (see …)` exactly as the
  // Jenkins arms missed theirs — this repository escaped only because it writes
  // the word alone. So the GitHub arm moves with the others rather than being
  // left as the one that appeared to work.
  const stubs = makeStubs({
    ghJson: JSON.stringify([
      { workflowName: 'CI', conclusion: 'success', status: 'completed', startedAt: '2026-09-09T10:00:00Z', url: 'u1' },
    ]),
  });
  const out = JSON.parse(run(['runs', 'feature/x'], {
    env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions (see .github/workflows/ci.yml)' },
    stubs,
  }).trim());
  assert.equal(out.conclusion, 'success');
  assert.ok(argvOf(stubs.ghArgv), 'the arm ran — gh was asked');
});

test('host: runs reaches the jenkins arm through a prose CI value', () => {
  // The Jenkins arm reports one state per branch as a history of one. What is
  // asserted here is that a prose `CI:` value REACHES it at all — before the
  // scheme split it fell past every arm and printed nothing, which reads as a
  // branch that has never run.
  const stubs = makeStubs();
  const res = runAllowFail(['runs', 'feature/x'], {
    env: {
      PLOT_HOST: 'github',
      PLOT_CI: 'Jenkins at `jenkins.example.com`',
      JENKINS_INSTANCE: '',
    },
    stubs,
  });
  assert.notEqual(res.code, 0, 'the jenkins arm was reached, and it refuses without an instance');
  assert.doesNotMatch(res.stderr, /github-actions/, 'it did not fall through to the GitHub arm');
});

test('host: run-for-sha reaches the jenkins arm through a prose CI value', () => {
  // THE CLAIM IS THE ROUTING, and it is unchanged: a prose `CI:` value must
  // still land in the jenkins arm. Falling past it would answer `null` — a
  // branch with no run for the sha, which is the guess this op exists to end.
  //
  // WHAT THE ARM SAYS CHANGED ON 2026-09-11, when it learned Jenkins' REST
  // route. This sandbox has no keychain credential for the stub host, so the
  // arm refuses on that — still exit 4, still *cannot be asked*, and still
  // proof the jenkins arm was the one reached.
  const stubs = makeStubs();
  const res = runAllowFail(['run-for-sha', 'feature/x', 'abc123'], {
    env: { PLOT_HOST: 'github', PLOT_CI: 'Jenkins (e.g. continuous-build, quaweb)' },
    stubs,
  });
  // ANY OF THE ARM'S OWN REFUSALS PROVES THE ROUTING, and which one fires
  // depends on how far the sandbox lets it get: no instance configured refuses
  // first, then a bare instance with no job path, then a failing `jen`. The
  // github arm would answer `null` instead, which is what this guards against.
  assert.match(res.stderr, /no Jenkins instance is configured|names no job path|did not answer|is not installed/,
    'the jenkins arm was reached');
});

test('host: runs declaring github-actions on a bitbucket remote exits 4, never empty', () => {
  // THE SECOND CONDITION THE OLD GATE CONFLATED WITH THE FIRST. `gh run list`
  // reads the runs of the repository its remote names, so a repository that
  // declared `CI: github-actions` on a Bitbucket remote has named runs nothing
  // here can reach. That is unaskable — and the old arm printed nothing at
  // exit 0, which reads as *this branch has never failed before*.
  const stubs = makeStubs({ bbJson: '[]' });
  const res = runAllowFail(['runs', 'feature/x'],
    { env: { PLOT_HOST: 'bitbucket', PLOT_CI: 'github-actions' }, stubs });
  assert.equal(res.code, 4);
  assert.equal(res.stdout.trim(), '');
  assert.match(res.stderr, /git host is 'bitbucket'/);
  assert.equal(argvOf(stubs.ghArgv), null, 'gh is not asked about a repository it cannot see');
});

// A repository that declares NO `CI` key at all. `PLOT_CI: ''` cannot express
// this: `ci_backend()` reads an empty override as *not set* and falls through to
// the config — which, run from this repo's own root, is this repo's `CI` key.
// Measured 2026-09-08: the two tests below passed until Plot declared its own,
// and then read `github-actions` from the checkout they were running in. The
// absence has to be a real repository saying nothing.
function makeNoCiRepo() {
  const repo = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-nocI-')));
  writeFileSync(path.join(repo, 'CLAUDE.md'), '## Plot Config\n\n- **Git host:** github\n');
  execFileSync('git', ['init', '-q'], { cwd: repo });
  return repo;
}

const runInRepo = (args: string[], { repo, stubs, env = {} }: { repo: any; stubs: { dir: any; ghArgv: string; bbArgv: string; }; env: { PLOT_HOST: string; }|{ PLOT_HOST: string; }|{ PLOT_HOST: string; }; }) => {
  const res = spawnSync('bash', [adapter, ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, ...budgetEnvFor(stubs), ...env },
  });
  return { code: res.status, stdout: res.stdout, stderr: res.stderr };
};

test('host: runs on a repository that declared no CI exits 4, not an empty list', () => {
  // NOT BEING ABLE TO ASK IS NOT AN EMPTY ANSWER. An empty run list means *this
  // branch has no runs*; a repository with no CI system has nothing that could
  // hold one. `resultOf` maps exit 4 onto `unaskable`, which is the word the
  // build port answers with — and `[]` would report *nothing has ever failed
  // here* about a question nobody asked.
  const stubs = makeStubs({ ghJson: '[]' });
  const res = runInRepo(['runs', 'feature/x'], { repo: makeNoCiRepo(), stubs, env: { PLOT_HOST: 'github' } });
  assert.equal(res.code, 4);
  assert.equal(res.stdout.trim(), '');
  assert.match(res.stderr, /declares no CI system/);
  assert.equal(argvOf(stubs.ghArgv), null, 'the git host is not asked about a CI system nobody declared');
});

test('host: runs on CI none exits 4 the same way an absent key does', () => {
  // `none` is a repository saying explicitly what an absent key says by
  // omission. Both mean there is no build system to ask.
  const stubs = makeStubs({ ghJson: '[]' });
  const res = runAllowFail(['runs', 'feature/x'], { env: { PLOT_HOST: 'github', PLOT_CI: 'none' }, stubs });
  assert.equal(res.code, 4);
  assert.match(res.stderr, /declares no CI system/);
});

test('host: runs on a CI system with no connector exits 4 and names it', () => {
  // The line `ci-limit`'s `*)` arm already draws, one step earlier: that one
  // answers `unknown` for a connector nobody wrote an ESTIMATE for; this one
  // refuses for a connector that does not exist at all. GitLab is named next
  // in both places, so the list is open and neither validates it.
  const stubs = makeStubs({ ghJson: '[]' });
  const res = runAllowFail(['runs', 'feature/x'], { env: { PLOT_HOST: 'github', PLOT_CI: 'gitlab' }, stubs });
  assert.equal(res.code, 4);
  assert.match(res.stderr, /no connector for CI system 'gitlab'/);
  assert.equal(argvOf(stubs.ghArgv), null);
});

test('host: run-for-sha on a repository that declared no CI exits 4', () => {
  // The same rule as `runs`, and it matters more here: the BuildMonitor polls
  // this op, and empty output at exit 0 is its healthy *the run has not been
  // created yet* signal. A repository with no CI answering that would poll
  // forever waiting for a build nothing will start.
  const stubs = makeStubs({ ghJson: '[]' });
  const res = runInRepo(['run-for-sha', 'feature/x', 'abc123'],
    { repo: makeNoCiRepo(), stubs, env: { PLOT_HOST: 'github' } });
  assert.equal(res.code, 4);
  assert.equal(res.stdout.trim(), '');
  assert.match(res.stderr, /declares no CI system/);
});

test('host: run-for-sha reads github-actions runs when the CI key names it', () => {
  // The unchanged half: a repository that declares github-actions on a GitHub
  // remote gets exactly today's answer, through the same `gh` call. A
  // `success` conclusion, not `failure`, because `makeStubs` answers every
  // invocation with the same JSON and cannot stand in for the extra
  // `gh run view` call #1295 makes on a failed or cancelled run — that call
  // is covered by `makeRunForShaStub`'s dispatching tests below.
  const stubs = makeStubs({
    ghJson: JSON.stringify([
      { headSha: 'abc123', conclusion: 'success', status: 'completed', startedAt: '2026-09-08T10:00:00Z', url: 'u1' },
    ]),
  });
  const out = JSON.parse(run(['run-for-sha', 'feature/x', 'abc123'],
    { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs }).trim());
  assert.equal(out.sha, 'abc123');
  assert.equal(out.conclusion, 'success');
});

test('host: run-for-sha exits 4 when gh fails, never empty', () => {
  // A failing `gh` (expired token, rate limit, network) must read as *could not
  // ask*. Empty output at exit 0 reads as *no run yet*, which the monitor
  // treats as its healthy state and would stay silent about every build.
  const stubs = makeStubs({ ghFail: 'HTTP 401: Bad credentials' });
  const res = runAllowFail(['run-for-sha', 'feature/x', 'abc123'],
    { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs });
  assert.equal(res.code, 4);
  assert.equal(res.stdout.trim(), '');
  assert.match(res.stderr, /gh run list failed/);
});

// A `gh` stub that tells `run list` apart from `run view`, which `makeStubs`
// cannot: both are "the same canned JSON for any argv". #1295's whole
// contract is WHETHER the second call happens at all, so each case needs its
// own answer and a record of which sub-commands actually ran.
//
// It appends (`>>`), like `makeStubsRateAware`, so a test can assert both
// what WAS called and what was NOT — "no `run view` call" is itself a claim
// a test here makes.
function makeRunForShaStub({ listJson = '[]', jobsJson = '{"jobs":[]}', viewFail = null } = {}) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-runforsha-')));
  const callsFile = path.join(dir, 'gh.calls');
  const q = (v: string) => String(v).replace(/'/g, `'\\''`);
  const viewBody = viewFail != null
    ? `printf '%s\\n' '${q(viewFail)}' >&2; exit 1`
    : `printf '%s' '${q(jobsJson)}'`;
  const body = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "${callsFile}"
case "$1 $2" in
  "run list") printf '%s' '${q(listJson)}' ;;
  "run view") ${viewBody} ;;
  *) printf '%s' '{}' ;;
esac
`;
  writeFileSync(path.join(dir, 'gh'), body);
  chmodSync(path.join(dir, 'gh'), 0o755);
  return { dir, ghArgv: path.join(dir, 'gh.argv'), bbArgv: path.join(dir, 'bb.argv'), callsFile };
}

test('host: run-for-sha prints jobs for a failed run, read from one extra gh run view call (#1295)', () => {
  const stubs = makeRunForShaStub({
    listJson: JSON.stringify([
      { headSha: 'abc123', conclusion: 'failure', status: 'completed', startedAt: '2026-10-05T10:00:00Z', url: 'u1', databaseId: 999 },
    ]),
    jobsJson: JSON.stringify({ jobs: [{ conclusion: 'cancelled', startedAt: '2026-10-05T10:00:00Z', completedAt: '2026-10-05T10:25:00Z', steps: [{ conclusion: 'success' }, { conclusion: 'cancelled' }] }] }),
  });
  const out = JSON.parse(run(['run-for-sha', 'feature/x', 'abc123'],
    { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs }).trim());
  assert.equal(out.sha, 'abc123');
  assert.equal(out.conclusion, 'failure');
  assert.deepEqual(out.jobs, [{ conclusion: 'cancelled', startedAt: '2026-10-05T10:00:00Z', completedAt: '2026-10-05T10:25:00Z', steps: ['success', 'cancelled'] }]);
  const calls = callsOf(stubs.callsFile);
  assert.ok(calls.some((c) => c.startsWith('run view 999')), 'gh run view was asked about the matched run');
});

test('host: run-for-sha carries an empty steps array for a job no runner ever picked up (#1295)', () => {
  const stubs = makeRunForShaStub({
    listJson: JSON.stringify([
      { headSha: 'abc123', conclusion: 'failure', status: 'completed', startedAt: '2026-10-05T10:00:00Z', url: 'u1', databaseId: 999 },
    ]),
    jobsJson: JSON.stringify({ jobs: [{ conclusion: 'cancelled', startedAt: null, completedAt: null, steps: [] }] }),
  });
  const out = JSON.parse(run(['run-for-sha', 'feature/x', 'abc123'],
    { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs }).trim());
  assert.deepEqual(out.jobs, [{ conclusion: 'cancelled', startedAt: null, completedAt: null, steps: [] }]);
});

test('host: run-for-sha reads a job whose steps are null as an empty steps array', () => {
  const stubs = makeRunForShaStub({
    listJson: JSON.stringify([
      { headSha: 'abc123', conclusion: 'failure', status: 'completed', startedAt: '2026-10-05T10:00:00Z', url: 'u1', databaseId: 999 },
    ]),
    jobsJson: JSON.stringify({ jobs: [{ conclusion: 'cancelled', startedAt: null, completedAt: null, steps: null }] }),
  });
  const out = JSON.parse(run(['run-for-sha', 'feature/x', 'abc123'],
    { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs }).trim());
  assert.deepEqual(out.jobs, [{ conclusion: 'cancelled', startedAt: null, completedAt: null, steps: [] }]);
});

test('host: run-for-sha makes no gh run view call for a run still going or that passed', () => {
  const stubs = makeRunForShaStub({
    listJson: JSON.stringify([
      { headSha: 'abc123', conclusion: null, status: 'in_progress', startedAt: '2026-10-05T10:00:00Z', url: 'u1', databaseId: 1 },
    ]),
  });
  const out = JSON.parse(run(['run-for-sha', 'feature/x', 'abc123'],
    { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs }).trim());
  assert.equal(out.conclusion, null);
  assert.equal(out.jobs, undefined, 'a running run carries no jobs field at all');
  assert.ok(!callsOf(stubs.callsFile).some((c) => c.startsWith('run view')),
    'a run still going costs no extra call');

  const passed = makeRunForShaStub({
    listJson: JSON.stringify([
      { headSha: 'abc123', conclusion: 'success', status: 'completed', startedAt: '2026-10-05T10:00:00Z', url: 'u1', databaseId: 2 },
    ]),
  });
  const outPassed = JSON.parse(run(['run-for-sha', 'feature/x', 'abc123'],
    { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs: passed }).trim());
  assert.equal(outPassed.conclusion, 'success');
  assert.equal(outPassed.jobs, undefined, 'a passing run carries no jobs field at all');
  assert.ok(!callsOf(passed.callsFile).some((c) => c.startsWith('run view')),
    'a run that passed costs no extra call');
});

test('host: run-for-sha exits 4 when gh run view fails, never reporting an unacquired run as empty', () => {
  const stubs = makeRunForShaStub({
    listJson: JSON.stringify([
      { headSha: 'abc123', conclusion: 'failure', status: 'completed', startedAt: '2026-10-05T10:00:00Z', url: 'u1', databaseId: 999 },
    ]),
    viewFail: 'HTTP 401: Bad credentials',
  });
  const res = runAllowFail(['run-for-sha', 'feature/x', 'abc123'],
    { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs });
  assert.equal(res.code, 4);
  assert.equal(res.stdout.trim(), '');
  assert.match(res.stderr, /gh run view failed/);
});

test('host: runs-active lists the unconcluded runs of other commits from one listing call, with their run ids', () => {
  const stubs = makeRunForShaStub({
    listJson: JSON.stringify([
      { headSha: 'head1', conclusion: '', status: 'queued', startedAt: '2026-12-10T10:00:00Z', url: 'u0', databaseId: 10, workflowName: 'CI' },
      { headSha: 'old1', conclusion: '', status: 'in_progress', startedAt: '2026-12-10T08:00:00Z', url: 'u1', databaseId: 11, workflowName: 'CI' },
      { headSha: 'old2', conclusion: 'success', status: 'completed', startedAt: '2026-12-10T07:00:00Z', url: 'u2', databaseId: 12, workflowName: 'CI' },
      { headSha: 'old3', conclusion: '', status: 'waiting', startedAt: '2026-12-10T06:00:00Z', url: 'u3', databaseId: 13 },
    ]),
  });
  const out = JSON.parse(run(['runs-active', 'main', 'head1'],
    { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs }).trim());
  assert.deepEqual(out, [
    { id: '11', sha: 'old1', workflow: 'CI', status: 'in_progress', startedAt: '2026-12-10T08:00:00Z', url: 'u1' },
    { id: '13', sha: 'old3', workflow: '', status: 'waiting', startedAt: '2026-12-10T06:00:00Z', url: 'u3' },
  ]);
  const calls = callsOf(stubs.callsFile);
  assert.equal(calls.length, 1, 'one gh run list call and no gh run view');
  assert.ok(calls[0].startsWith('run list --branch main'));
});

test('host: runs-active exits 4 on Jenkins, which cannot be asked', () => {
  const stubs = makeRunForShaStub();
  const res = runAllowFail(['runs-active', 'main', 'head1'],
    { env: { PLOT_HOST: 'github', PLOT_CI: 'jenkins' }, stubs });
  assert.equal(res.code, 4);
  assert.equal(res.stdout.trim(), '');
  assert.deepEqual(callsOf(stubs.callsFile), []);
});

// --- bb --state vocabulary -------------------------------------------------
//
// bb speaks a different --state vocabulary than gh, and the adapter used to
// translate only in the READING direction (DECLINED→CLOSED on the way out)
// while sending the caller's GitHub word unchanged on the way in. These run
// against makeStrictBbStub, which refuses what bb 1.0.0 refuses.

test('host: pr-list --state all asks every real state in one bb call', () => {
  const bb = makeStrictBbStub({
    perState: {
      open: '[{"id":1,"title":"O","state":"OPEN","source":{"branch":{"name":"feature/o"}}}]',
      merged: '[{"id":2,"title":"M","state":"MERGED","source":{"branch":{"name":"feature/m"}}}]',
      declined: '[{"id":3,"title":"D","state":"DECLINED","source":{"branch":{"name":"feature/d"}}}]',
    },
  });
  const out = execFileSync('bash', [adapter, 'pr-list', '--state', 'all'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  const rows = out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));

  // All three states arrive — the defect returned only the last one.
  assert.deepEqual(rows.map((r) => r.state).sort(), ['CLOSED', 'MERGED', 'OPEN']);
  assert.deepEqual(rows.map((r) => r.number).sort(), [1, 2, 3]);

  const calls = callsOf(bb.callsFile);
  assert.equal(calls.length, 1, 'one call carries every state');
  assert.ok(calls[0].includes(`pullrequests?${BB_ALL_STATES}&pagelen=50&fields=${BB_FIELDS}`), 'every state asked at pagelen=50 with the fields filter');
  assert.ok(!calls.some((c) => c.includes('pr list')), 'bb pr list walks 10-row pages');
  assert.ok(!calls.some((c) => /state=all/i.test(c)), 'bb has no `all` state');
});

// A `bb api` stub that answers `/pullrequests` the way Bitbucket does: the
// union of every `state=` parameter, newest `updated_on` first, `pagelen`
// rows a page (10 when none is asked, 50 at most). Each invocation is one
// request, recorded one line per call. A small fixture certifies anything, so
// the rows are merge-heavy and the open and declined ones are older than the
// 50th merged: one union request would return 50 merged rows and nothing else.
const makeBitbucketPagesStub = (prs: { id: any; title: string; state: any; updated_on: any; source: { branch: { name: string; }; }; }[]) => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-bb-pages-')));
  const callsFile = path.join(dir, 'bb.calls');
  const rowsFile = path.join(dir, 'rows.json');
  writeFileSync(rowsFile, JSON.stringify(prs));
  writeFileSync(path.join(dir, 'bb'), `#!/usr/bin/env bash
if [[ "$*" == *"--version"* ]]; then echo "bb version 1.9.0"; exit 0; fi
if [[ "$*" == *"--help"* ]]; then echo "bb pr list help"; exit 0; fi
printf '%s\\n' "$*" >> ${JSON.stringify(callsFile)}
if [ "$1" != "api" ]; then echo "stub: only bb api is served" >&2; exit 9; fi
query="\${2#*\\?}"
states="$(printf '%s' "$query" | tr '&' '\\n' | sed -n 's/^state=//p' | jq -R . | jq -sc .)"
pagelen="$(printf '%s' "$query" | tr '&' '\\n' | sed -n 's/^pagelen=//p')"
page="$(printf '%s' "$query" | tr '&' '\\n' | sed -n 's/^page=//p')"
jq -c --argjson states "$states" --argjson pagelen "\${pagelen:-10}" --argjson page "\${page:-1}" --arg path "\${2%%\\?*}" --arg query "$query" '
  ([$pagelen, 50] | min) as $len
  | [ .[] | select(.state as $s | $states | index($s)) ] | sort_by(.updated_on) | reverse
  | { size: length, page: $page, pagelen: $len, values: .[(($page - 1) * $len):($page * $len)] }
  | if .size > $page * $len
    then . + { next: ("https://api.bitbucket.org/2.0" + $path + "?" + ($query | sub("&page=[0-9]+"; "")) + "&page=" + (($page + 1) | tostring)) }
    else . end
' ${JSON.stringify(rowsFile)}
`);
  chmodSync(path.join(dir, 'bb'), 0o755);
  return { dir, callsFile };
};

const mergeHeavyPrs = () => {
  const at = (day: number) => `2026-09-${String(day).padStart(2, '0')}T12:00:00.000000+00:00`;
  const pr = (id: number, state: string, updated: string) =>
    ({ id, title: `PR ${id}`, state, updated_on: updated, source: { branch: { name: `feature/pr-${id}` } } });
  const merged = Array.from({ length: 60 }, (_, i) =>
    pr(100 + i, 'MERGED', `2026-09-29T${String(Math.floor(i / 60 * 24)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00.000000+00:00`));
  return [
    ...merged,
    pr(1, 'OPEN', at(1)), pr(2, 'OPEN', at(2)), pr(3, 'OPEN', at(3)),
    pr(4, 'DECLINED', at(4)), pr(5, 'DECLINED', at(5)),
  ];
};

test('host: a merge-heavy --state all walks to its limit and keeps every open and declined row', () => {
  // One union of states: the walk follows `next` to the limit, so a row older
  // than the 50th merged one is on a later page, never crowded out.
  const bb = makeBitbucketPagesStub(mergeHeavyPrs());
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '300'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const rows = res.stdout.trim().split('\n').map((l) => JSON.parse(l));
  const count = (st: string) => rows.filter((r) => r.state === st).length;
  assert.equal(count('OPEN'), 3, 'an open PR older than the 50th merged one is not crowded out');
  assert.equal(count('CLOSED'), 2, 'nor is a declined one');
  assert.equal(count('MERGED'), 60);
});

test('host: a merge-heavy --state all with no --limit reads one page and claims nothing', () => {
  const bb = makeBitbucketPagesStub(mergeHeavyPrs());
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim().split('\n').length, 50);
  assert.equal(callsOf(bb.callsFile).length, 1, 'one request for every state');
  assert.equal(truncationReports(res.stderr).length, 0, 'no --limit owes no completeness claim');
});

test('host: a full merged page is still reported as possibly truncated, and names its state', () => {
  // A walk that stops at its limit with a further page named proves no total,
  // so every asked state is reported.
  const bb = makeBitbucketPagesStub(mergeHeavyPrs());
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '50'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /state=merged possibly truncated \(50 rows/);
});

// ── A PARTIAL ANSWER IS NOT AN OUTAGE (#912) ─────────────────────────────────
//
// `bb pr list` has no `all` state, so the arm calls once per state and prints
// each state's rows as it goes. Until now the first failure left through
// `|| exit $?` AFTER the earlier rows were on stdout, and the transport threw
// them away on the non-zero code. An operator on `quaweb-website` saw nine
// branches labelled `commits, no PR ever opened`, two of them with live PRs.
//
// GITHUB CANNOT REACH THIS SHAPE and is pinned separately below: `--state all`
// goes to `gh` in one call, so a failure there means nothing was printed.

/** The exit code for an answer that is incomplete rather than absent. */
const PARTIAL_RC = 7;

const runPrList = (bb: { dir: any; callsFile?: string; }, args = ['pr-list', '--state', 'all']) =>
  spawnSync('bash', [adapter, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });

test('host: pr-list whose one request fails is a whole failure, never partial', () => {
  // ONE REQUEST ASKS EVERY STATE, so a failed request answers no state: no row
  // reaches stdout and the code is the failure's own, never the partial code.
  const bb = makeStrictBbStub({
    perState: {
      open: '[{"id":358,"title":"O","state":"OPEN","source":{"branch":{"name":"feature/o"}}}]',
      merged: '[{"id":300,"title":"M","state":"MERGED","source":{"branch":{"name":"feature/m"}}}]',
      declined: { fail: 'API rate limit exceeded for this account', code: 1 },
    },
  });
  const r = runPrList(bb);
  assert.equal(r.stdout.trim(), '', 'a failed request prints no row');
  assert.notEqual(r.status, 0);
  assert.notEqual(r.status, PARTIAL_RC, 'no state answered, so the answer is not partial');
  assert.match(r.stderr, /no state answered/);

  // THE HOST'S REASON COMES FIRST. `plot-reconcile-scan.sh` reads the first
  // stderr line into its error field.
  const firstLine = r.stderr.trim().split('\n')[0];
  assert.match(firstLine, /rate limit/i, 'the host’s reason is the first stderr line');
});

test('host: pr-list where NO state answers keeps the code it has today, by kind', () => {
  // A TOTAL OUTAGE MUST NOT READ AS A PARTIAL PAGE — #912 inverted. This
  // catches an implementation that turns every Bitbucket failure into the
  // partial code, which would tell a reader that some rows arrived when none
  // did.
  for (const [text, code] of [
    ['API rate limit exceeded for this account', 5],
    ['You have exceeded a secondary rate limit', 6],
    ['could not resolve host: api.bitbucket.org', 3],
  ]) {
    const bb = makeStrictBbStub({
      perState: {
        open: { fail: text, code: 1 },
        merged: { fail: text, code: 1 },
        declined: { fail: text, code: 1 },
      },
    });
    const r = runPrList(bb);
    assert.equal(r.status, code, `"${text}" must still exit ${code}`);
    assert.notEqual(r.status, PARTIAL_RC,
      'a run where nothing answered reported a partial answer');
    assert.equal(r.stdout.trim(), '', 'no state answered, so there are no rows');
  }
});

test('host: a single-state pr-list that fails is a failure, never a partial answer', () => {
  // THERE IS NO PARTIAL ANSWER WHEN ONE STATE WAS ASKED. Catches an
  // implementation keyed on "the loop ended" rather than on "some answered and
  // some did not".
  const bb = makeStrictBbStub({
    perState: { open: { fail: 'could not resolve host: api.bitbucket.org', code: 1 } },
  });
  const r = runPrList(bb, ['pr-list', '--state', 'open']);
  assert.equal(r.status, 3, 'one asked state that failed is a plain failure');
  assert.notEqual(r.status, PARTIAL_RC, 'a single state cannot answer partially');
  assert.notEqual(r.status, 0, 'a failed list must never exit 0');
});

test('host: every state answering still exits 0, with no partial verdict', () => {
  const bb = makeStrictBbStub({
    perState: {
      open: '[{"id":1,"title":"O","state":"OPEN","source":{"branch":{"name":"feature/o"}}}]',
      merged: '[]',
      declined: '[]',
    },
  });
  const r = runPrList(bb);
  assert.equal(r.status, 0, 'a whole answer is not partial, empty states included');
  assert.doesNotMatch(r.stderr, /missing:/, 'nothing was missing');
});

test('host: the GitHub arm makes ONE call and cannot answer partially', () => {
  // PINNED BECAUSE THE FIX MUST NOT REACH IT. `--state all` is passed straight
  // through to `gh`, so a failure there means nothing was printed and there is
  // no partial answer to express. This catches a refactor that hoisted the
  // collection logic across the backend branch.
  const stubs = makeStubs({ ghFail: 'could not resolve host: api.github.com' });
  const r = spawnSync('bash', [adapter, 'pr-list', '--state', 'all'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(r.status, 3, 'the GitHub arm gained a partial code it cannot produce');
  assert.notEqual(r.status, PARTIAL_RC, 'a single-call host answered partially');
});

test('host: pr-list --state closed sends bb its own word, declined', () => {
  const bb = makeStrictBbStub({ json: '[]' });
  execFileSync('bash', [adapter, 'pr-list', '--state', 'closed'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  const calls = callsOf(bb.callsFile);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes('state=DECLINED'));
  assert.ok(!/closed/i.test(calls[0]));
});

// The board calls with --limit 300. bb has no --limit flag of its own and
// errors on it, so the adapter must never forward it literally — `--limit`
// is honoured by `_bb_paged_walk` following `next` instead, never by passing
// the flag through to `bb`. An empty page owes no completeness claim either
// way (`pr_list_report_truncation`'s `count -gt 0` gate), so this stub's
// empty `[]` page prints nothing on either stream.
test('host: --limit never reaches bb as a literal flag', () => {
  const bb = makeStrictBbStub({ json: '[]' });
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich', '--state', 'all', '--limit', '300'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!callsOf(bb.callsFile).some((c) => c.includes('--limit')));
  assert.equal(res.stderr, '');
});

// An unknown state is a caller bug. Returning an empty list would read as
// "no PRs matched", which is the quiet wrong answer this adapter avoids.
test('host: an unknown --state fails loudly instead of returning nothing', () => {
  const bb = makeStrictBbStub({ json: '[]' });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'bogus'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.notEqual(res.status, 0);
  assert.equal(res.stdout.trim(), '');
});

test('host: pr-list --state settled sends bb merged and declined, never open', () => {
  const bb = makeStrictBbStub({ perState: { merged: '[]', declined: '[]' } });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'settled'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const calls = callsOf(bb.callsFile);
  assert.equal(calls.length, 1, 'merged and declined in one request — no open sweep');
  assert.ok(calls[0].includes('state=MERGED&state=DECLINED&'));
  assert.ok(!calls.some((c) => c.includes('state=OPEN')), 'settled never asks bb about open');
});

test('host: the GitHub arm asks --state all for settled, not a filter of its own', () => {
  const stubs = makeStubs({ ghJson: '[]' });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'settled'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(res.status, 0, res.stderr);
  const argv = readFileSync(stubs.ghArgv, 'utf8');
  assert.match(argv, /--state\nall/, 'settled reuses the existing all + strip-OPEN behavior');
  assert.ok(!/--state\nsettled/.test(argv), 'gh is never asked for a state word it does not know');
});

test('host: pr-state by branch resolves without bb rejecting the call', () => {
  const bb = makeStrictBbStub({
    perState: {
      open: '[{"id":4,"state":"OPEN","source":{"branch":{"name":"feature/a"}},"links":{"html":{"href":"https://example.test/pr/4"}}}]',
    },
  });
  const out = JSON.parse(execFileSync('bash', [adapter, 'pr-state', 'feature/a'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  }));
  assert.equal(out.number, 4);
  assert.equal(out.state, 'OPEN');
});

// --- pr-state asks once ------------------------------------------------------
//
// Resolving one branch to one PR asks every state in one request. Measured
// against a real Bitbucket on 2026-08-18: ~10s per `bb` call, so a lookup
// that asked each state in turn took up to 25.7s.
//
// The rows arrive ranked open → merged → declined and the filter takes the
// FIRST match, so a later state can never overturn an earlier one.

test('host: pr-state answers the open PR before a merged one, in one request', () => {
  const bb = makeStrictBbStub({
    perState: {
      open: '[{"id":4,"state":"OPEN","source":{"branch":{"name":"feature/a"}},"links":{"html":{"href":"https://example.test/pr/4"}}}]',
      merged: '[{"id":9,"state":"MERGED","source":{"branch":{"name":"feature/a"}},"links":{"html":{"href":"https://example.test/pr/9"}}}]',
    },
  });
  const out = JSON.parse(execFileSync('bash', [adapter, 'pr-state', 'feature/a'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  }));
  // The open PR wins, as it did before — this is a cost fix, not a behaviour one.
  assert.equal(out.number, 4);
  assert.equal(out.state, 'OPEN');
  assert.equal(callsOf(bb.callsFile).length, 1, 'one request carries every state');
});

// The saving must not cost coverage: a branch whose only PR was declined is
// still found, in the same one request.
test('host: pr-state still reaches a declined PR, in one request', () => {
  const bb = makeStrictBbStub({
    perState: {
      declined: '[{"id":7,"state":"DECLINED","source":{"branch":{"name":"feature/d"}},"links":{"html":{"href":"https://example.test/pr/7"}}}]',
    },
  });
  const out = JSON.parse(execFileSync('bash', [adapter, 'pr-state', 'feature/d'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  }));
  assert.equal(out.number, 7);
  assert.equal(out.state, 'CLOSED');
  assert.equal(callsOf(bb.callsFile).length, 1);
});

// A branch with no PR at all must report NONE rather than treating the empty
// first page as a transport failure.
test('host: pr-state reports NONE when no state answers', () => {
  const bb = makeStrictBbStub({ json: '[]' });
  const out = JSON.parse(execFileSync('bash', [adapter, 'pr-state', 'feature/nope'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  }));
  assert.equal(out.state, 'NONE');
  assert.equal(callsOf(bb.callsFile).length, 1);
});

// --- the BRANCH arm carries mergeCommit as well ----------------------------
//
// THE BRANCH ARM IS A LIVE CONSUMER PATH, not tidiness. `plot-pr-state.sh:33`
// calls `pr-state "idea/${SLUG}"` — a branch, not a number — and `:47` reads
// `.mergeCommit // empty` from the answer. A fix touching only the numeric pair
// leaves that caller reading an absent key on every Bitbucket repository.

test('host: pr-state by branch carries the merge commit on bitbucket', () => {
  const bb = makeStrictBbStub({
    perState: {
      open: '[]',
      merged: '[{"id":9,"state":"MERGED","source":{"branch":{"name":"idea/a-plan"}},'
        + '"links":{"html":{"href":"https://example.test/pr/9"}},'
        + '"merge_commit":{"hash":"0f1e2d3"}}]',
    },
  });
  const out = JSON.parse(execFileSync('bash', [adapter, 'pr-state', 'idea/a-plan'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  }));
  assert.equal(out.state, 'MERGED');
  assert.equal(out.mergeCommit, '0f1e2d3');
  // The hash comes from the page already fetched. A second `bb` invocation to
  // re-ask for it would double the cost of a call measured at ~10s.
  assert.equal(callsOf(bb.callsFile).length, 1,
    'one request — and no second call to fetch the hash');
});

// The branch arm's NONE literal is the fourth copy of the shape, and the one
// furthest from the GitHub arm that defines it.
test('host: pr-state branch NONE carries mergeCommit on bitbucket', () => {
  const bb = makeStrictBbStub({ json: '[]' });
  const out = JSON.parse(execFileSync('bash', [adapter, 'pr-state', 'feature/nope'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  }));
  assert.deepEqual(out, {
    number: 0, state: 'NONE', draft: false, url: '', mergeCommit: '',
  });
});

// An OPEN PR found by branch: present and empty, like every other unmerged
// answer. `merge_commit` is absent from Bitbucket's payload here, so this pins
// that the `// ""` fallback is doing the work rather than a null leaking out.
test('host: pr-state branch gives "" for an open PR on bitbucket', () => {
  const bb = makeStrictBbStub({
    perState: {
      open: '[{"id":4,"state":"OPEN","source":{"branch":{"name":"feature/a"}},'
        + '"links":{"html":{"href":"https://example.test/pr/4"}}}]',
    },
  });
  const out = JSON.parse(execFileSync('bash', [adapter, 'pr-state', 'feature/a'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  }));
  assert.equal(out.mergeCommit, '');
  assert.notEqual(out.mergeCommit, null, 'a null would reach jq as absent does');
});

// --- issue-list github: the status is DERIVED from the state asked for -----
//
// GitHub has no workflow states — an issue is open or closed — and this op asks
// for open ones only. So the answer is the state the call already passes, read
// once by both the flag and the projection. A second literal would be a copy
// that a widened filter silently outdates, which is the whole reason the plan
// asked for a derivation rather than a hardcoded `To Do`.

test('host: issue-list github derives status from the --state it asks for', () => {
  const stubs = makeStubs({
    ghJson: JSON.stringify([
      { number: 226, title: 'The board tells the truth', url: 'https://example.test/issues/226', createdAt: '2026-08-20T09:00:00Z', assignees: [], releases: [] },
    ]),
  });
  const res = spawnSync('bash', [adapter, 'issue-list'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(res.status, 0, res.stderr);
  const row = JSON.parse(res.stdout.trim());
  assert.deepEqual(row, {
    number: 226, title: 'The board tells the truth',
    url: 'https://example.test/issues/226', createdAt: '2026-08-20T09:00:00Z',
    status: 'open', statusCategory: 'To Do', assignees: [], releases: [],
  });
  // The projected status is the SAME word the call passed to `gh`, which is
  // what makes it derived rather than assumed.
  const argv = readFileSync(stubs.ghArgv, 'utf8').split('\n');
  const stateFlag = argv[argv.indexOf('--state') + 1];
  assert.equal(stateFlag, row.status);
});

test('host: issue-list github asks gh for no tracker state beyond what it projects', () => {
  // The same refusal the Jira arm asserts, on the backend that makes it
  // cheapest to breach: `--json labels,priority` is one word away.
  // `assignees` IS requested and projected — the one field this slice adds.
  const stubs = makeStubs({ ghJson: '[]' });
  spawnSync('bash', [adapter, 'issue-list'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  const argv = readFileSync(stubs.ghArgv, 'utf8').split('\n');
  const json = argv[argv.indexOf('--json') + 1];
  assert.equal(json, 'number,title,url,createdAt,assignees,issueType,milestone');
  for (const refused of ['labels', 'priority']) {
    assert.ok(!json.includes(refused), `issue-list must not request ${refused}`);
  }
});

test('host: issue-list github prints assignees with zero, one and two logins', () => {
  const stubs = makeStubs({
    ghJson: JSON.stringify([
      { number: 1, title: 'none', url: 'u1', createdAt: 'c1', assignees: [] },
      { number: 2, title: 'one', url: 'u2', createdAt: 'c2', assignees: [{ login: 'alice' }] },
      { number: 3, title: 'two', url: 'u3', createdAt: 'c3', assignees: [{ login: 'alice' }, { login: 'bob' }] },
    ]),
  });
  const res = spawnSync('bash', [adapter, 'issue-list'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(res.status, 0, res.stderr);
  const rows = res.stdout.trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(rows.map((r) => r.assignees), [[], ['alice'], ['alice', 'bob']]);
});

test('host: issue-list github prints the issue type where there is one and no type key where there is none', () => {
  const stubs = makeStubs({
    ghJson: JSON.stringify([
      { number: 1, title: 'typed', url: 'u1', createdAt: 'c1', assignees: [], issueType: { name: 'Bug' } },
      { number: 2, title: 'untyped', url: 'u2', createdAt: 'c2', assignees: [], issueType: null },
    ]),
  });
  const res = spawnSync('bash', [adapter, 'issue-list'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(res.status, 0, res.stderr);
  const rows = res.stdout.trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(rows[0].type, 'Bug');
  assert.equal('type' in rows[1], false);
});

test('host: issue-list github prints the milestone as a one-element releases list, and [] where there is none', () => {
  const stubs = makeStubs({
    ghJson: JSON.stringify([
      { number: 1, title: 'planned', url: 'u1', createdAt: 'c1', assignees: [], milestone: { title: '2.32.0' } },
      { number: 2, title: 'loose', url: 'u2', createdAt: 'c2', assignees: [], milestone: null },
    ]),
  });
  const res = spawnSync('bash', [adapter, 'issue-list'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(res.status, 0, res.stderr);
  const rows = res.stdout.trim().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(rows.map((r) => r.releases), [['2.32.0'], []]);
});

test('host: issue-list jira prints every fix version name as releases', () => {
  const body = JSON.stringify({
    issues: [{ key: 'PROJ-1', fields: { summary: 's', created: 'c', status: {}, fixVersions: [{ name: '2.32.0' }, { name: '2.33.0' }] } }],
  });
  const res = runJira(['issue-list'], makeJiraCurlStub({ body }));
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(JSON.parse(res.stdout.trim()).releases, ['2.32.0', '2.33.0']);
});

// --- issue-view: one issue, with its body, and never a write ---------------
//
// The op the board's *Create plan* action reads. `issue-list` runs on a timer
// for every open issue and deliberately omits bodies; this asks for the one
// issue somebody just pointed at, so its cadence is a human's.
//
// The exit codes are deliberately the SAME ONES `issue-list` uses — 4 for a
// host that cannot be asked, non-zero for a lookup that failed — because a
// consumer already maps those and must not need a second table.

test('host: issue-view returns one issue object, body included', () => {
  const gh = makeStubs({
    ghJson: '{"number":228,"title":"The scan asks once per branch","body":"Measured: 18.3s.","url":"https://example.test/issues/228"}',
  });
  const out = JSON.parse(execFileSync('bash', [adapter, 'issue-view', '228'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${gh.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  }));
  assert.equal(out.number, 228);
  assert.equal(out.title, 'The scan asks once per branch');
  // THE BODY IS THE POINT — it is the problem statement /plot-idea receives.
  assert.equal(out.body, 'Measured: 18.3s.');
  assert.equal(out.url, 'https://example.test/issues/228');

  const argv = readFileSync(gh.ghArgv, 'utf8').trim().split('\n');
  assert.deepEqual(argv.slice(0, 3), ['issue', 'view', '228']);
  // READ-ONLY, asserted rather than assumed: no subcommand here may write to
  // the tracker. Plot reads the tracker and never writes to it, and a plan
  // referencing an issue is Plot's record rather than the tracker's.
  for (const write of ['comment', 'edit', 'close', 'reopen', 'label', 'lock']) {
    assert.ok(!argv.includes(write), `issue-view must not ${write}`);
  }
});

for (const [ghState, want] of [['CLOSED', 'closed'], ['OPEN', 'open']]) {
  test(`host: issue-view github maps state ${ghState} to ${want}`, () => {
    const gh = makeStubs({ ghJson: JSON.stringify({ number: 4, title: 't', body: 'b', url: 'u', state: ghState }) });
    const out = JSON.parse(execFileSync('bash', [adapter, 'issue-view', '4'], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${gh.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
    }));
    assert.equal(out.state, want);
  });
}

test('host: issue-view fills absent fields rather than emitting null', () => {
  // An issue with no body is a real case — a title-only issue — and it must
  // arrive as "" so a consumer renders nothing rather than the word "null".
  const gh = makeStubs({ ghJson: '{"number":9,"title":"Terse","body":null,"url":null}' });
  const out = JSON.parse(execFileSync('bash', [adapter, 'issue-view', '9'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${gh.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  }));
  assert.equal(out.body, '');
  assert.equal(out.url, '');
});

test('host: issue-view exits non-zero with empty stdout when the lookup fails', () => {
  // AN OUTAGE IS NOT AN ANSWER. A failed read must not arrive as an issue with
  // an empty body — that would have the board plan against nothing.
  const gh = makeStubs({ ghFail: 'HTTP 503: Service Unavailable' });
  const res = spawnSync('bash', [adapter, 'issue-view', '228'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${gh.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.notEqual(res.status, 0);
  assert.notEqual(res.status, 4, '503 is an outage, not a host that cannot be asked');
  assert.equal(res.stdout.trim(), '');
  assert.match(res.stderr, /503/);
});

test('host: issue-view treats a missing issue as a failure, not an empty body', () => {
  // Deliberately NOT the miss/fail split `pr-state` makes. An issue number
  // reaching this op was read off `issue-list` moments earlier, so "it does not
  // exist" means the tracker moved — a fact worth surfacing rather than a blank
  // to plan on.
  const gh = makeStubs({ ghFail: 'could not find issue #999' });
  const res = spawnSync('bash', [adapter, 'issue-view', '999'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${gh.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.notEqual(res.status, 0);
  assert.equal(res.stdout.trim(), '');
});

// --- bitbucket issue-list / issue-view: Bitbucket Cloud keeps no issues ------
//
// `issueSource` answers `nobody` for a Bitbucket repository with no external
// `Tracker`, so both ops exit 4 with the reason on stderr and run no `bb`.
// `makeStubs` records every `bb` call in `bbArgv`, so an absent file proves
// that no call ran.

function runBb(args: string[], stub: { dir: any; ghArgv?: string; bbArgv?: string; }, extraEnv = {}) {
  return spawnSync('bash', [adapter, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stub.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket', ...extraEnv },
  });
}

for (const args of [['issue-list'], ['issue-view', '5']]) {
  test(`host: ${args[0]} bitbucket with no Tracker exits 4, names the Tracker key and runs no bb`, () => {
    const stubs = makeStubs();
    const res = runBb(args, stubs);
    assert.equal(res.status, 4, res.stderr);
    assert.equal(res.stdout, '');
    assert.match(res.stderr, /the git host `bitbucket` has no issue list to read/);
    assert.match(res.stderr, /declare the issue tracker with the `Tracker` config key/);
    assert.doesNotMatch(res.stderr, /craftamap|issue command|\bbb \d/);
    assert.ok(!existsSync(stubs.bbArgv), 'bb must not run');
  });

  test(`host: ${args[0]} bitbucket with Tracker: plot exits 4, names the working pair and runs no bb`, () => {
    const stubs = makeStubs();
    const res = runBb(args, stubs, { PLOT_TRACKER: 'plot' });
    assert.equal(res.status, 4, res.stderr);
    assert.equal(res.stdout, '');
    assert.match(res.stderr, /the git host `bitbucket` has no issue list to read/);
    assert.match(res.stderr, /Tracker: jira <base URL>/, 'names the remedy rather than asking for a key already declared');
    assert.match(res.stderr, /Sprint owner: plot/);
    assert.ok(!existsSync(stubs.bbArgv), 'bb must not run');
  });
}

// --- pr-list --rich: the Jenkins arm (CI: jenkins) -------------------------
//
// `checks` on a Jenkins repo is a fact the git host cannot supply: `gh`/`bb`
// carry a GitHub/Bitbucket check rollup, and a team that runs CI on Jenkins has
// none. So when `CI: jenkins` is declared, the adapter joins a multibranch
// job's per-branch build colour onto the host's PR rows, keyed on branch name.
//
// The spike (2026-08-26, jen 0.2.0) settled the shape: ONE `job list --json`
// call returns every branch as `{_class,name,color}`, names arrive
// percent-encoded, and the colour vocabulary is blue|red|yellow|disabled plus
// a documented `*_anime` suffix while a build runs.
//
// `CI` and `Git host` are INDEPENDENT keys, so the arm runs over whichever
// backend produced the rows. These tests pass the job payload through a stubbed
// `jen`; the stub answers `job list` regardless of the path and the tests assert
// the join, the `-I` slug, and the single call.
//
// THE MULTIBRANCH JOB PATH is the one Jenkins coordinate the plan did not carry:
// the plan said "the job path derives from the branch name", but a multibranch
// job's CONTAINER path (`webbloqs/continuous-build-multi`) cannot derive from a
// branch name like `bugfix/foo` — the branch is a CHILD of that container. The
// brief forbids a new `Jenkins job path` config KEY, so the container is read
// off the `Jenkins instance` value: `<slug>/<job/path>`, split on the first `/`
// (`-I <slug>`, `job list <job/path>`). A bare-host instance lists at root. This
// is the open point resolved without a new key — see the PR.
function makeJenkinsRepo({ instance = 'ci.test/webbloqs/continuous-build-multi', gitHost = 'github' } = {}) {
  const repo = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-jen-')));
  writeFileSync(path.join(repo, 'CLAUDE.md'),
    `## Plot Config\n\n- **Git host:** ${gitHost}\n- **CI:** jenkins\n- **Jenkins instance:** ${instance}\n`);
  execFileSync('git', ['init', '-q'], { cwd: repo });
  return repo;
}

// A `jen` stub: records argv (one line per invocation), emits the job-list
// fixture for `job list`, and reproduces the auth-status behaviour for `auth
// status` — including that jen exits 0 while printing NOT reachable, the trap
// Done-when 4 exists for. `authReachable:false` prints the failure wording and
// STILL exits 0.
//
// IT TELLS `job list` FROM `job view`, AND IT DID NOT UNTIL 2026-09-15. The
// stub branched on `group == "job"` alone and never read the subcommand, so
// both verbs returned the same array — and an implementation calling NEITHER
// verb was indistinguishable from one calling both. Every assertion about which
// verb ran is worthless against a verb-blind stub, so this teaches it the
// difference before any such assertion is written.
//
// `viewJson` DEFAULTS TO THE MULTIBRANCH CONTAINER, because that is what every
// test written before the shape probe existed is implicitly about: those tests
// pass a `jobsJson` of branch children and expect the branch map, which is the
// multibranch path. A default of `null` would have routed all of them through
// the plain-job arm.
function makeJenStub({
  jobsJson = '[]',
  authReachable = true,
  jobListExit = 0,
  resolvedHost = '', // '' = jen's own default pattern; null = no Instance: line at all
  viewJson = JSON.stringify({
    _class: 'org.jenkinsci.plugins.workflow.multibranch.WorkflowMultiBranchProject',
    name: 'continuous-build-multi',
  }),
  apiAnswers = null, // path (without query string) -> { body, exit, stderr }
  apiMissing = false, // every `api` call answers `unknown command: api`, exit 1; a string answers that text, exit 127
  apiSleep = null, // seconds to sleep before answering an `api` call
} = {}) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-jenbin-')));
  const callsFile = path.join(dir, 'jen.calls');
  const authLine = authReachable
    ? 'Jenkins auth:  OK — someone@example.test'
    : 'Jenkins auth:  NOT reachable';
  const apiCases = Object.entries(apiAnswers ?? {})
    .map(
      ([apiPath, { body: ansBody = '', exit: ansExit = 0, stderr: ansStderr = '' }]) => `
  "${apiPath.replace(/"/g, '\\"')}")
    ${ansStderr ? `printf '%s\\n' '${ansStderr.replace(/'/g, `'\\''`)}' >&2` : ':'}
    printf '%s' '${String(ansBody).replace(/'/g, `'\\''`)}'
    exit ${ansExit}
    ;;`,
    )
    .join('\n');
  const body = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "${callsFile}"
# jen [-I slug] [--json] <group> <sub> [path] — capture -I's VALUE, the real
# CLI's own \`auth status\` echoes it back on an \`Instance:\` line.
group=""
sub=""
slug=""
while [ $# -gt 0 ]; do
  case "$1" in
    -I) slug="$2"; shift 2 ;;
    --json) shift ;;
    *) group="$1"; shift; sub="\${1:-}"; break ;;
  esac
done
if [ "$group" = auth ]; then
  printf '%s\\n' 'Keycloak:      signed in'
  ${resolvedHost === null ? '' : `printf '%s\\n' "Instance:      \\$slug (https://${resolvedHost || 'jenkins-ci-$slug.internal.quatico.dev'})"`}
  printf '%s\\n' '${authLine}'
  exit 0
fi
# THE SUBCOMMAND DECIDES, which is the whole point of this stub's 2026-09-15
# change. \`job view\` answers for the CONFIGURED job; \`job list\` answers with
# its children. A stub conflating them cannot witness which verb an
# implementation used.
if [ "$group" = job ] && [ "$sub" = view ]; then
  printf '%s' '${String(viewJson ?? '').replace(/'/g, `'\\''`)}'
  exit 0
fi
if [ "$group" = job ] && [ "$sub" = list ]; then
  printf '%s' '${jobsJson.replace(/'/g, `'\\''`)}'
  exit ${jobListExit}
fi
${apiMissing ? `if [ "$group" = api ]; then
  printf '%s\\n' '${apiMissing === true ? 'error: unknown command: api' : apiMissing}' >&2
  exit ${apiMissing === true ? 1 : 127}
fi` : ''}
if [ "$group" = api ]; then
  ${apiSleep ? `sleep ${apiSleep}` : ':'}
  _apipath="\${sub%%\\?*}"
  case "$_apipath" in
${apiCases}
  *)
    printf '%s\\n' 'error: HTTP 404' >&2
    exit 1
    ;;
  esac
fi
exit 0
`;
  writeFileSync(path.join(dir, 'jen'), body);
  chmodSync(path.join(dir, 'jen'), 0o755);
  return { dir, callsFile };
}

// gh/bb stubs live in a SEPARATE dir from the jen stub; a run needs both on
// PATH. This merges two stub dirs into one PATH prefix.
//
// HOME AND PLOT_BUDGET_HOME ARE BOTH SET, and must be — `plot-budget.sh:74`
// reads `PLOT_BUDGET_HOME` first and falls back to `$HOME/.plot/state`, so
// `HOME` alone leaves `host_slot_take`/`budget_record_call` free to fall
// through to whichever one is unset. These two helpers run outside
// `owned-run.sh` (the suite wrapper that redirects both for the whole
// process tree) whenever this file is run directly, which is exactly what
// `plot-local-checks.mjs` tells an agent to do for a changed file — so a
// private HOME here is this file's own responsibility, not the runner's.
function jenkinsHome() {
  const home = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-jenhome-')));
  return { HOME: home, PLOT_BUDGET_HOME: path.join(home, '.plot', 'state') };
}

function runJenkins(args: string[], { repo, hostStubs, jen, extraEnv = {} }: { repo: any; hostStubs: { dir: any; ghArgv: string; bbArgv: string; }|{ dir: any; callsFile: string; budgetHome: string; }; jen: { dir: any; callsFile: string; }; extraEnv?: { PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PLOT_BUDGET_HOME: string; PLOT_BUDGET_ACCOUNT: string; }; }) {
  return execFileSync('bash', [adapter, ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`,
      PLOT_HOST: '',
      ...jenkinsHome(),
      ...extraEnv,
    },
  });
}

function runJenkinsAllowFail(args: any[], { repo, hostStubs, jen, extraEnv = {} }: { repo: any; hostStubs: { dir: any; ghArgv: string; bbArgv: string; }; jen: { dir: any; callsFile: string; }; extraEnv?: { PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PLOT_BUDGET_HOME: any; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; PLOT_JENKINS_JOB: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ JENKINS_INSTANCE: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }|{ PATH: string; }; }) {
  const res = spawnSync('bash', [adapter, ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`,
      PLOT_HOST: '',
      ...jenkinsHome(),
      ...extraEnv,
    },
  });
  return { code: res.status, stdout: res.stdout, stderr: res.stderr };
}

// The measured colour vocabulary, one branch per colour. Slashes arrive
// percent-encoded — every name containing one did, 27 of 45 in the spike.
const JEN_JOBS = JSON.stringify([
  { _class: 'org.jenkinsci.plugins.workflow.job.WorkflowJob', name: 'feature%2Fgreen', color: 'blue' },
  { _class: 'org.jenkinsci.plugins.workflow.job.WorkflowJob', name: 'feature%2Fred', color: 'red' },
  { _class: 'org.jenkinsci.plugins.workflow.job.WorkflowJob', name: 'feature%2Funstable', color: 'yellow' },
  { _class: 'org.jenkinsci.plugins.workflow.job.WorkflowJob', name: 'feature%2Fdisabled', color: 'disabled' },
  { _class: 'org.jenkinsci.plugins.workflow.job.WorkflowJob', name: 'feature%2Frunning', color: 'blue_anime' },
]);

// gh rows for every join case, so one job-list fixture drives many assertions.
const ghRowsFor = (heads: any[]) =>
  JSON.stringify(heads.map((h: any, i: number) => ({
    number: 100 + i, title: h, state: 'OPEN', headRefName: h, isDraft: false,
    statusCheckRollup: [], mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN',
    reviewDecision: null, url: `https://example.test/pr/${100 + i}`,
  })));

const rowsByHead = (out: string) => {
  const m = new Map();
  for (const line of out.trim().split('\n').filter(Boolean)) {
    const r = JSON.parse(line);
    m.set(r.head, r);
  }
  return m;
};

test('host: Jenkins blue reports green (success), red reports failing and names the job', () => {
  // Done-when 1: pass/fail come from Jenkins, and a failure names the job in
  // failing_checks — the same detail the GitHub arm keeps. `blue` is `green`,
  // the adapter's (and the board's) success word — the plan's prose said
  // "passing", but the board's checkWord() renders any word but its four as
  // `unknown`, so the STATE is what the plan settles, not the label.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: ghRowsFor(['feature/green', 'feature/red']) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const rows = rowsByHead(runJenkins(['pr-list', '--rich'], { repo, hostStubs, jen }));

  assert.equal(rows.get('feature/green').checks, 'green');
  assert.deepEqual(rows.get('feature/green').failing_checks, []);
  assert.equal(rows.get('feature/red').checks, 'failing');
  assert.deepEqual(rows.get('feature/red').failing_checks,
    ['webbloqs/continuous-build-multi/feature/red'],
    'a failing Jenkins branch names its FULLY-QUALIFIED job, so a reader knows which build to open');
});

test('host: Jenkins yellow (UNSTABLE) reports failing, not passing', () => {
  // Done-when 7. Jenkins frames UNSTABLE as *not red*; mapping it to passing
  // would read green on a board used to decide readiness for a branch whose
  // tests failed. It is failing, deliberately.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: ghRowsFor(['feature/unstable']) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const rows = rowsByHead(runJenkins(['pr-list', '--rich'], { repo, hostStubs, jen }));
  assert.equal(rows.get('feature/unstable').checks, 'failing');
  assert.deepEqual(rows.get('feature/unstable').failing_checks,
    ['webbloqs/continuous-build-multi/feature/unstable']);
});

test('host: a running Jenkins build (*_anime) reports pending', () => {
  // Done-when 8. The `_anime` suffix is Jenkins' documented convention for a
  // build in progress. A running build is neither pass nor fail yet — pending,
  // exactly as the GitHub arm reports an in-progress check.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: ghRowsFor(['feature/running']) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const rows = rowsByHead(runJenkins(['pr-list', '--rich'], { repo, hostStubs, jen }));
  assert.equal(rows.get('feature/running').checks, 'pending');
  assert.deepEqual(rows.get('feature/running').failing_checks, [],
    'a running build has not failed — no job name to report yet');
});

test('host: a disabled Jenkins job reports none, not failing', () => {
  // Done-when 2: absent is not failed. `disabled` (and an absent job) mean no
  // build to report — `none`, the same honest gap the GitHub arm keeps for an
  // empty rollup, never `failing`.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: ghRowsFor(['feature/disabled']) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const rows = rowsByHead(runJenkins(['pr-list', '--rich'], { repo, hostStubs, jen }));
  assert.equal(rows.get('feature/disabled').checks, 'none');
});

test('host: a branch with no Jenkins job at all reports none', () => {
  // Done-when 2, the other half: a PR whose branch has no job in the multibranch
  // listing is `none` — no build exists, not a failed one.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: ghRowsFor(['feature/never-built']) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const rows = rowsByHead(runJenkins(['pr-list', '--rich'], { repo, hostStubs, jen }));
  assert.equal(rows.get('feature/never-built').checks, 'none');
  assert.deepEqual(rows.get('feature/never-built').failing_checks, []);
});

test('host: a slashed branch name joins after decoding the percent-encoding', () => {
  // Done-when 6, the 60% miss. Jenkins returns `feature%2Fred`; Plot's head is
  // `feature/red`. An equality join without decoding misses every slashed branch
  // AS none — indistinguishable from having no build. This is the whole point of
  // the arm being tested on encoded names.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: ghRowsFor(['feature/red']) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const rows = rowsByHead(runJenkins(['pr-list', '--rich'], { repo, hostStubs, jen }));
  assert.equal(rows.get('feature/red').checks, 'failing',
    'the slashed branch must join its red build, not fall through to none');
});

// The job-path segments `jenkins_job_url_path` builds, so a `jen api` answer
// can be keyed on the exact path the branch or root lookup will ask for.
const jenkinsRootPath = (job = 'webbloqs/continuous-build-multi') =>
  `${job.split('/').map((seg) => `/job/${seg}`).join('')}/api/json`;
const jenkinsJobBranchPath = (branch: string, job = 'webbloqs/continuous-build-multi') =>
  `${job.split('/').map((seg) => `/job/${seg}`).join('')}/job/${branch.replace(/\//g, '%2F')}/api/json`;
const JENKINS_ROOT_PATH = jenkinsRootPath();
const jenkinsBranchPath = (branch: string) => jenkinsJobBranchPath(branch);

// Replaces the old curl-based `makeJenkinsRestBin`: an `apiAnswers` map for
// `makeJenStub`, answering `body` at both the root and branch paths for
// `job` (default: `makeJenkinsRepo`'s own default job) and `branch` — mirrors
// the old stub's "same body everywhere" default. `branchBody`, where given,
// overrides the branch path alone, the same role `branchSeg`/`branchAnswer`
// played: a test making the branch URL 404 while the job URL answers.
function jenkinsRestApiAnswers(body: any, { job = 'webbloqs/continuous-build-multi', branch, branchBody } = {}) {
  const answers = { [jenkinsRootPath(job)]: { body } };
  if (branch) answers[jenkinsJobBranchPath(branch, job)] = { body: branchBody ?? body };
  return answers;
}

// Rewrites an already-written `jen` stub's `api` case arms in place, for the
// plain-job/multibranch REST fixtures that build the stub first (for its
// `jobsJson`/`viewJson` plumbing) and only decide the REST answers after.
// `defaultBody`, where given, replaces the unmatched arm's 404 — the old
// curl-based stub answered every URL identically, so a path this map does not
// name (any branch segment a test never bothered to list) must still answer
// rather than fall through to a refusal only the NAMED paths were meant to
// avoid.
function patchJenApiAnswers(jen: { dir: any; callsFile?: string; }, apiAnswers: { [s: string]: unknown; }|ArrayLike<unknown>, defaultBody: string|undefined) {
  const apiCases = Object.entries(apiAnswers)
    .map(
      ([apiPath, { body: ansBody = '', exit: ansExit = 0, stderr: ansStderr = '' }]) => `
  "${apiPath.replace(/"/g, '\\"')}")
    ${ansStderr ? `printf '%s\\n' '${ansStderr.replace(/'/g, `'\\''`)}' >&2` : ':'}
    printf '%s' '${String(ansBody).replace(/'/g, `'\\''`)}'
    exit ${ansExit}
    ;;`,
    )
    .join('\n');
  const defaultArm =
    defaultBody === undefined
      ? `  *)\n    printf '%s\\n' 'error: HTTP 404' >&2\n    exit 1\n    ;;`
      : `  *)\n    printf '%s' '${String(defaultBody).replace(/'/g, `'\\''`)}'\n    exit 0\n    ;;`;
  const jenFile = path.join(jen.dir, 'jen');
  const patched = readFileSync(jenFile, 'utf8').replace(
    /case "\$_apipath" in\n(?:.|\n)*?\n  \*\)\n(?:.|\n)*?\n    ;;\n  esac/,
    `case "$_apipath" in\n${apiCases}\n${defaultArm}\n  esac`,
  );
  writeFileSync(jenFile, patched);
}

// `jen api` answers for the pr-list sha-bound path: one build matching `sha`
// with the given Jenkins `result` word (`null` for still-building), answered
// identically for the branch path and the root path — a caller that reaches
// either learns the same history.
function jenkinsPrApiAnswers({ sha, result, branch }) {
  const builds = JSON.stringify({ builds: [
    { number: 9, result, building: result === null, timestamp: 1790000000000,
      url: 'https://ci.test/9/', actions: [{ lastBuiltRevision: { SHA1: sha } }] },
  ] });
  const answer = { body: builds };
  return { [jenkinsBranchPath(branch)]: answer, [JENKINS_ROOT_PATH]: answer };
}

const ghRowWithSha = (head: string, sha: string) => JSON.stringify([
  { number: 100, title: head, state: 'OPEN', headRefName: head, isDraft: false,
    statusCheckRollup: [], mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN',
    reviewDecision: null, url: 'https://example.test/pr/100', headRefOid: sha,
    author: { login: 'x' }, updatedAt: '', mergedAt: null },
]);

test('host: a Jenkins build that was aborted reads unknown on the PR row, bound to its head sha', () => {
  // Done-when 3 (gap 10): the sha-run path already maps ABORTED to `cancelled`
  // (jenkinsConclusion); the PR-row `checks` enum has no such word, so ABORTED
  // lands on `unknown` here — the same honest "no verdict" NOT_BUILT gets,
  // never carried over as the branch-colour map's stale `green`/`failing`.
  const repo = makeJenkinsRepo();
  const sha = 'sha-aborted';
  const hostStubs = makeStubs({ ghJson: ghRowWithSha('feature/green', sha) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS, apiAnswers: jenkinsPrApiAnswers({ sha, result: 'ABORTED', branch: 'feature/green' }) });
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich'], {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`,
      PLOT_HOST: '',
      ...jenkinsHome(),
    },
  });
  assert.equal(res.status, 0, res.stderr);
  const rows = rowsByHead(res.stdout);
  assert.equal(rows.get('feature/green').checks, 'unknown');
  assert.equal(rows.get('feature/green').checksSha, sha,
    'an aborted build still binds the row to the head it was measured against');
  assert.deepEqual(rows.get('feature/green').failing_checks, []);
  assert.equal(rows.get('feature/green').checksLookup, undefined,
    'Jenkins answered this row — that is a different fact from the pass never asking it');
});

test('host: a Jenkins build that was never built reads unknown on the PR row, unbound', () => {
  // A build that was never built is no run for its sha
  // (2026-10-21-jenkins-run-for-sha-can-answer.md, Design §1), so the row
  // reads unknown with no bound sha. A naive implementation mapping only the
  // happy path would fall through the colour table's else branch and leave
  // this at the branch-colour map's stale answer (`failing`) instead.
  const repo = makeJenkinsRepo();
  const sha = 'sha-notbuilt';
  const hostStubs = makeStubs({ ghJson: ghRowWithSha('feature/red', sha) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS, apiAnswers: jenkinsPrApiAnswers({ sha, result: 'NOT_BUILT', branch: 'feature/red' }) });
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich'], {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`,
      PLOT_HOST: '',
      ...jenkinsHome(),
    },
  });
  assert.equal(res.status, 0, res.stderr);
  const rows = rowsByHead(res.stdout);
  assert.equal(rows.get('feature/red').checks, 'unknown');
  assert.equal(rows.get('feature/red').checksSha, '', 'no run binds the row to a sha');
  assert.deepEqual(rows.get('feature/red').failing_checks, []);
  assert.equal(rows.get('feature/red').checksLookup, undefined,
    'Jenkins answered this row — that is a different fact from the pass never asking it');
});

test('host: a push after the last build reads unknown on the new head, not the old colour', () => {
  // Done-when: a push between builds must not carry over the OLD head's
  // colour. `feature/green`'s branch-colour map still says `blue` (measured
  // against a PREVIOUS head), but the new head has no matching Jenkins build
  // yet. The colour cannot bind to the head, so it reads `unknown`, never
  // `pending` (plan 2026-10-16-the-agent-s-ci-wait-never, gap 3).
  const repo = makeJenkinsRepo();
  const newSha = 'sha-superseding-push';
  const hostStubs = makeStubs({ ghJson: ghRowWithSha('feature/green', newSha) });
  // The REST history carries a build for a DIFFERENT (older) sha only.
  const jen = makeJenStub({ jobsJson: JEN_JOBS, apiAnswers: jenkinsPrApiAnswers({ sha: 'sha-old-head', result: 'SUCCESS', branch: 'feature/green' }) });
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich'], {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`,
      PLOT_HOST: '',
      ...jenkinsHome(),
    },
  });
  assert.equal(res.status, 0, res.stderr);
  const rows = rowsByHead(res.stdout);
  assert.equal(rows.get('feature/green').checks, 'unknown',
    'the new head has no Jenkins build yet, so it must not read the old head\'s green');
  assert.equal(rows.get('feature/green').checksSha, '',
    'no sha-bound match exists for the new head, so checksSha stays unbound');
  assert.match(readFileSync(jen.callsFile, 'utf8'), /api /,
    'pending must come from a Jenkins answer, so the sha lookup must have reached jen api');
});

// Rows with a head sha, so the sha-bound lookup is reached; `ghRowsFor` carries none.
const ghRowsWithSha = (pairs: string[][]|[any,any,(string|undefined)?][]) => JSON.stringify(pairs.map(([head, sha, updatedAt = '']: any, i: number) => ({
  number: 200 + i, title: head, state: 'OPEN', headRefName: head, isDraft: false,
  statusCheckRollup: [], mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN',
  reviewDecision: null, url: `https://example.test/pr/${200 + i}`, headRefOid: sha,
  author: { login: 'x' }, updatedAt, mergedAt: null,
})));

// A `curl` that records argv and fails — a test asserting zero calls to it
// fails loudly if `jenkins_sha_runs` ever falls back to the old transport.
const makeCurlUnreached = () => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-jencurl-')));
  const argvFile = path.join(dir, 'curl.argv');
  writeFileSync(path.join(dir, 'curl'), `#!/usr/bin/env bash
printf '%s\\n' "$@" >> "${argvFile}"
exit 1
`);
  chmodSync(path.join(dir, 'curl'), 0o755);
  return { dir, argvFile };
};

const curlCalls = (argvFile: string|number|URL|Buffer<ArrayBufferLike>) => (existsSync(argvFile) ? readFileSync(argvFile, 'utf8').split('\n').filter(Boolean) : []);

const apiCalls = (callsFile: string|number|URL|Buffer<ArrayBufferLike>) =>
  existsSync(callsFile)
    ? readFileSync(callsFile, 'utf8').split('\n').filter((l) => l.startsWith('api ') || l.includes(' api '))
    : [];

// Every branch's own path, answered by the SAME jen response, to exercise a
// pass over several rows with one fixture — the shape `makeCurlAnswering`'s
// old "answer every URL" stub gave for free.
const jenkinsApiAnswersForBranches = (branches: string[], answer: { body: string; }) => {
  const answers = { [JENKINS_ROOT_PATH]: answer };
  for (const branch of branches) answers[jenkinsBranchPath(branch)] = answer;
  return answers;
};

const runJenkinsShaRows = ({ pairs, curl, apiAnswers, apiMissing }) => {
  const hostStubs = makeStubs({ ghJson: ghRowsWithSha(pairs) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS, apiAnswers, apiMissing });
  const env = {
    ...process.env,
    PLOT_HOST: '',
    PATH: `${curl.dir}:${jen.dir}:${hostStubs.dir}:${process.env.PATH}`,
    ...jenkinsHome(),
  };
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich'], { cwd: makeJenkinsRepo(), encoding: 'utf8', env });
  assert.equal(res.status, 0, res.stderr);
  return { rows: rowsByHead(res.stdout), jen };
};

const jenkinsBuildsFor = (sha: string, result: string, second: { branch: any; sha: any; headBranch: any; }|undefined) => JSON.stringify({ builds: [
  { number: 9, result, building: false, timestamp: 1790000000000, url: 'https://ci.test/9/',
    actions: second
      ? [{ lastBuiltRevision: { SHA1: sha, branch: [{ name: `origin/${second.branch || 'develop'}` }] } },
         { lastBuiltRevision: { SHA1: second.sha, branch: [{ name: `origin/${second.headBranch || 'feature/red'}` }] } }]
      : [{ lastBuiltRevision: { SHA1: sha } }] },
] });

test('host: a sha lookup with a failing jen api keeps the branch colour of green and failing rows', () => {
  // `jenkins_sha_runs` exits 4 when `jen api` cannot answer: Jenkins was not
  // asked, so no row may read `pending` from it. The colour stays, unbound.
  const curl = makeCurlUnreached();
  const { rows } = runJenkinsShaRows({ pairs: [['feature/green', 'sha-g'], ['feature/red', 'sha-r']], curl, apiMissing: true });
  assert.equal(rows.get('feature/green').checks, 'green');
  assert.equal(rows.get('feature/green').checksSha, '');
  assert.equal(rows.get('feature/red').checks, 'failing');
  assert.deepEqual(rows.get('feature/red').failing_checks, ['webbloqs/continuous-build-multi/feature/red']);
  assert.deepEqual(curlCalls(curl.argvFile), [], 'the sha lookup never falls back to curl');
});

test('host: a sha lookup that Jenkins answers with HTML keeps the branch colour and stops asking', () => {
  // An HTML body fails the `builds` test on both URLs, and `jenkins_sha_runs`
  // exits 4. The colour stays, and the pass asks no further row: whatever made
  // one lookup unanswerable makes the next one cost two more calls for nothing.
  const curl = makeCurlUnreached();
  const html = { body: '<html><body>Authentication required</body></html>' };
  const { rows, jen } = runJenkinsShaRows({
    pairs: [['feature/green', 'sha-g'], ['feature/red', 'sha-r']],
    curl,
    apiAnswers: jenkinsApiAnswersForBranches(['feature/green', 'feature/red'], html),
  });
  assert.equal(rows.get('feature/green').checks, 'green');
  assert.equal(rows.get('feature/red').checks, 'failing');
  assert.equal(rows.get('feature/red').checksSha, '');
  assert.equal(apiCalls(jen.callsFile).length, 2,
    'one lookup: the multibranch path, then the plain one, and no lookup for the second row');
});

test('host: a sha lookup answered with no build of the head reads unknown, never pending', () => {
  const curl = makeCurlUnreached();
  const answer = { body: jenkinsBuildsFor('sha-older-head', 'SUCCESS') };
  const { rows, jen } = runJenkinsShaRows({
    pairs: [['feature/green', 'sha-new-head'], ['feature/red', 'sha-new-red']],
    curl,
    apiAnswers: jenkinsApiAnswersForBranches(['feature/green', 'feature/red'], answer),
  });
  assert.equal(rows.get('feature/green').checks, 'unknown');
  assert.equal(rows.get('feature/red').checks, 'unknown');
  assert.deepEqual(rows.get('feature/red').failing_checks, []);
  assert.equal(apiCalls(jen.callsFile).length, 2, 'one multibranch call per row');
});

test('host: a sha lookup answered with a build of the head reads that build, bound to the head', () => {
  const curl = makeCurlUnreached();
  const answer = { body: jenkinsBuildsFor('sha-head', 'SUCCESS') };
  const { rows } = runJenkinsShaRows({
    pairs: [['feature/red', 'sha-head']],
    curl,
    apiAnswers: jenkinsApiAnswersForBranches(['feature/red'], answer),
  });
  assert.equal(rows.get('feature/red').checks, 'green',
    'the branch colour says red, and the build of this head says SUCCESS');
  assert.equal(rows.get('feature/red').checksSha, 'sha-head');
  assert.deepEqual(rows.get('feature/red').failing_checks, []);
});

// --- Bitbucket pr-state binds its checks to the head ------------------------

test('host: pr-state bitbucket names the head and reads checks unknown without CI jenkins', () => {
  const stubs = makeStubs({
    bbJson: '{"id":5,"state":"OPEN","source":{"branch":{"name":"feature/red"},"commit":{"hash":"sha-head"}},'
      + '"links":{"html":{"href":"https://example.test/pr/5"}},"destination":{"branch":{"name":"main"}}}',
  });
  const out = JSON.parse(run(['pr-state', '5'], { env: { PLOT_HOST: 'bitbucket' }, stubs }));
  assert.equal(out.headSha, 'sha-head', 'read from the payload already fetched');
  assert.equal(out.checks, 'unknown');
  assert.equal(out.checksSha, '');
});

// An AMBIGUOUS colour (red) and a head that no build carries: a naive join of
// the branch colour would read `failing`, a build of an older head. The colour
// cannot bind to the head, so the word is `unknown`, never `pending`: `pending`
// holds the merge queue on a head Jenkins may never report.
const bbJenkinsPrState = (args: string[], { build, bbJson, instance, branch = 'feature/red' }: { build: string; bbJson: string; instance?: string; }) => {
  const env = { ...process.env, PLOT_HOST: '', JENKINS_USER: 'env-user', JENKINS_API_TOKEN: 'env-tok' };
  delete env.JENKINS_INSTANCE;
  const hostStubs = makeStubs({ bbJson });
  const answer = typeof build === 'string' ? { body: build } : build;
  const jen = makeJenStub({ jobsJson: JEN_JOBS, apiAnswers: jenkinsApiAnswersForBranches([branch], answer) });
  env.PATH = `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`;
  const res = spawnSync('bash', [adapter, 'pr-state', ...args], { cwd: makeJenkinsRepo({ gitHost: 'bitbucket', instance }), encoding: 'utf8', env });
  assert.equal(res.status, 0, res.stderr);
  return { ...JSON.parse(res.stdout), curls: apiCalls(jen.callsFile).length };
};

const BB_RED_PR = {
  id: 5, state: 'OPEN', source: { branch: { name: 'feature/red' }, commit: { hash: 'sha-new-head' } },
  links: { html: { href: 'https://example.test/pr/5' } }, destination: { branch: { name: 'main' } },
};

test('host: pr-state bitbucket under jenkins reads unknown for a head no build carries, by number', () => {
  const out = bbJenkinsPrState(['5', '--with-checks'], {
    build: jenkinsBuildsFor('sha-older-head', 'FAILURE'),
    bbJson: JSON.stringify(BB_RED_PR),
  });
  assert.equal(out.headSha, 'sha-new-head');
  assert.equal(out.checks, 'unknown', 'the branch colour is red, and the colour is not about this head');
  assert.equal(out.checksSha, '');
});

test('host: pr-state bitbucket under jenkins reads unknown for a head no build carries, by branch', () => {
  const out = bbJenkinsPrState(['feature/red', '--with-checks'], {
    build: jenkinsBuildsFor('sha-older-head', 'FAILURE'),
    bbJson: JSON.stringify([BB_RED_PR]),
  });
  assert.equal(out.number, 5);
  assert.equal(out.checks, 'unknown');
});

test('host: pr-state bitbucket under jenkins reads the build of the head, bound to it', () => {
  const out = bbJenkinsPrState(['5', '--with-checks'], {
    build: jenkinsBuildsFor('sha-new-head', 'SUCCESS'),
    bbJson: JSON.stringify(BB_RED_PR),
  });
  assert.equal(out.checks, 'green', 'the colour says red, and the build of this head says SUCCESS');
  assert.equal(out.checksSha, 'sha-new-head');
});

// Real shapes: Bitbucket's pull request names its head by a 12-character short
// hash, and Jenkins records the 40-character `lastBuiltRevision.SHA1`.
const BB_SHORT = '3f9c2a7b1d04';
const JENKINS_FULL = `${BB_SHORT}8e6a5c4b3d2f1e0a9b8c7d6e5f4a`;
const BB_SHORT_PR = { ...BB_RED_PR, source: { branch: { name: 'feature/red' }, commit: { hash: BB_SHORT } } };

test('host: pr-state bitbucket under jenkins binds a short head hash to the full Jenkins sha it begins', () => {
  assert.equal(BB_SHORT.length, 12);
  assert.equal(JENKINS_FULL.length, 40);
  const out = bbJenkinsPrState(['5', '--with-checks'], { build: jenkinsBuildsFor(JENKINS_FULL, 'SUCCESS'), bbJson: JSON.stringify(BB_SHORT_PR) });
  assert.equal(out.headSha, BB_SHORT);
  assert.equal(out.checks, 'green', 'the build of this head says SUCCESS, and the colour says red');
  assert.equal(out.checksSha, BB_SHORT, 'bound to the head the row names');
});

test('host: pr-state bitbucket under jenkins does not bind a short head hash to a full sha it does not begin', () => {
  const other = `0${JENKINS_FULL.slice(1)}`;
  const out = bbJenkinsPrState(['5', '--with-checks'], { build: jenkinsBuildsFor(other, 'SUCCESS'), bbJson: JSON.stringify(BB_SHORT_PR) });
  assert.equal(out.checks, 'unknown', 'no build carries this head, so the red colour cannot bind to it');
  assert.equal(out.checksSha, '');
});

test('host: pr-state bitbucket under jenkins with no Jenkins instance answers, reading checks unknown', () => {
  const out = bbJenkinsPrState(['5', '--with-checks'], { build: jenkinsBuildsFor(JENKINS_FULL, 'SUCCESS'), bbJson: JSON.stringify(BB_SHORT_PR), instance: '' });
  assert.equal(out.state, 'OPEN', 'the pull request state does not depend on the CI');
  assert.equal(out.headSha, BB_SHORT);
  assert.equal(out.checks, 'unknown');
  assert.equal(out.curls, 0, 'with no instance, nothing reaches Jenkins');
});

// --- Bitbucket pr-list binds its checks to the head, the pr-state treatment
// above applied to the listing arm (plan bitbucket-jenkins-pr-list-binds-a).

const bbRowsFor = (rows: { id: number; head: string; sha: string; }[]|{ id: any; head: any; sha: any; state?: string|undefined; updatedAt?: string|undefined; }[]) => JSON.stringify(rows.map(({ id, head, sha, state = 'OPEN', updatedAt = '' }) => ({
  id, title: head, state, source: { branch: { name: head }, commit: { hash: sha } },
  links: { html: { href: `https://example.test/pr/${id}` } }, destination: { branch: { name: 'main' } },
  updated_on: updatedAt, author: { nickname: 'x' },
})));

const runBbJenkinsPrList = ({ rows, build, instance }) => {
  const env = { ...process.env, PLOT_HOST: '', JENKINS_USER: 'env-user', JENKINS_API_TOKEN: 'env-tok' };
  delete env.JENKINS_INSTANCE;
  const hostStubs = makeStubs({ bbJson: bbRowsFor(rows) });
  const answer = typeof build === 'string' ? { body: build } : build;
  const jen = makeJenStub({ jobsJson: JEN_JOBS, apiAnswers: jenkinsApiAnswersForBranches(rows.map((r: { head: any; }) => r.head), answer) });
  env.PATH = `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`;
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich'], { cwd: makeJenkinsRepo({ gitHost: 'bitbucket', instance }), encoding: 'utf8', env });
  assert.equal(res.status, 0, res.stderr);
  return { rows: rowsByHead(res.stdout), curls: apiCalls(jen.callsFile).length };
};

// `plot/review` is not Jenkins', so under Jenkins it costs a status read: only
// an open row Jenkins reads green on its head is asked. The stub answers a
// SUCCESSFUL `plot/review` on `bbReviewSha`'s statuses.
const runBbJenkinsReviewList = (result: string) => {
  const env = { ...process.env, PLOT_HOST: '', JENKINS_USER: 'env-user', JENKINS_API_TOKEN: 'env-tok' };
  delete env.JENKINS_INSTANCE;
  const rows = [{ id: 5, head: 'feature/red', sha: BB_SHORT }];
  const hostStubs = makeStubs({ bbJson: bbRowsFor(rows), bbReviewSha: BB_SHORT });
  const jen = makeJenStub({ jobsJson: JEN_JOBS, apiAnswers: jenkinsApiAnswersForBranches(['feature/red'], { body: jenkinsBuildsFor(JENKINS_FULL, result) }) });
  env.PATH = `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`;
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich'], { cwd: makeJenkinsRepo({ gitHost: 'bitbucket' }), encoding: 'utf8', env });
  assert.equal(res.status, 0, res.stderr);
  return rowsByHead(res.stdout).get('feature/red');
};

test('host: pr-list bitbucket under jenkins reads plot/review for a row green on its head', () => {
  const row = runBbJenkinsReviewList('SUCCESS');
  assert.equal(row.checks, 'green');
  assert.equal(row.ciChecks, 'green', 'Jenkins\' colour is the CI colour');
  assert.equal(row.plotReview, 'success');
  assert.equal(row.plotReviewSha, BB_SHORT, 'the review sits on the head the statuses were read for');
});

test('host: pr-list bitbucket under jenkins asks no review of a row that is not green', () => {
  const row = runBbJenkinsReviewList('FAILURE');
  assert.equal(row.checks, 'failing');
  assert.equal(row.ciChecks, 'failing');
  assert.equal(row.plotReview, undefined, 'not asked, so not absent either');
});

test('host: pr-list bitbucket under jenkins binds a short head hash to the full Jenkins sha it begins', () => {
  // The exact case a naive implementation (reading $jmap directly, as the
  // arm did before this fix) passes without: `feature/red`'s branch colour is
  // `red` (ambiguous — ties to a head), and the head sha is a 12-character
  // Bitbucket short hash matching a 40-character Jenkins SHA1 only by prefix.
  assert.equal(BB_SHORT.length, 12);
  assert.equal(JENKINS_FULL.length, 40);
  const { rows } = runBbJenkinsPrList({
    rows: [{ id: 5, head: 'feature/red', sha: BB_SHORT }],
    build: jenkinsBuildsFor(JENKINS_FULL, 'SUCCESS'),
  });
  assert.equal(rows.get('feature/red').headSha, BB_SHORT);
  assert.equal(rows.get('feature/red').checks, 'green', 'the build of this head says SUCCESS, and the colour says red');
  assert.equal(rows.get('feature/red').checksSha, BB_SHORT, 'bound to the head the row names');
});

test('host: pr-list bitbucket under jenkins reads unknown for a head no build carries, never the stale colour', () => {
  // A push between builds: the branch-colour map still answers for the
  // PREVIOUS head, and the new head has no matching build yet. Reading
  // $jmap directly would report the old head's `red` as `failing`; the fix
  // must read `unknown`, never `pending` or the stale colour.
  const { rows } = runBbJenkinsPrList({
    rows: [{ id: 5, head: 'feature/red', sha: BB_SHORT }],
    build: jenkinsBuildsFor('sha-older-head-not-a-prefix-match', 'FAILURE'),
  });
  assert.equal(rows.get('feature/red').checks, 'unknown', 'no build carries this head, so the red colour cannot bind to it');
  assert.equal(rows.get('feature/red').checksSha, '');
});

test('host: pr-list bitbucket without jenkins reads no Jenkins colour', () => {
  // Without CI: jenkins the Bitbucket arm reads the head commit's build
  // statuses, never a Jenkins colour (bitbucket-build-statuses.test.ts). This
  // stub answers no status, so the row reads unknown and unbound.
  const hostStubs = makeStubs({ bbJson: bbRowsFor([{ id: 5, head: 'feature/red', sha: BB_SHORT }]) });
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich'], {
    cwd: trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-bb-nojen-'))),
    encoding: 'utf8',
    env: { ...process.env, PLOT_HOST: 'bitbucket', PATH: `${hostStubs.dir}:${process.env.PATH}` },
  });
  assert.equal(res.status, 0, res.stderr);
  const rows = rowsByHead(res.stdout);
  assert.equal(rows.get('feature/red').checks, 'unknown');
  assert.equal(rows.get('feature/red').checksSha, '', 'a head with no readable build status binds no sha');
});

// Every `pr-list` arm, both backends, must carry `head`, `headSha` and
// `draft` on its rows — the contract the plain Bitbucket arm broke (#3089).
// Pinned per arm so a future regression on any one of the five fails here
// rather than surfacing as a silent "plan not found" three layers up.
test('host: pr-list every arm on both backends carries head, headSha and draft', () => {
  // GitHub plain
  {
    const stubs = makeStubs({
      ghJson: JSON.stringify([{
        number: 7, title: 't', state: 'OPEN', headRefName: 'feature/gh-plain', isDraft: true,
        url: 'https://example.test/pr/7', updatedAt: '', headRefOid: 'ghplainsha', mergedAt: '',
      }]),
    });
    const out = JSON.parse(run(['pr-list'], { env: { PLOT_HOST: 'github' }, stubs }));
    assert.equal(out.head, 'feature/gh-plain');
    assert.equal(out.headSha, 'ghplainsha');
    assert.equal(out.draft, true);
  }
  // GitHub rich (no Jenkins)
  {
    const stubs = makeStubs({
      ghJson: JSON.stringify([{
        number: 8, title: 't', state: 'OPEN', headRefName: 'feature/gh-rich', isDraft: false,
        statusCheckRollup: [], mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: null,
        url: 'https://example.test/pr/8', headRefOid: 'ghrichsha',
      }]),
    });
    const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs }));
    assert.equal(out.head, 'feature/gh-rich');
    assert.equal(out.headSha, 'ghrichsha');
    assert.equal(out.draft, false);
  }
  // Bitbucket plain
  {
    const stubs = makeStubs({
      bbJson: JSON.stringify([{
        id: 9, title: 't', state: 'OPEN', draft: true,
        source: { branch: { name: 'feature/bb-plain' }, commit: { hash: 'bbplainsha12' } },
      }]),
    });
    const out = JSON.parse(run(['pr-list'], { env: { PLOT_HOST: 'bitbucket' }, stubs }));
    assert.equal(out.head, 'feature/bb-plain');
    assert.equal(out.headSha, 'bbplainsha12');
    assert.equal(out.draft, true);
  }
  // Bitbucket rich, without Jenkins
  {
    const stubs = makeStubs({
      bbJson: JSON.stringify([{
        id: 10, title: 't', state: 'OPEN', draft: false,
        source: { branch: { name: 'feature/bb-rich' }, commit: { hash: 'bbrichsha123' } },
        links: { html: { href: 'https://example.test/pr/10' } },
      }]),
    });
    const out = JSON.parse(run(['pr-list', '--rich'], { env: { PLOT_HOST: 'bitbucket' }, stubs }));
    assert.equal(out.head, 'feature/bb-rich');
    assert.equal(out.headSha, 'bbrichsha123');
    assert.equal(out.draft, false);
  }
  // Bitbucket rich, with Jenkins
  {
    const { rows } = runBbJenkinsPrList({
      rows: [{ id: 11, head: 'feature/bb-jenkins', sha: BB_SHORT }],
      build: jenkinsBuildsFor(JENKINS_FULL, 'SUCCESS'),
    });
    const row = rows.get('feature/bb-jenkins');
    assert.equal(row.head, 'feature/bb-jenkins');
    assert.equal(row.headSha, BB_SHORT);
    assert.equal(row.draft, false);
  }
});

test('host: pr-list bitbucket under jenkins reads unknown, never a stale colour, for rows past the lookup cap', () => {
  // The Bitbucket counterpart of the GitHub cap test below — same defect,
  // same fix (bitbucket-jenkins-pr-list-rows-past). Seven rows, each an
  // ambiguous branch colour (green) with its own head sha: `rowsToBind` binds
  // the five most recently updated by sha, and the two oldest must read
  // `unknown` with no `checksSha` rather than the branch's green colour,
  // which may belong to a commit this PR no longer carries.
  const rows = Array.from({ length: 7 }, (_, i) => ({
    id: 10 + i, head: `feature/b${i}`, sha: `sha-${i}`, updatedAt: `2026-10-17T0${i}:00:00Z`,
  }));
  const env = { ...process.env, PLOT_HOST: '', JENKINS_USER: 'env-user', JENKINS_API_TOKEN: 'env-tok' };
  delete env.JENKINS_INSTANCE;
  const hostStubs = makeStubs({ bbJson: bbRowsFor(rows) });
  const many = JSON.stringify(Array.from({ length: 7 }, (_, i) => (
    { _class: 'org.jenkinsci.plugins.workflow.job.WorkflowJob', name: `feature/b${i}`, color: 'blue' })));
  const jen = makeJenStub({
    jobsJson: many,
    apiAnswers: jenkinsApiAnswersForBranches(rows.map((r) => r.head), { body: jenkinsBuildsFor('sha-6', 'FAILURE') }),
  });
  env.PATH = `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`;
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich'], { cwd: makeJenkinsRepo({ gitHost: 'bitbucket' }), encoding: 'utf8', env });
  assert.equal(res.status, 0, res.stderr);
  const out = rowsByHead(res.stdout);
  const asked = apiCalls(jen.callsFile);
  assert.equal(asked.length, 5, `seven ambiguous rows with a head sha cost five calls:\n${asked.join('\n')}`);
  assert.equal(out.get('feature/b6').checks, 'failing', 'the newest row is read by sha');
  assert.equal(out.get('feature/b6').checksLookup, undefined, 'a row Jenkins answered carries no checksLookup');
  assert.equal(out.get('feature/b0').checks, 'unknown', 'a row past the cap must not read its branch colour as the head\'s checks');
  assert.equal(out.get('feature/b0').checksSha, '');
  assert.equal(out.get('feature/b0').checksLookup, 'skipped', 'a row past the cap is not the same fact as Jenkins answering unknown');
  assert.equal(out.get('feature/b1').checks, 'unknown', 'same for the other row past the cap');
  assert.equal(out.get('feature/b1').checksSha, '');
  assert.equal(out.get('feature/b1').checksLookup, 'skipped');
  for (const row of out.values()) {
    assert.ok(!(row.checks === 'green' && (row.checksSha ?? '') === ''), `row past the cap must not read green with no checksSha: ${JSON.stringify(row)}`);
    assert.ok(!(row.checks === 'failing' && (row.checksSha ?? '') === '' && row.head !== 'feature/b6'), `row past the cap must not read failing with no checksSha: ${JSON.stringify(row)}`);
  }
});

test('host: pr-list bitbucket under jenkins still reads a row inside the cap by its bound colour', () => {
  // Catches a fix that blanks every row rather than only the ones past the
  // cap: three ambiguous rows, all inside SHA_LOOKUPS_PER_PASS, must all bind.
  const rows = [
    { id: 20, head: 'feature/c0', sha: 'sha-c0', updatedAt: '2026-10-17T03:00:00Z' },
    { id: 21, head: 'feature/c1', sha: 'sha-c1', updatedAt: '2026-10-17T02:00:00Z' },
    { id: 22, head: 'feature/c2', sha: 'sha-c2', updatedAt: '2026-10-17T01:00:00Z' },
  ];
  const env = { ...process.env, PLOT_HOST: '', JENKINS_USER: 'env-user', JENKINS_API_TOKEN: 'env-tok' };
  delete env.JENKINS_INSTANCE;
  const hostStubs = makeStubs({ bbJson: bbRowsFor(rows) });
  const many = JSON.stringify(rows.map((r) => (
    { _class: 'org.jenkinsci.plugins.workflow.job.WorkflowJob', name: r.head, color: 'blue' })));
  const jen = makeJenStub({
    jobsJson: many,
    apiAnswers: jenkinsApiAnswersForBranches(rows.map((r) => r.head), { body: jenkinsBuildsFor('sha-c1', 'SUCCESS') }),
  });
  env.PATH = `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`;
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich'], { cwd: makeJenkinsRepo({ gitHost: 'bitbucket' }), encoding: 'utf8', env });
  assert.equal(res.status, 0, res.stderr);
  const out = rowsByHead(res.stdout);
  assert.equal(out.get('feature/c1').checks, 'green', 'a row inside the cap, bound to its own sha, still reads its colour');
  assert.equal(out.get('feature/c1').checksSha, 'sha-c1');
});

// --- pr-state without --with-checks never reaches Jenkins (bitbucket-checks-lookups-bounded) ---

test('host: pr-state bitbucket without --with-checks makes zero Jenkins calls', () => {
  // `bb_state_row`'s default `want` is 0: a caller that does not ask for
  // checks must not pay for `jenkins_instance`/`jenkins_build_map`/
  // `jenkins_bind_rows` — none of them may run, so no `curl` reaches Jenkins
  // and no `jen` call is made either.
  const env = { ...process.env, PLOT_HOST: '', JENKINS_USER: 'env-user', JENKINS_API_TOKEN: 'env-tok' };
  delete env.JENKINS_INSTANCE;
  const hostStubs = makeStubs({
    bbJson: JSON.stringify(BB_RED_PR),
  });
  const jen = makeJenStub({
    jobsJson: JEN_JOBS,
    apiAnswers: jenkinsApiAnswersForBranches(['feature/red'], { body: jenkinsBuildsFor('sha-head', 'SUCCESS') }),
  });
  env.PATH = `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`;
  const res = spawnSync('bash', [adapter, 'pr-state', '5'], { cwd: makeJenkinsRepo({ gitHost: 'bitbucket' }), encoding: 'utf8', env });
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);
  assert.equal(out.checks, 'unknown', 'no checks asked for, so no checks answered');
  assert.deepEqual(apiCalls(jen.callsFile), [], 'checks not asked for: zero Jenkins REST calls');
  assert.deepEqual(callsOf(jen.callsFile), [], 'checks not asked for: zero jen CLI calls');
});

test('host: pr-state bitbucket with --with-checks reads the same bound checks as before', () => {
  // The flag's positive case: naming --with-checks must still reach Jenkins
  // and bind the head's own sha, exactly as pr-state did before the flag
  // existed — this guards against the default flipping the wrong way.
  const out = bbJenkinsPrState(['5', '--with-checks'], {
    build: jenkinsBuildsFor('sha-new-head', 'SUCCESS'),
    bbJson: JSON.stringify(BB_RED_PR),
  });
  assert.equal(out.checks, 'green', 'the colour says red, and the build of this head says SUCCESS');
  assert.equal(out.checksSha, 'sha-new-head');
  assert.ok(out.curls > 0, 'asking for checks does reach Jenkins');
});

// --- the merge controller asks pr-state for checks ---------------------------

// Runs `plot-ask.mjs merge 5 <BB_SHORT>` in a Bitbucket + Jenkins sandbox whose
// `plot/review` status carries `reviewDescription`. `prepare` runs on the
// sandbox after its `origin` remote is added.
const askBitbucketMerge = async ({ reviewDescription = '', prepare = () => {} } = {}) => {
  const requests: (string|undefined)[] = [];
  const server = createServer((req, res) => {
    requests.push(req.url);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(/\/comments/.test(req.url) ? '{"values":[]}' : '{"author":{"nickname":"jan"},"participants":[]}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const env = {
      ...process.env, PLOT_HOST: '', JENKINS_USER: 'env-user', JENKINS_API_TOKEN: 'env-tok',
      BB_EMAIL: 'a@example.test', BB_TOKEN: 'tok', BITBUCKET_API_BASE: `http://127.0.0.1:${server.address().port}`,
    };
    delete env.JENKINS_INSTANCE;
    delete env.PLOT_SCRIPTS_DIR;
    const hostStubs = makeStubs({ bbJson: JSON.stringify(BB_SHORT_PR), bbReviewSha: BB_SHORT, bbReviewDescription: reviewDescription });
    const jen = makeJenStub({
      jobsJson: JEN_JOBS,
      apiAnswers: jenkinsApiAnswersForBranches(['feature/red'], { body: jenkinsBuildsFor(JENKINS_FULL, 'SUCCESS') }),
    });
    env.PATH = `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`;
    const ask = path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'board', 'plot-ask.mjs');
    const cwd = makeJenkinsRepo({ gitHost: 'bitbucket' });
    execFileSync('git', ['remote', 'add', 'origin', 'git@bitbucket.org:myws/myrepo.git'], { cwd });
    prepare(cwd);
    const res = await new Promise((resolve) => {
      const child = spawn('node', [ask, 'merge', '5', BB_SHORT], { cwd, env });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (d) => { stdout += d; });
      child.stderr.on('data', (d) => { stderr += d; });
      child.on('close', (status) => resolve({ status, stdout, stderr }));
    });
    assert.notEqual(res.stdout.trim(), '', res.stderr);
    return { res, out: JSON.parse(res.stdout.trim().split('\n').pop()), hostStubs, jen, requests };
  } finally {
    server.close();
  }
};

test('host: plot-ask merge on bitbucket under jenkins reads the bound green check and merges', async () => {
  // `mergeAt` refuses unless `checks` reads `green`, and `pr-state` reads
  // Bitbucket checks only under `--with-checks`. Without the flag from the
  // `Host.prState` adapter every Bitbucket + Jenkins merge refused
  // `checks-not-green` (#2619). The merge also reads the PR's conversation,
  // which is in-process only: a credential and a stand-in API answer it, and
  // the child runs async because the stand-in lives in this process.
  const { res, out, hostStubs, jen, requests } = await askBitbucketMerge();
  assert.equal(out.merged, true, `the bound check is green, so the merge goes through:\n${res.stdout}\n${res.stderr}`);
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(argvOf(hostStubs.bbArgv).slice(0, 3), ['pr', 'merge', '5']);
  assert.ok(apiCalls(jen.callsFile).length > 0, 'the merge path asked Jenkins for the head');
  assert.ok(requests.some((u) => /\/comments/.test(u)), `the merge read the PR comments: ${JSON.stringify(requests)}`);
});

test('host: plot-ask merge on bitbucket counts a plot/review status written as the operator account', async () => {
  // With no `Review identity`, a status that carries the operator marker is
  // the review: the writer reads unchecked, as before the fallback existed.
  const { res, out, hostStubs } = await askBitbucketMerge({ reviewDescription: 'no HIGH findings (operator account)' });
  assert.equal(out.merged, true, `an operator-written review counts without 'Review identity: separate':\n${res.stdout}\n${res.stderr}`);
  assert.deepEqual(argvOf(hostStubs.bbArgv).slice(0, 3), ['pr', 'merge', '5']);
});

test('host: plot-ask merge on bitbucket under Review identity: separate refuses a status written as the operator account', async () => {
  const separate = (cwd: string) => {
    writeFileSync(path.join(cwd, 'CLAUDE.md'), readFileSync(path.join(cwd, 'CLAUDE.md'), 'utf8') + '- **Review identity:** separate\n');
    execFileSync('git', ['add', 'CLAUDE.md'], { cwd });
    execFileSync('git', ['-c', 'user.email=t@example.test', '-c', 'user.name=t', 'commit', '-q', '-m', 'config'], { cwd });
    execFileSync('git', ['update-ref', 'refs/remotes/origin/main', 'HEAD'], { cwd });
  };
  const { res, out } = await askBitbucketMerge({ reviewDescription: 'no HIGH findings (operator account)', prepare: separate });
  assert.equal(out.merged, false, `${res.stdout}\n${res.stderr}`);
  assert.equal(out.reason, 'review-foreign-writer');
});

// --- the merge re-read never asks Jenkins, and head-moved still fires correctly ---

test('host: pr-merge bitbucket re-read makes no Jenkins call either way', () => {
  // The re-read ahead of a Bitbucket merge calls `bb_state_row` with no second
  // argument, so it always takes the no-checks path — it reads only
  // `.headSha`, and a Jenkins outage or a slow Jenkins must never affect
  // whether a merge proceeds. Both the matching and the moved-head case are
  // asserted here, because only one of them stops short of the merge call.
  const matchSha = 'a'.repeat(40);
  const movedSha = 'b'.repeat(40);
  const jen = makeJenStub({
    jobsJson: JEN_JOBS,
    apiAnswers: jenkinsApiAnswersForBranches(['feature/x'], { body: jenkinsBuildsFor('whatever', 'SUCCESS') }),
  });
  const hostStubs = makeStubs({
    bbJson: `{"id":5,"state":"OPEN","source":{"branch":{"name":"feature/x"},"commit":{"hash":"${matchSha}"}},"destination":{"branch":{"name":"main"}},"links":{"html":{"href":"https://example.test/pr/5"}}}`,
  });
  const env = {
    ...process.env, PLOT_HOST: 'bitbucket', JENKINS_USER: 'env-user', JENKINS_API_TOKEN: 'env-tok',
    PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`,
  };
  delete env.JENKINS_INSTANCE;
  // A `CI: jenkins` repository with credentials set, so a Jenkins call would
  // succeed if the re-read made one: zero calls then proves the re-read skips it.
  const cwd = makeJenkinsRepo({ gitHost: 'bitbucket' });
  const matched = spawnSync('bash', [adapter, 'pr-merge', '5', '--match-head', matchSha], { cwd, encoding: 'utf8', env });
  assert.equal(matched.status, 0, matched.stderr);
  assert.deepEqual(argvOf(hostStubs.bbArgv), ['pr', 'merge', '5']);
  assert.deepEqual(apiCalls(jen.callsFile), [], 'a matching head still makes no Jenkins REST call');
  assert.deepEqual(callsOf(jen.callsFile), [], 'a matching head still makes no jen CLI call');

  const refused = spawnSync('bash', [adapter, 'pr-merge', '5', '--match-head', movedSha], { cwd, encoding: 'utf8', env });
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /head-moved/, 'a moved head is still caught with checks never asked for');
  assert.deepEqual(apiCalls(jen.callsFile), [], 'a moved head still makes no Jenkins REST call');
});

// --- --state all spends one cap of five, on OPEN rows only ------------------

test('host: pr-list --state all binds at most five rows in the whole pass, all of them OPEN', () => {
  // Seven ambiguous OPEN rows, plus an ambiguous MERGED and DECLINED row. Each
  // state is its own bind call, and only the open call holds OPEN rows, so the
  // pass asks Jenkins five times: the five newest OPEN rows. The two oldest
  // OPEN rows read `skipped`, and the settled rows are never asked.
  const openHeads = ['o0', 'o1', 'o2', 'o3', 'o4', 'o5', 'o6'];
  const open = bbRowsFor(openHeads.map((head, i) =>
    ({ id: i + 1, head, sha: `sha-${head}`, updatedAt: `2026-10-17T${String(20 - i).padStart(2, '0')}:00:00Z` })));
  const merged = bbRowsFor([
    { id: 8, head: 'm0', sha: 'sha-m0', state: 'MERGED', updatedAt: '2026-10-17T23:00:00Z' },
  ]);
  const declined = bbRowsFor([
    { id: 9, head: 'd0', sha: 'sha-d0', state: 'DECLINED', updatedAt: '2026-10-17T23:00:00Z' },
  ]);
  const bb = makeStrictBbStub({ perState: { open, merged, declined } });
  const jobs = JSON.stringify([...openHeads, 'm0', 'd0'].map((name) =>
    ({ _class: 'org.jenkinsci.plugins.workflow.job.WorkflowJob', name, color: 'blue' })));
  const jen = makeJenStub({
    jobsJson: jobs,
    apiAnswers: jenkinsApiAnswersForBranches(openHeads, { body: jenkinsBuildsFor('sha-o0', 'SUCCESS') }),
  });
  const env = {
    ...process.env, PLOT_HOST: 'bitbucket', JENKINS_USER: 'env-user', JENKINS_API_TOKEN: 'env-tok',
    PATH: `${jen.dir}:${bb.dir}:${process.env.PATH}`,
  };
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich', '--state', 'all'],
    { cwd: makeJenkinsRepo({ gitHost: 'bitbucket' }), encoding: 'utf8', env });
  assert.equal(res.status, 0, res.stderr);
  const asked = apiCalls(jen.callsFile);
  assert.equal(asked.length, 5, `one cap of five for the whole --state all pass:\n${asked.join('\n')}`);
  assert.ok(!asked.some((u) => u.includes('/job/m0/') || u.includes('/job/d0/')), 'settled rows are never asked');
  const rows = rowsByHead(res.stdout);
  for (const head of ['o0', 'o1', 'o2', 'o3', 'o4']) {
    assert.notEqual(rows.get(head).checksLookup, 'skipped', `${head} is one of the five newest OPEN rows`);
  }
  for (const head of ['o5', 'o6']) {
    assert.equal(rows.get(head).checksLookup, 'skipped', `${head} is past the cap`);
  }
});

test('host: pr-list --state all never binds a MERGED or DECLINED row, however ambiguous its colour', () => {
  const open = bbRowsFor([{ id: 1, head: 'o0', sha: 'sha-o0', updatedAt: '2026-10-17T09:00:00Z' }]);
  const merged = bbRowsFor([{ id: 4, head: 'm0', sha: 'sha-m0', state: 'MERGED', updatedAt: '2026-10-17T06:00:00Z' }]);
  const declined = bbRowsFor([{ id: 5, head: 'd0', sha: 'sha-d0', state: 'DECLINED', updatedAt: '2026-10-17T05:00:00Z' }]);
  const bb = makeStrictBbStub({ perState: { open, merged, declined } });
  const jobs = JSON.stringify(['o0', 'm0', 'd0'].map((name) =>
    ({ _class: 'org.jenkinsci.plugins.workflow.job.WorkflowJob', name, color: 'blue' })));
  const jen = makeJenStub({
    jobsJson: jobs,
    apiAnswers: jenkinsApiAnswersForBranches(['o0'], { body: jenkinsBuildsFor('sha-o0', 'SUCCESS') }),
  });
  const env = {
    ...process.env, PLOT_HOST: 'bitbucket', JENKINS_USER: 'env-user', JENKINS_API_TOKEN: 'env-tok',
    PATH: `${jen.dir}:${bb.dir}:${process.env.PATH}`,
  };
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich', '--state', 'all'],
    { cwd: makeJenkinsRepo({ gitHost: 'bitbucket' }), encoding: 'utf8', env });
  assert.equal(res.status, 0, res.stderr);
  const rows = rowsByHead(res.stdout);
  const asked = apiCalls(jen.callsFile);
  assert.ok(!asked.some((u) => u.includes('/job/m0/') || u.includes('/job/d0/')), `MERGED/DECLINED never asked by sha:\n${asked.join('\n')}`);
  assert.equal(rows.get('m0').checks, 'green', 'a MERGED row stands on its raw branch colour, unbound');
  assert.equal(rows.get('m0').checksLookup, undefined, 'never skipped or broken: it was never a candidate');
  assert.equal(rows.get('d0').checks, 'green', 'a DECLINED row stands on its raw branch colour, unbound');
  assert.equal(rows.get('d0').checksLookup, undefined);
});

// --- a named row whose Jenkins ask breaks reads 'broken', not a stale colour ---

test('host: pr-state bitbucket reads unknown with checksLookup broken where a named row\'s ask fails mid-pass', () => {
  // feature/red is ambiguous (ask away) and its build request answers HTML,
  // which breaks the lookup before it can answer. It was named for this pass
  // (`jenkins_bind_rows`'s named-file side-channel), so the row must read
  // 'broken' — never 'skipped' (cap never reached) and never the stale red
  // colour standing in for the current head's checks.
  const out = bbJenkinsPrState(['5', '--with-checks'], {
    build: '<html><body>Authentication required</body></html>',
    bbJson: JSON.stringify(BB_RED_PR),
  });
  assert.equal(out.checks, 'unknown');
  assert.equal(out.checksSha, '');
  assert.equal(out.checksLookup, 'broken', 'named this pass, and the ask broke — distinct from skipped');
});

test('host: pr-list bitbucket under jenkins reads checksLookup broken for a named row whose ask fails, distinct from skipped', () => {
  // The pr-list counterpart: one ambiguous row, well inside the cap, so it is
  // named — and its Jenkins REST call answers HTML, breaking the ask. The row
  // must read 'broken', never 'skipped' (which means "never named").
  const rows = [{ id: 30, head: 'feature/broken', sha: 'sha-broken', updatedAt: '2026-10-17T09:00:00Z' }];
  const env = { ...process.env, PLOT_HOST: '', JENKINS_USER: 'env-user', JENKINS_API_TOKEN: 'env-tok' };
  delete env.JENKINS_INSTANCE;
  const hostStubs = makeStubs({ bbJson: bbRowsFor(rows) });
  const jen = makeJenStub({
    jobsJson: JSON.stringify([
      { _class: 'org.jenkinsci.plugins.workflow.job.WorkflowJob', name: 'feature/broken', color: 'red' },
    ]),
    apiAnswers: jenkinsApiAnswersForBranches(['feature/broken'], { body: '<html><body>Authentication required</body></html>' }),
  });
  env.PATH = `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`;
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich'], { cwd: makeJenkinsRepo({ gitHost: 'bitbucket' }), encoding: 'utf8', env });
  assert.equal(res.status, 0, res.stderr);
  const out = rowsByHead(res.stdout);
  assert.equal(out.get('feature/broken').checks, 'unknown');
  assert.equal(out.get('feature/broken').checksSha, '');
  assert.equal(out.get('feature/broken').checksLookup, 'broken', 'named, and the ask broke — not the same fact as a cap-skipped row');
});

test('host: pr-list --state all reads checksLookup broken for a named OPEN row whose ask fails, across several states in the same pass', () => {
  // `--state all` runs one bind call per state, and only the OPEN call ever
  // names an ambiguous row. A broken ask on that named row must read 'broken'
  // in the same pass where MERGED/DECLINED rows are never asked at all —
  // proving the two states do not share one verdict.
  const open = bbRowsFor([{ id: 1, head: 'feature/broken', sha: 'sha-broken', updatedAt: '2026-10-17T09:00:00Z' }]);
  const merged = bbRowsFor([{ id: 2, head: 'm0', sha: 'sha-m0', state: 'MERGED', updatedAt: '2026-10-17T08:00:00Z' }]);
  const declined = bbRowsFor([{ id: 3, head: 'd0', sha: 'sha-d0', state: 'DECLINED', updatedAt: '2026-10-17T07:00:00Z' }]);
  const bb = makeStrictBbStub({ perState: { open, merged, declined } });
  const jobs = JSON.stringify(['feature/broken', 'm0', 'd0'].map((name) =>
    ({ _class: 'org.jenkinsci.plugins.workflow.job.WorkflowJob', name, color: 'blue' })));
  const jen = makeJenStub({
    jobsJson: jobs,
    apiAnswers: jenkinsApiAnswersForBranches(['feature/broken'], { body: '<html><body>Authentication required</body></html>' }),
  });
  const env = {
    ...process.env, PLOT_HOST: 'bitbucket', JENKINS_USER: 'env-user', JENKINS_API_TOKEN: 'env-tok',
    PATH: `${jen.dir}:${bb.dir}:${process.env.PATH}`,
  };
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich', '--state', 'all'],
    { cwd: makeJenkinsRepo({ gitHost: 'bitbucket' }), encoding: 'utf8', env });
  assert.equal(res.status, 0, res.stderr);
  const asked = apiCalls(jen.callsFile);
  assert.ok(!asked.some((u) => u.includes('/job/m0/') || u.includes('/job/d0/')), `settled rows are never asked:\n${asked.join('\n')}`);
  const rows = rowsByHead(res.stdout);
  assert.equal(rows.get('feature/broken').checks, 'unknown');
  assert.equal(rows.get('feature/broken').checksSha, '');
  assert.equal(rows.get('feature/broken').checksLookup, 'broken', 'named for this pass, and the ask broke — distinct from skipped');
  assert.equal(rows.get('m0').checksLookup, undefined, 'a MERGED row is never a candidate, broken ask or not');
  assert.equal(rows.get('d0').checksLookup, undefined, 'a DECLINED row is never a candidate, broken ask or not');
});

test('host: a refresh reads at most five rows by sha, the most recently updated first', () => {
  // The sha lookup costs one Jenkins call per row; the cap bounds a pass against
  // Jenkins' predicted limit of 60 whatever the number of open PRs.
  const heads = ['feature/green', 'feature/red', 'feature/unstable'];
  const pairs = Array.from({ length: 7 }, (_, i) => [heads[i % 3], `sha-${i}`, `2026-10-17T0${i}:00:00Z`]);
  const many = JSON.stringify(Array.from({ length: 7 }, (_, i) => (
    { _class: 'org.jenkinsci.plugins.workflow.job.WorkflowJob', name: `b${i}`, color: 'blue' })));
  const env = { ...process.env, PLOT_HOST: '', JENKINS_USER: 'env-user', JENKINS_API_TOKEN: 'env-tok' };
  const hostStubs = makeStubs({ ghJson: ghRowsWithSha(pairs.map(([, sha, at], i) => [`b${i}`, sha, at])) });
  const jen = makeJenStub({
    jobsJson: many,
    apiAnswers: jenkinsApiAnswersForBranches(Array.from({ length: 7 }, (_, i) => `b${i}`), { body: jenkinsBuildsFor('sha-6', 'FAILURE') }),
  });
  env.PATH = `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`;
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich'], { cwd: makeJenkinsRepo(), encoding: 'utf8', env });
  assert.equal(res.status, 0, res.stderr);
  const rows = rowsByHead(res.stdout);
  const asked = apiCalls(jen.callsFile);
  assert.equal(asked.length, 5, `seven green rows with a head sha cost five calls:\n${asked.join('\n')}`);
  assert.ok(!asked.some((u) => u.includes('/job/b0/') || u.includes('/job/b1/')), 'the two oldest rows are not asked');
  assert.equal(rows.get('b6').checks, 'failing', 'the newest row is read by sha');
  assert.equal(rows.get('b6').checksLookup, undefined, 'a row Jenkins answered carries no checksLookup');
  assert.equal(rows.get('b0').checks, 'unknown', 'a row past the cap is not bound to its head, so its branch colour must not stand in for it');
  assert.equal(rows.get('b0').checksSha, '');
  assert.equal(rows.get('b0').checksLookup, 'skipped', 'a row past the cap is not the same fact as Jenkins answering unknown');
  assert.equal(rows.get('b1').checks, 'unknown', 'same for the other row past the cap');
  assert.equal(rows.get('b1').checksSha, '');
  assert.equal(rows.get('b1').checksLookup, 'skipped');
});

test('host: --bound-shas rotates past rows already bound to their current head, even when they are newest', () => {
  // Traces the chain `pr-refresh.ts` builds: `boundShasFor(stored)` names every
  // OPEN row's stored checksSha, `--bound-shas <json>` carries it to this
  // adapter, `jenkins_bind_rows`'s fifth argument forwards it, and
  // `rowsToBind`'s ROTATION sorts a row already bound to its current head
  // last. Seven green rows, newest (b6) to oldest (b0) by updatedAt; b2..b6
  // are already bound to their current head via --bound-shas, so with a cap
  // of five the two NEVER-bound rows (b0, b1) must win slots over b5 and b6,
  // which the plain newest-first order (tested above) would pick instead.
  const heads = Array.from({ length: 7 }, (_, i) => `b${i}`);
  const pairs = heads.map((head, i) => [head, `sha-${i}`, `2026-10-17T0${i}:00:00Z`]);
  const jobs = JSON.stringify(heads.map((name) =>
    ({ _class: 'org.jenkinsci.plugins.workflow.job.WorkflowJob', name, color: 'blue' })));
  const env = { ...process.env, PLOT_HOST: '', JENKINS_USER: 'env-user', JENKINS_API_TOKEN: 'env-tok' };
  const hostStubs = makeStubs({ ghJson: ghRowsWithSha(pairs) });
  const jen = makeJenStub({
    jobsJson: jobs,
    apiAnswers: jenkinsApiAnswersForBranches(heads, { body: jenkinsBuildsFor('sha-0', 'SUCCESS') }),
  });
  env.PATH = `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`;
  // b2..b6 already read their current head's sha last pass; b0 and b1 never
  // did. With a cap of five, rotation fills b0 and b1's slots first (the two
  // never-bound rows), then the three remaining slots go to the newest of the
  // bound group (b6, b5, b4) — leaving b2 and b3 (the two OLDEST bound rows)
  // the ones skipped, not b0/b1 as plain newest-first order would skip.
  const boundShas = JSON.stringify({ b2: 'sha-2', b3: 'sha-3', b4: 'sha-4', b5: 'sha-5', b6: 'sha-6' });
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich', '--bound-shas', boundShas],
    { cwd: makeJenkinsRepo(), encoding: 'utf8', env });
  assert.equal(res.status, 0, res.stderr);
  const asked = apiCalls(jen.callsFile);
  assert.equal(asked.length, 5, `rotation still spends the same cap of five:\n${asked.join('\n')}`);
  assert.ok(asked.some((u) => u.includes('/job/b0/')), 'b0 was never bound, so rotation asks it ahead of a bound row');
  assert.ok(asked.some((u) => u.includes('/job/b1/')), 'b1 was never bound, so rotation asks it ahead of a bound row');
  assert.ok(!asked.some((u) => u.includes('/job/b2/')), 'b2 is already bound and the oldest of the bound group — loses its slot');
  assert.ok(!asked.some((u) => u.includes('/job/b3/')), 'b3 is already bound and the second-oldest of the bound group — loses its slot');
  const rows = rowsByHead(res.stdout);
  assert.notEqual(rows.get('b0').checksLookup, 'skipped', 'b0 was asked this pass, rotated ahead of the bound rows');
  assert.notEqual(rows.get('b1').checksLookup, 'skipped', 'b1 was asked this pass, rotated ahead of the bound rows');
  assert.equal(rows.get('b2').checksLookup, 'skipped', 'b2 lost its slot to the never-bound rows despite being bound and newer than b0/b1');
  assert.equal(rows.get('b3').checksLookup, 'skipped', 'b3 lost its slot to the never-bound rows despite being bound and newer than b0/b1');
});

test('host: a Jenkins refresh costs a fixed number of calls, whatever the branch count', () => {
  // Done-when 5, free by the spike: a multibranch job returns every branch in
  // one `job list`. Joining locally means the scan pays for Jenkins once per
  // refresh, never once per branch on the 5s pulse.
  //
  // COUNTED ON TOTAL `jen` INVOCATIONS, AND IT WAS COUNTED ON `'job list'`
  // UNTIL 2026-09-15. That filter is blind to every other verb: a per-branch
  // `job view` storm — three branches here, and against Jenkins' declared limit
  // of 60 in the field — passed it while making one call per branch. The budget
  // is what this test is about, so the budget is what it counts.
  //
  // THE EXPECTED TOTAL IS FIXED RATHER THAN BOUNDED, so a fourth call has to be
  // justified here by whoever adds it. Three: `auth status`, the `job view`
  // that reads the shape, and the one `job list` that reads every branch.
  const repo = makeJenkinsRepo();
  const heads = ['feature/green', 'feature/red', 'feature/unstable'];
  const hostStubs = makeStubs({ ghJson: ghRowsFor(heads) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  runJenkins(['pr-list', '--rich'], { repo, hostStubs, jen });
  const calls = callsOf(jen.callsFile);
  assert.equal(calls.length, 3,
    `a refresh of ${heads.length} branches must cost 3 jen calls, not one per branch\n`
    + calls.join('\n'));
  assert.equal(calls.filter((c) => c.includes('job list')).length, 1,
    'exactly one job list, regardless of branch count');
  assert.equal(calls.filter((c) => c.includes('job view')).length, 1,
    'the shape is read once per refresh, never once per branch');
});

test('host: the Jenkins arm splits the instance into an -I slug and a job path', () => {
  // `Jenkins instance: ci.test/webbloqs/continuous-build-multi` splits on the
  // FIRST `/`: `-I ci.test` (the instance slug jen's -I takes) and
  // `job list webbloqs/continuous-build-multi` (the multibranch container). This
  // is how the container path travels without a forbidden new config key.
  const repo = makeJenkinsRepo({ instance: 'ci.test/webbloqs/continuous-build-multi' });
  const hostStubs = makeStubs({ ghJson: ghRowsFor(['feature/green']) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  runJenkins(['pr-list', '--rich'], { repo, hostStubs, jen });
  const calls = callsOf(jen.callsFile);
  const jobCall = calls.find((c) => c.includes('job list'));
  assert.match(jobCall, /-I ci\.test\b/, 'the -I slug is the instance value up to the first /');
  assert.match(jobCall, /job list webbloqs\/continuous-build-multi/,
    'the job path is the remainder of the instance value');
  // THE SHAPE PROBE ASKS ABOUT THE SAME JOB. Two verbs reading one coordinate
  // differently is how a reader answers about a job nobody configured.
  const viewCall = calls.find((c) => c.includes('job view'));
  assert.match(viewCall, /-I ci\.test\b/, 'the shape probe takes the same -I slug');
  assert.match(viewCall, /job view webbloqs\/continuous-build-multi/,
    'and asks about the configured job itself, not about a child of it');
});

test('host: an unreachable Jenkins marks rows unknown and does NOT blank the list', () => {
  // The brief's reconciliation of Done-when 4. `jen auth status` prints
  // `Jenkins auth: NOT reachable` and EXITS 0 — so `$?` cannot detect it; the
  // wording must. And one dead Jenkins must not blank the whole PR list, which
  // is what a hard exit 3 would do (fleet.ts rejects a non-zero pr-list and
  // keeps the last good map). So the rows survive as `checks:"unknown"` — the
  // fifth state the adapter already documents for exactly this — and the op
  // still exits 0 so the list is emitted.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: ghRowsFor(['feature/green', 'feature/red']) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS, authReachable: false });
  const res = runJenkinsAllowFail(['pr-list', '--rich'], { repo, hostStubs, jen });
  assert.equal(res.code, 0, 'a dead Jenkins must not blank the whole PR list');
  const rows = rowsByHead(res.stdout);
  assert.equal(rows.get('feature/green').checks, 'unknown');
  assert.equal(rows.get('feature/red').checks, 'unknown');
  assert.match(res.stderr, /jenkins/i, 'the failure is named on stderr, never swallowed');
});

test('host: CI jenkins but no instance configured exits 3 — the op cannot proceed', () => {
  // The other side of Done-when 4: exit 3 is right when the OP itself cannot
  // run. A `CI: jenkins` repo with no `Jenkins instance` is a misconfiguration,
  // not a transient outage — there is no instance to ask, and degrading rows to
  // `unknown` would hide a config error that only a person can fix.
  const repo = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-jen-noinst-')));
  writeFileSync(path.join(repo, 'CLAUDE.md'),
    '## Plot Config\n\n- **Git host:** github\n- **CI:** jenkins\n');
  execFileSync('git', ['init', '-q'], { cwd: repo });
  const hostStubs = makeStubs({ ghJson: ghRowsFor(['feature/green']) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const res = runJenkinsAllowFail(['pr-list', '--rich'], { repo, hostStubs, jen });
  assert.equal(res.code, 3, 'no instance is a config error the op cannot proceed past');
  assert.match(res.stderr, /instance/i);
});

test('host: a repo without CI jenkins reads its GitHub rollup exactly as today', () => {
  // Done-when 3: the arm is inert unless `CI: jenkins` is declared. A GitHub
  // repo with a real rollup still collapses it the same way, and `jen` is never
  // called.
  const repo = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-nojen-')));
  writeFileSync(path.join(repo, 'CLAUDE.md'), '## Plot Config\n\n- **Git host:** github\n');
  execFileSync('git', ['init', '-q'], { cwd: repo });
  const hostStubs = makeStubs({
    ghJson: JSON.stringify([{
      number: 7, title: 't', state: 'OPEN', headRefName: 'feature/x', isDraft: false,
      statusCheckRollup: [{ name: 'validate', conclusion: 'FAILURE' }],
      mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: null,
      url: 'https://example.test/pr/7',
    }]),
  });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const out = runJenkins(['pr-list', '--rich'], { repo, hostStubs, jen });
  const row = JSON.parse(out.trim());
  assert.equal(row.checks, 'failing');
  assert.deepEqual(row.failing_checks, ['validate']);
  // COUNTED ON EVERY `jen` CALL, not on `'job list'`. The claim is that the arm
  // is INERT, and an arm that probed a job's shape before noticing CI is not
  // Jenkins would satisfy a `'job list'` filter while still reaching the host.
  assert.deepEqual(callsOf(jen.callsFile), [],
    'jen is not called at all when CI is not jenkins');
});

test('host: the Jenkins arm rides on the Bitbucket backend too — CI is orthogonal', () => {
  // `CI` and `Git host` are independent keys. A Bitbucket repo with Jenkins gets
  // its PR list from `bb` (checks:"unknown") and its `checks` from `jen`, joining
  // two hosts in one --rich row. The arm must not be bolted to the GitHub branch.
  const repo = makeJenkinsRepo({ gitHost: 'bitbucket' });
  const hostStubs = makeStubs({
    bbJson: JSON.stringify([{
      id: 3, title: 't', state: 'OPEN', source: { branch: { name: 'feature/red' } },
      links: { html: { href: 'https://example.test/pr/3' } },
    }]),
  });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const out = runJenkins(['pr-list', '--rich'], { repo, hostStubs, jen });
  const row = JSON.parse(out.trim());
  assert.equal(row.head, 'feature/red', 'the Bitbucket row still normalizes');
  assert.equal(row.checks, 'failing', 'Jenkins fills what bb leaves unknown');
  assert.deepEqual(row.failing_checks, ['webbloqs/continuous-build-multi/feature/red']);
});

// --- the job's SHAPE decides the verb ---------------------------------------
//
// `job list` enumerates a container's CHILDREN. A `WorkflowMultiBranchProject`
// has one child per branch, so listing it yields the branch map above; a plain
// `WorkflowJob` has no children, so the same call yields `null` and the
// `type=="array"` guard reported `failed` — the word for an unreachable host.
//
// MEASURED LIVE 2026-09-15 on `Quatico.Webseite/quaweb-website`:
//
//   jen job list quaweb/continuous-deploy --json  ->  null
//   jen job view quaweb/continuous-deploy --json  ->  color blue,
//                                                     lastBuild #938 SUCCESS
//
// A healthy, signed-in, correctly declared pipeline read as *the connector
// cannot be asked*, and `runs` turned that into exit 4, which the build port
// converts to `unaskable` with the retry signal deliberately discarded.

// THE PLAIN JOB'S `job view` PAYLOAD, CAPTURED VERBATIM.
//
// Raw `--json` stdout, not a two-field summary — the habit `plot-host.sh:741`
// already models for `jen auth status`. A summary would have had to assert that
// `color` and `lastBuild.result` agree, and they are not structurally
// consistent: `color` is the job's CURRENT state (it goes `blue_anime` while a
// build runs) and `lastBuild.result` is the LAST FINISHED build's verdict.
//
// Instance: jenkins.example.com, job quaweb/continuous-deploy.
// Captured 2026-09-15. Trimmed to the fields this reader touches, with the
// shape of the rest left intact.
const JEN_VIEW_PLAIN = JSON.stringify({
  _class: 'org.jenkinsci.plugins.workflow.job.WorkflowJob',
  name: 'continuous-deploy',
  fullName: 'quaweb/continuous-deploy',
  color: 'blue',
  lastBuild: { _class: 'org.jenkinsci.plugins.workflow.job.WorkflowRun', number: 938, result: 'SUCCESS', duration: 453365 },
});

// The multibranch container's OWN `job view` payload — the object whose
// `_class` decides, one level up from the children `job list` returns.
const JEN_VIEW_MULTI = JSON.stringify({
  _class: 'org.jenkinsci.plugins.workflow.multibranch.WorkflowMultiBranchProject',
  name: 'continuous-build-multi',
  fullName: 'webbloqs/continuous-build-multi',
});

test('host: a multibranch container whose children are all WorkflowJob is still read as multibranch', () => {
  // THE SINGLE MOST LIKELY DEFECT, AND IT IS INVISIBLE TO EVERY OTHER GATE.
  //
  // A child's `_class` describes the CHILD. Measured live, every child of the
  // multibranch `quaweb/continuous-build` carries `...job.WorkflowJob` — and
  // `JEN_JOBS` above, written long before this slice, gives all five children
  // exactly that. So an implementation reading `.[0]._class` off the listing it
  // already performs finds `WorkflowJob`, calls the plain job a plain job, and
  // breaks the CI half that works today.
  //
  // This test is that scenario exactly: children all `WorkflowJob`, container
  // `WorkflowMultiBranchProject`, and the branch map must still appear.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: ghRowsFor(['feature/green', 'feature/red']) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS, viewJson: JEN_VIEW_MULTI });
  const rows = rowsByHead(runJenkins(['pr-list', '--rich'], { repo, hostStubs, jen }));
  assert.equal(rows.get('feature/green').checks, 'green',
    'the container is multibranch however its children are classed');
  assert.equal(rows.get('feature/red').checks, 'failing',
    'and every branch still joins its own colour');
  assert.equal(callsOf(jen.callsFile).filter((c) => c.includes('job list')).length, 1,
    'the multibranch path still makes its one listing');
});

test('host: the shape is read with `job view`, and the verb is witnessed on jen.calls', () => {
  // ASSERTED BEHAVIOURALLY, NEVER BY A SOURCE GREP. `grep -c 'job view'` over
  // `plot-host.sh` is satisfied by a COMMENT — and this function now carries
  // several. `jen.calls` is the record of what actually ran.
  //
  // THE STUB HAD TO LEARN THE DIFFERENCE FIRST. Until 2026-09-15 `makeJenStub`
  // branched on `group == "job"` and never read the subcommand, so both verbs
  // returned the same array and this assertion could not have been trusted.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: ghRowsFor(['feature/green']) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS, viewJson: JEN_VIEW_MULTI });
  runJenkins(['pr-list', '--rich'], { repo, hostStubs, jen });
  const calls = callsOf(jen.callsFile);
  const view = calls.filter((c) => c.includes('job view'));
  assert.equal(view.length, 1, `exactly one shape probe ran\n${calls.join('\n')}`);
  assert.match(view[0], /job view webbloqs\/continuous-build-multi/,
    'it asks about the configured job, which is the only object whose _class decides');
});

test('host: the stub tells `job list` from `job view` — the gate under every verb assertion', () => {
  // A META-TEST, AND IT EARNS ITS PLACE. Every assertion about which verb ran
  // is worthless if the stub answers both the same way, and that is precisely
  // what it did until this slice. If this test fails, the verb assertions above
  // are not measuring anything — so the stub's discrimination is pinned
  // directly rather than trusted.
  const jen = makeJenStub({ jobsJson: JEN_JOBS, viewJson: JEN_VIEW_PLAIN });
  const run = (args: string) => execFileSync('bash', ['-c', `"$1" $2`, '_', path.join(jen.dir, 'jen'), args],
    { encoding: 'utf8' });
  const listed = run('-I ci.test job list some/path --json');
  const viewed = run('-I ci.test job view some/path --json');
  assert.notEqual(listed, viewed, 'a verb-blind stub cannot witness which verb ran');
  assert.equal(JSON.parse(listed).length, 5, '`job list` answers with the children');
  assert.equal(JSON.parse(viewed)._class,
    'org.jenkinsci.plugins.workflow.job.WorkflowJob',
    '`job view` answers with the configured job itself');
});

test('host: a plain WorkflowJob reports its real state instead of failed', () => {
  // THE DEFECT, FROM THE OPERATOR'S SIDE. This job is healthy — `color blue`,
  // `lastBuild #938 SUCCESS` — and Plot called it `failed`, which is the word
  // for a Jenkins nobody can reach.
  //
  // NO `job list` FOLLOWS. Listing a job with no children is what returned
  // `null` in the first place, so the plain arm must not make that call at all.
  const repo = makeJenkinsRepo({ instance: 'ci.test/quaweb/continuous-deploy' });
  const hostStubs = makeStubs({ ghJson: ghRowsFor(['continuous-deploy']) });
  const jen = makeJenStub({ jobsJson: 'null', viewJson: JEN_VIEW_PLAIN });
  const rows = rowsByHead(runJenkins(['pr-list', '--rich'], { repo, hostStubs, jen }));
  assert.equal(rows.get('continuous-deploy').checks, 'green',
    'a blue plain pipeline is green, not failed');
  const calls = callsOf(jen.callsFile);
  assert.equal(calls.filter((c) => c.includes('job view')).length, 1);
  assert.equal(calls.filter((c) => c.includes('job list')).length, 0,
    'a plain job has no children to list — that call is what returned null');
});

test('host: runs on a plain job emits a line rather than exiting 4', () => {
  // WITHOUT THIS GATE EVERY OTHER ONE CAN PASS WHILE THE PORT STILL ANSWERS
  // `unaskable`. A plain (non-multibranch) job's REST URL has no branch
  // segment — `jenkins_sha_runs`'s multibranch-then-plain fallback tries the
  // branch path first and 404s, then the plain path, which this fixture's
  // `curl` answers with `builds` regardless of which URL it was asked. `runs`
  // reads that shared fetch, so a reader that broke the plain fallback would exit 4 here even though every multibranch test
  // above still passes.
  const repo = makeJenkinsRepo({ instance: 'ci.test/quaweb/continuous-deploy' });
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: 'null', viewJson: JEN_VIEW_PLAIN });
  const builds = JSON.stringify({ builds: [
    { number: 3, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/3/',
      actions: [{ lastBuiltRevision: { SHA1: 'some-sha' } }] },
  ] });
  makeJenkinsRestBin(jen, builds, { job: 'quaweb/continuous-deploy' });
  const res = runJenkinsAllowFail(['runs', 'continuous-deploy'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 0, `a readable plain job must not exit 4\n${res.stderr}`);
  const row = JSON.parse(res.stdout.trim());
  assert.equal(row.conclusion, 'SUCCESS', 'the state Jenkins reported, not a refusal');
  assert.equal(row.workflow, 'quaweb/continuous-deploy',
    'the job is named, because that is what a reader opens');
});

test('host: runs-for-sha on a plain job returns the matching build rather than exiting 4', () => {
  // The plain-job match-key fix (slice 1, #2548) covers `jenkins_sha_runs` for
  // every op, including `runs-for-sha` — but nothing exercised the sha-bound
  // plural op against a plain job specifically. Without this, a regression
  // that broke the plain-job arm only for the sha-bound path would pass every
  // existing test, including the unbound `runs` one directly above.
  const repo = makeJenkinsRepo({ instance: 'ci.test/quaweb/continuous-deploy' });
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: 'null', viewJson: JEN_VIEW_PLAIN });
  const builds = jenkinsBuildsFor('some-sha', 'SUCCESS');
  makeJenkinsRestBin(jen, builds, { job: 'quaweb/continuous-deploy' });
  const res = runJenkinsAllowFail(['runs-for-sha', 'continuous-deploy', 'some-sha'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 0, `a readable plain job must not exit 4\n${res.stderr}`);
  const rows = JSON.parse(res.stdout.trim());
  assert.equal(rows.length, 1);
  assert.equal(rows[0].conclusion, 'SUCCESS', 'the state Jenkins reported, not a refusal');
  assert.equal(rows[0].workflow, 'quaweb/continuous-deploy',
    'the job is named, because that is what a reader opens');
});

test('host: runs-for-sha on a plain job matches the repository record where a shared library record names the same branch first', () => {
  // A pipeline that loads a shared library records the library's checkout as a
  // second `BuildData`, on a branch that can share the default branch's name.
  // The first record naming the branch is the library's, so a sha lookup for
  // the repository's own head matched no build and the default branch read
  // `unknown` while its build was green.
  const repo = makeJenkinsRepo({ instance: 'ci.test/quaweb/continuous-deploy' });
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: 'null', viewJson: JEN_VIEW_PLAIN });
  const builds = JSON.stringify({ builds: [
    { number: 9, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/9/',
      actions: [{ lastBuiltRevision: { SHA1: 'library-sha', branch: [{ name: 'develop' }] } },
                { lastBuiltRevision: { SHA1: 'repository-sha', branch: [{ name: 'refs/remotes/origin/develop' }] } }] },
  ] });
  makeJenkinsRestBin(jen, builds, { job: 'quaweb/continuous-deploy' });
  const res = runJenkinsAllowFail(['runs-for-sha', 'develop', 'repository-sha'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 0, res.stderr);
  const rows = JSON.parse(res.stdout.trim());
  assert.equal(rows.length, 1, 'the build carries the repository head, so it belongs to it');
  assert.equal(rows[0].sha, 'repository-sha', 'the run names the commit that was asked, not the library checkout');
  assert.equal(rows[0].conclusion, 'SUCCESS');
});

test('host: a shape nobody measured reports unknown, never failed', () => {
  // EXACTLY TWO SHAPES ARE READ, and the third answer is honest rather than
  // convenient. A `FreeStyleProject` HAS a `color` and would be readable — this
  // still reports `unknown` rather than guessing at it.
  //
  // `unknown` AND `failed` ARE DIFFERENT CLAIMS. `failed` says Jenkins did not
  // answer; here it answered clearly and said something this reader has never
  // been taught to read. Reporting that as `failed` is the same lie this slice
  // removes for plain jobs.
  const repo = makeJenkinsRepo({ instance: 'ci.test/quaweb/legacy' });
  const hostStubs = makeStubs({ ghJson: ghRowsFor(['legacy']) });
  const jen = makeJenStub({
    jobsJson: 'null',
    viewJson: JSON.stringify({ _class: 'hudson.model.FreeStyleProject', name: 'legacy', color: 'blue' }),
  });
  const res = runJenkinsAllowFail(['pr-list', '--rich'], { repo, hostStubs, jen });
  assert.equal(res.code, 0, 'an unreadable shape must not blank the PR list');
  assert.equal(rowsByHead(res.stdout).get('legacy').checks, 'unknown',
    'a shape nobody measured is unknown — the host answered, and we cannot read it');
});

test('host: an unreachable Jenkins still reports failed, and never probes a shape', () => {
  // UNCHANGED BY THIS SLICE, and pinned because the shape probe sits near the
  // auth gate. Auth is decided FIRST: a Jenkins that cannot be reached must not
  // be asked what shape its jobs are, and `failed` remains the right word.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: ghRowsFor(['feature/green']) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS, viewJson: JEN_VIEW_MULTI, authReachable: false });
  const res = runJenkinsAllowFail(['pr-list', '--rich'], { repo, hostStubs, jen });
  assert.equal(res.code, 0);
  assert.equal(rowsByHead(res.stdout).get('feature/green').checks, 'unknown',
    'rows degrade to unknown, as they always have');
  assert.deepEqual(callsOf(jen.callsFile).filter((c) => c.includes('job ')), [],
    'an unreachable Jenkins is asked no job question at all');
});

// THE MULTIBRANCH MAP, PINNED AS BYTES.
//
// Captured from `jenkins_build_map`'s own stdout on `origin/main` before this
// slice touched the function, driven by the `JEN_JOBS` fixture and the instance
// `ci.test/webbloqs/continuous-build-multi`. 572 bytes.
//
// A GOLDEN STRING RATHER THAN A FIXTURE COMPARISON, because "byte-identical" is
// a claim about bytes. A `deepEqual` over parsed JSON passes when the key order
// changes, when `jq -c`'s spacing changes, and when `from_entries` reorders the
// branches — none of which a consumer reading this payload with `sed` would
// survive, and `plot-host.sh` has such consumers.
const JENKINS_MAP_GOLDEN_MAIN = '{"status":"ok","map":{'
  + '"feature/green":{"color":"blue","checks":"green","job":"webbloqs/continuous-build-multi/feature/green"},'
  + '"feature/red":{"color":"red","checks":"failing","job":"webbloqs/continuous-build-multi/feature/red"},'
  + '"feature/unstable":{"color":"yellow","checks":"failing","job":"webbloqs/continuous-build-multi/feature/unstable"},'
  + '"feature/disabled":{"color":"disabled","checks":"none","job":"webbloqs/continuous-build-multi/feature/disabled"},'
  + '"feature/running":{"color":"blue_anime","checks":"pending","job":"webbloqs/continuous-build-multi/feature/running"}}}';

test('host: the multibranch branch map is byte-identical to origin/main', () => {
  // The slice's central promise: a plain job becomes readable and the half that
  // already worked does not move a byte.
  //
  // THE FUNCTION'S OWN STDOUT IS COMPARED, not a row that survived a join.
  // `plot-host.sh` has no sourced guard and dispatches on `$1`, so the function
  // is lifted out of the real source by `awk` and run alone. Reading the
  // SOURCE FILE is what makes this a gate: a copy of the function pasted into
  // this test would pass forever.
  const fnRunner = `
    set -uo pipefail
    awk '/^jenkins_build_map\\(\\) \\{/{f=1} f{print} f&&/^}$/{exit}' "$1" > "$2/fn.sh"
    . "$2/fn.sh"
    jenkins_build_map "$3"
  `;
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-golden-')));
  const jen = makeJenStub({ jobsJson: JEN_JOBS, viewJson: JEN_VIEW_MULTI });
  const out = execFileSync('bash',
    ['-c', fnRunner, '_', adapter, dir, 'ci.test/webbloqs/continuous-build-multi'],
    { encoding: 'utf8', env: { ...process.env, PATH: `${jen.dir}:${process.env.PATH}` } });

  // THE TRAILING NEWLINE IS PART OF THE CAPTURE and deliberately trimmed from
  // both sides: `printf`/`jq -c` end the payload with one, and a comparison
  // that included it would be asserting about the shell rather than about the
  // map.
  assert.equal(out.trimEnd(), JENKINS_MAP_GOLDEN_MAIN,
    'the multibranch payload must match origin/main byte for byte');
  // AND THE PROBE RAN, so this is the post-slice function rather than a copy of
  // the old one that would trivially match.
  assert.equal(callsOf(jen.callsFile).filter((c) => c.includes('job view')).length, 1,
    'the shape was probed — otherwise this asserts nothing about the new reader');
  rmSync(dir, { recursive: true, force: true });
});

test('host: a bare-host instance names no job, so no shape is probed', () => {
  // AN INSTANCE WITH NO JOB PATH HAS NOTHING TO VIEW. `job view` with an empty
  // path would ask about the instance rather than about a job, so the probe is
  // skipped and the root listing — the behaviour a bare-host instance has
  // always had — is what runs.
  const repo = makeJenkinsRepo({ instance: 'ci.test' });
  const hostStubs = makeStubs({ ghJson: ghRowsFor(['feature/green']) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS, viewJson: JEN_VIEW_MULTI });
  const rows = rowsByHead(runJenkins(['pr-list', '--rich'], { repo, hostStubs, jen }));
  assert.equal(rows.get('feature/green').checks, 'green',
    'the root listing still joins, exactly as before');
  assert.deepEqual(callsOf(jen.callsFile).filter((c) => c.includes('job view')), [],
    'there is no job to view, so no shape probe is made');
});

// --- runs / run-for-sha: the Jenkins arms -----------------------------------
//
// A Jenkins repository asking for runs reached `gh` or nothing until
// 2026-09-08 — the connector had nothing to call. These pin what it reaches
// now, and what it honestly cannot answer yet.

// Patches an already-written `jen` stub (from `makeJenStub`) with `api`
// answers for the plain-job/multibranch REST fixtures below: the root path
// answers `buildsJson`, and the branch path, by default, answers the same —
// matching the old curl-based stub's "every URL answers identically" default.
// `branchSeg` is the queried branch name; `branchAnswer`, where given,
// overrides the branch path alone, so a test can make the branch URL 404
// while the job URL answers. `job` names the instance's job path, for the
// plain-job fixtures whose instance is not `makeJenkinsRepo`'s default.
const makeJenkinsRestBin = (jen: { dir: any; callsFile: string; }, buildsJson: string, { branchSeg = '', branchAnswer = '', job = 'webbloqs/continuous-build-multi' } = {}) => {
  patchJenApiAnswers(
    jen,
    jenkinsRestApiAnswers(buildsJson, {
      job,
      ...(branchSeg ? { branch: branchSeg, branchBody: branchAnswer || buildsJson } : {}),
    }),
    buildsJson,
  );
};

test('host: runs on Jenkins reaches jenkins_sha_runs unfiltered, never gh, and returns every build newest first', () => {
  // `gh` is not asked at all: a repository whose CI is Jenkins has no
  // GitHub Actions run to report. The REST answer carries more than one build,
  // newest first.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = JSON.stringify({ builds: [
    { number: 9, result: 'FAILURE', building: false, timestamp: 1790000100000, url: 'https://ci.test/9/',
      actions: [{ lastBuiltRevision: { SHA1: 'newer-sha' } }] },
    { number: 8, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/8/',
      actions: [{ lastBuiltRevision: { SHA1: 'older-sha' } }] },
  ] });
  makeJenkinsRestBin(jen, builds);
  const out = runJenkins(['runs', 'feature/red'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  const rows = out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(rows.length, 2, 'more than one entry, where the old map arm always returned one or none');
  assert.deepEqual(rows.map((r) => r.conclusion), ['FAILURE', 'SUCCESS'], 'newest first');
  assert.equal(argvOf(hostStubs.ghArgv), null, 'gh is never asked about a Jenkins pipeline');
});

test('host: runs on Jenkins omits NOT_BUILT and ABORTED builds, keeping the ones that ran', () => {
  // Neither result is a run of the branch's code: `NOT_BUILT` means Jenkins
  // never started the build, `ABORTED` means it was cancelled before it
  // finished. A caller reading `runs` to see what actually ran must not see
  // either.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = JSON.stringify({ builds: [
    { number: 11, result: 'NOT_BUILT', building: false, timestamp: 1790000300000, url: 'https://ci.test/11/',
      actions: [{ lastBuiltRevision: { SHA1: 'sha-not-built' } }] },
    { number: 10, result: 'ABORTED', building: false, timestamp: 1790000200000, url: 'https://ci.test/10/',
      actions: [{ lastBuiltRevision: { SHA1: 'sha-aborted' } }] },
    { number: 9, result: 'FAILURE', building: false, timestamp: 1790000100000, url: 'https://ci.test/9/',
      actions: [{ lastBuiltRevision: { SHA1: 'newer-sha' } }] },
    { number: 8, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/8/',
      actions: [{ lastBuiltRevision: { SHA1: 'older-sha' } }] },
  ] });
  makeJenkinsRestBin(jen, builds);
  const out = runJenkins(['runs', 'feature/red'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  const rows = out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((r) => r.conclusion), ['FAILURE', 'SUCCESS'],
    'NOT_BUILT and ABORTED are absent; the builds that ran survive, newest first');
});

// Catches the limit still applying before the filter: Jenkins' `tree=` query
// selects FIELDS, never values, so `{0,$limit}` on the Jenkins side cannot
// itself drop NOT_BUILT/ABORTED — the fetch must over-fetch, or a build
// dropped after the cut silently shrinks the answer below `--limit`.
test('host: runs --limit 3 over five builds where two are NOT_BUILT still returns 3 rows', () => {
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = JSON.stringify({ builds: [
    { number: 14, result: 'NOT_BUILT', building: false, timestamp: 1790000500000, url: 'https://ci.test/14/',
      actions: [{ lastBuiltRevision: { SHA1: 'sha-14' } }] },
    { number: 13, result: 'SUCCESS', building: false, timestamp: 1790000400000, url: 'https://ci.test/13/',
      actions: [{ lastBuiltRevision: { SHA1: 'sha-13' } }] },
    { number: 12, result: 'NOT_BUILT', building: false, timestamp: 1790000300000, url: 'https://ci.test/12/',
      actions: [{ lastBuiltRevision: { SHA1: 'sha-12' } }] },
    { number: 11, result: 'FAILURE', building: false, timestamp: 1790000200000, url: 'https://ci.test/11/',
      actions: [{ lastBuiltRevision: { SHA1: 'sha-11' } }] },
    { number: 10, result: 'SUCCESS', building: false, timestamp: 1790000100000, url: 'https://ci.test/10/',
      actions: [{ lastBuiltRevision: { SHA1: 'sha-10' } }] },
  ] });
  makeJenkinsRestBin(jen, builds);
  const out = runJenkins(['runs', 'feature/red', '--limit', '3'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  const rows = out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(rows.length, 3, 'three surviving builds exist, so the limit must not return fewer');
  assert.deepEqual(rows.map((r) => r.conclusion), ['SUCCESS', 'FAILURE', 'SUCCESS'], 'newest surviving three, newest first');
});

test('host: runs on Jenkins keeps a still-building row, which must not be mistaken for NOT_BUILT or ABORTED', () => {
  // A filter written as `select(.conclusion != null)` would wrongly drop an
  // in-progress build: its `conclusion` is null while building, which reads
  // as "absent", not as `NOT_BUILT`/`ABORTED`.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = JSON.stringify({ builds: [
    { number: 12, result: null, building: true, timestamp: 1790000400000, url: 'https://ci.test/12/',
      actions: [{ lastBuiltRevision: { SHA1: 'sha-building' } }] },
    { number: 10, result: 'ABORTED', building: false, timestamp: 1790000200000, url: 'https://ci.test/10/',
      actions: [{ lastBuiltRevision: { SHA1: 'sha-aborted' } }] },
  ] });
  makeJenkinsRestBin(jen, builds);
  const out = runJenkins(['runs', 'feature/red'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  const rows = out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((r) => r.conclusion), ['in_progress'], 'the building row survives, ABORTED does not');
});

test('host: run-for-sha returns an ABORTED build for the exact sha asked', () => {
  // `ABORTED` means Jenkins cancelled a build of that exact sha — it did run,
  // partway. A caller that pinned a sha already knows the answer it wants to
  // see, including a cancelled state for that exact sha. `NOT_BUILT` has no
  // such exemption: nothing ran, so there is nothing for a sha-bound lookup
  // to report either (2026-10-21-jenkins-run-for-sha-can-answer.md, Design §1).
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = jenkinsBuildsFor('sha-aborted', 'ABORTED');
  makeJenkinsRestBin(jen, builds);
  const singular = runJenkinsAllowFail(['run-for-sha', 'feature/red', 'sha-aborted'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(singular.code, 0, singular.stderr);
  assert.equal(JSON.parse(singular.stdout.trim()).conclusion, 'ABORTED', 'run-for-sha still reports the cancelled build');
});

test('host: runs-for-sha returns an ABORTED build for the exact sha asked', () => {
  // Same claim as run-for-sha above, for the plural op — both read the same
  // filter-before-limit behaviour and must not diverge on it.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = jenkinsBuildsFor('sha-aborted', 'ABORTED');
  makeJenkinsRestBin(jen, builds);
  const plural = runJenkinsAllowFail(['runs-for-sha', 'feature/red', 'sha-aborted'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(plural.code, 0, plural.stderr);
  const rows = JSON.parse(plural.stdout.trim());
  assert.equal(rows.length, 1);
  assert.equal(rows[0].conclusion, 'ABORTED', 'runs-for-sha still reports the cancelled build');
});

test('host: run-for-sha answers none when the only build for a sha is NOT_BUILT', () => {
  // Nothing ran: `jenkinsConclusion` maps NOT_BUILT to `unknown` on the
  // TypeScript side, and no consumer reads a NOT_BUILT row. A sha-bound
  // lookup must not manufacture a build that never happened.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = jenkinsBuildsFor('sha-not-built', 'NOT_BUILT');
  makeJenkinsRestBin(jen, builds);
  const singular = runJenkinsAllowFail(['run-for-sha', 'feature/red', 'sha-not-built'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(singular.code, 0, singular.stderr);
  assert.equal(singular.stdout.trim(), '', 'run-for-sha prints nothing for a sha with no surviving build');
});

test('host: runs-for-sha answers empty when the only build for a sha is NOT_BUILT', () => {
  // Same claim as run-for-sha above, for the plural op.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = jenkinsBuildsFor('sha-not-built', 'NOT_BUILT');
  makeJenkinsRestBin(jen, builds);
  const plural = runJenkinsAllowFail(['runs-for-sha', 'feature/red', 'sha-not-built'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(plural.code, 0, plural.stderr);
  assert.deepEqual(JSON.parse(plural.stdout.trim()), [], 'runs-for-sha answers empty, not an error');
});

test('host: run-for-sha answers the older FAILURE when a newer NOT_BUILT build shares the same sha', () => {
  // The drop must precede `.[0]`: a filter that only hides NOT_BUILT from the
  // printed output, rather than removing it before the newest-first pick,
  // would let the newer NOT_BUILT win and hide the FAILURE underneath it.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = JSON.stringify({ builds: [
    { number: 11, result: 'NOT_BUILT', building: false, timestamp: 1790000300000, url: 'https://ci.test/11/',
      actions: [{ lastBuiltRevision: { SHA1: 'sha-retried' } }] },
    { number: 9, result: 'FAILURE', building: false, timestamp: 1790000100000, url: 'https://ci.test/9/',
      actions: [{ lastBuiltRevision: { SHA1: 'sha-retried' } }] },
  ] });
  makeJenkinsRestBin(jen, builds);
  const singular = runJenkinsAllowFail(['run-for-sha', 'feature/red', 'sha-retried'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(singular.code, 0, singular.stderr);
  assert.equal(JSON.parse(singular.stdout.trim()).conclusion, 'FAILURE',
    'the newer NOT_BUILT must not hide the older FAILURE of the same sha');
});

// --- the sha read's refusal names its cause (#3160) --------------------------

const jenkinsShaRead = ({ apiAnswers, apiSleep, extraEnv = {} }) => {
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS, apiAnswers, apiSleep });
  const budgetHome = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-shabudget-')));
  const started = Date.now();
  const res = runJenkinsAllowFail(['run-for-sha', 'feature/red', 'sha-x'],
    { repo, hostStubs, jen, extraEnv: { PLOT_BUDGET_HOME: budgetHome, ...extraEnv } });
  const ledger = path.join(budgetHome, 'budget.tsv');
  const jenkinsRows = existsSync(ledger)
    ? readFileSync(ledger, 'utf8').split('\n').filter((l) => l.split('\t').includes('jenkins')).length
    : 0;
  return { ...res, elapsedMs: Date.now() - started, jenkinsRows, jen };
};

test('host: a Jenkins sha read that times out names the bound, not jen auth login', () => {
  const res = jenkinsShaRead({ apiSleep: 5, extraEnv: { PLOT_JENKINS_SHA_BOUND_S: '1' } });
  assert.equal(res.code, 4, res.stderr);
  assert.match(res.stderr, /no answer within 1 s/);
  assert.match(res.stderr, /PLOT_JENKINS_SHA_BOUND_S/);
  assert.doesNotMatch(res.stderr, /jen auth login/);
  assert.ok(res.elapsedMs < 4000, `the read waited ${res.elapsedMs} ms, past 2 × bound + 2 s`);
  assert.ok(res.elapsedMs >= 2000, `two killed calls take at least 2 s, measured ${res.elapsedMs} ms`);
  assert.equal(res.jenkinsRows, 2, 'each killed call writes one ledger row');
});

test('host: a Jenkins sha read shows the branch path error before the root path one', () => {
  const sso = 'error: SSO session expired, redirected to https://sso.test/login';
  const res = jenkinsShaRead({ apiAnswers: {
    [jenkinsBranchPath('feature/red')]: { exit: 1, stderr: sso },
    [JENKINS_ROOT_PATH]: { exit: 1, stderr: 'error: HTTP 404' },
  } });
  assert.equal(res.code, 4, res.stderr);
  assert.match(res.stderr, /did not answer/);
  assert.ok(res.stderr.includes(sso), res.stderr);
  assert.ok(res.stderr.indexOf(sso) < res.stderr.indexOf('error: HTTP 404'), res.stderr);
});

test('host: a Jenkins sha read proxied to a 302 refuses as did not answer with jen\'s own line', () => {
  const redirect = 'error: HTTP 302 Found (redirected to https://proxy.test/login)';
  const answer = { exit: 1, stderr: redirect };
  const res = jenkinsShaRead({ apiAnswers: { [jenkinsBranchPath('feature/red')]: answer, [JENKINS_ROOT_PATH]: answer } });
  assert.equal(res.code, 4, res.stderr);
  assert.match(res.stderr, /did not answer/);
  assert.ok(res.stderr.includes(redirect), res.stderr);
});

for (const [status, exit] of [['200', 0], ['401', 1]]) {
  test(`host: a Jenkins sha read answered with HTML and ${status} refuses as did not answer`, () => {
    const answer = { body: '<html><body>Sign in</body></html>', exit, stderr: exit ? `error: HTTP ${status}` : '' };
    const res = jenkinsShaRead({ apiAnswers: { [jenkinsBranchPath('feature/red')]: answer, [JENKINS_ROOT_PATH]: answer } });
    assert.equal(res.code, 4, res.stderr);
    assert.match(res.stderr, /did not answer/);
  });
}

test('host: a failed Jenkins sha read writes one ledger row per path', () => {
  const res = jenkinsShaRead({ apiAnswers: {} });
  assert.equal(res.code, 4, res.stderr);
  assert.equal(res.jenkinsRows, 2);
});


test('host: runs on Jenkins carries conclusion host-neutral, raw from .result, matching the GitHub arm\'s convention', () => {
  // The raw host value, uninterpreted, as in the GitHub arm — not the `checks`
  // word `pr-list --rich`'s colour table settles.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = JSON.stringify({ builds: [
    { number: 7, result: 'UNSTABLE', building: false, timestamp: 1790000000000, url: 'https://ci.test/7/',
      actions: [{ lastBuiltRevision: { SHA1: 'some-sha' } }] },
  ] });
  makeJenkinsRestBin(jen, builds);
  const row = JSON.parse(runJenkins(['runs', 'feature/unstable'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } }).trim());
  assert.equal(row.conclusion, 'UNSTABLE', "Jenkins' own word, not the colour table's \"failing\"");
});

test('host: runs on Jenkins populates startedAt and url from the REST answer', () => {
  // `startedAt` and `url` are the build's own `timestamp` and `url`.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = JSON.stringify({ builds: [
    { number: 7, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/7/',
      actions: [{ lastBuiltRevision: { SHA1: 'some-sha' } }] },
  ] });
  makeJenkinsRestBin(jen, builds);
  const row = JSON.parse(runJenkins(['runs', 'feature/green'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } }).trim());
  assert.equal(row.startedAt, '2026-09-21T14:13:20Z');
  assert.equal(row.url, 'https://ci.test/7/');
  assert.equal(row.workflow, 'webbloqs/continuous-build-multi', 'the job path, matching run-for-sha\'s shape');
});

test('host: runs on Jenkins leaves startedAt and url empty when the REST answer itself omits them', () => {
  // A field this arm cannot measure stays empty, never guessed.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = JSON.stringify({ builds: [
    { number: 11, result: null, building: true, actions: [] },
  ] });
  makeJenkinsRestBin(jen, builds);
  const row = JSON.parse(runJenkins(['runs', 'feature/running'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } }).trim());
  assert.equal(row.startedAt, '', 'Jenkins reported no timestamp for a still-queued build — stay honest, do not invent one');
  assert.equal(row.url, '');
  assert.equal(row.conclusion, 'in_progress', 'a running build reads its status, as the GitHub arm does');
});

test('host: runs on a plain Jenkins job reports only the asked branch\'s builds', () => {
  // A plain job's URL lists every branch's builds. The branch URL answers 404,
  // the job URL answers builds of two branches, and `runs feature/x` keeps only
  // the build whose recorded branch is `feature/x`.
  const repo = makeJenkinsRepo({ instance: 'ci.test/quaweb/continuous-deploy' });
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: 'null', viewJson: JEN_VIEW_PLAIN });
  const builds = JSON.stringify({ builds: [
    { number: 5, result: 'SUCCESS', building: false, timestamp: 1790000200000, url: 'https://ci.test/5/',
      actions: [{ lastBuiltRevision: { SHA1: 'main-sha', branch: [{ name: 'refs/remotes/origin/main' }] } }] },
    { number: 4, result: 'FAILURE', building: false, timestamp: 1790000100000, url: 'https://ci.test/4/',
      actions: [{ lastBuiltRevision: { SHA1: 'x-sha', branch: [{ name: 'origin/feature/x' }] } }] },
    { number: 3, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/3/',
      actions: [{ lastBuiltRevision: { SHA1: 'unnamed-sha' } }] },
  ] });
  makeJenkinsRestBin(jen, builds, { job: 'quaweb/continuous-deploy', branchSeg: 'feature%2Fx', branchAnswer: '<html>404 Not Found</html>' });
  const res = runJenkinsAllowFail(['runs', 'feature/x'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 0, res.stderr);
  const rows = res.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((r) => r.url), ['https://ci.test/4/'], 'main\'s build and the unnamed build are absent');
});

// ewz-kus-portal round-7 field test (main da789acff): a plain job's build
// carries one `lastBuiltRevision` action per branch it was CONSIDERED for, so
// a build of `develop` can hold two actions both naming `develop`. The old
// `headsha` generator emitted the sha once per matching action, so
// `map(.sha = headsha($branch))` doubled the row. Both entries here name the
// same branch and the same SHA1 — the plan's working assumption for a plain
// job's duplicate entries — so this pins ONE output line, not two.
test('host: runs on a plain Jenkins job reports a build once despite two lastBuiltRevision entries for the asked branch', () => {
  const repo = makeJenkinsRepo({ instance: 'ci.test/quaweb/continuous-deploy' });
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: 'null', viewJson: JEN_VIEW_PLAIN });
  const dupSha = 'dup-build-sha';
  const builds = JSON.stringify({ builds: [
    { number: 6, result: 'SUCCESS', building: false, timestamp: 1790000300000, url: 'https://ci.test/6/',
      actions: [
        { lastBuiltRevision: { SHA1: dupSha, branch: [{ name: 'origin/develop' }] } },
        { lastBuiltRevision: { SHA1: dupSha, branch: [{ name: 'origin/develop' }] } },
      ] },
  ] });
  makeJenkinsRestBin(jen, builds, { job: 'quaweb/continuous-deploy', branchSeg: 'develop', branchAnswer: '<html>404 Not Found</html>' });
  const res = runJenkinsAllowFail(['runs', 'develop'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 0, res.stderr);
  const rows = res.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(rows.length, 1, 'the build with two matching lastBuiltRevision entries must appear once, not twice');
  assert.equal(rows[0].url, 'https://ci.test/6/');
});

test('host: runs on Jenkins reports nothing for a branch the multibranch job has not indexed', () => {
  // The branch URL answers 404 and the multibranch container answers `jobs`
  // and no `builds`: the branch has never run, which is an empty history and
  // not *cannot be asked*.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const container = JSON.stringify({ _class: 'org.jenkinsci.plugins.workflow.multibranch.WorkflowMultiBranchProject',
    jobs: [{ name: 'feature%2Fgreen' }] });
  makeJenkinsRestBin(jen, container, { branchSeg: 'feature%2Fnew', branchAnswer: '<html>404 Not Found</html>' });
  const res = runJenkinsAllowFail(['runs', 'feature/new'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 0, `an unindexed branch must not exit 4\n${res.stderr}`);
  assert.equal(res.stdout.trim(), '');
});

test('host: runs on Jenkins reports nothing for a branch the job does not build', () => {
  // A branch Jenkins holds no job for HAS no run, and that is an answer rather
  // than a refusal — the same distinction `runs` draws everywhere. Exit 0,
  // empty: the pipeline was asked and it has nothing for this branch.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = JSON.stringify({ builds: [] });
  makeJenkinsRestBin(jen, builds);
  const res = runJenkinsAllowFail(['runs', 'feature/never-built'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 0);
  assert.equal(res.stdout.trim(), '');
});

// --- ewz-kus-portal: a branch built in another job entirely -----------------
//
// `docs/plans/2026-10-21-jenkins-run-for-sha-on-the.md`. The real body the
// multibranch ROOT answers carries no `jobs` key at all once `tree=builds[…]`
// filters it out — unlike `JEN_JOBS`-shaped fixtures above, which still carry
// `jobs` and so passed under the OLD `has("jobs")` arm too. A `_class`-only
// body is the one the old code could not read as empty.
const JEN_ROOT_CLASS_ONLY = JSON.stringify({
  _class: 'org.jenkinsci.plugins.workflow.multibranch.WorkflowMultiBranchProject',
});

test('host: run-for-sha on Jenkins reads an unindexed default branch as empty, not a refusal (ewz)', () => {
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  makeJenkinsRestBin(jen, JEN_ROOT_CLASS_ONLY, { branchSeg: 'develop', branchAnswer: '<html>404 Not Found</html>' });
  const res = runJenkinsAllowFail(['run-for-sha', 'develop', 'deadbeef'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 0, `a _class-only root must not exit 4\n${res.stderr}`);
  assert.equal(res.stdout.trim(), '');
});

test('host: runs on Jenkins still exits 4 when the root itself does not answer (HTML both calls)', () => {
  // The catching case: an implementation that reads "no builds" as "no
  // branch" would also read an unreachable Jenkins as an empty history. Both
  // URLs answer HTML here — Jenkins never answered at all — so this must stay
  // exit 4, same as the existing HTML-body test at the plain-job arm.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  makeJenkinsRestBin(jen, '<html>404 Not Found</html>', { branchSeg: 'develop', branchAnswer: '<html>404 Not Found</html>' });
  const res = runJenkinsAllowFail(['runs', 'develop'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 4, 'a root that answers nothing usable must still mean "Jenkins did not answer"');
  assert.equal(res.stdout.trim(), '');
});

test('host: runs refuses by branch name when Jenkins answers real JSON with no builds key and no container', () => {
  // The branch path answers a real (parseable) JSON object with no `builds`
  // key — Jenkins was reached and simply has no such branch indexed — and the
  // root isn't a multibranch container either, so the generic "did not
  // answer" refusal would be misleading: Jenkins DID answer. The refusal must
  // name the branch instead.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  makeJenkinsRestBin(jen, '{"foo":"bar"}', { branchSeg: 'feature%2Fghost', branchAnswer: '{"foo":"bar"}' });
  const res = runJenkinsAllowFail(['runs', 'feature/ghost'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 4, res.stderr);
  assert.equal(res.stdout.trim(), '');
  assert.match(res.stderr, /no branch 'feature\/ghost' indexed/, `must name the branch, got: ${res.stderr}`);
});

// `Default branch job` — the repository names a separate job for its default
// branch. `origin/HEAD` must resolve for `jenkins_sha_runs` to apply it; these
// tests set the symref directly, as `default-branch-repair.test.ts` does —
// no actual remote is needed for `git symbolic-ref --short` to read it.
const makeJenkinsRepoWithDefaultBranch = (branch: string, opts = {}) => {
  const repo = makeJenkinsRepo(opts);
  execFileSync('git', ['symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${branch}`], { cwd: repo });
  return repo;
};

// Patches an already-written `jen` stub so only `jobPrefix`'s own path (branch
// and root) answers `buildsJson`; every other job path 404s. Replaces the old
// curl-based `makeJenkinsRestBinKeyedOnJob`, which could not tell
// "continuous-deploy" from "continuous-build-multi" apart by branch segment
// alone, because both job paths end in the same `/job/develop` segment — a
// result at all proves which job was actually asked.
const patchJenApiAnswersKeyedOnJob = (jen: { dir: any; callsFile: string; }, jobPrefix: string|undefined, buildsJson: string, branch: string) => {
  patchJenApiAnswers(jen, {
    [jenkinsRootPath(jobPrefix)]: { body: buildsJson },
    ...(branch ? { [jenkinsJobBranchPath(branch, jobPrefix)]: { body: buildsJson } } : {}),
  }, '<html>404 Not Found</html>');
};

test('host: "Default branch job" routes the default branch to its own job, bypassing the multibranch path', () => {
  const repo = makeJenkinsRepoWithDefaultBranch('develop');
  writeFileSync(path.join(repo, 'CLAUDE.md'),
    readFileSync(path.join(repo, 'CLAUDE.md'), 'utf8') + '- **Default branch job:** continuous-deploy\n');
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = JSON.stringify({ builds: [
    { number: 3, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/3/',
      actions: [{ lastBuiltRevision: { SHA1: 'deploy-sha' } }] },
  ] });
  // Only `continuous-deploy`'s own path answers `builds`; the multibranch job
  // path (`continuous-build-multi`) 404s. A result at all proves the override
  // routed the request to the named job instead.
  patchJenApiAnswersKeyedOnJob(jen, 'continuous-deploy', builds, 'develop');
  const res = runJenkinsAllowFail(['runs', 'develop'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 0, res.stderr);
  const rows = res.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((r) => r.conclusion), ['SUCCESS']);
});

test('host: "Default branch job" leaves every other branch on the multibranch path', () => {
  // Keyed on the job prefix, not the branch segment: `continuous-deploy`'s
  // path answers builds, the multibranch job's path 404s on the branch
  // segment and answers `_class`-only at its root. If the override applied
  // unconditionally (ignoring `$branch`), this would wrongly read
  // `deploy-build`'s row for a branch the multibranch job never built.
  const repo = makeJenkinsRepoWithDefaultBranch('develop');
  writeFileSync(path.join(repo, 'CLAUDE.md'),
    readFileSync(path.join(repo, 'CLAUDE.md'), 'utf8') + '- **Default branch job:** continuous-deploy\n');
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const deployBuilds = JSON.stringify({ builds: [
    { number: 1, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/1/',
      actions: [{ lastBuiltRevision: { SHA1: 'deploy-build-sha' } }] },
  ] });
  patchJenApiAnswers(jen, {
    [jenkinsRootPath('continuous-deploy')]: { body: deployBuilds },
    [jenkinsJobBranchPath('feature/new')]: { body: '<html>404 Not Found</html>' },
    [jenkinsRootPath()]: { body: JEN_ROOT_CLASS_ONLY },
  }, '<html>404 Not Found</html>');
  const res = runJenkinsAllowFail(['runs', 'feature/new'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.stdout.trim(), '', 'a non-default branch still reads through the multibranch job, unindexed means empty — not the deploy job\'s row');
});

test('host: with no "Default branch job" key, the default branch behaves exactly as before', () => {
  const repo = makeJenkinsRepoWithDefaultBranch('develop');
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  makeJenkinsRestBin(jen, JEN_ROOT_CLASS_ONLY, { branchSeg: 'develop', branchAnswer: '<html>404 Not Found</html>' });
  const res = runJenkinsAllowFail(['runs', 'develop'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.stdout.trim(), '', 'unset key: the empty-history fix applies, nothing else changes');
});

test('host: PLOT_JENKINS_JOB overrides "Default branch job", same precedence it already had', () => {
  const repo = makeJenkinsRepoWithDefaultBranch('develop');
  writeFileSync(path.join(repo, 'CLAUDE.md'),
    readFileSync(path.join(repo, 'CLAUDE.md'), 'utf8') + '- **Default branch job:** continuous-deploy\n');
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = JSON.stringify({ builds: [
    { number: 7, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/7/',
      actions: [{ lastBuiltRevision: { SHA1: 'env-sha' } }] },
  ] });
  // Only the env-named job's own path answers; "Default branch job"'s path
  // 404s, so a result at all proves PLOT_JENKINS_JOB won.
  patchJenApiAnswersKeyedOnJob(jen, 'continuous-build-multi', builds, 'develop');
  const res = runJenkinsAllowFail(['runs', 'develop'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`, PLOT_JENKINS_JOB: 'continuous-build-multi' } });
  assert.equal(res.code, 0, res.stderr);
  const rows = res.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((r) => r.conclusion), ['SUCCESS'], 'PLOT_JENKINS_JOB still wins over the config key');
});

// --- a build can carry more than one lastBuiltRevision action ------------
//
// Real Jenkins builds on a multibranch pipeline that merges a feature branch
// into develop before building it carry TWO `lastBuiltRevision` actions: one
// naming develop's head, one naming the feature branch's own head. Matching
// only the first (as the old filter did) misses a build whose branch head is
// the SECOND action — exactly `ewz-kus-portal`'s repro.

test('host: run-for-sha matches a sha carried by the second of two lastBuiltRevision actions', () => {
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const developSha = '1111111111111111111111111111111111aaaa';
  const headSha = '2222222222222222222222222222222222bbbb';
  const builds = JSON.stringify({ builds: [
    { number: 9, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/9/',
      actions: [
        { lastBuiltRevision: { SHA1: developSha } },
        { lastBuiltRevision: { SHA1: headSha } },
      ] },
  ] });
  makeJenkinsRestBin(jen, builds);
  const res = runJenkinsAllowFail(['run-for-sha', 'feature/red', headSha],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 0, res.stderr);
  const row = JSON.parse(res.stdout.trim());
  assert.equal(row.conclusion, 'SUCCESS', 'the build is found by its SECOND lastBuiltRevision action, not only its first');
  assert.equal(row.sha, headSha, '.sha reports the matched sha, not the merge-base (first) entry');
});

// `.sha` used to report `.shas | first`, always the merge-base entry on a
// merge-before-build job. These pin the repair for every position and shape
// `jenkins_sha_runs` is asked to read it in: the matched entry first, the
// matched entry second, a short-hash prefix, `runs-for-sha`'s plural, and
// `runs`'s branch-head reading with no sha at all.

// Two `lastBuiltRevision` actions whose `branch[].name` differ (the shape
// `jenkins_sha_runs` reads the asked branch's head from since
// a-sha-lookup-matches-a-build): the merge-base entry names `develop`, the
// head entry names the asked branch. The merge-base sha must never match,
// however the two entries are ordered.
const mergeBeforeBuildBuilds = (result: string|null, { developSha, headSha, headBranch = 'feature/red' }: { developSha: string; headSha: string; }) => JSON.stringify({ builds: [
  { number: 9, result, building: result === null, timestamp: 1790000000000, url: 'https://ci.test/9/',
    actions: [
      { lastBuiltRevision: { SHA1: developSha, branch: [{ name: 'origin/develop' }] } },
      { lastBuiltRevision: { SHA1: headSha, branch: [{ name: `origin/${headBranch}` }] } },
    ] },
] });

test('host: run-for-sha matches the branch-head entry when it is SECOND, and the merge-base sha does not match', () => {
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const developSha = '1111111111111111111111111111111111aaaa';
  const headSha = '2222222222222222222222222222222222bbbb';
  const builds = mergeBeforeBuildBuilds('SUCCESS', { developSha, headSha });
  makeJenkinsRestBin(jen, builds);
  const headRes = runJenkinsAllowFail(['run-for-sha', 'feature/red', headSha],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(headRes.code, 0, headRes.stderr);
  const row = JSON.parse(headRes.stdout.trim());
  assert.equal(row.sha, headSha, 'the entry whose branch names the asked branch, not the first (merge-base) entry');

  const baseRes = runJenkinsAllowFail(['run-for-sha', 'feature/red', developSha],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(baseRes.code, 0, baseRes.stderr);
  assert.equal(baseRes.stdout.trim(), '', 'the merge-base sha must not match the branch-head lookup');
});

for (const result of ['SUCCESS', 'FAILURE', 'ABORTED']) {
  test(`host: run-for-sha matches the branch-head entry when it is FIRST, and the merge-base sha does not match (${result})`, () => {
    const repo = makeJenkinsRepo();
    const hostStubs = makeStubs({ ghJson: '[]' });
    const jen = makeJenStub({ jobsJson: JEN_JOBS });
    const mergeBaseSha = '3333333333333333333333333333333333cccc';
    const headSha = '4444444444444444444444444444444444dddd';
    const builds = JSON.stringify({ builds: [
      { number: 9, result, building: false, timestamp: 1790000000000, url: 'https://ci.test/9/',
        actions: [
          { lastBuiltRevision: { SHA1: headSha, branch: [{ name: 'origin/feature/red' }] } },
          { lastBuiltRevision: { SHA1: mergeBaseSha, branch: [{ name: 'origin/develop' }] } },
        ] },
    ] });
    makeJenkinsRestBin(jen, builds);
    const headRes = runJenkinsAllowFail(['run-for-sha', 'feature/red', headSha],
      { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
    assert.equal(headRes.code, 0, headRes.stderr);
    const row = JSON.parse(headRes.stdout.trim());
    assert.equal(row.sha, headSha, 'the entry whose branch names the asked branch, not the last (merge-base) entry');
    assert.equal(row.conclusion, result);

    const baseRes = runJenkinsAllowFail(['run-for-sha', 'feature/red', mergeBaseSha],
      { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
    assert.equal(baseRes.code, 0, baseRes.stderr);
    assert.equal(baseRes.stdout.trim(), '', `the merge-base sha must not match the branch-head lookup (${result})`);
  });
}

test('host: run-for-sha matches a short-hash prefix on the branch-head entry and reports the full matched sha', () => {
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const developSha = '1111111111111111111111111111111111aaaa';
  const headSha = '2222222222222222222222222222222222bbbb';
  const builds = mergeBeforeBuildBuilds('SUCCESS', { developSha, headSha });
  makeJenkinsRestBin(jen, builds);
  const res = runJenkinsAllowFail(['run-for-sha', 'feature/red', headSha.slice(0, 7)],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 0, res.stderr);
  const row = JSON.parse(res.stdout.trim());
  assert.equal(row.sha, headSha, 'the full sha of the matched entry, not the prefix asked for');
});

test('host: runs-for-sha reports the matched sha, not the merge-base entry', () => {
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const developSha = '1111111111111111111111111111111111aaaa';
  const headSha = '2222222222222222222222222222222222bbbb';
  const builds = mergeBeforeBuildBuilds('SUCCESS', { developSha, headSha });
  makeJenkinsRestBin(jen, builds);
  const res = runJenkinsAllowFail(['runs-for-sha', 'feature/red', headSha],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 0, res.stderr);
  const rows = JSON.parse(res.stdout.trim());
  assert.equal(rows.length, 1);
  assert.equal(rows[0].sha, headSha);
});

test('host: runs-for-sha does not match a build on its merge-base sha', () => {
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const developSha = '1111111111111111111111111111111111aaaa';
  const headSha = '2222222222222222222222222222222222bbbb';
  const builds = mergeBeforeBuildBuilds('SUCCESS', { developSha, headSha });
  makeJenkinsRestBin(jen, builds);
  const res = runJenkinsAllowFail(['runs-for-sha', 'feature/red', developSha],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(JSON.parse(res.stdout.trim()), [], 'a different branch\'s build must not bind to its merge-base sha');
});

test('host: runs-for-sha on a plain job matches the asked branch\'s entry and not the job\'s own last segment', () => {
  // A plain job applies no branch filter when a sha is asked (`$plain` set,
  // no multibranch children) — the brief's "plain job" case. The build names
  // the job's own last path segment on one entry and the asked branch on the
  // other; the sha paired with the ASKED BRANCH matches — the job's own last
  // segment names a job, not a branch, and stops being a key
  // (2026-10-24-jenkins-sha-lookups-in-plot-host.md).
  const repo = makeJenkinsRepo({ instance: 'ci.test/quaweb/continuous-deploy' });
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: 'null', viewJson: JEN_VIEW_PLAIN });
  const ownSha = '5555555555555555555555555555555555eeee';
  const otherSha = '6666666666666666666666666666666666ffff';
  const builds = JSON.stringify({ builds: [
    { number: 9, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/9/',
      actions: [
        { lastBuiltRevision: { SHA1: otherSha, branch: [{ name: 'origin/feature/other' }] } },
        { lastBuiltRevision: { SHA1: ownSha, branch: [{ name: 'origin/continuous-deploy' }] } },
      ] },
  ] });
  makeJenkinsRestBin(jen, builds, { job: 'quaweb/continuous-deploy', branchSeg: 'feature%2Fother', branchAnswer: '<html>404 Not Found</html>' });
  const otherRes = runJenkinsAllowFail(['run-for-sha', 'feature/other', otherSha],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(otherRes.code, 0, otherRes.stderr);
  const row = JSON.parse(otherRes.stdout.trim());
  assert.equal(row.sha, otherSha, 'the entry named for the asked branch matches');

  const ownRes = runJenkinsAllowFail(['run-for-sha', 'feature/other', ownSha],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(ownRes.code, 0, ownRes.stderr);
  assert.equal(ownRes.stdout.trim(), '', 'a plain job must not match a sha whose entry names only the job\'s own last segment');
});

// The sha-bound path's `select(headsha(...) as $h | $h == $sha or ...)` binds
// `$h` with `as`, which re-runs the enclosing select once per value the
// generator emits rather than collapsing to the first — so before the
// `first(...)` fix in `headsha`, a build with two matching entries for the
// asked branch surfaced here too, not only on the no-sha `runs` path.
test('host: runs-for-sha on a plain job matches a build once despite two lastBuiltRevision entries naming the asked branch', () => {
  // A plain job's headsha lookup keys on the ASKED BRANCH, not the job's own
  // last path segment — so the duplicate-match path needs both entries to
  // name the asked branch, `feature/other`. The plural `runs-for-sha` is used
  // rather than the singular `run-for-sha`, which takes `.[0] // empty` of the
  // same array and so cannot show a duplication defect that still leaves the
  // first entry correct.
  const repo = makeJenkinsRepo({ instance: 'ci.test/quaweb/continuous-deploy' });
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: 'null', viewJson: JEN_VIEW_PLAIN });
  const dupSha = '9999999999999999999999999999999999cccc';
  const builds = JSON.stringify({ builds: [
    { number: 9, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/9/',
      actions: [
        { lastBuiltRevision: { SHA1: dupSha, branch: [{ name: 'origin/feature/other' }] } },
        { lastBuiltRevision: { SHA1: dupSha, branch: [{ name: 'origin/feature/other' }] } },
      ] },
  ] });
  makeJenkinsRestBin(jen, builds, { job: 'quaweb/continuous-deploy', branchSeg: 'feature%2Fother', branchAnswer: '<html>404 Not Found</html>' });
  const res = runJenkinsAllowFail(['runs-for-sha', 'feature/other', dupSha],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 0, res.stderr);
  const rows = JSON.parse(res.stdout.trim());
  assert.equal(rows.length, 1, 'a build with two matching lastBuiltRevision entries must match once, not twice');
  assert.equal(rows[0].sha, dupSha);
});

test('host: runs-for-sha on a plain job falls back to the last entry when no action names a branch', () => {
  const repo = makeJenkinsRepo({ instance: 'ci.test/quaweb/continuous-deploy' });
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: 'null', viewJson: JEN_VIEW_PLAIN });
  const developSha = '7777777777777777777777777777777777aaaa';
  const headSha = '8888888888888888888888888888888888bbbb';
  const builds = JSON.stringify({ builds: [
    { number: 9, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/9/',
      actions: [
        { lastBuiltRevision: { SHA1: developSha } },
        { lastBuiltRevision: { SHA1: headSha } },
      ] },
  ] });
  makeJenkinsRestBin(jen, builds, { job: 'quaweb/continuous-deploy', branchSeg: 'feature%2Fother', branchAnswer: '<html>404 Not Found</html>' });
  const res = runJenkinsAllowFail(['run-for-sha', 'feature/other', headSha],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(res.code, 0, res.stderr);
  const row = JSON.parse(res.stdout.trim());
  assert.equal(row.sha, headSha, 'with no branch name on any entry, the last entry stands for the head');
});

// Catches a fallback to the last record whenever no record names the ASKED
// branch: a build whose records name other branches belongs to those
// branches, and its last record must not bind it to the asked one.
test('host: runs-for-sha on a plain job does not fall back to the last record when any record names another branch', () => {
  const repo = makeJenkinsRepo({ instance: 'ci.test/quaweb/continuous-deploy' });
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: 'null', viewJson: JEN_VIEW_PLAIN });
  const otherSha = '5555555555555555555555555555555555eeee';
  const developSha = '6666666666666666666666666666666666ffff';
  const ask = (actions: ({ lastBuiltRevision: { SHA1: string; branch: { name: string; }[]; }; }|{ lastBuiltRevision: { SHA1: string; branch?: undefined; }; })[], sha: string) => {
    const builds = JSON.stringify({ builds: [
      { number: 9, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/9/', actions },
    ] });
    makeJenkinsRestBin(jen, builds, { job: 'quaweb/continuous-deploy', branchSeg: 'feature%2Fother', branchAnswer: '<html>404 Not Found</html>' });
    return runJenkinsAllowFail(['run-for-sha', 'feature/other', sha],
      { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  };
  const merge = ask([
    { lastBuiltRevision: { SHA1: otherSha, branch: [{ name: 'origin/feature/x' }] } },
    { lastBuiltRevision: { SHA1: developSha, branch: [{ name: 'origin/develop' }] } },
  ], developSha);
  assert.equal(merge.code, 0, merge.stderr);
  assert.equal(merge.stdout.trim(), '', 'a build naming only other branches must not bind to the asked branch at its last record');

  const trailing = ask([
    { lastBuiltRevision: { SHA1: developSha, branch: [{ name: 'origin/develop' }] } },
    { lastBuiltRevision: { SHA1: otherSha } },
  ], otherSha);
  assert.equal(trailing.code, 0, trailing.stderr);
  assert.equal(trailing.stdout.trim(), '', 'a trailing record with no branch must not bind the build when another record names a branch');
});

// Open question from the plan (2026-10-24-jenkins-sha-lookups-in-plot-host.md,
// Design §Open Questions): a merge build can hold several `lastBuiltRevision`
// records that all name the asked branch, and the fix for #2322 assumed they
// agree. Decided here: the FIRST matching record binds the build's sha, same
// convention `headsha`'s branch-match already used for a single match — so a
// build whose own re-run recorded two revisions for the same branch cannot
// silently prefer the later one over the one Jenkins actually built first.
test('host: runs-for-sha on a plain job binds the record that holds the asked commit when two name the branch', () => {
  const repo = makeJenkinsRepo({ instance: 'ci.test/quaweb/continuous-deploy' });
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: 'null', viewJson: JEN_VIEW_PLAIN });
  const firstSha = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1111';
  const secondSha = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2222';
  const builds = JSON.stringify({ builds: [
    { number: 9, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/9/',
      actions: [
        { lastBuiltRevision: { SHA1: firstSha, branch: [{ name: 'origin/feature/other' }] } },
        { lastBuiltRevision: { SHA1: secondSha, branch: [{ name: 'origin/feature/other' }] } },
      ] },
  ] });
  makeJenkinsRestBin(jen, builds, { job: 'quaweb/continuous-deploy', branchSeg: 'feature%2Fother', branchAnswer: '<html>404 Not Found</html>' });
  const firstRes = runJenkinsAllowFail(['run-for-sha', 'feature/other', firstSha],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(firstRes.code, 0, firstRes.stderr);
  assert.equal(JSON.parse(firstRes.stdout.trim()).sha, firstSha, 'the record naming the branch that holds the asked commit binds the build');

  const secondRes = runJenkinsAllowFail(['run-for-sha', 'feature/other', secondSha],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(secondRes.code, 0, secondRes.stderr);
  assert.equal(JSON.parse(secondRes.stdout.trim()).sha, secondSha,
    'a second record naming the branch binds the build where it holds the asked commit: a shared library records its own checkout first');

  const otherRes = runJenkinsAllowFail(['run-for-sha', 'feature/other', 'cccccccccccccccccccccccccccccccccccc3333'],
    { repo, hostStubs, jen, extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` } });
  assert.equal(otherRes.code, 0, otherRes.stderr);
  assert.equal(otherRes.stdout.trim(), '', 'a commit that no record naming the branch holds does not bind the build');
});

// `run-for-sha`/`runs-for-sha` require a non-empty sha (`${1:?$op needs a
// sha}`), so the no-sha arm of `jenkins_sha_runs` is reachable only from
// `runs` — which drops `.sha` from its own output before printing. No CLI op
// today prints `.sha` for a no-sha lookup. These two read the jq program's
// branch-head selection directly, sourcing `jenkins_sha_runs` the way
// `prMergedLib` sources `plot-pr-merged.sh` above, since that is the only way
// to observe a value no CLI surface exposes.
const jenkinsShaRunsLib = adapter;

function sourcedJenkinsShaRuns(branch: string, builds: string) {
  const script = `exit() { return "\${1:-0}"; }\nsource ${JSON.stringify(jenkinsShaRunsLib)}\n`
    + `jenkins_instance() { echo "ci.test/webbloqs/continuous-build-multi"; }\n`
    + `jenkins_job_url_path() { echo "/job/webbloqs/job/continuous-build-multi"; }\n`
    + `jen() { printf '%s' '${builds}'; }\n`
    + `jenkins_sha_runs runs ${JSON.stringify(branch)} 10 ""`;
  const res = spawnSync('bash', ['-c', script], { encoding: 'utf8' });
  return { code: res.status, stdout: res.stdout, stderr: res.stderr };
}

test('host: the no-sha branch-head arm of jenkins_sha_runs selects the entry naming the branch, not the first (merge-base) entry', () => {
  const developSha = '1111111111111111111111111111111111aaaa';
  const headSha = '2222222222222222222222222222222222bbbb';
  const builds = JSON.stringify({ builds: [
    { number: 9, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/9/',
      actions: [
        { lastBuiltRevision: { SHA1: developSha, branch: [{ name: 'refs/remotes/origin/develop' }] } },
        { lastBuiltRevision: { SHA1: headSha, branch: [{ name: 'origin/feature/red' }] } },
      ] },
  ] });
  const res = sourcedJenkinsShaRuns('feature/red', builds);
  assert.equal(res.code, 0, res.stderr);
  const [row] = JSON.parse(res.stdout.trim());
  assert.equal(row.sha, headSha, 'the entry whose branch names the asked branch, not the first (merge-base) entry');
});

test('host: the no-sha branch-head arm of jenkins_sha_runs falls back to the last entry when no action names the branch', () => {
  const developSha = '1111111111111111111111111111111111aaaa';
  const headSha = '2222222222222222222222222222222222bbbb';
  const builds = JSON.stringify({ builds: [
    { number: 9, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/9/',
      actions: [
        { lastBuiltRevision: { SHA1: developSha } },
        { lastBuiltRevision: { SHA1: headSha } },
      ] },
  ] });
  const res = sourcedJenkinsShaRuns('feature/red', builds);
  assert.equal(res.code, 0, res.stderr);
  const [row] = JSON.parse(res.stdout.trim());
  assert.equal(row.sha, headSha, 'with no branch name on any entry, the last entry stands for the head');
});

// Catches a fix that only reorders the flat `br`/`shas` lists rather than
// reading the pair from one action: the FIRST revision names no branch at
// all (so a positional read would treat its sha as the head when nothing
// else outranks it) and the SECOND names the asked branch.
test('host: the no-sha branch-head arm of jenkins_sha_runs binds the second record\'s sha when the first names no branch', () => {
  const unnamedSha = '3333333333333333333333333333333333cccc';
  const headSha = '4444444444444444444444444444444444dddd';
  const builds = JSON.stringify({ builds: [
    { number: 9, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/9/',
      actions: [
        { lastBuiltRevision: { SHA1: unnamedSha } },
        { lastBuiltRevision: { SHA1: headSha, branch: [{ name: 'origin/feature/red' }] } },
      ] },
  ] });
  const res = sourcedJenkinsShaRuns('feature/red', builds);
  assert.equal(res.code, 0, res.stderr);
  const [row] = JSON.parse(res.stdout.trim());
  assert.equal(row.sha, headSha, 'the second record names the asked branch and binds the build, not the unnamed first record');
});

// --- a failed sha lookup is visible, never silently swallowed ------------

test('host: pr-list --rich surfaces a Jenkins sha-lookup failure on stderr rather than discarding it', () => {
  // `jenkins_bind_rows` used to pipe `jenkins_sha_runs`'s stderr to
  // /dev/null, so an unresolved slug or a missing credential left no trace
  // anywhere a reader could see. The row still stands unbound — that wider
  // contract is unchanged — but the reason is now on stderr.
  const repo = makeJenkinsRepo({ instance: 'ewz/kus-portal/continuous-build-multi' });
  // A head sha AND a green colour — `rowsToBind` only selects an ambiguous
  // row (green/failing with a head sha) for a sha lookup at all.
  const hostStubs = makeStubs({ ghJson: ghRowWithSha('feature/green', 'a'.repeat(40)) });
  const jen = makeJenStub({ jobsJson: JEN_JOBS, apiMissing: true });
  const res = runJenkinsAllowFail(['pr-list', '--rich'], { repo, hostStubs, jen });
  assert.equal(res.code, 0, 'a failed sha lookup must not blank the PR list');
  assert.match(res.stderr, /the sha read needs jen 0\.5\.0 or later with `api`/,
    'the lookup failure reaches stderr instead of being discarded');
});

for (const [said, missing] of [
  ['has no `api`', true],
  ['is not installed', 'bash: jen: command not found'],
]) {
  test(`host: pr-state --with-checks names jen 0.5.0 where jen ${said}`, () => {
    // `api` ships in jen 0.5.0. A run with 0.4.0 installed read the old
    // message as satisfied and still read every check as `unknown`.
    const env = { ...process.env, PLOT_HOST: '', JENKINS_USER: 'env-user', JENKINS_API_TOKEN: 'env-tok', ...jenkinsHome() };
    delete env.JENKINS_INSTANCE;
    const hostStubs = makeStubs({ bbJson: JSON.stringify(BB_RED_PR) });
    const jen = makeJenStub({ jobsJson: JEN_JOBS, apiMissing: missing });
    env.PATH = `${jen.dir}:${hostStubs.dir}:${process.env.PATH}`;
    const res = spawnSync('bash', [adapter, 'pr-state', '5', '--with-checks'],
      { cwd: makeJenkinsRepo({ gitHost: 'bitbucket' }), encoding: 'utf8', env });
    assert.match(res.stderr, /the sha read needs jen 0\.5\.0 or later with `api`/);
    assert.doesNotMatch(res.stderr, /0\.4\.0/);
  });
}

test('host: runs on Jenkins with no instance configured exits 3, naming the three repairs', () => {
  // EXIT 3, NOT 4, and the difference is which person acts. A `CI: jenkins`
  // repository CAN be asked about builds — it has simply not said where, and
  // that is a config error one person fixes. Exit 4 would report it as a
  // standing absence and nobody would look.
  const repo = makeJenkinsRepo();
  writeFileSync(path.join(repo, 'CLAUDE.md'),
    '## Plot Config\n\n- **Git host:** github\n- **CI:** jenkins\n');
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const res = runJenkinsAllowFail(['runs', 'feature/red'],
    { repo, hostStubs, jen, extraEnv: { JENKINS_INSTANCE: '' } });
  assert.equal(res.code, 3);
  assert.match(res.stderr, /Jenkins instance/);
  assert.match(res.stderr, /JENKINS_INSTANCE/);
});

test('host: run-for-sha on Jenkins without a credential exits 4, never empty', () => {
  // THIS TEST ASSERTED `names no commit` UNTIL 2026-09-11, and asserted a
  // curl-era `no Jenkins API credential` wording UNTIL 2026-11-04. What
  // changed both times is the transport: `plot-host.sh` now reads Jenkins'
  // REST API at `actions[].lastBuiltRevision.SHA1` through `jen api`, not a
  // raw `curl -u` call, and `jen` itself owns the credential.
  //
  // THE PROPERTY WORTH KEEPING IS THE DIRECTION OF THE FAILURE. A sandbox with
  // no `jen auth login` cannot reach the REST endpoint — the stub's `api` arm
  // 404s, same as a signed-out `jen` would — and that must answer *cannot be
  // asked*, never *this branch has no run for the sha*. Silence at exit 0 is
  // the one answer that would cost a merge.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const res = runJenkinsAllowFail(['run-for-sha', 'feature/red', 'abc123'], { repo, hostStubs, jen });
  assert.equal(res.code, 4);
  assert.equal(res.stdout.trim(), '');
  assert.match(res.stderr, /Jenkins did not answer|Plot reaches Jenkins only through `jen`/);
});

test('host: run-for-sha on Jenkins carries the job path as workflow, so Default branch checks can name it', () => {
  // Done-when 1. `WorkflowShaRun.workflow` is a required field the domain's
  // fold reads to match against `Default branch checks`; a Jenkins run with
  // no `workflow` filters out of every declared-checks list silently.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = JSON.stringify({ builds: [
    { number: 7, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/7/',
      actions: [{ lastBuiltRevision: { SHA1: 'asked-sha' } }] },
  ] });
  makeJenkinsRestBin(jen, builds, { branchSeg: 'feature/red' });
  const res = runJenkinsAllowFail(['run-for-sha', 'feature/red', 'asked-sha'], {
    repo, hostStubs, jen,
    extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` },
  });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).workflow, 'webbloqs/continuous-build-multi',
    'the job path — the one stable name a Default branch checks entry can match against');
});

test('host: run-for-sha on Jenkins answers nothing when no build carries the asked sha', () => {
  // The arm matches `lastBuiltRevision.SHA1` against the asked sha and nothing
  // else. A `.[0]` fallback would answer the newest build, labelled with ITS
  // sha, for a commit Jenkins has not built.
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = JSON.stringify({ builds: [
    { number: 7, result: 'SUCCESS', building: false, timestamp: 1790000000000, url: 'https://ci.test/7/',
      actions: [{ lastBuiltRevision: { SHA1: 'other-sha' } }] },
  ] });
  makeJenkinsRestBin(jen, builds, { branchSeg: 'feature/red' });
  const res = runJenkinsAllowFail(['run-for-sha', 'feature/red', 'asked-sha'], {
    repo, hostStubs, jen,
    extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` },
  });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.stdout.trim(), '', 'a build for another sha is no run for this one');
  // The arm answers when the sha does match, so the empty output above is the
  // match rule and not a stub that never reached the filter.
  const hit = runJenkinsAllowFail(['run-for-sha', 'feature/red', 'other-sha'], {
    repo, hostStubs, jen,
    extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` },
  });
  assert.equal(JSON.parse(hit.stdout).sha, 'other-sha');
});

// --- runs-for-sha: every run for one sha --------------------------------------

const THREE_WORKFLOWS = JSON.stringify([
  { headSha: 'abc123', workflowName: 'ci', conclusion: 'success', status: 'completed', startedAt: 't1', url: 'u1', databaseId: 1 },
  { headSha: 'abc123', workflowName: 'build-bundles', conclusion: 'failure', status: 'completed', startedAt: 't2', url: 'u2', databaseId: 2 },
  { headSha: 'abc123', workflowName: 'release', conclusion: '', status: 'in_progress', startedAt: 't3', url: 'u3', databaseId: 3 },
  { headSha: 'other', workflowName: 'ci', conclusion: 'failure', status: 'completed', startedAt: 't0', url: 'u0', databaseId: 4 },
]);

test('host: runs-for-sha prints every run for the sha, not the first, from one listing call', () => {
  // `run-for-sha` takes `.[0]`; `main` runs three workflows, and a green first
  // run must not hide a red second one.
  const stubs = makeRunForShaStub({ listJson: THREE_WORKFLOWS });
  const out = JSON.parse(run(['runs-for-sha', 'main', 'abc123'],
    { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs }).trim());
  assert.deepEqual(out.map((r: { workflow: any; }) => r.workflow), ['ci', 'build-bundles', 'release'],
    'only the asked-for sha, in the host\'s order');
  assert.deepEqual(out.map((r: { conclusion: any; }) => r.conclusion), ['success', 'failure', null],
    'conclusions stay as the host gives them; an empty one is null');
  assert.equal(out[2].status, 'in_progress');
  assert.ok(out.every((r: any) => !('databaseId' in r)), 'the host id is not part of the answer');
  const calls = readFileSync(stubs.callsFile, 'utf8').trim().split('\n');
  assert.equal(calls.length, 1, `one listing call and no gh run view\n${calls.join('\n')}`);
  assert.match(calls[0], /^run list /);
});

// A `gh` stub that applies `run list`'s own `--jq` filter, so the ids the
// re-run ops pick are the ids the real CLI would hand them.
const makeRerunStub = (listJson: string) => {
  const stubs = makeRunForShaStub({ listJson });
  const q = (v: any) => String(v).replace(/'/g, `'\\''`);
  writeFileSync(path.join(stubs.dir, 'gh'), `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "${stubs.callsFile}"
if [ "$1 $2" = "run list" ]; then
  while [ $# -gt 0 ]; do [ "$1" = --jq ] && { printf '%s' '${q(listJson)}' | jq -r "$2"; exit; }; shift; done
fi
exit 0
`);
  return stubs;
};

test('host: rerun-all re-runs every run of the sha in full, whatever each concluded', () => {
  const stubs = makeRerunStub(THREE_WORKFLOWS);
  run(['rerun-all', 'main', 'abc123'], { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs });
  const reruns = callsOf(stubs.callsFile).filter((c) => c.startsWith('run rerun'));
  assert.deepEqual(reruns, ['run rerun 1', 'run rerun 2', 'run rerun 3']);
});

test('host: rerun-all fails, not unaskable, where no run matches the sha', () => {
  const stubs = makeRerunStub(THREE_WORKFLOWS);
  const res = runAllowFail(['rerun-all', 'main', 'nosuchsha'], { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs });
  assert.equal(res.code, 1);
  assert.deepEqual(callsOf(stubs.callsFile).filter((c) => c.startsWith('run rerun')), []);
});

test('host: rerun-failed re-runs only the failed jobs of the sha\'s failed runs', () => {
  const stubs = makeRerunStub(THREE_WORKFLOWS);
  run(['rerun-failed', 'main', 'abc123'], { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs });
  const reruns = callsOf(stubs.callsFile).filter((c) => c.startsWith('run rerun'));
  assert.deepEqual(reruns, ['run rerun 2 --failed']);
});

test('host: rerun-failed re-runs the failed jobs of a cancelled run, and leaves a timed-out or successful one', () => {
  const runs = JSON.stringify([
    { databaseId: 4, headSha: 'abc123', conclusion: 'cancelled' },
    { databaseId: 5, headSha: 'abc123', conclusion: 'timed_out' },
    { databaseId: 6, headSha: 'abc123', conclusion: 'success' },
    { databaseId: 7, headSha: 'def456', conclusion: 'cancelled' },
  ]);
  const stubs = makeRerunStub(runs);
  run(['rerun-failed', 'main', 'abc123'], { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs });
  const reruns = callsOf(stubs.callsFile).filter((c) => c.startsWith('run rerun'));
  assert.deepEqual(reruns, ['run rerun 4 --failed']);
});

test('host: runs-for-sha answers [] at exit 0 when the host holds no run for the sha', () => {
  const stubs = makeRunForShaStub({ listJson: '[]' });
  const res = runAllowFail(['runs-for-sha', 'main', 'abc123'],
    { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs });
  assert.equal(res.code, 0);
  assert.equal(res.stdout.trim(), '[]');
});

test('host: runs-for-sha exits 4 when gh fails, never []', () => {
  const stubs = makeStubs({ ghFail: 'HTTP 401: Bad credentials' });
  const res = runAllowFail(['runs-for-sha', 'main', 'abc123'],
    { env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions' }, stubs });
  assert.equal(res.code, 4);
  assert.equal(res.stdout.trim(), '');
  assert.match(res.stderr, /runs-for-sha — gh run list failed/);
});

test('host: runs-for-sha on a repository that declared no CI exits 4', () => {
  const res = runInRepo(['runs-for-sha', 'main', 'abc123'],
    { repo: makeNoCiRepo(), stubs: makeStubs({ ghJson: '[]' }), env: { PLOT_HOST: 'github' } });
  assert.equal(res.code, 4);
  assert.match(res.stderr, /declares no CI system/);
});

test('host: runs-for-sha on Jenkins prints every build of the sha, with the host\'s words', () => {
  const repo = makeJenkinsRepo();
  const hostStubs = makeStubs({ ghJson: '[]' });
  const jen = makeJenStub({ jobsJson: JEN_JOBS });
  const builds = JSON.stringify({ builds: [
    { number: 9, result: null, building: true, timestamp: 1790000100000, url: 'https://ci.test/9/',
      actions: [{ lastBuiltRevision: { SHA1: 'asked-sha' } }] },
    { number: 8, result: 'UNSTABLE', building: false, timestamp: 1790000000000, url: 'https://ci.test/8/',
      actions: [{ lastBuiltRevision: { SHA1: 'asked-sha' } }] },
    { number: 7, result: 'SUCCESS', building: false, timestamp: 1780000000000, url: 'https://ci.test/7/',
      actions: [{ lastBuiltRevision: { SHA1: 'other-sha' } }] },
  ] });
  makeJenkinsRestBin(jen, builds, { branchSeg: 'feature/red' });
  const res = runJenkinsAllowFail(['runs-for-sha', 'feature/red', 'asked-sha'], {
    repo, hostStubs, jen,
    extraEnv: { PATH: `${jen.dir}:${hostStubs.dir}:${process.env.PATH}` },
  });
  assert.equal(res.code, 0, res.stderr);
  const out = JSON.parse(res.stdout);
  assert.deepEqual(out.map((r: { status: any; conclusion: any; }) => [r.status, r.conclusion]), [['in_progress', null], ['completed', 'UNSTABLE']]);
});

// --- Jira issue-list / issue-view: REST, no CLI, pinned to the contract ------
//
// `Tracker: jira` sends the two issue ops through Jira's REST API, DISPATCHED ON
// `Tracker` and INDEPENDENT of `Git host` — a Bitbucket repo tracking in Jira is
// the normal enterprise case. There is no Jira instance here, so every test
// drives a stubbed `curl` that emits a chosen body and HTTP status, reproducing
// the adapter's `-w '\n%{http_code}'` shape. The stub also RECORDS its argv, so
// the read-only rule and the token-not-in-the-URL rule are asserted, not assumed.
//
// The THREE OUTCOMES are the point, and the story's name is the reason: an empty
// inbox says *you have no tickets*. So an auth failure, a network failure and an
// HTTP error must all be exit 3 with empty stdout — never an empty list. There is
// NO exit-4 for Jira (a configured Jira CAN be asked), unlike the bitbucket arm.

// A `curl` stub: prints a body then a status line (the adapter's -w shape) and
// records argv one line per arg. `status` is the HTTP code; `curlExit` lets a
// test simulate a transport failure (curl itself failing: DNS, TLS, refused).
function makeJiraCurlStub({ body = '{}', status = 200, curlExit = 0 } = {}) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-jira-')));
  const argvFile = path.join(dir, 'curl.argv');
  // The body is base64'd into the stub so an arbitrary JSON payload (quotes,
  // newlines, unicode) survives the shell heredoc without escaping games.
  const b64 = Buffer.from(body, 'utf8').toString('base64');
  const stubBody = `#!/usr/bin/env bash
printf '%s\\n' "$@" > "${argvFile}"
${curlExit !== 0 ? `exit ${curlExit}\n` : ''}printf '%s' "$(printf '%s' '${b64}' | base64 -d)"
printf '\\n%s' '${status}'
`;
  writeFileSync(path.join(dir, 'curl'), stubBody);
  chmodSync(path.join(dir, 'curl'), 0o755);
  return { dir, argvFile };
}

// The env every Jira call needs: the tracker scheme+URL and the auth pair.
// `PLOT_TRACKER` carries `jira <baseUrl>`, the same shape config would hold.
const JIRA_ENV = {
  PLOT_TRACKER: 'jira https://acme.atlassian.net',
  JIRA_EMAIL: 'me@acme.test',
  JIRA_API_TOKEN: 'tok-secret',
  // Keep PLOT_HOST empty so the arm proves it dispatches on Tracker, not backend.
  PLOT_HOST: '',
};

function runJira(args: any[], stub: { dir: any; argvFile?: string; }, extraEnv = {}) {
  return spawnSync('bash', [adapter, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stub.dir}:${process.env.PATH}`, ...JIRA_ENV, ...extraEnv },
  });
}

// The measured shape, status block included. `Internal Approving` is a REAL
// instance's workflow word and the reason two fields exist: it is not in any
// three-value vocabulary, so a board grouping on the name alone fragments
// across projects that spell one stage differently.
const JIRA_SEARCH_OK = JSON.stringify({
  issues: [
    { key: 'PROJ-123', fields: {
      summary: 'Tickets reach the inbox', created: '2026-08-20T09:00:00.000+0000',
      status: { name: 'Internal Approving', statusCategory: { key: 'indeterminate', name: 'In Progress' } },
    } },
    { key: 'PROJ-99', fields: {
      summary: 'An older ticket', created: '2026-08-10T09:00:00.000+0000',
      status: { name: 'To Do', statusCategory: { key: 'new', name: 'To Do' } },
    } },
  ],
});

test('host: issue-list jira emits the {number,title,url,createdAt,status,statusCategory,assignees} contract, key as number', () => {
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJira(['issue-list'], stub);
  assert.equal(res.status, 0, res.stderr);
  const rows = res.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(rows, [
    { number: 'PROJ-123', title: 'Tickets reach the inbox', url: 'https://acme.atlassian.net/browse/PROJ-123', createdAt: '2026-08-20T09:00:00.000+0000', status: 'Internal Approving', statusCategory: 'In Progress', assignees: [], releases: [] },
    { number: 'PROJ-99', title: 'An older ticket', url: 'https://acme.atlassian.net/browse/PROJ-99', createdAt: '2026-08-10T09:00:00.000+0000', status: 'To Do', statusCategory: 'To Do', assignees: [], releases: [] },
  ]);
  // `number` is the Jira KEY, a string — #447 taught plot-plan-meta.sh to read it.
  assert.equal(typeof rows[0].number, 'string');
});

test('host: issue-list jira asks for status and assignee, and NOT the whole fields block', () => {
  // The easy over-reach: `fields=*all`, or the whole Jira fields block, which
  // would carry labels and priority into a domain that refuses them.
  // The entity's refusal survives this slice narrowly — its subject is a
  // write-back loop, and a read of the status or assignee is not one — so the
  // request must name exactly the fields the contract publishes.
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  runJira(['issue-list'], stub);
  const argv = readFileSync(stub.argvFile, 'utf8').split('\n');
  const fields = argv.find((l) => l.startsWith('fields='));
  assert.equal(fields, 'fields=summary,created,status,assignee,issuetype,fixVersions,resolution');
  for (const refused of ['labels', 'priority', '*all', '*navigable']) {
    assert.ok(!fields.includes(refused), `issue-list must not request ${refused}`);
  }
});

test('host: issue-list jira projects no tracker state beyond the status keys and assignees', () => {
  // The same refusal on the OUTPUT side. A request that named only the right
  // fields could still be widened later; this asserts the projection's key set
  // itself, so adding `labels`/`priority` to the entity fails here rather than shipping.
  const body = JSON.stringify({
    issues: [{ key: 'PROJ-1', fields: {
      summary: 's', created: '2026-09-01T00:00:00.000+0000',
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate', name: 'In Progress' } },
      assignee: { emailAddress: 'alice@acme.test', accountId: 'acc-1' },
      // Present in the payload and deliberately NOT projected.
      labels: ['urgent'], priority: { name: 'High' },
    } }],
  });
  const stub = makeJiraCurlStub({ body });
  const res = runJira(['issue-list'], stub);
  assert.equal(res.status, 0, res.stderr);
  const row = JSON.parse(res.stdout.trim());
  assert.deepEqual(
    Object.keys(row).sort(),
    ['assignees', 'createdAt', 'number', 'releases', 'status', 'statusCategory', 'title', 'url'],
  );
});

test('host: issue-list jira prints assignees with zero, one and two assignees', () => {
  const body = JSON.stringify({
    issues: [
      { key: 'PROJ-1', fields: { summary: 'none', created: 'c1', status: {} } },
      { key: 'PROJ-2', fields: { summary: 'one', created: 'c2', status: {}, assignee: { emailAddress: 'alice@acme.test', accountId: 'acc-1' } } },
    ],
  });
  const stub = makeJiraCurlStub({ body });
  const res = runJira(['issue-list'], stub);
  assert.equal(res.status, 0, res.stderr);
  const rows = res.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((r) => r.assignees), [[], ['alice@acme.test']]);
});

test('host: issue-list jira prints the issue type where there is one and no type key where there is none', () => {
  const body = JSON.stringify({
    issues: [
      { key: 'PROJ-1', fields: { summary: 'typed', created: 'c1', status: {}, issuetype: { name: 'Story' } } },
      { key: 'PROJ-2', fields: { summary: 'untyped', created: 'c2', status: {} } },
    ],
  });
  const res = runJira(['issue-list'], makeJiraCurlStub({ body }));
  assert.equal(res.status, 0, res.stderr);
  const rows = res.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(rows[0].type, 'Story');
  assert.equal('type' in rows[1], false);
});

test('host: issue-list jira prints the accountId when the assignee hides their email', () => {
  const body = JSON.stringify({
    issues: [{ key: 'PROJ-1', fields: {
      summary: 's', created: 'c', status: {},
      assignee: { emailAddress: null, accountId: 'acc-hidden' },
    } }],
  });
  const stub = makeJiraCurlStub({ body });
  const res = runJira(['issue-list'], stub);
  assert.equal(res.status, 0, res.stderr);
  const row = JSON.parse(res.stdout.trim());
  assert.deepEqual(row.assignees, ['acc-hidden']);
});

test('host: issue-list jira reports an absent status as "", never a guessed one', () => {
  // Absent is not false. A ticket whose status Jira did not state must arrive
  // as "" — a default of `To Do` would claim a stage the tracker never named.
  const body = JSON.stringify({ issues: [{ key: 'PROJ-7', fields: { summary: 's', created: '' } }] });
  const stub = makeJiraCurlStub({ body });
  const res = runJira(['issue-list'], stub);
  assert.equal(res.status, 0, res.stderr);
  const row = JSON.parse(res.stdout.trim());
  assert.equal(row.status, '');
  assert.equal(row.statusCategory, '');
});

test('host: issue-list jira dispatches on Tracker, independent of the git host', () => {
  // A Bitbucket repo tracking in Jira: PLOT_HOST=bitbucket, but the issue op must
  // still go to Jira's REST API, never to `bb`. The proof is that a `bb` stub is
  // never invoked — curl carries the whole call.
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJira(['issue-list'], stub, { PLOT_HOST: 'bitbucket' });
  assert.equal(res.status, 0, res.stderr);
  const rows = res.stdout.trim().split('\n').filter(Boolean);
  assert.equal(rows.length, 2, 'the Jira arm answers even under Git host: bitbucket');
});

test('host: issue-list jira sends Basic auth via --user, never the token in the URL', () => {
  // The token must not land in argv as part of the URL (it would leak into any
  // process listing). --user carries it, and the URL is the plain REST path.
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  runJira(['issue-list'], stub);
  const argv = readFileSync(stub.argvFile, 'utf8');
  assert.match(argv, /^--user$/m);
  assert.match(argv, /^me@acme\.test:tok-secret$/m, 'Basic credentials go through --user');
  // The URL argument is the REST path with NO embedded credentials.
  const urlLine = argv.split('\n').find((l) => l.startsWith('https://'));
  assert.equal(urlLine, 'https://acme.atlassian.net/rest/api/2/search/jql');
  assert.ok(!urlLine.includes('tok-secret'), 'the token is never in the URL');
});

test('host: issue-list jira reads only — never a POST or a write verb', () => {
  // READ-ONLY, asserted. curl defaults to GET; the adapter must never pass
  // -X POST/PUT/DELETE or -d/--data (a write body). --data-urlencode is a GET
  // query param under -G and is allowed; a bare -d would change the method.
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  runJira(['issue-list'], stub);
  const argv = readFileSync(stub.argvFile, 'utf8').split('\n');
  for (const write of ['-X', '--request', '-d', '--data', '--data-binary', '--data-raw']) {
    assert.ok(!argv.includes(write), `issue-list must not send ${write} (that would write)`);
  }
});

test('host: issue-list jira honours --limit as maxResults', () => {
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  runJira(['issue-list', '--limit', '7'], stub);
  const argv = readFileSync(stub.argvFile, 'utf8');
  assert.match(argv, /^maxResults=7$/m, '--limit becomes the Jira maxResults page bound');
});

test('host: issue-list jira reports an empty inbox as an answered 0, not a failure', () => {
  // The third outcome, and the one that must NOT be confused with the others:
  // the tracker answered and there are none. Exit 0, empty stdout.
  const stub = makeJiraCurlStub({ body: '{"issues":[]}' });
  const res = runJira(['issue-list'], stub);
  assert.equal(res.status, 0);
  assert.equal(res.stdout.trim(), '');
});

test('host: issue-list jira treats an auth failure as exit 3, NEVER an empty inbox', () => {
  // THE FAILURE THIS STORY IS NAMED FOR. A 401 must not read as *you have no
  // tickets* — it exits 3 with empty stdout and Jira's own message on stderr.
  const stub = makeJiraCurlStub({
    body: '{"errorMessages":["Client must be authenticated to access this resource."],"errors":{}}',
    status: 401,
  });
  const res = runJira(['issue-list'], stub);
  assert.equal(res.status, 3, 'an auth failure is the question failing, not an empty answer');
  assert.notEqual(res.status, 4, 'a configured Jira CAN be asked — there is no exit 4 here');
  assert.equal(res.stdout.trim(), '', 'no empty list may reach the board as "no tickets"');
  assert.match(res.stderr, /401/);
});

test('host: issue-list jira treats a 5xx outage as exit 3', () => {
  const stub = makeJiraCurlStub({ body: '{"errorMessages":["Internal server error"]}', status: 503 });
  const res = runJira(['issue-list'], stub);
  assert.equal(res.status, 3);
  assert.equal(res.stdout.trim(), '');
  assert.match(res.stderr, /503/);
});

test('host: issue-list jira treats a transport failure (curl non-zero) as exit 3', () => {
  // DNS/TLS/connection-refused: curl itself exits non-zero and prints no HTTP
  // status. A network failure is not an empty inbox.
  const stub = makeJiraCurlStub({ curlExit: 6 });
  const res = runJira(['issue-list'], stub);
  assert.equal(res.status, 3);
  assert.equal(res.stdout.trim(), '');
});

test('host: issue-list jira exits 3 when JIRA_API_TOKEN is absent — not an empty inbox', () => {
  // A missing token is a CONFIG error the op cannot proceed past. Degrading to
  // an empty list would wear the exact mask this story removes.
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJira(['issue-list'], stub, { JIRA_API_TOKEN: '' });
  assert.equal(res.status, 3);
  assert.equal(res.stdout.trim(), '');
  assert.match(res.stderr, /JIRA_API_TOKEN|authenticated/i);
});

test('host: issue-list jira exits 3 when no base URL is configured', () => {
  // `Tracker: jira` with no URL cannot be asked at all — a config error, exit 3.
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJira(['issue-list'], stub, { PLOT_TRACKER: 'jira' });
  assert.equal(res.status, 3);
  assert.equal(res.stdout.trim(), '');
});

// --- `Ticket prefixes` scopes the inbox to this repository -------------------
//
// The defect: `assignee = currentUser() AND resolution = EMPTY` scopes by PERSON
// and by STATE, and by nothing else. On a shared Jira instance a reporter's board
// showed twelve issues, one of them belonging to a different customer entirely.
// Jira has no notion of the repository a board serves — that mapping lives only
// in this repo's config, which is why a KEY is the fix and not a JQL function.
//
// The key holds a LIST. A repository mapping to several Jira projects is the
// normal case: filtering on adoption's single seeded prefix would hide the work
// that genuinely belongs, under a heading claiming nobody had planned it.
//
// Every test below reads the JQL out of the recorded curl argv — the query is
// sent as `--data-urlencode jql=…`, so the argv line IS the assertion subject.

// The JQL the adapter sends, lifted from the recorded argv. `--data-urlencode`
// passes `jql=<query>` as one argument, so the line carries the whole query.
function jqlOf(stub: { dir?: any; argvFile: any; }) {
  const line = readFileSync(stub.argvFile, 'utf8').split('\n').find((l) => l.startsWith('jql='));
  return line === undefined ? null : line.slice('jql='.length);
}

// TODAY'S QUERY, byte for byte. Written out rather than derived, because the
// upgrade-safety assertion below is only worth anything if this side is a
// literal: a constant shared with the implementation would move with it.
const JQL_UNSCOPED = 'assignee = currentUser() AND resolution = EMPTY ORDER BY created DESC';

// A repository that declares NO `Ticket prefixes`. An env override cannot
// express this — an empty override reads as *not set* and falls through to the
// config, which run from this repo's own root is THIS repo's config. The same
// trap `makeNoCiRepo` was written for, one key along: the absence has to be a
// real repository saying nothing.
function makeTicketPrefixRepo(prefixLine: string|null) {
  const repo = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-prefixes-')));
  const config = `## Plot Config\n\n- **Git host:** github\n${prefixLine ?? ''}`;
  writeFileSync(path.join(repo, 'CLAUDE.md'), config);
  execFileSync('git', ['init', '-q'], { cwd: repo });
  return repo;
}

// `runJira`, but from a chosen repository root so `plot-config.sh` reads that
// repo's `## Plot Config` rather than the checkout the suite runs in.
function runJiraIn(repo: any, args: string[], stub: { dir: any; argvFile?: string; }, extraEnv = {}) {
  return spawnSync('bash', [adapter, ...args], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stub.dir}:${process.env.PATH}`, ...JIRA_ENV, ...extraEnv },
  });
}

test('host: issue-list jira scopes the lanes by project and drops the person clause when Ticket prefixes is set', () => {
  // D20: a declared `Ticket prefixes` means the lanes show every ticket of the
  // declared projects, not just the reader's own — so the person clause drops
  // once a project scope exists.
  const repo = makeTicketPrefixRepo('- **Ticket prefixes:** PROJ-A, PROJ-B\n');
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJiraIn(repo, ['issue-list'], stub);
  assert.equal(res.status, 0, res.stderr);
  const jql = jqlOf(stub);
  assert.equal(jql, 'resolution = EMPTY AND project IN (PROJ-A, PROJ-B) ORDER BY created DESC');
  assert.ok(!jql.includes('assignee = currentUser()'), 'the person clause drops once the lanes are project-wide');
});

test('host: issue-list jira sends TODAY\'S query byte-for-byte when the key is absent', () => {
  // THE UPGRADE-SAFETY PROPERTY, and the assertion that fails if the clause is
  // appended unconditionally. A default that started filtering on an undeclared
  // key would empty every existing board's inbox on upgrade — a WORSE failure
  // than the one being fixed, because it looks like *no tickets* rather than
  // like the wrong ones.
  const repo = makeTicketPrefixRepo(null);
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJiraIn(repo, ['issue-list'], stub);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(jqlOf(stub), JQL_UNSCOPED, 'an undeclared key changes nothing at all');
});

test('host: issue-list jira lets PLOT_JIRA_JQL win over Ticket prefixes', () => {
  // Teams already worked around this bug with their own JQL. An override that
  // stopped overriding would break exactly the people who noticed it first.
  const repo = makeTicketPrefixRepo('- **Ticket prefixes:** PROJ-A, PROJ-B\n');
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJiraIn(repo, ['issue-list'], stub, { PLOT_JIRA_JQL: 'project = MINE ORDER BY created DESC' });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(jqlOf(stub), 'project = MINE ORDER BY created DESC', 'the override is the whole query');
  assert.ok(!jqlOf(stub).includes('PROJ-A'), 'the key never edits an explicit override');
});

test('host: issue-list jira reads a one-element Ticket prefixes as a valid IN clause', () => {
  // What adoption's seed writes: `plot-detect-repo.sh` takes `head -1`, so a
  // freshly adopted repo holds exactly one prefix. This catches a join that
  // emits `IN (PROJ-A,)` — valid-looking to a reader, rejected by Jira.
  const repo = makeTicketPrefixRepo('- **Ticket prefixes:** PROJ-A\n');
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJiraIn(repo, ['issue-list'], stub);
  assert.equal(res.status, 0, res.stderr);
  assert.match(jqlOf(stub), /AND project IN \(PROJ-A\) ORDER BY/, 'one element carries no trailing comma');
});

test('host: issue-list jira reads a comma-separated Ticket prefixes with or without spaces', () => {
  // `PROJ-A, PROJ-B` and `PROJ-A,PROJ-B` must reach the SAME query. This is the
  // estate's first list-valued key with a consumer, so the parsing is stated
  // here rather than inherited.
  const spaced = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const tight = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  runJiraIn(makeTicketPrefixRepo('- **Ticket prefixes:** PROJ-A,  PROJ-B\n'), ['issue-list'], spaced);
  runJiraIn(makeTicketPrefixRepo('- **Ticket prefixes:** PROJ-A,PROJ-B\n'), ['issue-list'], tight);
  assert.equal(jqlOf(spaced), jqlOf(tight), 'whitespace around the commas is not part of the value');
  assert.match(jqlOf(tight), /IN \(PROJ-A, PROJ-B\)/);
});

test('host: issue-list jira with no Ticket prefixes runs no --state inbox read and no extra curl call', () => {
  // ZERO BEHAVIOUR CHANGE for a repository that never set the key: the open
  // read is the only call, and it is today's exact query.
  const repo = makeTicketPrefixRepo(null);
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJiraIn(repo, ['issue-list'], stub);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(jqlOf(stub), JQL_UNSCOPED);
});

test('host: issue-list jira --state inbox keeps the person clause and adds the project scope', () => {
  // D23: the inbox is today's query `assignee = currentUser() AND resolution =
  // EMPTY<scope> ORDER BY ...`. It stays person-scoped on purpose, and a
  // declared `Ticket prefixes` scopes it to those projects like the open read.
  const repo = makeTicketPrefixRepo('- **Ticket prefixes:** PROJ-A, PROJ-B\n');
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJiraIn(repo, ['issue-list', '--state', 'inbox'], stub);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(jqlOf(stub), 'assignee = currentUser() AND resolution = EMPTY AND project IN (PROJ-A, PROJ-B) ORDER BY created DESC');
});

test('host: issue-list jira --state inbox without Ticket prefixes sends today\'s unscoped query', () => {
  const repo = makeTicketPrefixRepo(null);
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJiraIn(repo, ['issue-list', '--state', 'inbox'], stub);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(jqlOf(stub), JQL_UNSCOPED, 'an undeclared key leaves the inbox query unscoped');
});

test('host: issue-list jira --state inbox is a single unpaged page of 50 by default', () => {
  const repo = makeTicketPrefixRepo('- **Ticket prefixes:** PROJ-A\n');
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJiraIn(repo, ['issue-list', '--state', 'inbox'], stub);
  assert.equal(res.status, 0, res.stderr);
  const argv = readFileSync(stub.argvFile, 'utf8').split('\n');
  assert.ok(argv.includes('maxResults=50'));
  assert.ok(!argv.some((l) => l.startsWith('nextPageToken=')), 'the inbox read asks for no page token');
  assert.equal(res.stdout.trim().split('\n').some((l) => { try { return 'nextPageToken' in JSON.parse(l); } catch { return false; } }), false);
});

test('host: issue-list jira --state inbox lets PLOT_JIRA_JQL override it, same as the open read', () => {
  const repo = makeTicketPrefixRepo('- **Ticket prefixes:** PROJ-A\n');
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJiraIn(repo, ['issue-list', '--state', 'inbox'], stub, { PLOT_JIRA_JQL: 'project = MINE ORDER BY created DESC' });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(jqlOf(stub), 'project = MINE ORDER BY created DESC');
});

test('host: issue-view jira returns {number,title,body,url} with a plain-string body', () => {
  // v2, not v3: `description` is a plain string here, the problem statement
  // /plot-idea receives — not an ADF tree to walk.
  const stub = makeJiraCurlStub({
    body: JSON.stringify({
      key: 'PROJ-123',
      fields: { summary: 'Tickets reach the inbox', description: 'The inbox is blank where it matters.\n\nMake Jira answerable.' },
    }),
  });
  const res = runJira(['issue-view', 'PROJ-123'], stub);
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);
  assert.equal(out.number, 'PROJ-123');
  assert.equal(out.title, 'Tickets reach the inbox');
  assert.equal(out.body, 'The inbox is blank where it matters.\n\nMake Jira answerable.');
  assert.equal(out.url, 'https://acme.atlassian.net/browse/PROJ-123');
  // The URL argument targets the v2 issue endpoint keyed by the Jira key.
  const argv = readFileSync(stub.argvFile, 'utf8').split('\n');
  assert.ok(argv.includes('https://acme.atlassian.net/rest/api/2/issue/PROJ-123'));
});

for (const [label, status, resolution, want] of [
  ['a done category key whose localised name is not "Done"', { statusCategory: { key: 'done', name: 'Erledigt' } }, null, 'closed'],
  ['a resolution under a To Do category', { statusCategory: { key: 'new', name: 'To Do' } }, { name: 'Fixed' }, 'closed'],
  ['a done category with resolution null', { statusCategory: { key: 'done', name: 'Done' } }, null, 'closed'],
  ['an open category and no resolution', { statusCategory: { key: 'indeterminate', name: 'In Progress' } }, null, 'open'],
  ['neither statusCategory nor resolution', {}, undefined, 'open'],
]) {
  test(`host: issue-view jira maps ${label} to ${want}`, () => {
    const stub = makeJiraCurlStub({
      body: JSON.stringify({ key: 'PROJ-8', fields: { summary: 's', description: 'd', status, resolution } }),
    });
    const res = runJira(['issue-view', 'PROJ-8'], stub);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(JSON.parse(res.stdout).state, want);
  });
}

test('host: issue-view jira asks for the resolution field', () => {
  const stub = makeJiraCurlStub({ body: JSON.stringify({ key: 'PROJ-8', fields: {} }) });
  runJira(['issue-view', 'PROJ-8'], stub);
  assert.match(readFileSync(stub.argvFile, 'utf8'), /^fields=.*\bresolution\b/m);
});

test('host: issue-view jira fills a null description as "" rather than the word null', () => {
  const stub = makeJiraCurlStub({
    body: JSON.stringify({ key: 'PROJ-5', fields: { summary: 'Terse', description: null } }),
  });
  const res = runJira(['issue-view', 'PROJ-5'], stub);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).body, '');
});

test('host: issue-view jira treats a missing key (404) as a failure, not an empty body', () => {
  // The key was read off issue-list moments ago, so a 404 means the tracker
  // moved under the board — a fact worth surfacing, not a blank to plan on.
  const stub = makeJiraCurlStub({
    body: '{"errorMessages":["Issue does not exist or you do not have permission to see it."],"errors":{}}',
    status: 404,
  });
  const res = runJira(['issue-view', 'PROJ-999'], stub);
  assert.equal(res.status, 3);
  assert.equal(res.stdout.trim(), '');
  assert.match(res.stderr, /404/);
});

test('host: issue-view jira reads only — never a write verb', () => {
  const stub = makeJiraCurlStub({
    body: JSON.stringify({ key: 'PROJ-1', fields: { summary: 's', description: 'b' } }),
  });
  runJira(['issue-view', 'PROJ-1'], stub);
  const argv = readFileSync(stub.argvFile, 'utf8').split('\n');
  for (const write of ['-X', '--request', '-d', '--data', '--data-binary', '--data-raw']) {
    assert.ok(!argv.includes(write), `issue-view must not send ${write}`);
  }
});

test('host: an absent Tracker leaves the GitHub issue arm exactly as it was', () => {
  // Done-when 2 / Done-when 7: the Jira arm is opt-in. With no Tracker key, a
  // GitHub repo resolves through `gh issue list` unchanged, and curl is never
  // called. Proven by a gh stub answering while the curl stub records nothing.
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-notracker-')));
  writeFileSync(path.join(dir, 'gh'),
    '#!/usr/bin/env bash\nprintf \'%s\' \'[{"number":7,"title":"gh issue","url":"https://gh.test/7","createdAt":"2026-08-01T00:00:00Z"}]\'\n');
  chmodSync(path.join(dir, 'gh'), 0o755);
  const curlArgv = path.join(dir, 'curl.argv');
  writeFileSync(path.join(dir, 'curl'), `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > "${curlArgv}"\n`);
  chmodSync(path.join(dir, 'curl'), 0o755);
  const res = spawnSync('bash', [adapter, 'issue-list'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, PLOT_HOST: 'github', PLOT_TRACKER: '' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout.trim()).number, 7, 'the GitHub arm answers unchanged');
  assert.ok(!existsSync(curlArgv), 'curl is never called when Tracker is absent');
});

// --- bb with no capability probe ---------------------------------------------
//
// Every Quatico `bb` release takes `--json`, so the adapter passes it with no
// probe first. These pin a listing through a working `bb`, a `bb` killed by a
// signal, and the absence of any `--help` call.

/** A Quatico `bb` stub that answers the plain listing and records each call. */
function makeQuaticoBbStub({ json = '[]' } = {}) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-quatico-')));
  const callsFile = path.join(dir, 'bb.calls');
  const body = `#!/usr/bin/env bash
printf '%s\\n' "\$*" >> '${callsFile}'
if [[ "\$*" == *"--version"* ]]; then
  echo "bb 1.14.0"
  exit 0
fi
# The plain listing goes through \`bb api\`, which returns the raw page.
if [[ "\$*" == *"api "*"/pullrequests?state="* ]]; then
  printf '{"values":%s}' '${json.replace(/'/g, `'\\''`)}'
  exit 0
fi
printf '%s' '${json.replace(/'/g, `'\\''`)}'
`;
  writeFileSync(path.join(dir, 'bb'), body);
  chmodSync(path.join(dir, 'bb'), 0o755);
  return { dir, callsFile };
}

/** A `bb` stub that kills itself with SIGSEGV on every call but `--version`. */
function makeSegfaultingBbStub() {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-segfault-')));
  const body = `#!/usr/bin/env bash
if [[ "\$*" == *"--version"* ]]; then
  echo "bb 1.14.0"
  exit 0
fi
kill -11 $$
`;
  writeFileSync(path.join(dir, 'bb'), body);
  chmodSync(path.join(dir, 'bb'), 0o755);
  return { dir };
}

test('host: a bitbucket pr-list reads its rows through bb', () => {
  const stub = makeQuaticoBbStub({
    json: '[{"id":5,"title":"Test PR","state":"OPEN","source":{"branch":{"name":"feature/x"}}}]',
  });
  const res = spawnSync('bash', [adapter, 'pr-list'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stub.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout.trim());
  assert.equal(out.number, 5);
  assert.equal(out.head, 'feature/x');
});

test('host: a bitbucket pr-list and pr-state ask bb for no --help', () => {
  const stub = makeQuaticoBbStub();
  for (const args of [['pr-list'], ['pr-state', '1']]) {
    spawnSync('bash', [adapter, ...args], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${stub.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
    });
  }
  const calls = readFileSync(stub.callsFile, 'utf8').trim().split('\n');
  assert.ok(calls.length > 0, 'bb was called');
  assert.ok(!calls.some((call) => call.includes('--help')), `no capability probe:\n${calls.join('\n')}`);
});

test('host: a segfaulting CLI is a failure, not an empty answer', () => {
  // A `bb` killed by a signal exits non-zero with nothing on stdout. Read as
  // an empty list, that would say "no PRs".
  const stub = makeSegfaultingBbStub();
  const res = spawnSync('bash', [adapter, 'pr-list'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stub.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.notEqual(res.status, 0, 'a segfault must not read as success');
  if (res.stdout.trim()) {
    assert.throws(() => JSON.parse(res.stdout), 'no parseable output');
  }
});

// --- pr-list truncation: a partial Bitbucket page must say it is partial -----
//
// #333. `bb pr list` has NO --limit and returns a fixed page (50 at 1.0.0). The
// adapter drops the caller's --limit and warns, then serves the page. Past 50
// PRs per state that page is a PARTIAL set, and a caller joining it locally reads
// every branch beyond it as "no PR" — the fabricated verdict the scan refuses
// everywhere else. Measured 2026-08-26 against quatico/quaweb-website: 50 merged
// PRs (ids 836→787) against a repo numbering to 836, ~780 invisible.
//
// The repair lives INSIDE pr-list — both consumers (plot-fleet-scan.sh:474 and
// fleet.ts:1552) join a bulk list, so a fix in one leaves the other partial. It
// is the HONEST-TRUNCATED half: bb cannot prove completeness (no total, no
// cursor, no honoured limit), so a non-empty bb page for a --limit call is
// POSSIBLY TRUNCATED and the adapter says so. Closing the ~780-PR gap per-id is
// unaffordable (~10s per bb call, no bulk primitive), so no per-branch fallback
// is shipped — see the PR's report against Done-when item 3.
//
// The report goes to STDERR, not a stdout sentinel: fleet.ts parses EVERY stdout
// line as a PrRecord with an unchecked cast, so a sentinel line would enter its
// join as a phantom {number:undefined} — a NEW silent corruption while fixing an
// old one, and Done-when 5 forbids touching fleet.ts to guard against it. stderr
// is the channel item 7 asks for and the one an untouched caller already drops.
//
// Detection reads the page length as a per-version READING (#1137): a page
// shorter than the measured length of the answering `bb` is the last page and
// complete; a page at that length, or any non-empty page from a `bb` nobody
// measured, stays possibly truncated.

// A strict bb stub whose page is a FULL page of `pageSize` rows for `state` — the
// shape a truncated bb list has. Reuses makeStrictBbStub's refusal of --limit and
// unknown states; the rows are generated so the page count is controllable.
function bbFullPage(pageSize: number, state = 'MERGED') {
  const rows = Array.from({ length: pageSize }, (_, i) => ({
    id: 1000 - i, title: `PR ${1000 - i}`, state,
    source: { branch: { name: `feature/pr-${1000 - i}` } },
  }));
  return JSON.stringify(rows);
}

// A truncation report is a machine-parseable stderr line. Assert its shape so a
// future caller (a scan taught to read it) has a contract, not a coincidence.
const truncationReports = (stderr: string) =>
  stderr.split('\n').filter((l: string) => /possibly truncated/i.test(l));

test('host: bitbucket reports a non-empty --limit page as possibly truncated', () => {
  // The measured failure. bb returns a full page for `merged`; because bb ignores
  // --limit and cannot report a total, the page is possibly truncated and the
  // adapter says so on stderr, naming the state and the count (items 4, 7).
  const bb = makeStrictBbStub({
    perState: { open: '[]', merged: bbFullPage(50), declined: '[]' },
  });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '1000'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  // Every row bb returned still arrives on stdout, unchanged and un-augmented.
  const lines = res.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(lines.length, 50, 'every row bb returned is still served');
  assert.ok(lines.every((r) => typeof r.number === 'number' && r.head), 'PR rows keep their shape');
  assert.ok(!lines.some((r) => r.truncated === true),
    'no stdout sentinel — a phantom PrRecord would corrupt fleet.ts');
  // The report is on stderr, once for each state the one request asked, and
  // carries the request's row count: a stopped walk doubts every state in it.
  const reports = truncationReports(res.stderr);
  assert.equal(reports.length, 3, 'every state of the truncated request is reported');
  for (const s of ['open', 'merged', 'declined']) {
    assert.ok(reports.some((r: string|string[]) => r.includes(`state=${s} possibly truncated`)), `the report names ${s}`);
  }
  assert.ok(reports.every((r: string) => /\b50\b/.test(r)), 'the report carries how many rows came back');
});

test('host: bitbucket truncation is detected against the ignored limit, not the constant 50', () => {
  // Item 1, the assertion a naive `count == 50` fix fails. A future bb whose page
  // size is 100 returns a full page of 100; that is STILL possibly truncated, and
  // a detector keyed to 50 would report it complete — this plan's own defect
  // restored. The rule names no page size, so 100 is caught exactly as 50 is.
  const bb = makeStrictBbStub({
    perState: { open: '[]', merged: bbFullPage(100), declined: '[]' },
  });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '1000'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const reports = truncationReports(res.stderr);
  assert.equal(reports.length, 3, 'a 100-row page is truncated too — the detector must not name 50');
  assert.ok(reports.every((r: string) => /\b100\b/.test(r)));
});

// #1137. Quatico bb prints its version as `bb 1.9.0`, and its listing asks
// `pagelen=50`. A state that returns fewer rows than that is the last page.
const listAll = (bb: { dir: any; callsFile?: string; }) => spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '1000'], {
  encoding: 'utf8',
  env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
});

test('host: a measured bb page shorter than its length is complete, with no truncation report', () => {
  const bb = makeStrictBbStub({
    version: 'bb 1.9.0',
    perState: { open: bbFullPage(20, 'OPEN'), merged: '[]', declined: '[]' },
  });
  const res = listAll(bb);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim().split('\n').length, 20, 'every row is served');
  assert.equal(truncationReports(res.stderr).length, 0, '20 of a page of 50 is the last page');
});

test('host: a measured bb page AT its length keeps the truncation report', () => {
  const bb = makeStrictBbStub({
    version: 'bb 1.9.0',
    perState: { open: bbFullPage(20, 'OPEN'), merged: bbFullPage(30), declined: '[]' },
  });
  const res = listAll(bb);
  assert.equal(res.status, 0, res.stderr);
  const reports = truncationReports(res.stderr);
  assert.equal(reports.length, 3, 'the one full page doubts every state it asked');
  assert.match(reports[1], /state=merged possibly truncated \(50 rows/);
});

test('host: an unmeasured bb version keeps the report on a short page', () => {
  // The rule never calls a page complete it cannot prove: a version nobody
  // measured has no page length, so 20 rows stay unprovable.
  const bb = makeStrictBbStub({
    version: 'bb 1.10.0',
    perState: { open: bbFullPage(20, 'OPEN'), merged: '[]', declined: '[]' },
  });
  const res = listAll(bb);
  assert.equal(res.status, 0, res.stderr);
  const reports = truncationReports(res.stderr);
  assert.equal(reports.length, 3);
  assert.match(reports[0], /state=open possibly truncated \(20 rows/);
});

test('host: bitbucket does NOT report an empty state as truncated', () => {
  // A state that returned nothing had nothing to truncate. Reporting it would
  // cost a future caller needless per-id lookups for a genuinely empty state.
  const bb = makeStrictBbStub({
    perState: { open: '[]', merged: '[]', declined: '[]' },
  });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '1000'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), '', 'an all-empty list emits no rows');
  assert.equal(truncationReports(res.stderr).length, 0, 'an empty page is not truncated');
});

test('host: bitbucket without a --limit does not report truncation', () => {
  // The signal is "the caller asked for more than one page and bb ignored it". A
  // caller that asked for no limit accepted the host's default page and is owed no
  // truncation report — no existing no-limit caller's result changes.
  const bb = makeStrictBbStub({
    perState: { open: bbFullPage(50, 'OPEN'), merged: '[]', declined: '[]' },
  });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'open'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(truncationReports(res.stderr).length, 0, 'no --limit, no truncation claim');
});

// --- pr-list follows `next` up to --limit on Bitbucket (wave 1) ------------
//
// `bb_state_listing` no longer reads exactly one page: it walks `next` through
// `_bb_paged_walk`'s row-limit mode until it holds `--limit` rows or a page
// has no `next`, then trims to exactly `--limit`. These tests drive it with
// `makeSweepBbStub`'s multi-page `{pages: [...]}` shape, keyed by a substring
// of `bb_state_listing`'s own path (`pullrequests?state=<S>&pagelen=50`) —
// the plain-listing path, never the per-branch `q=` one.
const stateListingKey = (state: string) => `pullrequests?state=${state}&pagelen`;

test('host: bitbucket follows next across 3 linked pages and reports "page complete" under the limit', () => {
  // 120 merged rows on 3 pages of 50/50/20, the last with no next: a --limit
  // of 1000 is never reached, so the walk stops on the envelope's own
  // completeness and reports no truncation at all.
  const pages = [
    Array.from({ length: 50 }, (_, i) => restPr(900 - i, `feature/pr-${900 - i}`, 'MERGED')),
    Array.from({ length: 50 }, (_, i) => restPr(850 - i, `feature/pr-${850 - i}`, 'MERGED')),
    Array.from({ length: 20 }, (_, i) => restPr(800 - i, `feature/pr-${800 - i}`, 'MERGED')),
  ];
  const bb = makeSweepBbStub({ prs: { [stateListingKey('MERGED')]: { pages } } });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--limit', '1000'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trim().split('\n').filter(Boolean);
  assert.equal(lines.length, 120, 'all three pages are read and printed, not just the first 50');
  assert.equal(truncationReports(res.stderr).length, 0, 'the last page had no next — the set is whole');
});

test('host: bitbucket stops at --limit on an always-next listing and reports possibly truncated', () => {
  // Every page this stub could serve carries a next (synthetic pages beyond
  // what --limit 100 needs are never read), so the walk stops at 2 pages of
  // 50 once it holds 100 rows — a clean limit-stop, exit 0, but the walk
  // cannot prove there is nothing more, so the truncation report still fires.
  const pages = Array.from({ length: 5 }, (_, p) =>
    Array.from({ length: 50 }, (_, i) => restPr(2000 - p * 100 - i, `feature/pr-${2000 - p * 100 - i}`, 'MERGED')));
  const bb = makeSweepBbStub({ prs: { [stateListingKey('MERGED')]: { pages } } });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--limit', '100'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trim().split('\n').filter(Boolean);
  assert.equal(lines.length, 100, 'stopped exactly at the limit, not a whole third page');
  const reports = truncationReports(res.stderr);
  assert.equal(reports.length, 1, 'the walk cannot prove completeness at the limit');
  assert.match(reports[0], /state=merged/);
});

test('host: bitbucket trims a non-multiple-of-50 --limit to the exact row count, reporting truncated', () => {
  // --limit 120 on 3 pages of 50/50/50 (all carrying next): the walk reads
  // page 3 in full to reach 120, trims the array down to 120, and the
  // truncation signal must come from what page 3's OWN next said — present —
  // not from "120 is not a multiple of 50", which a naive fix would guess at.
  const pages = Array.from({ length: 4 }, (_, p) =>
    Array.from({ length: 50 }, (_, i) => restPr(3000 - p * 100 - i, `feature/pr-${3000 - p * 100 - i}`, 'MERGED')));
  const bb = makeSweepBbStub({ prs: { [stateListingKey('MERGED')]: { pages } } });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--limit', '120'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trim().split('\n').filter(Boolean);
  assert.equal(lines.length, 120, 'trimmed to exactly the limit, not a whole page of 150');
  const reports = truncationReports(res.stderr);
  assert.equal(reports.length, 1, 'page 3 (the stopping page) still named a next');
  assert.match(reports[0], /state=merged/);
});

test('host: bitbucket a walk whose trim drops rows from a last page reports possibly truncated', () => {
  // #2731 MEDIUM 1: --limit 120 on 3 pages of 50, page 3 the LAST page (no
  // next). 150 rows exist and 120 are printed, so the 30 trimmed rows make
  // the walk short even though page 3 named no next.
  const pages = [
    Array.from({ length: 50 }, (_, i) => restPr(4000 - i, `feature/pr-${4000 - i}`, 'MERGED')),
    Array.from({ length: 50 }, (_, i) => restPr(3950 - i, `feature/pr-${3950 - i}`, 'MERGED')),
    Array.from({ length: 50 }, (_, i) => restPr(3900 - i, `feature/pr-${3900 - i}`, 'MERGED')),
  ];
  const bb = makeSweepBbStub({ prs: { [stateListingKey('MERGED')]: { pages } } });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--limit', '120'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trim().split('\n').filter(Boolean);
  assert.equal(lines.length, 120, 'trimmed to the limit');
  const reports = truncationReports(res.stderr);
  assert.equal(reports.length, 1, 'the trim dropped 30 rows, so the walk is short');
  assert.match(reports[0], /state=merged/);
  assert.doesNotMatch(res.stderr, /page complete/);
});

test('host: bitbucket a --limit under one page that trims a page naming next reports possibly truncated', () => {
  // #2731 MEDIUM 1: --limit 30 on a first page of 50 that names a next. The
  // 30 printed rows are fewer than the measured page length, which must not
  // read as a short last page.
  const pages = Array.from({ length: 2 }, (_, p) =>
    Array.from({ length: 50 }, (_, i) => restPr(6000 - p * 100 - i, `feature/pr-${6000 - p * 100 - i}`, 'MERGED')));
  const bb = makeSweepBbStub({ prs: { [stateListingKey('MERGED')]: { pages } } });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--limit', '30'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim().split('\n').filter(Boolean).length, 30);
  assert.equal(truncationReports(res.stderr).length, 1);
  assert.equal(callsOf(bb.callsFile).filter((c) => c.includes('api')).length, 1, 'one page holds 30 rows');
});

test('host: bitbucket an empty page that still names next stops the walk and reports possibly truncated', () => {
  // #2731 HIGH 1: a page with 0 rows and a next must neither loop nor read as
  // an empty, complete state.
  const pages = [[], Array.from({ length: 50 }, (_, i) => restPr(7000 - i, `feature/pr-${7000 - i}`, 'MERGED'))];
  const bb = makeSweepBbStub({ prs: { [stateListingKey('MERGED')]: { pages } } });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--limit', '1000'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
    timeout: 30_000,
  });
  assert.equal(res.error, undefined, 'the walk ends');
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), '');
  assert.equal(truncationReports(res.stderr).length, 1);
  assert.equal(callsOf(bb.callsFile).filter((c) => c.includes('api')).length, 1, 'the empty page ends the walk');
});

test('host: bitbucket a page-2 failure during --state all fails the whole listing, with no partial rows', () => {
  // HTTP 429 on page 2 of the one request that carries every state must fail
  // the whole answer: no partial array printed, and never exit 7
  // (PR_LIST_PARTIAL_RC), because no state answered on its own. This is the
  // regression `_bb_paged_walk`'s page-2 failure rule already guards for
  // `bb_branch_query`; the row-limit mode must not weaken it.
  const pages = [
    [restPr(100, 'feature/open-1', 'OPEN'),
      ...Array.from({ length: 49 }, (_, i) => restPr(5000 - i, `feature/pr-${5000 - i}`, 'MERGED'))],
    Array.from({ length: 50 }, (_, i) => restPr(4950 - i, `feature/pr-${4950 - i}`, 'MERGED')),
  ];
  const bb = makeSweepBbStub({
    prs: {
      [`pullrequests?${BB_ALL_STATES}&pagelen`]: {
        pages, failAt: 2, said: 'error: HTTP 429 — rate limited', code: 5,
      },
    },
  });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '100'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.notEqual(res.status, 0, res.stderr);
  assert.notEqual(res.status, 7, 'one request answers whole or not at all');
  assert.equal(res.stdout.trim(), '', 'no partial rows from page 1');
  assert.match(res.stderr, /no state answered/);
  assert.equal(callsOf(bb.callsFile).length, 2, 'page 1, then the failed page 2');
});

test('host: bitbucket with no --limit still asks exactly one page of the plain listing', () => {
  // The regression every pre-existing no-limit caller depends on:
  // PR_LIST_LIMIT empty must take bb_state_listing's original single-`bb api`
  // branch, never _bb_paged_walk, so a stub with no `next` support at all
  // (makeStrictBbStub) still answers correctly.
  const bb = makeStrictBbStub({
    perState: { open: bbFullPage(20, 'OPEN'), merged: '[]', declined: '[]' },
  });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'open'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim().split('\n').filter(Boolean).length, 20);
  assert.equal(truncationReports(res.stderr).length, 0);
});

test('host: bb_branch_query at its page cap still exits 3, unaffected by the row-limit mode', () => {
  // bb_branch_query always passes "" as _bb_paged_walk's new row-limit
  // parameter — a regression check that threading the new 4th positional
  // through did not disturb the existing page-cap mode's own exit code.
  const branch = 'feature/x';
  const key = '%22%29%20AND%20source.branch.name=%22feature%2Fx';
  const headFor = (id: number) => ({ ...restPr(id, branch, 'MERGED'), source: { branch: { name: branch }, commit: { hash: `sha${id}` } } });
  const pages = Array.from({ length: 21 }, (_, p) => Array.from({ length: 50 }, (_, i) => headFor(7000 + p * 100 + i)));
  const bb = makeSweepBbStub({ prs: { [key]: { pages } } });
  const res = spawnSync('bash', [adapter, 'pr-merged-heads', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 3, res.stderr);
  assert.match(res.stderr, /page cap 20/);
});

test('host: a pr-list sweep at its page cap names the cap once and no login', () => {
  // #2592: the capped walk fell through to `failed`, so `pr_list_failed`
  // printed the walk's line under a second `plot-host: pr-list:` prefix and
  // `host_repair`'s `bb auth` advice for a login that is fine.
  const branch = 'feature/x';
  const key = '%22%29%20AND%20source.branch.name=%22feature%2Fx';
  const pages = Array.from({ length: 21 }, (_, p) => Array.from({ length: 50 }, (_, i) => restPr(7000 + p * 100 + i, branch, 'MERGED')));
  const bb = makeSweepBbStub({ prs: { [key]: { pages } } });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--rich', '--branch', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 3, res.stderr);
  assert.equal(res.stderr.match(/page cap 20/g)?.length, 1, res.stderr);
  assert.doesNotMatch(res.stderr, /bb auth (status|login)/);
  assert.doesNotMatch(res.stderr, /plot-host: pr-list: plot-host:/);
});

test('host: one request that may be truncated reports every state it asked, and names each', () => {
  // ONE REQUEST ASKS EVERY STATE, so a full page proves no total for any of
  // them: each asked state is reported by name, with the request's row count.
  const bb = makeStrictBbStub({
    perState: { open: '[]', merged: bbFullPage(50), declined: '[]' },
  });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '1000'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const reports = truncationReports(res.stderr);
  assert.deepEqual(reports.map((r: { match: (arg0: RegExp) => any[]; }) => r.match(/state=(\w+)/)[1]), ['open', 'merged', 'declined']);
  assert.ok(reports.every((r: string) => /\(50 rows/.test(r)), 'each report carries the request’s row count');
});

test('host: the stdout stream stays a clean PR list an untouched scan can join', () => {
  // Item 5: the scan is untouched, so stdout must be exactly what it was — one PR
  // per line, no marker line for the scan's sed to trip over. The report living
  // on stderr (which the scan drops with 2>/dev/null) is what keeps this true.
  const bb = makeStrictBbStub({
    perState: { open: '[]', merged: bbFullPage(50), declined: '[]' },
  });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '1000'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  for (const line of res.stdout.trim().split('\n').filter(Boolean)) {
    const row = JSON.parse(line);
    assert.equal(typeof row.number, 'number', 'every stdout line is a real PR row');
    assert.ok(row.head, 'every stdout line carries a head');
  }
});

test('host: GitHub reports no truncation on the common path and makes no extra call', () => {
  // Item 6: a host that honours --limit is complete by construction when it
  // returns fewer than the limit. GitHub must make no extra host call — asserted
  // by the single gh invocation — and report nothing on the common path.
  const stubs = makeStubs({
    ghJson: JSON.stringify([
      { number: 7, title: 'A', state: 'MERGED', headRefName: 'feature/a' },
    ]),
  });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '1000'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(truncationReports(res.stderr).length, 0, '1 < 1000 proves the list is whole');
  const argv = argvOf(stubs.ghArgv);
  assert.deepEqual(argv.slice(0, 2), ['pr', 'list'], 'the single gh pr list call, no extra probe');
});

test('host: a GitHub page AT the requested limit is reported possibly truncated', () => {
  // The symmetric case, and why the rule is "against the requested limit": gh
  // HONOURS --limit, so a page returning exactly the limit may hide more. This is
  // the branch a future bb with --limit support would also take — the reason the
  // wording is not "50".
  const rows = Array.from({ length: 5 }, (_, i) => ({
    number: 100 + i, title: `t${i}`, state: 'MERGED', headRefName: `feature/f${i}`,
  }));
  const stubs = makeStubs({ ghJson: JSON.stringify(rows) });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--limit', '5'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(res.status, 0, res.stderr);
  const reports = truncationReports(res.stderr);
  assert.equal(reports.length, 1, 'a gh page returning exactly the requested limit may be truncated');
  assert.match(reports[0], /\b5\b/);
});

// A completeness claim is the other half of the same decision, and it is a
// machine-parseable stderr line for the same reason: `plot-fleet-scan.sh` reads
// the sentence to license `.list-complete`, so its shape is a contract.
const completeReports = (stderr: string) =>
  stderr.split('\n').filter((l: string) => /page complete/i.test(l));

test('host: a GitHub page UNDER the requested limit states that it is complete', () => {
  // The pairing: fewer rows than the limit proves the host had no more.
  //
  // THIS TEST ASSERTED SILENCE UNTIL 2026-10-02, and the silence was the defect
  // rather than the contract. A caller joining against the page could not tell
  // "this holds every PR" from "this adapter has no opinion", so the scan read
  // its own row count instead — which on a repository of 1064 PRs behind a
  // 1000-row limit proved nothing and cost 26 `pr-state` calls a scan (#1017).
  // The claim belongs here because the paging semantics do.
  const rows = Array.from({ length: 3 }, (_, i) => ({
    number: 100 + i, title: `t${i}`, state: 'MERGED', headRefName: `feature/f${i}`,
  }));
  const stubs = makeStubs({ ghJson: JSON.stringify(rows) });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--limit', '1000'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(truncationReports(res.stderr).length, 0, '3 < 1000 proves the list is whole');
  const reports = completeReports(res.stderr);
  assert.equal(reports.length, 1, 'a provably whole page must say so, not stay silent');
  assert.match(reports[0], /state=merged page complete \(3 rows below requested limit 1000\)/);
});

test('host: the two completeness sentences are never both emitted for one state', () => {
  // ONE DECISION, TWO OUTCOMES. A reader that saw both would have no answer, and
  // a reader that saw neither must be able to read that as "no claim owed".
  const atLimit = makeStubs({
    ghJson: JSON.stringify(Array.from({ length: 5 }, (_, i) => ({
      number: 100 + i, title: `t${i}`, state: 'MERGED', headRefName: `feature/f${i}`,
    }))),
  });
  const capped = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--limit', '5'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${atLimit.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(truncationReports(capped.stderr).length, 1);
  assert.equal(completeReports(capped.stderr).length, 0,
    'a capped page both warned and claimed completeness');

  // NO `--limit` OWES NO CLAIM, and an empty page hides nothing. Both stay
  // silent, which is why silence may not be read as either answer.
  const noLimit = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${atLimit.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(completeReports(noLimit.stderr).length, 0, 'no --limit owes no completeness claim');
  assert.equal(truncationReports(noLimit.stderr).length, 0, 'no --limit owes no truncation report');

  const empty = makeStubs({ ghJson: '[]' });
  const none = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--limit', '10'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${empty.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(completeReports(none.stderr).length, 0,
    'an empty page is not a complete one — a host that answered nothing may have failed silently');
});

test('host: --rich reports truncation too and keeps the rich rows clean', () => {
  // The board calls --rich. Truncation must be reported on the rich path as well,
  // or the board's PR timer (fleet.ts) joins a partial list with no signal. The
  // rich rows are still emitted whole on stdout.
  const bb = makeStrictBbStub({
    perState: { open: '[]', merged: bbFullPage(50), declined: '[]' },
  });
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich', '--state', 'all', '--limit', '1000'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(truncationReports(res.stderr).length, 3, '--rich must report truncation too, once per asked state');
  const lines = res.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(lines.length, 50);
  assert.ok(lines.every((r) => r.checks === 'unknown'), 'rich rows still normalize');
});

// ── the REST fallback ───────────────────────────────────────────────────────
//
// GITHUB METERS GRAPHQL AND REST SEPARATELY, so a spent GraphQL bucket leaves a
// full REST one. `gh pr view` spends GraphQL; `gh api` spends REST. When the
// first budget is gone the second is sitting there unused, and the same
// question can still be answered — degraded and more expensive, but answered.
//
// REST IS A FALLBACK AND NOT THE DEFAULT, and the reason is measured rather
// than stylistic. For 93 branches: ONE GraphQL call (`pr-list` with the check
// rollup) versus ~186 REST calls, because REST's list endpoint returns
// `mergeable_state: null` and no rollup, so full data costs two calls per PR.
// A blanket "use REST whenever possible" trades one cheap call for a hundred
// and eighty. That is the tempting fix and it is wrong.
//
// WHAT THIS BUYS, HONESTLY. A second path when one bucket is GENUINELY spent —
// a real state a long-running board reaches. It does NOT buy immunity from
// throttling: the outage this repo actually had on 2026-08-27 was GitHub's
// SECONDARY limit (concurrency — eight workers against a cap of seven), during
// which both buckets read 5000/5000 with used=0. `rate_limit` cannot report
// that, so no budget check would have predicted it. Backing off on the 403
// itself is a separate change the plan names and does not schedule here.

// The first Done-when: with GraphQL at zero the state still arrives, and it
// arrives THROUGH REST. Asserting "no error was thrown" would pass against an
// adapter that answered from nowhere — the argv is what proves the route.
test('host: pr-state falls back to REST when the GraphQL budget is spent', () => {
  const sha = 'c'.repeat(40);
  const stubs = makeStubsRateAware({
    graphqlRemaining: 0,
    coreRemaining: 4997,
    restJson: JSON.stringify({
      number: 7, state: 'open', draft: false,
      html_url: 'https://example.test/pr/7', merged: false, merge_commit_sha: null,
      head: { ref: 'feature/x', sha }, base: { ref: 'main' }, mergeable: true, mergeable_state: 'clean',
    }),
    checkRunsJson: JSON.stringify({ total_count: 1, check_runs: [{ name: 'build', status: 'completed', conclusion: 'success' }] }),
  });
  const out = JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.deepEqual(out, {
    number: 7, state: 'OPEN', draft: false, url: 'https://example.test/pr/7', mergeCommit: '', head: 'feature/x', headSha: sha, base: 'main',
    checks: 'green', ciChecks: 'green', checkRuns: [{ name: 'build', status: 'COMPLETED', conclusion: 'SUCCESS', at: '' }], checksSha: sha, mergeable: 'mergeable', mergedAt: '',
  });
  const calls = callsOf(stubs.callsFile);
  assert.ok(
    calls.some((c) => c.startsWith('api repos/')),
    `the REST path must have answered; calls were:\n${calls.join('\n')}`,
  );
  assert.ok(
    !calls.some((c) => c.startsWith('pr view')),
    'the GraphQL path must not be attempted once its budget is known to be gone',
  );
});

// THE ASSERTION A NAIVE IMPLEMENTATION FAILS. An adapter that always uses REST
// satisfies the test above and makes every scan ~186 calls instead of one. The
// cheap path staying default is the whole reason this is a fallback.
// REST's single-PR payload carries `mergeable` as a boolean and
// `mergeable_state` as `dirty`; both read as the GraphQL path's word.
for (const [fields, word] of [
  [{ mergeable: false, mergeable_state: 'dirty' }, 'conflicting'],
  [{ mergeable: null, mergeable_state: 'dirty' }, 'conflicting'],
  [{ mergeable: true, mergeable_state: 'clean' }, 'mergeable'],
  [{ mergeable: null, mergeable_state: 'unknown' }, 'unknown'],
]) {
  test(`host: pr-state over REST reads ${JSON.stringify(fields)} as mergeable ${word}`, () => {
    const stubs = makeStubsRateAware({
      graphqlRemaining: 0,
      coreRemaining: 4997,
      restJson: JSON.stringify({
        number: 7, state: 'open', draft: false, html_url: 'u', merged: false, base: { ref: 'main' }, ...fields,
      }),
    });
    assert.equal(JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs })).mergeable, word);
  });
}

test('host: pr-state does NOT use REST while GraphQL has budget', () => {
  const stubs = makeStubsRateAware({
    graphqlRemaining: 4998,
    coreRemaining: 4997,
    graphqlJson: JSON.stringify({
      number: 7, state: 'OPEN', isDraft: false, url: 'https://example.test/pr/7',
    }),
  });
  const out = JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(out.state, 'OPEN');
  const calls = callsOf(stubs.callsFile);
  assert.ok(
    calls.some((c) => c.startsWith('pr view')),
    `the cheap GraphQL path must still be the default; calls were:\n${calls.join('\n')}`,
  );
  assert.ok(
    !calls.some((c) => c.startsWith('api repos/')),
    'REST is the exception — asking it with budget in hand costs ~186 calls per scan',
  );
});

// UNKNOWN IS NOT ZERO — inherited from #485's rule, at the point where it now
// has teeth. A host that cannot be asked about its budget must NOT be read as
// exhausted, or the adapter takes the expensive path forever, on every branch,
// for as long as the budget query keeps failing.
test('host: an unreadable budget keeps the cheap path, never the fallback', () => {
  const stubs = makeStubsRateAware({
    rateFail: 'error connecting to api.github.com: 503 Service Unavailable',
    graphqlJson: JSON.stringify({
      number: 7, state: 'OPEN', isDraft: false, url: 'https://example.test/pr/7',
    }),
  });
  const out = JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(out.state, 'OPEN');
  const calls = callsOf(stubs.callsFile);
  assert.ok(
    !calls.some((c) => c.startsWith('api repos/')),
    'unknown must not be treated as spent — that is #485’s rule, and this is where it bites',
  );
});

// THE TWO PATHS PRODUCE THE SAME VOCABULARY. A caller must not be able to tell
// which route answered, or the adapter's contract forks in two. This is
// stricter than it looks: `plot-fleet-scan.sh` reads the state with a regex
// over the JSON TEXT (`sed -n 's/.*"state":"\([A-Z]*\)".*/\1/p'`), so a
// lowercase REST `state` would read as no answer at all rather than as a wrong
// one.
//
// REST'S `state` IS NOT GRAPHQL'S, and this is the trap. A merged PR reports
// `state: "closed"` over REST, with the merge in a SEPARATE `merged` boolean;
// GraphQL says `MERGED` outright. An adapter that just uppercases `.state`
// reports every merged PR as CLOSED — the same confusion `plot-reap.sh` was
// built around.
test('host: the REST fallback and the GraphQL path speak one vocabulary', () => {
  const sha = 'c'.repeat(40);
  const merge = '6302e85b7123790c8f7419831ed1500957bcf571';
  const viaRest = JSON.parse(run(['pr-state', '7'], {
    env: { PLOT_HOST: 'github' },
    stubs: makeStubsRateAware({
      graphqlRemaining: 0,
      restJson: JSON.stringify({
        number: 7, state: 'closed', draft: false, merged: true, merged_at: '2026-11-08T10:00:00Z',
        html_url: 'https://example.test/pr/7', merge_commit_sha: merge,
        head: { ref: 'feature/x', sha }, base: { ref: 'main' }, mergeable: null, mergeable_state: 'unknown',
      }),
      checkRunsJson: JSON.stringify({ total_count: 1, check_runs: [{ name: 'build', status: 'completed', conclusion: 'success' }] }),
    }),
  }));
  const viaGraphql = JSON.parse(run(['pr-state', '7'], {
    env: { PLOT_HOST: 'github' },
    stubs: makeStubsRateAware({
      graphqlRemaining: 4998,
      graphqlJson: JSON.stringify({
        number: 7, state: 'MERGED', isDraft: false, url: 'https://example.test/pr/7', mergeCommit: { oid: merge },
        headRefName: 'feature/x', headRefOid: sha, baseRefName: 'main', mergedAt: '2026-11-08T10:00:00Z',
        mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN',
        statusCheckRollup: [{ name: 'build', status: 'COMPLETED', conclusion: 'SUCCESS' }],
      }),
    }),
  }));
  assert.deepEqual(viaRest, viaGraphql, 'a caller must not be able to tell which route answered');
  assert.equal(viaRest.state, 'MERGED', "REST's lowercase `closed` + `merged:true` is MERGED");
});

// AN OPEN PR'S `merge_commit_sha` IS A TEST MERGE, NOT A MERGE. REST fills it for
// a PR that has not merged, so reading it as `mergeCommit` would answer "which
// release contains this?" with a commit no release holds.
test('host: pr-state over REST gives mergeCommit "" for an open PR whose merge_commit_sha is a test merge', () => {
  const stubs = makeStubsRateAware({
    restJson: JSON.stringify({ number: 7, state: 'open', merged: false, merge_commit_sha: 'f'.repeat(40), head: { sha: 'c'.repeat(40) } }),
  });
  const out = JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'github', PLOT_HOST_FORCE_REST: '1' }, stubs }));
  assert.equal(out.mergeCommit, '');
});

// EVERY ROW OF THE GRAPHQL FOLD'S TABLE HOLDS OVER REST: a check-run or a legacy
// status folds to the same word either way, because both routes share one jq.
for (const [runs, statuses, word] of [
  [[{ status: 'completed', conclusion: 'success' }], [], 'green'],
  [[{ status: 'completed', conclusion: 'failure' }], [], 'failing'],
  [[{ status: 'in_progress', conclusion: null }], [], 'pending'],
  [[{ status: 'completed', conclusion: 'success' }], [{ context: 'ci', state: 'failure' }], 'failing'],
  [[], [{ context: 'ci', state: 'success' }], 'green'],
  [[], [], 'none'],
]) {
  test(`host: pr-state over REST folds ${JSON.stringify([runs, statuses])} to ${word}`, () => {
    const stubs = makeStubsRateAware({
      restJson: JSON.stringify({ number: 7, state: 'open', merged: false, head: { sha: 'c'.repeat(40) } }),
      checkRunsJson: JSON.stringify({ total_count: runs.length, check_runs: runs.map((r: any, i: any) => ({ name: `c${i}`, ...r })) }),
      statusJson: JSON.stringify({ total_count: statuses.length, statuses }),
    });
    const out = JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'github', PLOT_HOST_FORCE_REST: '1' }, stubs }));
    assert.equal(out.checks, word);
  });
}

// A PAGE THAT HOLDS FEWER ROWS THAN THE HOST COUNTS IS NOT GREEN. 100 check-runs
// is one page; a 101st run could be red, so the fold reads the unseen rest as
// pending rather than letting the first page decide.
test('host: pr-state over REST reads a truncated check-run page as pending, never green', () => {
  const stubs = makeStubsRateAware({
    restJson: JSON.stringify({ number: 7, state: 'open', merged: false, head: { sha: 'c'.repeat(40) } }),
    checkRunsJson: JSON.stringify({ total_count: 101, check_runs: [{ name: 'a', status: 'completed', conclusion: 'success' }] }),
  });
  const out = JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'github', PLOT_HOST_FORCE_REST: '1' }, stubs }));
  assert.equal(out.checks, 'pending');
});

// ABSENT IS NOT FALSE. A failed checks read must not print `checks: none` for a PR
// that has checks: it exits 3 and prints no JSON, like a failed PR read.
test('host: pr-state over REST exits 3 and prints no JSON when the checks read fails', () => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-checkfail-')));
  writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env bash
case "$2" in
  */check-runs*) echo 'gh: Bad Gateway (HTTP 502)' >&2; exit 1 ;;
  */pulls/7) printf '%s' '{"number":7,"state":"open","merged":false,"head":{"sha":"${'c'.repeat(40)}"}}' ;;
  *) printf '{}' ;;
esac
`);
  chmodSync(path.join(dir, 'gh'), 0o755);
  const res = runAllowFail(['pr-state', '7'], { env: { PLOT_HOST: 'github', PLOT_HOST_FORCE_REST: '1' }, stubs: { dir } });
  assert.equal(res.code, 3);
  assert.equal(res.stdout, '');
  assert.match(res.stderr, /checks read failed/);
});

// A branch name is not a PR number, and REST needs a different endpoint for it
// (`?head=owner:branch`) whose rows carry `merged_at` instead of a `merged`
// boolean — measured against this repo 2026-08-28, where PR #494's list row
// has `has("merged") == false`. Reading only `.merged` there reports every
// merged branch as CLOSED.
test('host: the REST fallback resolves a branch name, not just a number', () => {
  const stubs = makeStubsRateAware({
    graphqlRemaining: 0,
    restJson: JSON.stringify([{
      number: 494, state: 'closed', draft: false,
      merged_at: '2026-08-28T06:21:03Z',
      html_url: 'https://example.test/pr/494',
      merge_commit_sha: 'd8305bc9ba52cc74872b1788ec67647de72d4134',
    }]),
  });
  const out = JSON.parse(run(['pr-state', 'feature/watched'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(out.state, 'MERGED', '`merged_at` is the list form’s merge signal');
  assert.equal(out.number, 494);
  assert.equal(out.mergeCommit, 'd8305bc9ba52cc74872b1788ec67647de72d4134');
});

// A branch with no PR is an ANSWER over REST too: the endpoint returns an empty
// array, which is evidence rather than a failure. It must read NONE, exactly as
// the GraphQL path's lookup miss does.
test('host: the REST fallback reports NONE for a branch with no PR', () => {
  const stubs = makeStubsRateAware({ graphqlRemaining: 0, restJson: '[]' });
  const res = runAllowFail(['pr-state', 'feature/nope'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 0, 'an empty list ARRIVED — that is a miss, not a failure');
  assert.deepEqual(JSON.parse(res.stdout), {
    number: 0, state: 'NONE', draft: false, url: '', mergeCommit: '',
  });
});

// A REST call that genuinely fails must not become a reassuring NONE. This is
// the same rule the GraphQL path has had since 2026-08-17, when GitHub returned
// 503 all afternoon and every branch read as having no PR — wrong in the
// reassuring direction, which is the worst one.
test('host: a failing REST fallback exits non-zero rather than answering NONE', () => {
  const stubs = makeStubsRateAware({
    graphqlRemaining: 0,
    restFail: 'error connecting to api.github.com: 503 Service Unavailable',
  });
  const res = runAllowFail(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.notEqual(res.code, 0, 'a transport failure on the fallback is still a failure');
  assert.equal(res.stdout.trim(), '', 'a parseable NONE would be a false answer');
  assert.match(res.stderr, /503/, "the host's own words reach the caller");
});

// BITBUCKET IS UNAFFECTED — a listed test, not an omission. Bitbucket has ONE
// budget, so there is no second one to fall back to, and `bb` reports no rate
// information at all. Issue #228 was filed from a Bitbucket repo, so a reader
// will reasonably expect that backend covered; it is out of scope by
// measurement, and this pins that the fallback adds no cost there.
test('host: pr-state bitbucket is unaffected — no budget query, no REST', () => {
  const stubs = makeStubs({
    bbJson: '{"id":7,"state":"MERGED","draft":false,"links":{"html":{"href":"https://bb.test/pr/7"}}}',
  });
  const out = JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'bitbucket' }, stubs }));
  // `mergeCommit: ''` although the PR is MERGED: this stub's payload carries no
  // `merge_commit`, which is the shape a PR merged outside the host's merge
  // button has. The key is present because the arm always emits it; the value
  // is empty because there is nothing honest to put in it.
  assert.deepEqual(out, {
    number: 7, state: 'MERGED', draft: false, url: 'https://bb.test/pr/7', mergeCommit: '', head: '', headSha: '', base: '',
    checks: 'unknown', checksSha: '', mergeable: 'unknown', mergedAt: '',
  });
  assert.equal(argvOf(stubs.ghArgv), null, 'the GitHub CLI is not touched on a Bitbucket repo');
});

// --- pr-list: THREE OUTCOMES, KEPT APART -----------------------------------
//
// `issue-list` states the rule in full and has held it since it was written:
// an empty list means the host answered and there are none; a non-zero exit
// with empty stdout means the question failed; exit 4 means this host cannot
// be asked at all.
//
// `pr-list` collapsed the first two until 2026-08-30. The call was unchecked —
// `_gh_raw="$(gh pr list …)"` under `set -uo pipefail` with NO `-e` — so a
// failed `gh` continued with `_gh_raw` empty, `jq` emitted nothing, and the
// caller received an empty list. Reproduced against a nonexistent repo:
// `exit=1`, stdout empty, indistinguishable from *there are no PRs*.
//
// WHAT IT COST, measured 2026-08-30: `#513` was merged, and minutes later the
// fleet scan reported its branch `open` and counted it among the unfinished,
// with `merge_detect=pr-merge` in the summary — which reads as *the host was
// asked and answered*. What had actually happened was
// `GraphQL: API rate limit already exceeded for user ID 870334`, and nothing
// in the output was a warning.
//
// `pr-list` is ONE GraphQL call in place of ~186 REST calls, a deliberate and
// good trade whose consequence is that throttling takes out EVERY PR answer at
// once rather than degrading row by row. So the whole fleet read unmerged,
// every wave stayed blocked, and the board showed a busy estate with nothing
// eligible — indistinguishable from work genuinely in flight.

test('host: a failed pr-list exits non-zero and prints nothing on stdout', () => {
  const stubs = makeStubs({ ghFail: 'GraphQL: API rate limit already exceeded for user ID 870334.' });
  const res = runAllowFail(['pr-list'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.notEqual(res.code, 0, 'a failed list must not exit 0 — the scan checks the code');
  assert.equal(res.stdout.trim(), '',
    'stdout must be empty: an empty list is a parseable answer, and this is not one');
  assert.match(res.stderr, /rate limit/i, "the host's own words reach the caller");
});

// THE ASSERTION THAT CARRIES THE SLICE. Without it the fix could be "treat
// empty as throttled", which trades a silent wrong answer for a noisy one and
// breaks every repo that genuinely has no open PRs.
test('host: an EMPTY pr-list is an answer — exit 0, no rows', () => {
  const stubs = makeStubs({ ghJson: '[]' });
  const res = runAllowFail(['pr-list'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 0, 'a host that answered "none" answered');
  assert.equal(res.stdout.trim(), '', 'no rows, because there are none');
  assert.equal(res.stderr.trim(), '', 'and nothing to warn about');
});

// The same rule on the --rich path, which is the one the fleet scan uses. The
// two arms build different GraphQL queries and each had its own unchecked
// call, so one fixed arm proves nothing about the other.
test('host: a failed pr-list --rich fails too', () => {
  const stubs = makeStubs({ ghFail: 'GraphQL: API rate limit already exceeded for user ID 870334.' });
  const res = runAllowFail(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.notEqual(res.code, 0, '--rich is the path the fleet scan takes');
  assert.equal(res.stdout.trim(), '', 'and it must be as silent as the plain one');
});

test('host: an empty pr-list --rich is still an answer', () => {
  const stubs = makeStubs({ ghJson: '[]' });
  const res = runAllowFail(['pr-list', '--rich'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 0, 'a repo with no PRs is not a broken host');
  assert.equal(res.stdout.trim(), '', 'zero rows');
});

// BITBUCKET TOO. `bb pr list` is called once PER STATE for `--state all`, and
// a failure in any of them leaves that state's rows missing from a list the
// caller reads as whole — the same collapse, spread across several calls.
test('host: a failed bitbucket pr-list exits non-zero and prints nothing', () => {
  const stubs = makeStubs({ bbFail: 'An error occurred: connection refused' });
  const res = runAllowFail(['pr-list'], { env: { PLOT_HOST: 'bitbucket' }, stubs });
  assert.notEqual(res.code, 0, 'bitbucket collapses the same two outcomes');
  assert.equal(res.stdout.trim(), '', 'and must be as silent about it');
});

// --- the WORD, because throttled and failed need different responses --------
//
// The exit code cannot split the cases, so the WORDING does, and the split
// falls one way only — an unrecognised error
// is never given the more specific name. Here `throttled` is the specific one:
// it says *ask again later*, where `failed` says *something is broken*. A
// scan reporting `throttled` tells an operator to wait; one reporting `failed`
// tells them to look. Guessing `throttled` from an unrecognised message would
// counsel patience for an outage that patience will not fix.
test('host: pr-list names a rate limit as THROTTLED, not merely failed', () => {
  const stubs = makeStubs({ ghFail: 'GraphQL: API rate limit already exceeded for user ID 870334.' });
  const res = runAllowFail(['pr-list'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 5, 'exit 5 is "the host refused to answer for now"');
  assert.match(res.stderr, /throttled/i, 'and the word is in the message a human reads');
});

test('host: pr-list names any OTHER failure plainly, never as throttled', () => {
  const stubs = makeStubs({ ghFail: 'error connecting to api.github.com: 503 Service Unavailable' });
  const res = runAllowFail(['pr-list'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 3, 'an unrecognised failure keeps the generic code');
  assert.doesNotMatch(res.stderr, /throttled/i,
    'guessing "throttled" would counsel waiting out an outage that waiting will not fix');
});

// A SECONDARY LIMIT IS A DIFFERENT LIMIT, and until 2026-09-02 it shared the
// spent quota's exit code. The outage measured on 2026-08-27 was GitHub's
// concurrent-request throttling — eight workers against a cap of seven — and
// both budgets read 5000/5000 while every call was refused; it reports itself
// as a 403 naming abuse detection.
//
// THE TWO CEILINGS RECOVER MINUTES APART. A spent quota returns at the reset,
// a secondary limit clears in seconds, so one exit code for both counsels a
// wait of minutes for a limit that has already gone — and says nothing about
// the one lever that helps, which is running fewer calls at once.
//
// THIS ASSERTION READ `res.code, 5` UNTIL 2026-09-02, and that was the defect
// being pinned rather than the behaviour.
test('host: pr-list reads a secondary-limit 403 as SECONDARY, not as a spent quota', () => {
  const stubs = makeStubs({
    ghFail: 'HTTP 403: You have exceeded a secondary rate limit. Please wait a few minutes before you try again.',
  });
  const res = runAllowFail(['pr-list'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 6, 'exit 6 is "the host refused a burst", not exit 5');
  assert.match(res.stderr, /burst/i, 'and the word is in the message a human reads');
});

// THE 2026-08-27 WORDING ITSELF, which names abuse detection and never says
// "secondary". Matching only the newer phrasing would miss the message that
// actually bit this repo.
test('host: pr-list reads an abuse-detection 403 as SECONDARY', () => {
  const stubs = makeStubs({
    ghFail: 'HTTP 403: You have triggered an abuse detection mechanism.',
  });
  const res = runAllowFail(['pr-list'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 6, 'the limit that actually bit this repo is the secondary one');
});

// THE DISTINCTION, ASSERTED AS A DIFFERENCE. Either assertion above passes on
// its own against a script that answers one code for both; only this one fails.
test('host: pr-list gives the two limits DIFFERENT exit codes', () => {
  const quota = runAllowFail(['pr-list'], {
    env: { PLOT_HOST: 'github' },
    stubs: makeStubs({ ghFail: 'GraphQL: API rate limit already exceeded for user ID 870334.' }),
  });
  const secondary = runAllowFail(['pr-list'], {
    env: { PLOT_HOST: 'github' },
    stubs: makeStubs({ ghFail: 'HTTP 403: You have exceeded a secondary rate limit.' }),
  });
  assert.notEqual(quota.code, secondary.code,
    'one word for two ceilings is what the banner could not tell apart');
});

// --- a server-side timeout is not a login problem ----------------------------
//
// #1087: the board's rich PR listing sometimes ends in a GitHub GraphQL 504,
// and the banner told the reader to run `gh auth login`. A 504 means the
// server took too long, not that the credential is bad — so the advice sent a
// reader to a command that does nothing.
test('host: pr-list names a 504 as a TIMEOUT, never as a login problem', () => {
  const stubs = makeStubs({ ghFail: "HTTP 504: We couldn't respond to your request in time" });
  const res = runAllowFail(['pr-list'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 3, 'a timeout is not a limit: no caller should wait for a reset that never comes');
  assert.match(res.stderr, /host timed out/i, 'the word a human reads');
  assert.doesNotMatch(res.stderr, /auth login/i,
    'a naive arm would print "host timed out" and still fall through to host_repair');
});

test('host: a bitbucket 503 is also a TIMEOUT, never a login problem', () => {
  const stubs = makeStubs({ bbFail: 'HTTP 503: Service Unavailable' });
  const res = runAllowFail(['pr-list'], { env: { PLOT_HOST: 'bitbucket' }, stubs });
  assert.equal(res.code, 3, 'the same rule on the other backend');
  assert.match(res.stderr, /host timed out/i, 'the word a human reads');
  assert.doesNotMatch(res.stderr, /auth login/i, 'bitbucket gets no auth advice for a timeout either');
});

// THE ORDER IS PART OF THE RULE: a rate-limit message that also carries a 5xx
// status must stay THROTTLED, because patience until the reset is the right
// advice for it — the timeout arm must sit after both limit arms.
test('host: a rate-limit message carrying a 5xx status stays THROTTLED, not timeout', () => {
  const stubs = makeStubs({ ghFail: 'HTTP 504: API rate limit exceeded, please wait and retry' });
  const res = runAllowFail(['pr-list'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 5, 'rate limit wins over the HTTP status word');
  assert.match(res.stderr, /throttled/i, 'and the message says so');
});

// ── limit ───────────────────────────────────────────────────────────────────
//
// WHAT IS THIS CONNECTOR'S LIMIT, AND HOW WELL DOES IT KNOW IT?
//
// The op that supersedes `rate-limit`, and the reason is one measurement.
// 2026-09-01, quiet moment, same account, seconds apart:
//
//   gh api rate_limit     graphql: 5000/5000, used 0
//   a real call's header  X-Ratelimit-Remaining: 1236, Used: 3764
//
// 3764 calls spent, reported as zero. `graphql_budget_spent()` reads that
// endpoint and tests `-eq 0`, so it has never been able to fire. These tests
// pin the header path and, above all, that a connector reporting nothing
// records `unknown` and never a number.

// A `gh` stub that answers `api graphql --include` with HEADERS, which is the
// only shape this op reads. `makeStubs` emits one canned body and cannot
// express a header block followed by a payload.
//
// The header NAMES ARE `gh`'S OWN CASING (`X-Ratelimit-Limit`), not GitHub's
// documented `X-RateLimit-Limit`. That difference is the bug this stub exists
// to catch: a case-sensitive match reads a present header as absent, and the
// op then reports `unknown` against a host that answered perfectly.
function makeHeaderStub({ headers = {}, fail = null } = {}) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-limit-')));
  const callsFile = path.join(dir, 'gh.calls');
  const lines = Object.entries(headers)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  const body = fail != null
    ? `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${callsFile}"\nprintf '%s\\n' '${String(fail).replace(/'/g, `'\\''`)}' >&2\nexit 1\n`
    : `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "${callsFile}"
cat <<'HDR'
HTTP/2.0 200 OK
${lines}

{"data":{"viewer":{"login":"someone"}}}
HDR
`;
  writeFileSync(path.join(dir, 'gh'), body);
  chmodSync(path.join(dir, 'gh'), 0o755);
  // bb must exist on PATH for the backend-resolution paths that probe it.
  writeFileSync(path.join(dir, 'bb'), '#!/usr/bin/env bash\nexit 0\n');
  chmodSync(path.join(dir, 'bb'), 0o755);
  return { dir, callsFile };
}

const GITHUB_HEADERS = {
  'X-Ratelimit-Limit': '5000',
  'X-Ratelimit-Remaining': '1236',
  'X-Ratelimit-Reset': '1788269670',
  'X-Ratelimit-Resource': 'graphql',
  'X-Ratelimit-Used': '3764',
};

test('host: limit reads the response headers, not the rate_limit endpoint', () => {
  const stubs = makeHeaderStub({ headers: GITHUB_HEADERS });
  const out = JSON.parse(run(['limit'], { env: { PLOT_HOST: 'github' }, stubs }).trim());
  assert.deepEqual(out, {
    connector: 'github',
    bucket: 'graphql',
    limit: 5000,
    remaining: 1236,
    reset: 1788269670,
    basis: 'actual',
  });
  // THE CALL IT MADE IS THE ASSERTION. `api rate_limit` was measured reporting
  // 5000 while these headers read 1236, so asking it would report the wrong
  // number no matter how the answer were mapped.
  const calls = readFileSync(stubs.callsFile, 'utf8');
  assert.match(calls, /--include/, 'the headers are what carry the reading');
  assert.doesNotMatch(calls, /rate_limit/, 'that endpoint has never been able to answer this');
});

test('host: limit names the bucket the response itself spent', () => {
  // A response reports the bucket IT spent, in `X-RateLimit-Resource`.
  // Reporting `core` from a GraphQL response would invent a reading nobody
  // took — which is what `rate_limit` does by answering for both at once.
  const stubs = makeHeaderStub({
    headers: { ...GITHUB_HEADERS, 'X-Ratelimit-Resource': 'core' },
  });
  const out = JSON.parse(run(['limit'], { env: { PLOT_HOST: 'github' }, stubs }).trim());
  assert.equal(out.bucket, 'core');
});

test('host: limit reports unknown, never a number, when the headers are stripped', () => {
  // A proxy or an enterprise instance that removes them. The call answered and
  // said nothing about a limit, which is not the same fact as a full budget.
  const stubs = makeHeaderStub({ headers: {} });
  const out = JSON.parse(run(['limit'], { env: { PLOT_HOST: 'github' }, stubs }).trim());
  assert.equal(out.basis, 'unknown');
  assert.equal(out.limit, null);
  assert.notEqual(out.limit, 0, 'unknown is not a spent budget');
});

test('host: limit exits 3 where the host could not be asked at all', () => {
  // *Could not ask* and *asked, and it reports no limit* are different facts.
  // The `rate-limit` op above collapses them by printing `unknown` on a failed
  // call; this one does not, because the port maps exit 3 to `failed`.
  const stubs = makeHeaderStub({ fail: 'error connecting to api.github.com: 503' });
  const res = runAllowFail(['limit'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 3);
  assert.equal(res.stdout.trim(), '', 'a failed call must not print a reading');
});

// `bb rate-limit --json`, as `bb` 1.15.0 prints it. The recordings live with
// the domain's corpus; these tests read them rather than restate them.
const bbOutputs = JSON.parse(readFileSync(path.join(here, '../../packages/domain/corpus/fixtures/bb-ledger/bb-outputs.json'), 'utf8'));
const bbCase = (name: string) => bbOutputs.cases.find((one: { name: any; }) => one.name === name);

// A stub `bb` that answers `--version` with `version` and every other call from
// `answers`, one per call in order, the last one repeated. Each answer is
// `{ stdout, stderr, status }`. Every call but `--version` is appended to
// `calls.log`, one line per call.
const makeScriptedBbStub = (answers: any[], { version = bbOutputs.bb } = {}) => {
  const stubs = makeStubs();
  answers.forEach((one: { stdout: any; stderr: any; }, i: any) => {
    writeFileSync(path.join(stubs.dir, `bb.${i}.out`), one.stdout ?? '');
    writeFileSync(path.join(stubs.dir, `bb.${i}.err`), one.stderr ?? '');
  });
  const last = answers.length - 1;
  writeFileSync(path.join(stubs.dir, 'bb'), `#!/usr/bin/env bash
if [ "$1" = --version ]; then printf '%s\\n' '${version.replace(/'/g, `'\\''`)}'; exit 0; fi
log="${stubs.dir}/calls.log"
n=$(wc -l 2>/dev/null <"$log" | tr -d ' '); n=\${n:-0}
printf '%s\\n' "$*" >>"$log"
[ "$n" -gt ${last} ] && n=${last}
statuses=(${answers.map((one: { status: any; }) => one.status ?? 0).join(' ')})
cat "${stubs.dir}/bb.$n.out"; cat "${stubs.dir}/bb.$n.err" >&2
exit "\${statuses[$n]}"
`);
  chmodSync(path.join(stubs.dir, 'bb'), 0o755);
  return stubs;
};

const bbCallsOf = (stubs: { dir: any; ghArgv?: string; bbArgv?: string; }) => {
  const log = path.join(stubs.dir, 'calls.log');
  return existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
};

const budgetRowsOf = (stubs: { dir: any; ghArgv: string; bbArgv: string; }) => {
  const file = path.join(budgetEnvFor(stubs).PLOT_BUDGET_HOME, 'budget.tsv');
  return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
};

test('host: limit reads bb rate-limit on bitbucket, and keeps the declared limit beside it', () => {
  // `bb` 1.15.0 counts its own requests, so the limit line carries its fields
  // and the adapter reads them through `bbLimitReading`. The shell computes
  // nothing: `limit` is the declared limit, or null where none is declared.
  for (const name of ['rate-limit-idle', 'rate-limit-ceiling', 'rate-limit-paused', 'rate-limit-unknown', 'rate-limit-off']) {
    const recorded = bbCase(name);
    const stubs = makeScriptedBbStub([recorded]);
    writeFileSync(path.join(stubs.dir, 'CLAUDE.md'), '## Plot Config\n\n- **Git host:** bitbucket\n');
    const out = JSON.parse(run(['limit'], { env: { PLOT_HOST: 'bitbucket', PLOT_REPO_ROOT: stubs.dir }, stubs }).trim());
    const fields = JSON.parse(recorded.stdout);
    assert.deepEqual(
      { requests: out.requests, ceiling: out.ceiling, paused_until: out.paused_until, wait_seconds: out.wait_seconds },
      fields,
      `${name}: the line carries bb's four fields as bb printed them`,
    );
    assert.equal(out.connector, 'bitbucket');
    assert.equal(out.basis, 'predicted');
    assert.equal(out.limit, null, `${name}: with no Host rate limit key the line declares no limit`);
    assert.deepEqual(bbCallsOf(stubs), ['rate-limit --json'], `${name}: bb is asked for its own count`);
  }
});

test('host: limit on bitbucket prints the declared prediction where bb has no rate-limit command', () => {
  // `bb` 1.13.0 prints `unknown command` and exits 1; a non-JSON answer and a
  // JSON answer without `wait_seconds` read the same way.
  for (const answer of [
    { stdout: '', stderr: 'error: unknown command "rate-limit" for "bb"', status: 1 },
    { stdout: 'rate limit: fine\n', status: 0 },
    { stdout: '{"requests":2,"ceiling":800}\n', status: 0 },
  ]) {
    const stubs = makeScriptedBbStub([answer], { version: 'bb 1.13.0' });
    writeFileSync(path.join(stubs.dir, 'CLAUDE.md'), '## Plot Config\n\n- **Git host:** bitbucket\n');
    const out = JSON.parse(run(['limit'], { env: { PLOT_HOST: 'bitbucket', PLOT_REPO_ROOT: stubs.dir }, stubs }).trim());
    assert.deepEqual(out, { connector: 'bitbucket', bucket: 'api', limit: 800, remaining: null, reset: null, basis: 'predicted' });
  }
});

test('host: the limit op and a bitbucket pr-list record no budget row beyond their API calls', () => {
  // `command bb --version` and `command bb rate-limit` bypass the `bb()`
  // wrapper, so neither spends from the budget record.
  const limit = makeScriptedBbStub([bbCase('rate-limit-idle')]);
  run(['limit'], { env: { PLOT_HOST: 'bitbucket', PLOT_BUDGET_OFF: '' }, stubs: limit });
  assert.deepEqual(budgetRowsOf(limit), [], 'the limit op spends nothing');

  const list = makeScriptedBbStub([{ stdout: '{"values":[]}', status: 0 }]);
  run(['pr-list', '--state', 'open'], { env: { PLOT_HOST: 'bitbucket', PLOT_BUDGET_OFF: '' }, stubs: list });
  assert.ok(bbCallsOf(list).length > 0, 'the listing asked bb');
  assert.equal(budgetRowsOf(list).length, bbCallsOf(list).length, 'one row per API call, none for the identity check');
});

// The four refusals `bb` 1.15.0 prints, each with exit 75.
const BB_REFUSALS = ['refused-ceiling', 'refused-paused', 'refused-429', 'refused-429-later-page'];

test('host: a bitbucket op that bb refuses with exit 75 exits 5, on each recorded refusal', () => {
  const ops = [
    ['pr-state', '5'],
    ['pr-state', 'feature/x'],
    ['pr-merged-heads', 'feature/x'],
    ['pr-review', '5'],
    ['pr-list', '--state', 'all'],
  ];
  for (const name of BB_REFUSALS) {
    const refusal = bbCase(name);
    assert.equal(refusal.status, 75, `${name} is recorded with exit 75`);
    for (const op of ops) {
      const stubs = makeScriptedBbStub([refusal]);
      const res = runAllowFail(op, { env: { PLOT_HOST: 'bitbucket' }, stubs });
      assert.equal(res.code, 5, `${name} on ${op.join(' ')} reads as throttled: ${res.stderr}`);
    }
  }
});

test('host: a bitbucket refusal on a later page exits 5', () => {
  // The first page answers and names a `next`; bb refuses the second.
  const page = { stdout: JSON.stringify({ values: [], next: 'https://api.bitbucket.org/2.0/repositories/w/r/commit/abc/statuses?page=2' }), status: 0 };
  const stubs = makeScriptedBbStub([{ stdout: JSON.stringify({ source: { commit: { hash: 'abc' } } }), status: 0 }, page, bbCase('refused-429-later-page')]);
  const res = runAllowFail(['pr-review', '5'], { env: { PLOT_HOST: 'bitbucket' }, stubs });
  assert.ok(bbCallsOf(stubs).length >= 3, 'the refusal came after the first page');
  assert.equal(res.code, 5, res.stderr);
});

test('host: a github op whose stderr says rate limit keeps exit 3', () => {
  // Only `bb()` writes the exit-code file, so no stderr word turns a GitHub
  // failure into exit 5. `pr-merged-heads` ends in `die3` on a failed read.
  const stubs = makeStubs({ ghFail: 'gh: API rate limit exceeded for user' });
  const res = runAllowFail(['pr-merged-heads', 'feature/x'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 3, res.stderr);
  assert.match(res.stderr, /rate limit/);
});

test('host: a bb 75 followed by a successful bb call still fails with exit 3', () => {
  // Each `bb()` call overwrites the exit-code file, so a 75 an earlier call
  // tolerated does not make a later, unrelated failure read as throttled.
  // No op tolerates a 75 and then fails, so this sources the script and calls
  // its functions in that order.
  const stubs = makeScriptedBbStub([bbCase('refused-paused'), { stdout: '{}', status: 0 }]);
  const res = spawnSync('bash', ['-c', `. "${adapter}" backend >/dev/null; bb api a; bb api b >/dev/null; die3 "an unrelated failure"`], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, ...budgetEnvFor(stubs), PLOT_HOST: 'bitbucket' },
  });
  assert.equal(bbCallsOf(stubs).length, 2, 'both bb calls ran');
  assert.equal(res.status, 3, res.stderr);

  const throttled = makeScriptedBbStub([bbCase('refused-paused')]);
  const last = spawnSync('bash', ['-c', `. "${adapter}" backend >/dev/null; bb api a; die3 "refused"`], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${throttled.dir}:${process.env.PATH}`, ...budgetEnvFor(throttled), PLOT_HOST: 'bitbucket' },
  });
  assert.equal(last.status, 5, 'the same harness exits 5 where the last bb call was the 75');
});

test('host: a bitbucket op refuses the craftamap bb by its version line, and names the install', () => {
  const stubs = makeScriptedBbStub([{ stdout: '[]', status: 0 }], { version: 'bb version 0.6.0 (a1b2c3d)' });
  const res = runAllowFail(['pr-state', '5'], { env: { PLOT_HOST: 'bitbucket' }, stubs });
  assert.equal(res.code, 3);
  assert.match(res.stderr, /bb is not Quatico's bb \(bb version 0\.6\.0 \(a1b2c3d\)\) — install it with brew install quatico-solutions\/tap\/quatico-bb/);
  assert.deepEqual(bbCallsOf(stubs), [], 'nothing is asked of a bb that is not Quatico\'s');
});

test('host: an older Quatico bb passes the identity check', () => {
  // 1.12.1 predates `rate-limit` and the `quatico-bb` banner. The check refuses
  // the craftamap shape, not an old version.
  const stubs = makeScriptedBbStub([{ stdout: JSON.stringify({ id: 5, state: 'OPEN', source: { branch: { name: 'feature/x' }, commit: { hash: 'abc' } }, destination: { branch: { name: 'main' } } }), status: 0 }], { version: 'bb 1.12.1' });
  const res = runAllowFail(['pr-state', '5'], { env: { PLOT_HOST: 'bitbucket' }, stubs });
  assert.doesNotMatch(res.stderr, /not Quatico's bb/);
  assert.ok(bbCallsOf(stubs).length > 0, 'the op asked bb');
});

test('host: limit and the budget record answer the Host rate limit key for bitbucket', () => {
  const stubs = makeStubs();
  writeFileSync(path.join(stubs.dir, 'CLAUDE.md'), '## Plot Config\n\n- **Host rate limit:** 2000\n');
  const out = JSON.parse(run(['limit'], { env: { PLOT_HOST: 'bitbucket', PLOT_REPO_ROOT: stubs.dir }, stubs }).trim());
  assert.equal(out.limit, 2000);
  assert.equal(out.basis, 'predicted');
});

test('host: ci-limit answers jenkins predicted, and it is a separate axis', () => {
  // CI does not follow the git host: this repo is GitHub + Actions, `ekzweb` is
  // Bitbucket + Jenkins. Jenkins reports no rate limit at all, which is the
  // `predicted` case the design names.
  const stubs = makeStubs();
  const out = JSON.parse(
    run(['ci-limit'], { env: { PLOT_HOST: 'github', PLOT_CI: 'jenkins' }, stubs }).trim(),
  );
  assert.equal(out.connector, 'jenkins');
  assert.equal(out.basis, 'predicted');
  assert.ok(out.limit > 0);
});

test('host: ci-limit reports a connector it has no estimate for as unknown', () => {
  // The list is OPEN — GitLab and Trello are named as next — so nothing here
  // validates the name. A connector nobody has written an estimate for answers
  // `unknown`, which is the honest word and not a default borrowed from GitHub.
  const stubs = makeStubs();
  const out = JSON.parse(
    run(['ci-limit'], { env: { PLOT_HOST: 'github', PLOT_CI: 'gitlab' }, stubs }).trim(),
  );
  assert.equal(out.connector, 'gitlab');
  assert.equal(out.basis, 'unknown');
  assert.equal(out.limit, null);
});

test('host: ci-limit reads the SCHEME of a prose CI value, for all three spellings', () => {
  // THE DEFECT THIS PLAN WAS OPENED FOR. A `CI:` key is prose in every
  // repository that declares one, and `ci_backend()` handed the whole value to
  // a `case` matching a bare word — so a Jenkins with a `predicted` ceiling of
  // 60 fell into the `*)` arm and reported `basis: unknown`. Measured
  // 2026-09-09 against a reachable instance: only the bare word matched.
  const stubs = makeStubs();
  for (const spelling of [
    'jenkins',
    'Jenkins at `jenkins.example.com`',
    'Jenkins (e.g. continuous-build, quaweb)',
  ]) {
    const out = JSON.parse(
      run(['ci-limit'], { env: { PLOT_HOST: 'github', PLOT_CI: spelling }, stubs }).trim(),
    );
    assert.equal(out.basis, 'predicted', `${spelling} is a configured Jenkins`);
    assert.equal(out.limit, 60);
    assert.equal(out.connector, 'jenkins', 'the payload carries the scheme, not the prose');
  }
});

test('host: ci-limit reports the scheme as the connector, never the whole value', () => {
  // A SECOND DEFECT, not a rendering nicety. `build-shell.ts` filters readings
  // by `reading.connector === shell.system`, and the system is a bare word — so
  // a prose connector is discarded before any caller sees it, and the port
  // defines that empty answer as "a connector that meters nothing".
  const stubs = makeStubs();
  const out = JSON.parse(
    run(['ci-limit'], {
      env: { PLOT_HOST: 'github', PLOT_CI: 'github-actions (see .github/workflows/ci.yml)' },
      stubs,
    }).trim(),
  );
  assert.equal(out.connector, 'github-actions');
});

test('host: ci-limit still answers unknown for a connector nobody estimated', () => {
  // The `*)` arm SURVIVES — it means "no estimate written for this connector",
  // which is a different answer from "the value did not parse". The fix is that
  // Jenkins stops falling into it, not that it goes away.
  const stubs = makeStubs();
  const out = JSON.parse(
    run(['ci-limit'], {
      env: { PLOT_HOST: 'github', PLOT_CI: 'GitLab CI at `gitlab.acme.dev`' },
      stubs,
    }).trim(),
  );
  assert.equal(out.connector, 'gitlab');
  assert.equal(out.basis, 'unknown');
  assert.equal(out.limit, null);
});

test('host: no ci_backend survives — the split left one reader of the CI key', () => {
  // A STRUCTURAL ASSERTION, because this is what a behavioural one cannot say.
  // `ci_backend()` returned the WHOLE `CI:` value and every caller compared it
  // against a bare word. After the split it has no callers, and a function
  // retained for a hypothetical reader invites the next caller to match on the
  // prose value again — which is the bug this fixed.
  const src = readFileSync(adapter, 'utf8');
  const hits = src.match(/ci_backend/g) ?? [];
  assert.equal(hits.length, 0, `ci_backend is deleted; found ${hits.length} reference(s)`);
});

test('host: ci-limit prints nothing where no CI connector is configured', () => {
  // Nothing to meter. An EMPTY answer, not a limit of zero — and the caller can
  // tell the two apart because one is no line and the other is a number.
  const stubs = makeStubs();
  const out = run(['ci-limit'], { env: { PLOT_HOST: 'github', PLOT_CI: 'none' }, stubs });
  assert.equal(out.trim(), '');
});

// ── one router chooses the path ─────────────────────────────────────────────
//
// `gh_route` is the one place that decides REST versus GraphQL for the GitHub
// connector. The tests below are of two kinds, and the split is deliberate.
//
// The BEHAVIOURAL ones assert the route by what the stub was called with,
// because that is the only thing a caller could observe and the only thing
// that matters. Asserting the function's stdout would test an internal.
//
// The STRUCTURAL one is the Done-when the plan words as *"asserted by there
// being one implementation, not by review"* — so it greps the source. That is
// an unusual test and it earns its place: a reviewer can be convinced that a
// second decision site is fine, and this cannot be.

test('host: the cheap path is the default — a full budget routes to GraphQL', () => {
  // THE REGRESSION THIS GUARDS. Gathering the decision into a router is the
  // kind of change that flips a default by accident, and the flip is expensive
  // rather than wrong-looking: ~186 REST calls against one GraphQL call for a
  // 93-branch scan. So the default is pinned by the call that was made.
  const stubs = makeStubsRateAware({
    graphqlRemaining: 5000,
    graphqlJson: JSON.stringify({
      number: 7, state: 'OPEN', isDraft: false,
      url: 'https://example.test/pr/7', mergeCommit: { oid: '' },
    }),
  });
  run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs });
  const calls = callsOf(stubs.callsFile);
  assert.ok(calls.some((c) => c.startsWith('pr view')), 'GraphQL is the default route');
  assert.ok(
    !calls.some((c) => c.startsWith('api repos/')),
    'a full budget must not reach the REST path',
  );
});

test('host: PLOT_HOST_FORCE_REST routes without reading the budget', () => {
  // The re-entry after a rate refusal sets this, and the budget read it skips
  // is the point: the caller already knows GraphQL was refused, so asking
  // `rate_limit` whether it might work is a call spent to learn nothing.
  const stubs = makeStubsRateAware({
    restJson: JSON.stringify({
      number: 7, state: 'open', draft: false,
      html_url: 'https://example.test/pr/7', merged: false, merge_commit_sha: null,
    }),
  });
  const out = JSON.parse(run(['pr-state', '7'], {
    env: { PLOT_HOST: 'github', PLOT_HOST_FORCE_REST: '1' },
    stubs,
  }));
  assert.equal(out.state, 'OPEN');
  const calls = callsOf(stubs.callsFile);
  assert.ok(calls.some((c) => c.startsWith('api repos/')), 'forced onto REST');
  assert.ok(
    !calls.some((c) => c === 'api rate_limit'),
    'a route already decided asks no budget',
  );
});

test('host: pr-state over REST names the head and binds the checks to it', () => {
  const sha = 'c'.repeat(40);
  const stubs = makeStubsRateAware({
    restJson: JSON.stringify({
      number: 7, state: 'open', draft: false, html_url: 'u', merged: false,
      merge_commit_sha: null, head: { sha },
    }),
    checkRunsJson: JSON.stringify({ total_count: 1, check_runs: [{ name: 'build', status: 'completed', conclusion: 'success' }] }),
  });
  const out = JSON.parse(run(['pr-state', '7'], {
    env: { PLOT_HOST: 'github', PLOT_HOST_FORCE_REST: '1' }, stubs,
  }));
  assert.equal(out.headSha, sha);
  assert.equal(out.checks, 'green');
  assert.equal(out.checksSha, sha, 'the checks were read for this commit');
  assert.ok(callsOf(stubs.callsFile).some((c) => c.startsWith(`api repos/{owner}/{repo}/commits/${sha}/check-runs`)));
});
test('host: a GraphQL-only op stays on GraphQL even under PLOT_HOST_FORCE_REST', () => {
  // THE ROUTER ANSWERS FOR WHAT THIS SCRIPT HAS, NOT FOR WHAT GITHUB OFFERS.
  // `issue-view` has no REST path here, so the force switch does not move it.
  const stubs = makeStubsRateAware({ graphqlRemaining: 0 });
  run(['issue-view', '5'], { env: { PLOT_HOST: 'github', PLOT_HOST_FORCE_REST: '1' }, stubs });
  const calls = callsOf(stubs.callsFile);
  assert.ok(calls.some((c) => c.startsWith('issue view 5')), 'the only route it has');
});

test('host: pr-merged reads REST with GraphQL unspent, and never asks gh pr list', () => {
  // The `pr-merged` family is REST-only: one REST page costs what one GraphQL
  // call did, and a spent GraphQL budget must not make it answer `unknown`.
  for (const graphqlRemaining of [5000, 0]) {
    const stubs = makeStubsRateAware({
      graphqlRemaining,
      restJson: JSON.stringify([restRow({ number: 3, merged_at: '2026-09-01T00:00:00Z' })]),
    });
    const out = run(['pr-merged', 'some-branch'], { env: { PLOT_HOST: 'github' }, stubs });
    assert.equal(out.trim(), 'merged');
    const calls = callsOf(stubs.callsFile);
    assert.ok(calls.some((c) => c.startsWith('api repos/{owner}/{repo}/pulls?state=all&per_page=100&page=1&head={owner}:some-branch')), calls.join('\n'));
    assert.ok(!calls.some((c) => c.startsWith('pr ')), `no GraphQL call: ${calls.join('\n')}`);
  }
});

test('host: a GraphQL-only op spends no budget read to be routed', () => {
  // Consulting the router must not cost anything for the ten ops that cannot
  // act on the answer. The router's `pr-state` arm reads `rate_limit`; every
  // other arm returns without asking, and this pins that — otherwise
  // "every op consults the router" would have added a call per op to a script
  // whose whole subject is spending fewer of them.
  const stubs = makeStubsRateAware({
    graphqlJson: JSON.stringify([{ mergedAt: null }]),
  });
  run(['pr-merged', 'some-branch'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.ok(
    !callsOf(stubs.callsFile).some((c) => c === 'api rate_limit'),
    'routing an op with one transport reads no budget',
  );
});

// WHY `plot-pr-merged.sh` STILL ASKS `gh` ITSELF — the measurement, pinned.
//
// `plot-host.sh pr-merged` answers `merged`/`not-merged`/`unknown`, which reads
// like the three readings `rules/landed.ts` takes. It is not: the ABSENT-CLI
// case, which the shell helper answers `unaskable`, arrives here as
// `not-merged`.
//
// The cause is `is_lookup_miss`, and it is not a typo. A missing CLI makes the
// shell say `bash: gh: command not found`, and that text matches the same
// `not found` the adapter uses to recognise a genuine "no pull requests found".
// One phrase, two conditions, and the adapter cannot tell them apart.
//
// THE DIRECTION IS WHAT MAKES IT A BLOCKER. `not-merged` reads to
// `rules/landed.ts` as `none` — the host SPOKE and said nothing merged — so
// `mayRemove` is free to permit a removal. The shell helper's `unaskable`
// refuses. Routing the lookup as it stands would therefore convert a KEEP into
// a REMOVE on `plot-release-refs.sh`, whose deletions are not re-creatable.
//
// AN ABSENT CLI IS NOT A LOOKUP MISS, AND THIS TEST WAS INVERTED THE DAY IT
// STOPPED BEING TRUE.
//
// It read `not-merged` and pinned CURRENT behaviour, with its own note saying
// it *"fails the day `pr-merged` learns to tell an absent CLI from an empty
// result — which is exactly when the exemption should be deleted and the
// lookups routed."* That landed on 2026-09-06: `is_lookup_miss` now excludes
// the shell's own `command not found`, which it had been matching on its bare
// `not found` alternative.
//
// Measured before and after, with `gh` off PATH:
//
//   before   plot-host.sh pr-merged → not-merged   _plot_merged_lookup → unaskable
//   after    plot-host.sh pr-merged → unknown      _plot_merged_lookup → unaskable
//
// The direction was why it mattered: `not-merged` reads to `rules/landed.ts` as
// `none` — the host spoke and said nothing merged — so `mayRemove` may permit a
// removal where `unaskable` refuses, and `plot-release-refs.sh` deletes remote
// refs on that answer.
test('host: an absent CLI answers unknown, never not-merged', () => {
  // `command not found` is what a shell says about a missing binary, and it is
  // the stderr a real absent `gh` produces.
  const stubs = makeStubs({ ghFail: 'bash: gh: command not found' });
  const out = run(['pr-merged', 'some-branch'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(
    out.trim(),
    'unknown',
    'a host that cannot be asked must not answer not-merged',
  );
});

// The half that DOES work, pinned beside it so the gap above is not read as
// "pr-merged cannot report unknown at all". A failure the adapter does not
// recognise as a miss is `unknown` on exit 0, exactly as its header promises.
test('host: pr-merged reports an unrecognised failure as unknown', () => {
  const stubs = makeStubs({ ghFail: 'dial tcp: connection refused' });
  const out = run(['pr-merged', 'some-branch'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(out.trim(), 'unknown', 'silence from the host is never permission');
});

test('host: bitbucket never reaches the router', () => {
  // ONE ROUTER PER CONNECTOR. REST-versus-GraphQL is a GitHub distinction, and
  // a Bitbucket run must not read a GitHub budget to be told there is no fork.
  // The assertion is that `gh` was never invoked at all.
  const stubs = makeStubs({
    bbJson: '{"id":7,"state":"OPEN","draft":false,"links":{"html":{"href":"https://example.test/pr/7"}}}',
  });
  run(['pr-state', '7'], { env: { PLOT_HOST: 'bitbucket' }, stubs });
  assert.equal(argvOf(stubs.ghArgv), null, 'a bitbucket run asks gh nothing');
});

test('host: no caller learns which transport ran', () => {
  // The plan settles that the transport is the connector's business. Both
  // routes must therefore produce the same payload, field for field — a
  // difference of even one key would let a caller detect the route and start
  // depending on it.
  const graphql = makeStubsRateAware({
    graphqlRemaining: 5000,
    graphqlJson: JSON.stringify({
      number: 7, state: 'MERGED', isDraft: false,
      url: 'https://example.test/pr/7', mergeCommit: { oid: 'abc123' },
    }),
  });
  const rest = makeStubsRateAware({
    graphqlRemaining: 0,
    restJson: JSON.stringify({
      number: 7, state: 'closed', draft: false,
      html_url: 'https://example.test/pr/7', merged: true, merge_commit_sha: 'abc123',
    }),
  });
  const viaGraphql = run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs: graphql });
  const viaRest = run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs: rest });
  const { checks: _c, checksSha: _s, ciChecks: _cc, ...graphqlBody } = JSON.parse(viaGraphql);
  const { checks: restChecks, checksSha: _rs, ciChecks: _rc, ...restBody } = JSON.parse(viaRest);
  assert.equal(restChecks, 'none', 'a head with no check run and no status reads none, as the GraphQL rollup does');
  assert.deepEqual(graphqlBody, restBody);
  // And nothing names the route. `MERGED` is the vocabulary both must speak —
  // REST says `closed` with the merge in a separate field, and an adapter that
  // merely uppercased `.state` would report a merged PR as CLOSED.
  assert.equal(JSON.parse(viaRest).state, 'MERGED');
  assert.doesNotMatch(viaRest, /rest|graphql/i, 'the route never reaches stdout');
});

// THE STRUCTURAL ASSERTION. The plan's Done-when is *"every op consults the
// router, and no op re-derives the choice… asserted by there being one
// implementation, not by review"*. A behavioural test cannot say that: it can
// prove the route taken on the paths it exercises and says nothing about a
// second decision site on a path it does not.
//
// So this reads the source. Two facts, and both are countable:
//
//   `graphql_budget_spent` is CALLED once   — one budget consultation
//   `PLOT_HOST_FORCE_REST` is READ once     — one override consultation
//
// Both counts are of the router's own body. The re-entry at the bottom of
// `pr-state` SETS the variable for a child process, which is not a read and
// not a decision — it is how the second path is reached without a second copy
// of the REST code.
test('host: exactly one site decides the route', () => {
  const src = readFileSync(adapter, 'utf8');
  // Comments carry the argument for the design and mention both names
  // repeatedly; stripping them is what makes the count a count of CODE.
  const code = src
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join('\n');

  const budgetCalls = code.match(/(?<![\w-])graphql_budget_spent(?!\(\))/g) ?? [];
  assert.equal(
    budgetCalls.length, 1,
    `the budget is consulted at one site; found ${budgetCalls.length}`,
  );

  const forceReads = code.match(/\$\{PLOT_HOST_FORCE_REST[^}]*\}/g) ?? [];
  assert.equal(
    forceReads.length, 1,
    `the override is read at one site; found ${forceReads.length}`,
  );

  // And both live inside `gh_route`. A single site in the wrong function would
  // satisfy the counts above and defeat the purpose.
  const router = code.slice(code.indexOf('gh_route() {'));
  const routerBody = router.slice(0, router.indexOf('\n}\n') + 3);
  assert.ok(routerBody.includes('graphql_budget_spent'), 'the budget read is in the router');
  assert.ok(routerBody.includes('PLOT_HOST_FORCE_REST'), 'the override read is in the router');
});

// ── the budget knows which bucket it spent ──────────────────────────────────
//
// GITHUB METERS `core` AND `graphql` AS INDEPENDENT POOLS, 5000 each, and until
// this slice the record filed every GitHub call against one bucket named `api`.
// Measured 2026-09-01 from the response headers of one account at one moment:
//
//   core (REST)  5000 limit, 4990 remaining, 10 used
//   graphql      5000 limit,    0 remaining, 5000 used
//
// A single reading over that pair reports plenty of room while every `gh pr`
// call is refused — and refuses calls that would have gone to the pool with
// 4990 left.
//
// THE TRUTH IS THE RESPONSE HEADER, NOT `gh api rate_limit`. Measured
// 2026-09-01 and reproduced 2026-09-02, seconds apart on one account: the
// endpoint reported `graphql 5000/5000 used 0` while the header on a real call
// read `Remaining: 2732, Used: 2268`. The header reading is free (the call was
// going to happen anyway), current (it describes the call that just happened)
// and self-naming (`X-RateLimit-Resource` says which pool).

// Reads the budget record a run wrote, as decoded fields.
const recordOf = (stubs: { dir: any; callsFile?: string; budgetHome?: any; ghArgv?: string; bbArgv?: string; }) => {
  const file = path.join(stubs.budgetHome ?? path.join(stubs.dir, 'budget-home'), 'budget.tsv');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [format, connector, account, bucket, at, spent, limit, remaining, reset, basis] =
        line.split('\t');
      return { format, connector, account, bucket, at, spent, limit, remaining, reset, basis };
    });
};

// A `gh` stub that answers `api … --include` with a HEADER BLOCK, so a test can
// express what a real response carries. The status line is what the adapter
// keys the split on, and the headers are CRLF-terminated exactly as `gh` prints
// them — a body split on a bare `\n` blank line would take the first blank line
// inside a pretty-printed payload instead.
function makeRestHeaderStub({ headers = {}, restJson = '{}', fail = null } = {}) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-rest-hdr-')));
  const callsFile = path.join(dir, 'gh.calls');
  const budgetHome = path.join(dir, 'budget-home');
  mkdirSync(budgetHome, { recursive: true });
  const q = (v: string) => String(v).replace(/'/g, `'\\''`);
  const hdr = Object.entries(headers)
    .map(([k, v]) => `${k}: ${v}\\r`)
    .join('\n');
  const body = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "${callsFile}"
case "$1" in
  repo) printf '%s' '{"defaultBranchRef":{"name":"main"},"nameWithOwner":"owner/repo"}'; exit 0 ;;
esac
${fail != null ? `printf '%s\\n' '${q(fail)}' >&2; exit 1` : ''}
if [[ "$*" == *"--include"* ]]; then
  printf 'HTTP/2.0 200 OK\\r\\n'
  printf '${hdr}\\n'
  printf '\\r\\n'
fi
printf '%s' '${q(restJson)}'
`;
  writeFileSync(path.join(dir, 'gh'), body);
  chmodSync(path.join(dir, 'gh'), 0o755);
  writeFileSync(path.join(dir, 'bb'), '#!/usr/bin/env bash\nexit 0\n');
  chmodSync(path.join(dir, 'bb'), 0o755);
  return { dir, callsFile, budgetHome };
}

const REST_PR = JSON.stringify({
  number: 7,
  state: 'open',
  draft: false,
  html_url: 'https://example.test/pr/7',
  merged: false,
  base: { ref: 'main' },
  merge_commit_sha: null,
});

test('host: a REST call records the bucket its own header names', () => {
  // THE BUCKET NAMES ITSELF. `X-RateLimit-Resource` says `core`, and the
  // adapter files the spend there rather than under one undifferentiated pool.
  const stubs = makeRestHeaderStub({
    headers: {
      'X-Ratelimit-Limit': '5000',
      'X-Ratelimit-Remaining': '4990',
      'X-Ratelimit-Reset': '1788269670',
      'X-Ratelimit-Resource': 'core',
    },
    restJson: REST_PR,
  });
  run(['pr-state', '7'], { env: { PLOT_HOST: 'github', PLOT_HOST_FORCE_REST: '1' }, stubs });
  const rows = recordOf(stubs).filter((r) => r.bucket === 'core');
  assert.ok(rows.length >= 1, `a core line must be written; record was:\n${JSON.stringify(recordOf(stubs), null, 2)}`);
  const row = rows.at(-1);
  assert.equal(row.remaining, '4990', 'the header’s own number, not the endpoint’s');
  assert.equal(row.limit, '5000');
  assert.equal(row.basis, 'actual', 'the connector said it, about the call that just happened');
});

test('host: the harvest costs no extra request', () => {
  // THE OBJECTION THAT JUSTIFIED `rate_limit` DOES NOT APPLY HERE. `--include`
  // adds a header block to a request the adapter was already making, so the
  // reading is free — where `gh api rate_limit` was one call per lookup against
  // the very pool it reported on.
  const stubs = makeRestHeaderStub({
    headers: { 'X-Ratelimit-Limit': '5000', 'X-Ratelimit-Remaining': '4990', 'X-Ratelimit-Resource': 'core' },
    restJson: REST_PR,
  });
  run(['pr-state', '7'], { env: { PLOT_HOST: 'github', PLOT_HOST_FORCE_REST: '1' }, stubs });
  const calls = callsOf(stubs.callsFile).filter((c) => !c.startsWith('repo '));
  assert.equal(calls.length, 3, `the pull, its check runs and its status — no request added for the headers; calls were:\n${calls.join('\n')}`);
  assert.ok(calls.every((c) => c.includes('--include')), 'each request asks for its own headers');
  assert.ok(!calls.some((c) => c.includes('rate_limit')), 'nothing asks that endpoint to route');
});

test('host: the harvested body reaches the caller unchanged', () => {
  // STDOUT IS THE BODY AND NOTHING ELSE. The header block is split off inside
  // the adapter, so every caller parses exactly what it parsed before —
  // `--verbose` was the alternative and writes the whole exchange to stdout.
  const stubs = makeRestHeaderStub({
    headers: { 'X-Ratelimit-Limit': '5000', 'X-Ratelimit-Remaining': '4990', 'X-Ratelimit-Resource': 'core' },
    restJson: REST_PR,
  });
  const out = run(['pr-state', '7'], {
    env: { PLOT_HOST: 'github', PLOT_HOST_FORCE_REST: '1' },
    stubs,
  });
  assert.deepEqual(JSON.parse(out), {
    number: 7, state: 'OPEN', draft: false, url: 'https://example.test/pr/7', mergeCommit: '', head: '', headSha: '', base: 'main', checks: 'none', checksSha: '', ciChecks: 'none', checkRuns: [],
    mergeable: 'unknown', mergedAt: '',
  });
  assert.doesNotMatch(out, /X-Ratelimit|HTTP\//i, 'no header may reach a caller’s parse');
});

test('host: a stripped header records unknown, never a number', () => {
  // `unknown` IS NEVER `free`. A proxy or an enterprise instance that removes
  // the headers has not reported a full budget and has not reported an empty
  // one — and the call is still recorded, because it still spent.
  const stubs = makeRestHeaderStub({ headers: {}, restJson: REST_PR });
  run(['pr-state', '7'], { env: { PLOT_HOST: 'github', PLOT_HOST_FORCE_REST: '1' }, stubs });
  const row = recordOf(stubs).filter((r) => r.bucket === 'core').at(-1);
  assert.ok(row, 'a call that spent is recorded even where it reported nothing');
  assert.equal(row.basis, 'unknown');
  assert.equal(row.remaining, '-', 'the absent marker, never a zero standing in for it');
  assert.notEqual(row.remaining, '0', 'silence must not read as exhaustion');
});

test('host: an unparseable header records unknown, never a number', () => {
  // A limit that is not a number is no reading at all, and the WHOLE reading is
  // dropped rather than half-kept: a bucket name beside an absent count would
  // file a spend against a pool the record then reports as unknown.
  const stubs = makeRestHeaderStub({
    headers: { 'X-Ratelimit-Limit': 'lots', 'X-Ratelimit-Remaining': 'some', 'X-Ratelimit-Resource': 'core' },
    restJson: REST_PR,
  });
  run(['pr-state', '7'], { env: { PLOT_HOST: 'github', PLOT_HOST_FORCE_REST: '1' }, stubs });
  const row = recordOf(stubs).filter((r) => r.bucket === 'core').at(-1);
  assert.equal(row.basis, 'unknown');
  assert.equal(row.limit, '-');
});

test('host: a GraphQL call is recorded against graphql, not against core', () => {
  // `gh pr list` IS `gh`'S GRAPHQL WRAPPER and exposes no headers — there is no
  // flag that adds them and `--verbose` writes the exchange to stdout. So the
  // argv names the bucket, which is enough for the split that matters, and the
  // numbers stay absent because nothing measured them.
  const stubs = makeStubsRateAware({ graphqlJson: '[]' });
  run(['pr-list'], { env: { PLOT_HOST: 'github' }, stubs });
  const written = recordOf(stubs).filter((r) => r.at > '0' && r.basis === 'unknown');
  assert.ok(
    written.some((r) => r.bucket === 'graphql'),
    `a pr-list call spends graphql; record was:\n${JSON.stringify(recordOf(stubs), null, 2)}`,
  );
  assert.ok(
    !written.some((r) => r.bucket === 'api'),
    'the undifferentiated pool is gone — it described neither of the two',
  );
});

// --- the spend record counts a paged listing's pages, not its process -----
//
// `gh pr list`/`gh issue list` page internally at `GH_PAGE_ROWS` rows per
// request, and until this slice `gh()` recorded one line per PROCESS whatever
// it paged. `gh_record_pages` derives the pages past the first from the row
// count — `gh` prints no page count — and records them as one extra line.
// Every case here asserts the SUM of `spent` for the bucket, never a line
// count or `.some(spent === N)`: the shape of the record (one line vs several)
// is an implementation detail the sum does not see.
const ghRows = (n: number) => JSON.stringify(Array.from({ length: n }, (_, i) => ({
  number: 1000 - i, title: `PR ${1000 - i}`, state: 'OPEN', headRefName: `feature/pr-${1000 - i}`,
  isDraft: false, url: `https://example.test/pr/${1000 - i}`, updatedAt: '2026-10-27T00:00:00Z',
  author: { login: 'jwloka' }, headRefOid: 'abc1234', mergedAt: null,
  mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: null,
})));
// `makeStubsRateAware` seeds a `basis=actual` line per bucket before the run;
// only the lines the run itself appended (`basis=unknown`, no live rate read)
// count the pages this slice derives.
const spentSum = (stubs: { dir?: any; callsFile?: string; budgetHome?: string; ghArgv?: string; bbArgv?: string; }, bucket: string) =>
  recordOf(stubs)
    .filter((r) => r.bucket === bucket && r.basis === 'unknown')
    .reduce((sum, r) => sum + Number(r.spent), 0);

for (const [rows, expected] of [[0, 1], [99, 1], [100, 1], [101, 2], [250, 3], [500, 5]]) {
  test(`host: pr-list --limit 500 with ${rows} rows sums spent to ${expected} (plain arm)`, () => {
    const stubs = makeStubsRateAware({ graphqlJson: ghRows(rows) });
    run(['pr-list', '--limit', '500'], { env: { PLOT_HOST: 'github' }, stubs });
    assert.equal(spentSum(stubs, 'graphql'), expected,
      `record was:\n${JSON.stringify(recordOf(stubs), null, 2)}`);
  });
}

test('host: pr-list --limit 150, 150 rows sums spent to 2', () => {
  const stubs = makeStubsRateAware({ graphqlJson: ghRows(150) });
  run(['pr-list', '--limit', '150'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(spentSum(stubs, 'graphql'), 2);
});

for (const [rows, expected] of [[100, 1], [101, 2], [250, 3]]) {
  test(`host: pr-list --rich --limit 500 with ${rows} rows sums spent to ${expected} (rich arm)`, () => {
    const stubs = makeStubsRateAware({ graphqlJson: ghRows(rows) });
    run(['pr-list', '--rich', '--limit', '500'], { env: { PLOT_HOST: 'github' }, stubs });
    assert.equal(spentSum(stubs, 'graphql'), expected);
  });

  test(`host: pr-list --rich --limit 500 with ${rows} rows through the Jenkins arm sums spent to ${expected}`, () => {
    const repo = makeJenkinsRepo();
    const hostStubs = makeStubsRateAware({ graphqlJson: ghRows(rows) });
    const jen = makeJenStub({ jobsJson: '[]' });
    const budgetHome = path.join(trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-jenbudget-'))), 'budget-home');
    runJenkins(['pr-list', '--rich', '--limit', '500'],
      { repo, hostStubs, jen, extraEnv: { PLOT_BUDGET_HOME: budgetHome, PLOT_BUDGET_ACCOUNT: BUDGET_ACCOUNT } });
    assert.equal(spentSum({ budgetHome }, 'graphql'), expected,
      'the Jenkins arm must stay wired to the same helper the plain and rich arms use');
  });
}

test('host: pr-list --rich-open sums pages(open) + pages(all)', () => {
  // A parent that double-counts, or a child that records nothing, both fail
  // this: 101 open rows (2 pages) + 250 all rows (3 pages) must sum to 5, and
  // the parent process itself (`--rich-open`) must record nothing of its own
  // — counting happens at the leaf, the two children `pr-list` spawns.
  const stub = makeSplitGhStub({ open: ghRows(101), all: ghRows(250) });
  run(['pr-list', '--rich-open', '--state', 'all', '--limit', '1000'],
    { env: { PLOT_HOST: 'github' }, stubs: stub });
  assert.equal(spentSum(stub, 'graphql'), 2 + 3,
    `record was:\n${JSON.stringify(recordOf(stub), null, 2)}`);
});

test('host: a failed pr-list records 1, a floor rather than the true spend', () => {
  // THE KNOWN LIMIT. A listing that fails partway has spent requests the
  // adapter cannot see — `gh` prints no page count on a failure either — so
  // the record under-counts here. This is a floor, not a fix.
  const stubs = makeStubs({ ghFail: 'HTTP 500: Internal Server Error' });
  const res = runAllowFail(['pr-list', '--limit', '500'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.notEqual(res.code, 0, 'the call failed');
  assert.equal(spentSum(stubs, 'graphql'), 1, 'a floor: one process recorded, no pages derivable from no rows');
});

test('host: GitHub issue-list, 250 rows sums spent to 3 (the sum, not three lines)', () => {
  // Catches a refactor that changes the total while still writing three
  // lines, or one line, of the wrong shape. `makeStubs` (not the rate-aware
  // stub) answers any gh argv with the same JSON, which is what `gh issue
  // list` needs here — `makeStubsRateAware` only recognises `pr`/`api`.
  const stubs = makeStubs({
    ghJson: JSON.stringify(Array.from({ length: 250 }, (_, i) => ({
      number: 1000 - i, title: `Issue ${1000 - i}`, url: `https://example.test/issues/${1000 - i}`,
      createdAt: '2026-10-27T00:00:00Z', assignees: [],
    }))),
  });
  run(['issue-list'], { env: { PLOT_HOST: 'github', ...budgetEnvFor(stubs) }, stubs });
  assert.equal(spentSum(stubs, 'graphql'), 3,
    `record was:\n${JSON.stringify(recordOf(stubs), null, 2)}`);
});

test('host: Bitbucket pr-list walking 3 pages writes one bitbucket line per bb() call, each spent 1', () => {
  // BITBUCKET DOES NOT CHANGE. `_bb_paged_walk` already runs one `bb … api`
  // per page through the `bb()` wrapper, so a 3-page walk already records
  // three lines — one per page, never folded into a derived-pages line the
  // way the GitHub arms now are. Pinned here so a future change to the
  // shared helper cannot silently fold these into one line. The identity
  // check reads `bb --version` through `command bb`, which records no line, so
  // the record holds the three page lines and nothing else.
  const pages = [
    Array.from({ length: 50 }, (_, i) => restPr(900 - i, `feature/pr-${900 - i}`, 'OPEN')),
    Array.from({ length: 50 }, (_, i) => restPr(850 - i, `feature/pr-${850 - i}`, 'OPEN')),
    Array.from({ length: 10 }, (_, i) => restPr(800 - i, `feature/pr-${800 - i}`, 'OPEN')),
  ];
  const bb = makeSweepBbStub({ prs: { [stateListingKey('OPEN')]: { pages } } });
  run(['pr-list', '--state', 'open', '--limit', '200'],
    { env: { PLOT_HOST: 'bitbucket', ...budgetEnvFor(bb) }, stubs: bb });
  const lines = recordOf(bb).filter((r) => r.connector === 'bitbucket');
  const listingCalls = callsOf(bb.callsFile).filter((c) => c.startsWith('api ')).length;
  assert.equal(listingCalls, 3, 'the walk itself made exactly 3 page requests');
  assert.equal(lines.length, listingCalls,
    `record was:\n${JSON.stringify(recordOf(bb), null, 2)}`);
  assert.ok(lines.every((r) => r.spent === '1'), 'each bb() call is its own request, spent 1');
});

test('host: a spent GraphQL bucket does not stop a REST call', () => {
  // THE DONE-WHEN, WORDED AS THE PLAN WORDS IT. The two are budgeted by name,
  // so the board keeps answering from the pool with 4990 left instead of
  // pausing on the one with 0.
  const stubs = makeStubsRateAware({
    graphqlRemaining: 0,
    coreRemaining: 4990,
    restJson: REST_PR,
  });
  const out = JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(out.state, 'OPEN', 'the REST pool answered while GraphQL was spent');
  const calls = callsOf(stubs.callsFile);
  assert.ok(calls.some((c) => c.startsWith('api repos/')), 'and it answered over REST');
});

test('host: a spent REST bucket does not stop a GraphQL call', () => {
  // AND THE REVERSE, which is the half a one-directional fix would miss.
  const stubs = makeStubsRateAware({
    graphqlRemaining: 4990,
    coreRemaining: 0,
    graphqlJson: JSON.stringify({
      number: 7, state: 'OPEN', isDraft: false, url: 'https://example.test/pr/7',
    }),
  });
  const out = JSON.parse(run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(out.state, 'OPEN');
  const calls = callsOf(stubs.callsFile);
  assert.ok(calls.some((c) => c.startsWith('pr view')), 'a spent core pool says nothing about graphql');
});

test('host: the gate answers from the headers, not from rate_limit', () => {
  // THE ASSERTION THE SLICE IS NAMED FOR. `X-RateLimit-Remaining: 0` on the
  // graphql bucket routes to REST, and `gh api rate_limit` says 5000 at that
  // exact moment — measured 2026-09-01 and reproduced 2026-09-02, three
  // readings running.
  //
  // The stub answers `rate_limit` with a FULL budget on purpose: an adapter
  // that still read that endpoint would take the cheap path and this test
  // would fail. That inversion is the whole point.
  const stubs = makeStubsRateAware({ graphqlRemaining: 0, coreRemaining: 5000, restJson: REST_PR });
  writeFileSync(
    path.join(stubs.budgetHome, 'budget.tsv'),
    `b1\tgithub\t${BUDGET_ACCOUNT}\tgraphql\t${Date.now()}\t1\t5000\t0\t-\tactual\n`,
  );
  run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs });
  const calls = callsOf(stubs.callsFile);
  assert.ok(calls.some((c) => c.startsWith('api repos/')), 'the header said 0, so REST answered');
  assert.ok(
    !calls.some((c) => c === 'api rate_limit'),
    'the endpoint that reported 5000 against a header of 0 is not asked at all',
  );
});

test('host: an empty record keeps the cheap path — unknown is not spent', () => {
  // #485'S RULE AT THE POINT WHERE IT BITES. A record with no graphql line yet
  // reports `unknown`, and reading that as exhausted would send every branch
  // down the ~186-call path forever, on a fresh checkout, for nothing.
  const stubs = makeStubsRateAware({
    graphqlJson: JSON.stringify({
      number: 7, state: 'OPEN', isDraft: false, url: 'https://example.test/pr/7',
    }),
  });
  writeFileSync(path.join(stubs.budgetHome, 'budget.tsv'), '');
  run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs });
  const calls = callsOf(stubs.callsFile);
  assert.ok(calls.some((c) => c.startsWith('pr view')), 'no reading is not an empty bucket');
  assert.ok(!calls.some((c) => c.startsWith('api repos/')), 'and must not take the expensive path');
});

test('host: a predicted reading may not close the gate', () => {
  // ONLY AN `actual` READING IS EVIDENCE A POOL IS EMPTY. A prediction is the
  // adapter's estimate of a CEILING and carries no spend against it, so a
  // `predicted 0` is not a measurement of exhaustion — taking the expensive
  // path on it would be routing on a guess.
  const stubs = makeStubsRateAware({
    graphqlJson: JSON.stringify({
      number: 7, state: 'OPEN', isDraft: false, url: 'https://example.test/pr/7',
    }),
  });
  writeFileSync(
    path.join(stubs.budgetHome, 'budget.tsv'),
    `b1\tgithub\t${BUDGET_ACCOUNT}\tgraphql\t${Date.now()}\t1\t5000\t0\t-\tpredicted\n`,
  );
  run(['pr-state', '7'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.ok(
    callsOf(stubs.callsFile).some((c) => c.startsWith('pr view')),
    'a guess must not route',
  );
});

test('host: spend-rate with no --bucket sums every bucket the account has', () => {
  // AN OMITTED `--bucket` MEANS EVERY BUCKET, which is what *what am I
  // spending?* asks — the question the board's cadence divides by. An account
  // spends both pools, so naming one would ignore the traffic on the other.
  const stubs = makeStubsRateAware({});
  const at = Date.now();
  writeFileSync(
    path.join(stubs.budgetHome, 'budget.tsv'),
    [
      `b1\tgithub\t${BUDGET_ACCOUNT}\tcore\t${at - 60000}\t1\t5000\t4990\t-\tactual`,
      `b1\tgithub\t${BUDGET_ACCOUNT}\tgraphql\t${at - 30000}\t1\t5000\t0\t-\tactual`,
      '',
    ].join('\n'),
  );
  const all = JSON.parse(run(['spend-rate'], { env: { PLOT_HOST: 'github' }, stubs }));
  assert.equal(all.spent, 2, 'both pools count toward what the account is spending');
  const one = JSON.parse(
    run(['spend-rate', '--bucket', 'graphql'], { env: { PLOT_HOST: 'github' }, stubs }),
  );
  assert.equal(one.spent, 1, 'a named bucket reports only its own');
  assert.equal(one.remaining, 0, 'and its own reading, which the sum cannot give');
});

test('host: an unreadable call does not erase the reading before it', () => {
  // MEASURED 2026-09-02 AGAINST THE LIVE HOST. `limit` harvested
  // `graphql 4391/5000 actual`, one `pr-state` followed — `gh pr view` is a
  // GraphQL wrapper that exposes no headers, so it records a spend and no
  // numbers — and the bucket then read `remaining: null`. Every `gh pr` call
  // writes such a line, so the routing gate would never again see a spent pool:
  // the exact blindness this slice removes, reintroduced from the other side.
  const stubs = makeStubsRateAware({ graphqlJson: '[]' });
  const at = Date.now();
  writeFileSync(
    path.join(stubs.budgetHome, 'budget.tsv'),
    [
      `b1\tgithub\t${BUDGET_ACCOUNT}\tgraphql\t${at - 2000}\t1\t5000\t0\t-\tactual`,
      `b1\tgithub\t${BUDGET_ACCOUNT}\tgraphql\t${at - 1000}\t1\t-\t-\t-\tunknown`,
      '',
    ].join('\n'),
  );
  const rate = JSON.parse(
    run(['spend-rate', '--bucket', 'graphql'], { env: { PLOT_HOST: 'github' }, stubs }),
  );
  assert.equal(rate.remaining, 0, 'the measurement survives a later call that reported nothing');
  assert.equal(rate.basis, 'actual');
  assert.equal(rate.spent, 2, 'and the unreadable call still counts as a spend');
});

// --- issue-status: THE ONE WRITE TO A TRACKER -------------------------------
//
// The amendment this op records. CLAUDE.md said *"The two issue ops READ and
// never write"* until the tracker got its own port; the sentence is amended
// rather than quietly broken, and what it now says is narrow: Plot writes a
// STATUS to the tracker it was told about, and writes nothing else. No ticket
// is created, none is closed, no comment, label or assignee is touched.
//
// JIRA ONLY, and exit 4 elsewhere — this adapter cannot be asked, which is
// neither a failure nor a silent success. The other vendor's projects surface
// is written by `plot-update-board.sh` under its own credentials, which is why
// the tracker port has two connectors rather than one arm with a branch.
//
// The stub here APPENDS rather than overwrites, because the op makes two calls:
// it looks the transition up before performing it, and both are worth asserting.

/**
 * A `curl` stub that answers a different body per call and appends its argv.
 *
 * @param bodies - one `{body, status}` per call, in order; the last repeats.
 */
function makeJiraSequenceStub(bodies: any[]) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-jira-seq-')));
  const argvFile = path.join(dir, 'curl.argv');
  const countFile = path.join(dir, 'curl.count');
  const encoded = bodies
    .map((b: { body: any; status: any; }) => `${Buffer.from(b.body ?? '{}', 'utf8').toString('base64')}:${b.status ?? 200}`)
    .join(' ');
  writeFileSync(
    path.join(dir, 'curl'),
    `#!/usr/bin/env bash
printf -- '--- call\\n' >> "${argvFile}"
printf '%s\\n' "$@" >> "${argvFile}"
n=0; [ -f "${countFile}" ] && n=$(cat "${countFile}")
printf '%s' "$((n + 1))" > "${countFile}"
set -- ${encoded}
shift "$n" 2>/dev/null || { while [ $# -gt 1 ]; do shift; done; }
[ $# -gt 0 ] || set -- "$(printf '%s' '{}' | base64):200"
printf '%s' "$(printf '%s' "\${1%%:*}" | base64 -d)"
printf '\\n%s' "\${1##*:}"
`,
  );
  chmodSync(path.join(dir, 'curl'), 0o755);
  return { dir, argvFile };
}

/** The issue read, with its transitions expanded, that Jira answers a lookup with. */
const JIRA_TRANSITIONS = JSON.stringify({
  fields: { status: { name: 'Ready for Design' } },
  transitions: [
    { id: '11', name: 'To Do', to: { name: 'To Do' } },
    { id: '21', name: 'Start Progress', to: { name: 'In Progress' } },
    { id: '31', name: 'Done', to: { name: 'Done' } },
  ],
});

test('host: issue-status transitions the issue and says it wrote', () => {
  const stub = makeJiraSequenceStub([
    { body: JIRA_TRANSITIONS },
    { body: '', status: 204 },
  ]);
  const res = runJira(['issue-status', 'PROJ-123', 'Done'], stub);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), 'written');

  const calls = readFileSync(stub.argvFile, 'utf8').split('--- call').filter(Boolean);
  assert.equal(calls.length, 2, 'the transition is looked up, then performed');
  // THE LOOKUP IS A READ. It must not carry a method or a body.
  for (const write of ['-X', '--request', '-d', '--data']) {
    assert.ok(!calls[0].split('\n').includes(write), `the lookup must not send ${write}`);
  }
  // The write names the id the lookup returned, not a guessed one.
  assert.match(calls[1], /^-X$/m);
  assert.match(calls[1], /^POST$/m);
  assert.match(calls[1], /"transition":\{"id":"31"\}/);
});

test('host: issue-status looks the transition id up rather than guessing it', () => {
  // IDS ARE PER WORKFLOW AND PER ISSUE. A hardcoded id writes a status to the
  // wrong column silently, and the same status name carries a different id in
  // the next project.
  const stub = makeJiraSequenceStub([
    { body: JSON.stringify({ transitions: [{ id: '907', name: 'Ship it', to: { name: 'Done' } }] }) },
    { body: '', status: 204 },
  ]);
  const res = runJira(['issue-status', 'PROJ-1', 'Done'], stub);
  assert.equal(res.status, 0, res.stderr);
  // Matched on the DESTINATION state, not only the transition's own name.
  const calls = readFileSync(stub.argvFile, 'utf8').split('--- call').filter(Boolean);
  assert.match(calls[1], /"id":"907"/);
});

test('host: issue-status prints the current status and the offered transitions where none matches', () => {
  // A REPEATED WRITE IS THE ORDINARY CASE, and Jira answers it by naming no
  // such transition. So does a status no transition reaches from here. The op
  // prints the facts that tell the two apart, and the connector tells them.
  const stub = makeJiraSequenceStub([{ body: JIRA_TRANSITIONS }]);
  const res = runJira(['issue-status', 'PROJ-123', 'Approving'], stub);
  assert.equal(res.status, 0, res.stderr);
  const [word, current, available] = res.stdout.trim().split('\t');
  assert.equal(word, 'no-match');
  assert.equal(current, 'Ready for Design');
  assert.equal(available, 'To Do, Start Progress, Done');
  const calls = readFileSync(stub.argvFile, 'utf8').split('--- call').filter(Boolean);
  assert.equal(calls.length, 1, 'one read answers both the transitions and the current status');
  assert.match(calls[0], /fields=status&expand=transitions/);
});

test('host: issue-status prints an empty current status where the read named none', () => {
  // ABSENT IS NOT FALSE. The empty field is the connector's to refuse.
  const stub = makeJiraSequenceStub([{ body: JSON.stringify({ transitions: [] }) }]);
  const res = runJira(['issue-status', 'PROJ-123', 'Done'], stub);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.replace(/\n$/, ''), 'no-match\t\t');
});

test('host: issue-status exits 4 where the declared tracker is not this one', () => {
  // NOT A FAILURE AND NOT A SILENT SUCCESS. This adapter cannot be asked, which
  // is the answer a repository tracking elsewhere is entitled to.
  const stub = makeJiraSequenceStub([{ body: JIRA_TRANSITIONS }]);
  const res = runJira(['issue-status', 'PROJ-1', 'Done'], stub, { PLOT_TRACKER: 'github-issues' });
  assert.equal(res.status, 4);
  assert.equal(res.stdout.trim(), '');
});

test('host: issue-status writes a status and nothing else', () => {
  // THE WRITE IS ONE FACT AND STAYS ONE. No comment endpoint, no assignee, no
  // label, no delete — a plan referencing an issue is Plot's record.
  const stub = makeJiraSequenceStub([{ body: JIRA_TRANSITIONS }, { body: '', status: 204 }]);
  runJira(['issue-status', 'PROJ-123', 'Done'], stub);
  const argv = readFileSync(stub.argvFile, 'utf8');
  for (const path_ of ['/comment', '/assignee', '/label', '/worklog', '/attachments']) {
    assert.ok(!argv.includes(path_), `issue-status must not reach ${path_}`);
  }
  for (const verb of ['PUT', 'DELETE', 'PATCH']) {
    assert.ok(!argv.split('\n').includes(verb), `issue-status must not send ${verb}`);
  }
});

test('host: issue-status reports a refused write as a failure, never as written', () => {
  // An auth gap, a permission the account lacks, a 5xx — all exit 3 with empty
  // stdout. A write that did not happen must never report that it did.
  const stub = makeJiraSequenceStub([
    { body: JIRA_TRANSITIONS },
    { body: '{"errorMessages":["You do not have permission"]}', status: 403 },
  ]);
  const res = runJira(['issue-status', 'PROJ-123', 'Done'], stub);
  assert.notEqual(res.status, 0);
  assert.equal(res.stdout.trim(), '');
});

test('host: issue-status reports a failed lookup as a failure, never as no-target', () => {
  // The lookup breaking and the workflow offering no such move are different
  // facts. Collapsing them would report an outage as a status already set.
  const stub = makeJiraSequenceStub([{ body: '{}', status: 500 }]);
  const res = runJira(['issue-status', 'PROJ-123', 'Done'], stub);
  assert.notEqual(res.status, 0);
  assert.equal(res.stdout.trim(), '');
});

// ---------------------------------------------------------------------------
// The credential is read where a repository keeps it.
//
// The refusal named JIRA_EMAIL and JIRA_API_TOKEN without ever looking where a
// repository puts them, so an operator holding working credentials — measured
// 2026-09-17, a 200 from /rest/api/3/myself with the same pair — was sent to
// create a second token.
//
// THE FIXTURE IS A REAL GIT REPOSITORY, because the lookup resolves the root
// with `git rev-parse --show-toplevel`. A bare temp directory would fall back to
// `.` and pass for the wrong reason.
// ---------------------------------------------------------------------------

/** A git repo whose `.env` holds whatever a test needs it to. */
function jiraEnvRepo(envBody: string|NodeJS.ArrayBufferView<ArrayBufferLike>|null) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-dotenv-')));
  execFileSync('git', ['init', '-q', '-b', 'main', '.'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 't@t'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 't'], { cwd: dir });
  if (envBody !== null) writeFileSync(path.join(dir, '.env'), envBody);
  return dir;
}

/**
 * Jira with the two credential variables ABSENT from the environment.
 *
 * Built by DELETING the keys rather than setting them empty: `${JIRA_EMAIL:-}`
 * reads both the same way, but the ledger and any future reader may not, and a
 * test that pins "unset" must not quietly pin "empty".
 */
function runJiraNoCreds(args: string[], stub: { dir: any; argvFile?: string; }, cwd: string, extraEnv = {}) {
  const env = { ...process.env, PATH: `${stub.dir}:${process.env.PATH}`, ...JIRA_ENV, ...extraEnv };
  delete env.JIRA_EMAIL;
  delete env.JIRA_API_TOKEN;
  return spawnSync('bash', [adapter, ...args], { encoding: 'utf8', cwd, env });
}

const DOTENV_TOKEN = 'tok-from-dotenv-s3cr3t';
const DOTENV_EMAIL = 'dotenv-user@acme.test';

test('host: an unset pair with a .env carrying both is used, and the source is named', () => {
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const dir = jiraEnvRepo(`JIRA_EMAIL=${DOTENV_EMAIL}\nJIRA_API_TOKEN=${DOTENV_TOKEN}\n`);
  const res = runJiraNoCreds(['issue-list'], stub, dir);
  assert.equal(res.status, 0, `the call must proceed (stderr: ${res.stderr})`);
  // NAMING THE SOURCE IS A REQUIREMENT, not a nicety: two tokens may exist, and
  // an operator debugging a 401 must be able to tell which one was used.
  assert.match(res.stderr, /read from \.env/,
    'a credential picked up silently is worse than one that announces itself');
  // And it really was used — the adapter passes it to curl's --user.
  const argv = readFileSync(stub.argvFile, 'utf8');
  assert.ok(argv.includes(`${DOTENV_EMAIL}:${DOTENV_TOKEN}`), 'the pair reaches --user');
});

test('host: the .env value appears in no output stream', () => {
  // A log line added later is exactly how such a value escapes, so the absence
  // is asserted rather than assumed from reading the code.
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const dir = jiraEnvRepo(`JIRA_EMAIL=${DOTENV_EMAIL}\nJIRA_API_TOKEN=${DOTENV_TOKEN}\n`);
  const res = runJiraNoCreds(['issue-list'], stub, dir);
  assert.ok(!res.stdout.includes(DOTENV_TOKEN), 'the token must not reach stdout');
  assert.ok(!res.stderr.includes(DOTENV_TOKEN), 'the token must not reach stderr');
  assert.ok(!res.stdout.includes(DOTENV_EMAIL), 'nor the email, which is half the credential');
  assert.ok(!res.stderr.includes(DOTENV_EMAIL));
});

test('host: the environment wins and the .env is not consulted', () => {
  // Behaviour byte-identical to today where both are set. Pinned by giving the
  // .env a DIFFERENT pair: if the file were read, curl would carry its values.
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const dir = jiraEnvRepo(`JIRA_EMAIL=${DOTENV_EMAIL}\nJIRA_API_TOKEN=${DOTENV_TOKEN}\n`);
  const res = spawnSync('bash', [adapter, 'issue-list'], {
    encoding: 'utf8', cwd: dir,
    env: { ...process.env, PATH: `${stub.dir}:${process.env.PATH}`, ...JIRA_ENV },
  });
  assert.equal(res.status, 0);
  const argv = readFileSync(stub.argvFile, 'utf8');
  assert.ok(argv.includes('me@acme.test:tok-secret'), 'the exported pair is what is used');
  assert.ok(!argv.includes(DOTENV_TOKEN), 'the file was not read');
  assert.doesNotMatch(res.stderr, /read from \.env/, 'and nothing claims it was');
});

test('host: no .env leaves the refusal exactly as it was', () => {
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJiraNoCreds(['issue-list'], stub, jiraEnvRepo(null));
  assert.equal(res.status, 3, 'an auth gap is a config error, never an empty inbox');
  assert.match(res.stderr, /Jira needs JIRA_EMAIL and JIRA_API_TOKEN in the environment/);
  assert.equal(res.stdout.trim(), '', 'and an unauthenticated Jira prints no list');
});

test('host: a .env carrying neither variable leaves the refusal unchanged', () => {
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const dir = jiraEnvRepo('SOMETHING_ELSE=1\n# a comment\n');
  const res = runJiraNoCreds(['issue-list'], stub, dir);
  assert.equal(res.status, 3);
  assert.match(res.stderr, /Jira needs JIRA_EMAIL and JIRA_API_TOKEN/);
});

test('host: half a credential in .env is refused, not partially adopted', () => {
  // Half a Basic pair authenticates nothing, so adopting the email alone would
  // turn today's honest refusal into a 401 further in — the exact failure this
  // change exists to remove.
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  for (const body of [`JIRA_EMAIL=${DOTENV_EMAIL}\n`, `JIRA_API_TOKEN=${DOTENV_TOKEN}\n`]) {
    const res = runJiraNoCreds(['issue-list'], stub, jiraEnvRepo(body));
    assert.equal(res.status, 3, `a lone variable must not be adopted: ${body.trim()}`);
    assert.doesNotMatch(res.stderr, /read from \.env/);
  }
});

test('host: the .env parse handles every shape the gate names', () => {
  // EVERY COMBINATION, not one of each. An earlier fixture held a quoted value
  // and a trailed value and never one that is BOTH — and quoted-and-trailed is
  // the case that broke two drafts of this parse: stripping quotes before
  // whitespace leaves ["tok"] intact, because the `"$` anchor misses, and a
  // quoted value reaching `curl -u` is the 401 this change removes.
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const shapes = [
    ['plain', `JIRA_EMAIL=${DOTENV_EMAIL}\nJIRA_API_TOKEN=${DOTENV_TOKEN}\n`],
    ['export-prefixed', `export JIRA_EMAIL=${DOTENV_EMAIL}\nexport JIRA_API_TOKEN=${DOTENV_TOKEN}\n`],
    ['double-quoted', `JIRA_EMAIL="${DOTENV_EMAIL}"\nJIRA_API_TOKEN="${DOTENV_TOKEN}"\n`],
    ['single-quoted', `JIRA_EMAIL='${DOTENV_EMAIL}'\nJIRA_API_TOKEN='${DOTENV_TOKEN}'\n`],
    ['trailing-whitespace', `JIRA_EMAIL=${DOTENV_EMAIL}   \nJIRA_API_TOKEN=${DOTENV_TOKEN}   \n`],
    ['quoted AND trailed', `JIRA_EMAIL="${DOTENV_EMAIL}"  \nJIRA_API_TOKEN="${DOTENV_TOKEN}"   \n`],
    ['leading indentation', `  JIRA_EMAIL=${DOTENV_EMAIL}\n  export JIRA_API_TOKEN=${DOTENV_TOKEN}\n`],
    // The file's OTHER lines must not derail the read: an unquoted JSON object
    // is what aborted `set -a; . ./.env` in zsh, and a `=` or `#` inside a
    // neighbouring value must not be treated as structure.
    ['beside unquoted JSON', `CFG={"json":"unquoted"}\nJIRA_EMAIL=${DOTENV_EMAIL}\nJIRA_API_TOKEN=${DOTENV_TOKEN}\n`],
    ['beside = and # values', `A=has=equals\nB=with#hash\nEMPTY=\n\n# comment\nJIRA_EMAIL=${DOTENV_EMAIL}\nJIRA_API_TOKEN=${DOTENV_TOKEN}\n`],
  ];
  for (const [label, body] of shapes) {
    const res = runJiraNoCreds(['issue-list'], stub, jiraEnvRepo(body));
    assert.equal(res.status, 0, `${label} must parse (stderr: ${res.stderr})`);
    const argv = readFileSync(stub.argvFile, 'utf8');
    assert.ok(argv.includes(`${DOTENV_EMAIL}:${DOTENV_TOKEN}`),
      `${label}: the value must reach --user stripped of quotes and whitespace`);
  }
});

test('host: a name that merely starts the wanted one is not read', () => {
  // `JIRA_EMAIL_BACKUP=` must not answer for `JIRA_EMAIL`. The `=` in the sed
  // pattern is what anchors it, and a fixture proves the anchor rather than the
  // intention.
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const dir = jiraEnvRepo(`JIRA_EMAIL_BACKUP=wrong@acme.test\nJIRA_API_TOKEN_OLD=wrong-tok\n`);
  const res = runJiraNoCreds(['issue-list'], stub, dir);
  assert.equal(res.status, 3, 'a prefix match is not a match');
});

test('host: nothing but the two named variables is imported', () => {
  // The read is per-variable and evaluates nothing — never `source`, which
  // would pull in every unrelated name in the file. Pinned by a .env whose
  // other entry would change the adapter's behaviour if it were imported.
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const dir = jiraEnvRepo(
    `PLOT_TRACKER=jira https://WRONG.atlassian.net\nJIRA_EMAIL=${DOTENV_EMAIL}\nJIRA_API_TOKEN=${DOTENV_TOKEN}\n`);
  const res = runJiraNoCreds(['issue-list'], stub, dir);
  assert.equal(res.status, 0);
  const argv = readFileSync(stub.argvFile, 'utf8');
  assert.ok(!argv.includes('WRONG.atlassian.net'), 'an unrelated variable must not be imported');
  assert.ok(argv.includes('acme.atlassian.net'), 'the environment still decides the base URL');
});

// --- a worktree with no .env of its own falls back to the main checkout's ---

// `.env` is untracked, so a `git worktree add` checkout never has one of its
// own — only the main checkout does. `jiraWorktreeRepo` builds exactly that
// shape: a main checkout optionally carrying `.env`, and a worktree off it
// optionally carrying its own.
function jiraWorktreeRepo({ mainEnv = null, worktreeEnv = null } = {}) {
  const main = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-dotenv-main-')));
  execFileSync('git', ['init', '-q', '-b', 'main', '.'], { cwd: main });
  execFileSync('git', ['config', 'user.email', 't@t'], { cwd: main });
  execFileSync('git', ['config', 'user.name', 't'], { cwd: main });
  writeFileSync(path.join(main, 'seed.txt'), 'seed\n');
  execFileSync('git', ['add', 'seed.txt'], { cwd: main });
  execFileSync('git', ['commit', '-q', '-m', 'seed'], { cwd: main });
  if (mainEnv !== null) writeFileSync(path.join(main, '.env'), mainEnv);

  const worktreesParent = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-dotenv-wt-parent-')));
  const worktree = path.join(worktreesParent, 'wt');
  execFileSync('git', ['worktree', 'add', '-q', '-b', 'wt-branch', worktree, 'main'], { cwd: main });
  if (worktreeEnv !== null) writeFileSync(path.join(worktree, '.env'), worktreeEnv);

  return { main, worktree };
}

test('host: a worktree with no .env reads the main checkout\'s, and the source is named', () => {
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const { worktree } = jiraWorktreeRepo({ mainEnv: `JIRA_EMAIL=${DOTENV_EMAIL}\nJIRA_API_TOKEN=${DOTENV_TOKEN}\n` });
  const res = runJiraNoCreds(['issue-list'], stub, worktree);
  assert.equal(res.status, 0, `the call must proceed (stderr: ${res.stderr})`);
  const argv = readFileSync(stub.argvFile, 'utf8');
  assert.ok(argv.includes(`${DOTENV_EMAIL}:${DOTENV_TOKEN}`), 'the main checkout\'s pair reaches --user');
  assert.match(res.stderr, /read from the main checkout's \.env/,
    'an operator debugging a stale-credential 401 must be able to tell which file was read');
});

test('host: the worktree\'s own .env wins over the main checkout\'s', () => {
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const worktreeEmail = 'worktree-user@acme.test';
  const worktreeToken = 'tok-from-worktree';
  const { worktree } = jiraWorktreeRepo({
    mainEnv: `JIRA_EMAIL=${DOTENV_EMAIL}\nJIRA_API_TOKEN=${DOTENV_TOKEN}\n`,
    worktreeEnv: `JIRA_EMAIL=${worktreeEmail}\nJIRA_API_TOKEN=${worktreeToken}\n`,
  });
  const res = runJiraNoCreds(['issue-list'], stub, worktree);
  assert.equal(res.status, 0, `the call must proceed (stderr: ${res.stderr})`);
  const argv = readFileSync(stub.argvFile, 'utf8');
  assert.ok(argv.includes(`${worktreeEmail}:${worktreeToken}`), 'the worktree\'s own pair wins');
  assert.ok(!argv.includes(DOTENV_TOKEN), 'the main checkout\'s .env was not read');
  assert.match(res.stderr, /read from \.env/);
  assert.doesNotMatch(res.stderr, /read from the main checkout's \.env/);
});

test('host: neither the worktree nor the main checkout has a credential — the refusal is unchanged', () => {
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const { worktree } = jiraWorktreeRepo();
  const res = runJiraNoCreds(['issue-list'], stub, worktree);
  assert.equal(res.status, 3, 'an auth gap is a config error, never an empty inbox');
  assert.match(res.stderr, /Jira needs JIRA_EMAIL and JIRA_API_TOKEN in the environment/);
  assert.equal(res.stdout.trim(), '');
});

// --- the ledger, which is what the widening owns -----------------------------

// THESE THREE CASES NAME `PLOT_BUDGET_HOME` BESIDE `HOME`, and must.
// `plot-budget.sh:74` reads `${PLOT_BUDGET_HOME:-}` FIRST and falls back to
// `$HOME/.plot/state`, so `HOME` alone decides where the record lands only while
// nothing exports the override. `scripts/owned-run.sh` now exports one for the
// whole run, which is what keeps a suite out of the operator's real ledger — so
// a case that sets `HOME` and then reads the ledger under it must say which
// ledger it means.
test('host: the budget ledger records no email, and reads it from the file', () => {
  // THE GATE READS THE LEDGER, not the code. Every other gate here reads what
  // the adapter PRINTS, and what it WRITES is the half that was missed — a
  // reading of stdout and stderr says nothing about a file.
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const dir = jiraEnvRepo(`JIRA_EMAIL=${DOTENV_EMAIL}\nJIRA_API_TOKEN=${DOTENV_TOKEN}\n`);
  const home = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-ledger-')));
  const res = runJiraNoCreds(['issue-list'], stub, dir, { HOME: home, PLOT_BUDGET_HOME: path.join(home, '.plot', 'state'), PLOT_BUDGET_OFF: '' });
  assert.equal(res.status, 0, `the call must proceed (stderr: ${res.stderr})`);

  const ledger = path.join(home, '.plot', 'state', 'budget.tsv');
  assert.ok(existsSync(ledger), 'the call is recorded');
  const text = readFileSync(ledger, 'utf8');
  assert.ok(text.includes('\tjira\t'), 'as a jira line');
  assert.ok(!text.includes(DOTENV_EMAIL),
    `the email is half a Basic credential and must not persist:\n${text}`);
});

test('host: two accounts stay distinguishable in the ledger', () => {
  // THE ACCOUNT IS A MATCH KEY, NOT A LABEL — `plot-budget.sh:250` is
  // `if ($2 != want_c || $3 != want_a) next`, and `spend-rate` publishes it. A
  // CONSTANT redaction would merge distinct accounts' rate windows, and one
  // machine's ledger holds three. So the redaction must be one-to-one.
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const home = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-ledger2-')));
  const accountsFor = (email: string) => {
    const dir = jiraEnvRepo(`JIRA_EMAIL=${email}\nJIRA_API_TOKEN=${DOTENV_TOKEN}\n`);
    runJiraNoCreds(['issue-list'], stub, dir, { HOME: home, PLOT_BUDGET_HOME: path.join(home, '.plot', 'state'), PLOT_BUDGET_OFF: '' });
  };
  accountsFor('one@acme.test');
  accountsFor('two@acme.test');
  const lines = readFileSync(path.join(home, '.plot', 'state', 'budget.tsv'), 'utf8')
    .split('\n').filter((l) => l.includes('\tjira\t'));
  const accounts = new Set(lines.map((l) => l.split('\t')[2]));
  assert.equal(accounts.size, 2, `two accounts must key differently, got: ${[...accounts]}`);
  for (const a of accounts) {
    assert.ok(!a.includes('@'), `a ledger account carries no address: ${a}`);
  }
});

test('host: the same account keys the same way across calls', () => {
  // A key that changed per call would defeat the rate window as surely as a
  // constant would merge it — `sameKey` matches on this field.
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const home = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-ledger3-')));
  const dir = jiraEnvRepo(`JIRA_EMAIL=${DOTENV_EMAIL}\nJIRA_API_TOKEN=${DOTENV_TOKEN}\n`);
  runJiraNoCreds(['issue-list'], stub, dir, { HOME: home, PLOT_BUDGET_HOME: path.join(home, '.plot', 'state'), PLOT_BUDGET_OFF: '' });
  runJiraNoCreds(['issue-list'], stub, dir, { HOME: home, PLOT_BUDGET_HOME: path.join(home, '.plot', 'state'), PLOT_BUDGET_OFF: '' });
  const lines = readFileSync(path.join(home, '.plot', 'state', 'budget.tsv'), 'utf8')
    .split('\n').filter((l) => l.includes('\tjira\t'));
  assert.equal(lines.length, 2, 'both calls recorded');
  assert.equal(lines[0].split('\t')[2], lines[1].split('\t')[2], 'and under one stable key');
});

// --- the per-branch sweep (#333) --------------------------------------------
//
// A `bb` stub that serves the REST endpoint rather than `bb pr list`, and
// REFUSES the listing outright. That refusal is the point: a fix that widened
// the page instead of asking per branch would call `pr list` and this stub
// would fail it, so the tests below cannot pass by accident.
//
// `prs` maps a branch name to the pull requests it has, in the endpoint's own
// envelope shape. A branch absent from the map answers `size: 0` — an honest
// absence — and a branch named in `fail` refuses with a chosen message and code.
//
// A `prs` VALUE MAY NAME SEVERAL PAGES, for the `next`-walk this stub now
// has to simulate: `[rows]` (a plain array, every existing caller's shape)
// serves one page with no `next`; `{pages: [rowsA, rowsB, ...]}` serves each
// array in order, each page's `next` pointing at a synthetic path this same
// stub recognises and the walk strips `$BB_API_BASE` off of, and `{pages,
// failAt}` fails page `failAt` (1-based) instead of serving it, so a test can
// prove the walk propagates page 2+'s raw error with nothing partial printed.
//
// EACH PAYLOAD IS WRITTEN TO A FILE AND `cat`ed, NEVER EMBEDDED AS A TOKEN.
// Linux caps a single argument at `MAX_ARG_STRLEN` (128 KB) and macOS does not,
// so the 886-row payload the cost test needs — 148 KB once quoted — ran here
// and produced ZERO rows on CI, with the call count still correct because the
// calls were made and only their output was lost. Measured 2026-09-20 against
// run 35533420716. A file has no such ceiling and the stub stays one process.
function makeSweepBbStub({ prs = {}, fail = {} } = {}) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-sweep-')));
  const callsFile = path.join(dir, 'bb.calls');
  const nextPathFor = (key: string, page: any) => `/repositories/{ws}/{repo}/pullrequests/page-${Buffer.from(key).toString('hex').slice(0, 24)}-${page}`;
  const payloadFor = (key: string, page: any, rows: string|any[], next: string|null) => {
    const f = path.join(dir, `payload-${Buffer.from(key).toString('hex').slice(0, 40)}-${page}.json`);
    // `page` is part of Bitbucket's real envelope (see `envelopeNextFor`'s doc
    // comment) and is the three-way envelope test's gate: a payload missing it
    // reads as `unknown`, never as a proven `next`-absence. Omitting it here
    // made every multi-page fixture in this file read as unknown regardless of
    // its own `next`, which happened to match the old (buggy) "0" default on
    // exhaustion but breaks once that default is read from the envelope.
    writeFileSync(f, JSON.stringify({ size: rows.length, page, values: rows, ...(next ? { next: `https://api.bitbucket.org/2.0${next}` } : {}) }));
    return f;
  };
  // One `if` arm per page of every multi-page key, keyed by the exact
  // synthetic `next` path so the real `next`-walk — not a substring match on
  // the first page's key — is what reaches page 2+.
  const pageArms: any[] = [];
  const firstArms: any[] = [];
  for (const [key, spec] of Object.entries(prs)) {
    const { pages, failAt } = Array.isArray(spec) ? { pages: [spec] } : spec;
    pages.forEach((rows: any, i: number) => {
      const page = i + 1;
      const isLast = page === pages.length;
      const next = isLast ? null : nextPathFor(key, page + 1);
      if (failAt === page) {
        const arm = `if [[ "$path" == *${JSON.stringify(page === 1 ? key : nextPathFor(key, page))}* ]]; then echo ${JSON.stringify(spec.said ?? 'error: HTTP 500 — server error')} >&2; exit ${spec.code ?? 1}; fi`;
        (page === 1 ? firstArms : pageArms).push(arm);
        return;
      }
      const f = payloadFor(key, page, rows, next);
      const arm = `if [[ "$path" == *${JSON.stringify(page === 1 ? key : nextPathFor(key, page))}* ]]; then cat ${JSON.stringify(f)}; exit 0; fi`;
      (page === 1 ? firstArms : pageArms).push(arm);
    });
  }
  const body = `#!/usr/bin/env bash
if [[ "$*" == *"--version"* ]]; then echo "bb version 1.9.0"; exit 0; fi
if [[ "$*" == *"--help"* ]]; then echo "bb pr list help"; exit 0; fi
printf '%s\\n' "$*" >> ${JSON.stringify(callsFile)}
# THE LISTING IS REFUSED. A sweep must never reach for it.
if [ "$1" != "api" ]; then echo "stub: bb pr list must not be called on a sweep" >&2; exit 9; fi
path="$2"
${Object.entries(fail).map(([frag, v]) =>
  `if [[ "$path" == *${JSON.stringify(frag)}* ]]; then echo ${JSON.stringify(v.said ?? 'error: HTTP 500')} >&2; exit ${v.code ?? 1}; fi`).join('\n')}
${pageArms.join('\n')}
${firstArms.join('\n')}
printf '%s' '{"size":0,"values":[]}'
`;
  writeFileSync(path.join(dir, 'bb'), body);
  chmodSync(path.join(dir, 'bb'), 0o755);
  return { dir, callsFile };
}

// One REST pull request object, in the shape the endpoint returns. The field
// names are Bitbucket's, not the adapter's — the whole point of the `--rich`
// question the plan called its decisive risk is that these six map onto what
// the arm emits.
const restPr = (id: number, branch: string, state = 'MERGED') => ({
  id, title: `PR ${id}`, state,
  source: { branch: { name: branch } },
  draft: false,
  links: { html: { href: `https://bitbucket.org/x/${id}` } },
  // BITBUCKET'S OWN SPELLING, which the arm renames to `updatedAt`. Carried on
  // the fixture so the rename is asserted rather than assumed: a row reaching
  // the store under Bitbucket's name would leave the watermark permanently
  // null, and the store would be unadvanceable for a reason nothing reported.
  updated_on: `2026-09-20T12:00:0${id % 10}+00:00`,
  // Bitbucket's user object as bb 1.9.0 returns it, measured 2026-09-25: no
  // username, and `nickname` is the one handle field.
  author: { display_name: 'Pat Example', nickname: 'pexample', account_id: '557058:x', uuid: '{u}' },
});

const sweepCalls = (f: PathOrFileDescriptor) => readFileSync(f, 'utf8').trim().split('\n').filter(Boolean);
const sweepComplete = (stderr: string) => /pr-list sweep complete/.test(stderr);

test('host: a branch whose merged PR is older than the first page is found', () => {
  // THE MEASURED CASE, and the assertion a fix that merely widens the page
  // fails. On `quatico/quaweb-website` the repository holds 886 merged pull
  // requests and `bb pr list` returns 50; PR 902 on
  // `feature/ki-anwendungen-unter-angebote` is one of the 836 a listing cannot
  // reach, and the endpoint answers `size: 1 | values: 1 | ids: 902` for it in
  // one call. The stub refuses `bb pr list` entirely, so a page-widening fix
  // cannot pass this.
  const branch = 'feature/ki-anwendungen-unter-angebote';
  const bb = makeSweepBbStub({ prs: { [`%22%29%20AND%20source.branch.name=%22feature%2Fki`]: [restPr(902, branch)] } });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '1000', '--rich',
    '--branch', branch, '--branch', 'feature/no-pr-here'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const rows = res.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(rows.length, 1, 'exactly the one branch that has a PR emits a row');
  assert.equal(rows[0].number, 902, 'PR 902 — invisible to a listing — is found');
  assert.equal(rows[0].head, branch, 'the row is keyed by the branch the join indexes on');
  assert.equal(rows[0].state, 'MERGED');
});

test('host: the sweep request path carries its leading slash', () => {
  // `bb api` concatenates "${BB_API}${path}", so a path without the leading
  // slash yields `…/2.0repositories/…` and an HTTP 403 that reads exactly like
  // a missing scope. A previous plan was rejected for inferring a scope problem
  // from this symptom, so the slash is pinned rather than trusted.
  const bb = makeSweepBbStub();
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--rich', '--branch', 'x'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const calls = sweepCalls(bb.callsFile);
  assert.equal(calls.length, 1, 'one state, one branch, one call');
  assert.match(calls[0], /^api \/repositories\//,
    'the path starts with a slash — without it this is a 403 that reads as a scope error');
});

test('host: the sweep encodes a branch name that contains a slash', () => {
  // `feature/x` is the ordinary shape here. An unencoded `/` inside the `q=`
  // value ends the filter early, so the query would ask about `feature` and
  // answer about the wrong branch — or about none at all.
  const bb = makeSweepBbStub();
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--rich',
    '--branch', 'feature/ki-anwendungen-unter-angebote'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const call = sweepCalls(bb.callsFile)[0];
  assert.match(call, /feature%2Fki-anwendungen-unter-angebote/, 'the slash is percent-encoded');
  assert.ok(!/name=%22feature\//.test(call), 'no raw slash survives inside the q= value');
  assert.match(call, /%20AND%20/, 'the space between the two filter terms is encoded too');
});

test('host: a branch name cannot break out of the q= filter', () => {
  // A `"` inside a branch name would close the filter's quoted value early, the
  // same class of defect as the unencoded slash but against the QUERY GRAMMAR
  // rather than the URL — and a branch name is free text. Encoded to %22, so the
  // filter still reads one value and the host is asked about a branch that
  // simply does not exist.
  const bb = makeSweepBbStub();
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--rich',
    '--branch', 'weird"name'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const call = sweepCalls(bb.callsFile)[0];
  assert.match(call, /weird%22name/, 'the quote is encoded, not passed through');
  assert.ok(!/name="/.test(call), 'no raw quote reaches the request line');
  // WHAT THIS DOES AND DOES NOT BUY. Encoding keeps the quote inert as a URL
  // character; Bitbucket still decodes `q=` before parsing it, so a name
  // genuinely containing one yields a malformed filter the host REFUSES. That
  // is the safe direction and the one the sweep already handles: a refused
  // query fails its state, no completeness is claimed, and nothing is answered
  // about the wrong branch. `git check-ref-format` forbids `"` in a ref name,
  // so this is unreachable through git and pinned against a future caller that
  // passes a name from somewhere else.
});

test('host: an honest absence is a complete answer, not a failure', () => {
  // `size: 0` means this branch has no pull request in this state — an EXACT
  // answer, and the distinction `plot-fleet-scan.sh:876` protects. The sweep
  // exits 0, emits no row for that branch, and still states its completeness:
  // an answer of "none" is an answer.
  const bb = makeSweepBbStub();
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '1000', '--rich',
    '--branch', 'a', '--branch', 'b'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, 'an empty answer is not an error');
  assert.equal(res.stdout.trim(), '', 'no branch had a PR, so no row is emitted');
  assert.ok(sweepComplete(res.stderr), 'a sweep that answered for every branch says so');
});

test('host: a refused sweep is distinguishable from an empty one', () => {
  // The other half, and one without the other passes a fix that reads every
  // outage as "no PR". The query for one branch refuses; one request carries
  // every state for a branch, so no state answered whole, the exit code is the
  // failure's own, no row is printed and the completeness claim is WITHHELD —
  // absence is not derivable for a branch whose query never ran.
  const bb = makeSweepBbStub({
    prs: { '%22%29%20AND%20source.branch.name=%22live': [restPr(5, 'live', 'OPEN')] },
    fail: { 'source.branch.name=%22other': { said: 'error: HTTP 500 — server error', code: 1 } },
  });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '1000', '--rich',
    '--branch', 'live', '--branch', 'other'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.notEqual(res.status, 0, 'a refused sweep never exits 0');
  assert.notEqual(res.status, 7, 'one request per branch answers whole or not at all');
  assert.equal(res.stdout.trim(), '', 'no row of a partial sweep is printed');
  assert.ok(!sweepComplete(res.stderr), 'a refused sweep makes NO completeness claim');
  assert.match(res.stderr, /no state answered/);
});

test('host: a totally refused sweep keeps the failure code, never the partial one', () => {
  // A genuine outage must never read as a partial page. Every state refuses, so
  // the code is the failure's own — `pr_list_failed`'s 3 for an unclassified
  // failure — and nothing is claimed.
  const bb = makeSweepBbStub({ fail: { pullrequests: { said: 'error: HTTP 403 — Forbidden', code: 1 } } });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '1000', '--rich',
    '--branch', 'a'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 3, 'a total outage keeps the code it has always had');
  assert.equal(res.stdout.trim(), '', 'a failed sweep prints no rows');
  assert.ok(!sweepComplete(res.stderr), 'and makes no completeness claim');
  assert.match(res.stderr, /no state answered/, 'it says this is not a partial answer');
});

test('host: the host failure text survives the sweep and is classified once', () => {
  // A throttled host must reach the caller as THROTTLED, and the classification
  // must happen exactly once. Measured while building this: classifying inside
  // the per-branch query AND again around the sweep made the second pass read
  // the first pass's prose, and an `HTTP 429` became "the host failed the
  // request and said nothing" — the reader sent to check a login that was fine.
  const bb = makeSweepBbStub({
    fail: { pullrequests: { said: 'error: HTTP 429 — Rate limit for this resource has been exceeded', code: 1 } },
  });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--limit', '1000', '--rich',
    '--branch', 'a'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 6, 'a burst refusal keeps its own exit code through the sweep');
  assert.match(res.stderr, /Rate limit for this resource has been exceeded/,
    "the host's own sentence reaches the reader, not a re-classification of it");
});

test('host: sweep calls are proportional to tracked branches, not to PR history', () => {
  // THE COST PROPERTY, stated with both measured numbers. The repository holds
  // 886 merged pull requests and the board tracks 11 branches; the sweep makes
  // one call per branch, with every state in it, and NOT ONE MORE, so its cost
  // is constant in pull request count. A fix that is correct and still scales
  // with PR history fails here: the stub serves 886 merged PRs and the call
  // count stays 11.
  const eleven = Array.from({ length: 11 }, (_, i) => `feature/branch-${i}`);
  // Every one of the 886 lives on one branch, so a listing would return them all.
  const many = Array.from({ length: 886 }, (_, i) => restPr(1000 + i, eleven[0]));
  const bb = makeSweepBbStub({ prs: { '%22%29%20AND%20source.branch.name=%22feature%2Fbranch-0': many } });
  const args = ['pr-list', '--state', 'all', '--limit', '1000', '--rich'];
  for (const b of eleven) args.push('--branch', b);
  const res = spawnSync('bash', [adapter, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const calls = sweepCalls(bb.callsFile);
  assert.equal(calls.length, 11, '11 branches = 11 calls, whatever the PR history holds');
  assert.equal(res.stdout.trim().split('\n').filter(Boolean).length, 886,
    'and every row the host had for a tracked branch is served');
});

test('host: a payload larger than one argv slot still reaches stdout', () => {
  // A REAL DEFECT, AND THE WORST SHAPE IT COULD TAKE. The sweep first joined its
  // per-branch answers with `jq --argjson add "$payload"`, which hands a whole
  // branch's rows to `jq` through argv — and Linux caps ONE argument at
  // `MAX_ARG_STRLEN` (128 KB) where macOS has no ceiling at all.
  //
  // Measured 2026-09-20 in a Debian container: a branch carrying 886 merged
  // pull requests is a 147 KB payload, `jq` died with "Argument list too long",
  // the accumulator came back empty, and the sweep exited 0 while printing NO
  // ROWS and still stating its completeness. A confident "no pull requests"
  // over a branch that had 886 — the fabricated verdict this whole slice exists
  // to remove, rebuilt one layer inside the fix. It passed on macOS and failed
  // only where CI and every board actually run.
  //
  // The answers are spooled to a file and joined once instead. This pins the
  // SIZE rather than the mechanism: a future accumulator that reintroduces an
  // argv hop fails here regardless of how it spells it.
  const branch = 'feature/huge';
  const key = '%22%29%20AND%20source.branch.name=%22feature%2Fhuge';
  // Padded titles take one branch's payload well past 128 KB on its own, so the
  // limit is crossed by a SINGLE query rather than by the total.
  const rows = Array.from({ length: 400 }, (_, i) => ({
    ...restPr(2000 + i, branch),
    title: `PR ${2000 + i} ${'x'.repeat(400)}`,
  }));
  const bb = makeSweepBbStub({ prs: { [key]: rows } });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--limit', '1000', '--rich',
    '--branch', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!/Argument list too long/i.test(res.stderr), 'no payload travels through argv');
  assert.equal(res.stdout.trim().split('\n').filter(Boolean).length, rows.length,
    'every row survives a payload larger than one argument may be');
  // THE HALF THAT MAKES IT A BUG RATHER THAN A SHORTFALL: the old shape claimed
  // completeness over the rows it had just lost.
  assert.match(res.stderr, /sweep complete/, 'and the completeness claim covers rows that actually arrived');
});

test('host: the sweep states its completeness, and names both counts', () => {
  // THE CONTRACT `plot-fleet-scan.sh` READS to write `.list-complete`. Its
  // wording is pinned on both sides: the scan matches the phrase, and a reader
  // shown the claim can check it against the counts.
  const bb = makeSweepBbStub();
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '1000', '--rich',
    '--branch', 'a', '--branch', 'b', '--branch', 'c'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const line = res.stderr.split('\n').find((l) => /sweep complete/.test(l));
  assert.ok(line, 'a whole sweep says so');
  assert.match(line, /3 branches asked/, 'it names how many branches it asked about');
  assert.match(line, /1 of 1 states answered/, 'and that the one request carrying every state answered');
});

test('host: a sweep makes no page-truncation claim', () => {
  // The page detector's rule is about a LISTING that can report neither a total
  // nor a cursor. A sweep's row count has no page semantics at all — two rows
  // from eleven branches is a complete answer, not a short one — so running the
  // detector here would print "possibly truncated" immediately before the arm
  // states the answer was whole, which is the adapter contradicting itself.
  const bb = makeSweepBbStub({ prs: { '%22%29%20AND%20source.branch.name=%22a': [restPr(1, 'a')] } });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '1000', '--rich',
    '--branch', 'a', '--branch', 'b'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(truncationReports(res.stderr).length, 0, 'a sweep is not a page and claims no truncation');
  assert.ok(sweepComplete(res.stderr), 'it makes the stronger claim instead');
  assert.ok(!/ignores --limit/.test(res.stderr), 'and owes no fixed-page warning either');
});

test('host: naming no branch leaves the listing exactly as it was', () => {
  // THE OPT-IN. Four callers pass no branches today, and every one of them must
  // see the behaviour it has always seen — which is what lets the truncation
  // tests above pass unedited. The strict stub refuses `bb api`, so a sweep
  // leaking onto this path would fail here.
  const bb = makeStrictBbStub({ perState: { open: '[]', merged: bbFullPage(50), declined: '[]' } });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '1000'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim().split('\n').filter(Boolean).length, 50, 'the listing still serves its page');
  assert.equal(truncationReports(res.stderr).length, 3, 'and the page detector still fires once per asked state');
  assert.ok(!sweepComplete(res.stderr), 'a listing makes no sweep claim');
});

test('host: the GitHub arm is untouched by --branch', () => {
  // The sweep is Bitbucket's answer to a Bitbucket asymmetry: `gh pr list`
  // takes `--state all` in ONE call and honours `--limit`, so it has neither
  // the truncation this fixes nor a reason to pay 33 calls for 11 branches.
  // Passing branches there must change nothing at all.
  const stubs = makeStubs({ ghJson: JSON.stringify([{ number: 7, title: 't', state: 'MERGED', headRefName: 'a' }]) });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'all', '--limit', '1000',
    '--branch', 'a', '--branch', 'b'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(res.status, 0, res.stderr);
  const argv = readFileSync(stubs.ghArgv, 'utf8');
  assert.match(argv, /--state\nall/, 'gh still gets one --state all call');
  assert.ok(!/--branch/.test(argv), 'and is never handed the branch list');
  assert.ok(!sweepComplete(res.stderr), 'the GitHub arm makes no sweep claim');
  const rows = res.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(rows[0].number, 7, 'its rows are unchanged');
});

test('host: a settled sweep asks merged and declined in one request per branch, never open', () => {
  // THE SPEND THIS SLICE REMOVES. `settled` drops `open` from the Bitbucket
  // sweep, and the two settled states go in one request, so a whole answer is
  // one request per branch whose clause never names `open`.
  const bb = makeSweepBbStub();
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'settled', '--limit', '1000', '--rich',
    '--branch', 'a', '--branch', 'b'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const line = res.stderr.split('\n').find((l) => /sweep complete/.test(l));
  assert.ok(line, 'a whole settled sweep says so');
  assert.match(line, /2 branches asked/, 'it names how many branches it asked about');
  assert.match(line, /1 of 1 states answered/, 'one request carries both settled states');
  const calls = sweepCalls(bb.callsFile).filter((c) => c.includes('pullrequests'));
  assert.equal(calls.length, 2, 'one request per branch');
  assert.ok(calls.every((c) => c.includes('%28state=%22MERGED%22%20OR%20state=%22DECLINED%22%29')), 'merged and declined in one clause');
  assert.ok(!calls.some((c) => c.includes('OPEN')), 'settled never asks about open');
});

test('host: a settled sweep whose request fails claims nothing', () => {
  // THE DANGEROUS FAILURE MODE THE PLAN NAMES: a merged branch misread as
  // `open` and redispatched. The one request carrying `merged` and `declined`
  // fails, so no state answered, and a failed sweep is silent.
  const bb = makeSweepBbStub({
    fail: { DECLINED: { said: 'error: HTTP 500 — server error', code: 1 } },
  });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'settled', '--limit', '1000', '--rich',
    '--branch', 'a'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.notEqual(res.status, 0, 'a failed sweep never exits 0');
  assert.notEqual(res.status, 7, 'and never reads as a partial answer');
  assert.ok(!sweepComplete(res.stderr), 'a failed settled sweep makes NO completeness claim');
  assert.match(res.stderr, /no state answered/);
});

test('host: a settled sweep over no branches claims nothing', () => {
  // THE VACUOUS CASE. With no `--branch` at all, `pr_sweep_report` never
  // fires (`PR_LIST_BRANCHES` is unset) — a "0 of 0 states answered" claim
  // would be true of nothing and must never print.
  const bb = makeSweepBbStub();
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'settled', '--limit', '1000'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!sweepComplete(res.stderr), 'an empty tracked branch set makes no sweep claim');
});

test('host: the sweep emits every --rich field the arm promises', () => {
  // THE PLAN'S DECISIVE RISK, resolved in its favour by the adapter lens and
  // pinned here: the REST envelope must supply what `--rich` emits, or the
  // slice scopes down and says which field it dropped. Nothing was dropped.
  const pr = { ...restPr(11, 'a'), destination: { branch: { name: 'main' } } };
  const bb = makeSweepBbStub({ prs: { '%22%29%20AND%20source.branch.name=%22a': [pr] } });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--limit', '1000', '--rich',
    '--branch', 'a'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const row = JSON.parse(res.stdout.trim());
  assert.deepEqual(Object.keys(row).sort(),
    ['base', 'checks', 'draft', 'failing_checks', 'head', 'headSha', 'mergeable', 'mergedAt', 'number', 'review',
      'state', 'title', 'updatedAt', 'url', 'author'].sort(),
    'the field set is exactly what the listing arm emits');
  assert.equal(row.base, 'main', 'the base is the destination branch, as a GitHub row carries it');
  assert.equal(row.author, 'pexample', 'the author is the nickname, never the display name');
  assert.equal(row.url, 'https://bitbucket.org/x/11', 'url comes from .links.html.href');
  // THE HOST'S STAMP UNDER THE ADAPTER'S NAME. Bitbucket says `updated_on` and
  // GitHub says `updatedAt`; one name reaches a consumer, or a store keyed on
  // either would hold half the rows' freshness and advance by none of it.
  assert.equal(row.updatedAt, '2026-09-20T12:00:01+00:00',
    'updated_on is carried through under the adapter\'s one name');
  assert.equal(row.draft, false);
  assert.equal(row.checks, 'unknown', 'Bitbucket carries no rollup — honest, not green');
  assert.deepEqual(row.failing_checks, []);
});

test('host: the sweep folds DECLINED into CLOSED, as the listing does', () => {
  // The state mapping is the arm's, not the endpoint's, and both paths must
  // produce one vocabulary — a consumer joining rows from either cannot be made
  // to tell which path produced them.
  const bb = makeSweepBbStub({ prs: { '%22%29%20AND%20source.branch.name=%22a': [restPr(12, 'a', 'DECLINED')] } });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'declined', '--limit', '1000', '--rich',
    '--branch', 'a'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout.trim()).state, 'CLOSED', 'DECLINED folds to CLOSED');
});

// --- the window: pr-list --since (the delta slice) --------------------------
//
// One `gh pr list --state all` over 933 pull requests takes 29 811 ms with the
// fields the board needs. The same call with `--search "updated:>"` over one
// day takes 943 ms for 3 rows — factor 32, with every expensive field still
// included, which is why the answer is a narrower CALL rather than a cache in
// front of the same one.
//
// WHAT THESE PIN is the translation and nothing above it. Whether to send a
// window is `prWindowFor`'s decision and is asserted in the domain; what the
// adapter owes is that a stamp becomes the right host filter, that it composes
// with the state filter Bitbucket already carries, and that a backend which
// cannot narrow SAYS so rather than answering in full silently.

test('host: --since becomes a gh --search window, and nothing else changes', () => {
  const stubs = makeStubs({ ghJson: '[]' });
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich', '--state', 'all',
    '--limit', '1000', '--since', '2026-09-20T18:42:10Z'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(res.status, 0, res.stderr);
  const argv = argvOf(stubs.ghArgv);
  // THE STAMP TRAVELS BYTE-FOR-BYTE. A caller that re-rendered it would send
  // its own clock's spelling of the host's value, and a client two seconds fast
  // excludes the PRs updated in that gap from every later window — forever,
  // because the window never reopens.
  assert.ok(argv.includes('--search'), 'the window reaches gh as a search');
  assert.equal(argv[argv.indexOf('--search') + 1], 'updated:>2026-09-20T18:42:10Z');
  // The rest of the call is untouched: same state, same limit, same fields.
  assert.ok(argv.includes('--state') && argv[argv.indexOf('--state') + 1] === 'all');
  assert.ok(argv.includes('--limit') && argv[argv.indexOf('--limit') + 1] === '1000');
});

test('host: no --since means the call gh has always been sent', () => {
  // THE DONE-WHEN, asserted as an ABSENCE. A `--search` with an empty value
  // would reach GitHub as `updated:>`, which is a syntax error the host may
  // answer with everything or with nothing — and either reading is worse than
  // the full call this is meant to preserve.
  const stubs = makeStubs({ ghJson: '[]' });
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich', '--state', 'all', '--limit', '1000'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!argvOf(stubs.ghArgv).includes('--search'), 'no window, no search');
});

test('host: --since with an empty value is refused, never sent', () => {
  // The one shape that "works" and asks the wrong question. A caller whose
  // watermark was null would send exactly this.
  const stubs = makeStubs({ ghJson: '[]' });
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich', '--since', ''], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.notEqual(res.status, 0, 'an empty window is a caller bug and fails loudly');
  assert.equal(res.stdout.trim(), '', 'and prints nothing, so no reader sees an empty list');
});

test('host: --since is carried on the plain (non-rich) gh call too', () => {
  // THREE CALL SITES, ONE WINDOW. The arm branches on rich × Jenkins into three
  // gh invocations, and `pr_list_call`'s own header makes the argument: a fix
  // applied by hand at some of them is a fix that drifts, and the arm that
  // drifts is the one nobody's repo exercises.
  const stubs = makeStubs({ ghJson: '[]' });
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'open',
    '--since', '2026-09-20T18:42:10Z'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(res.status, 0, res.stderr);
  const argv = argvOf(stubs.ghArgv);
  assert.equal(argv[argv.indexOf('--search') + 1], 'updated:>2026-09-20T18:42:10Z');
});

test('host: --since composes with the sweep q=, rather than replacing it', () => {
  // THE DONE-WHEN. Bitbucket takes ONE `q=` parameter, so a second one would
  // silently win or lose depending on the host's parsing — and either way the
  // state clause this query is built around is the term at risk.
  const bb = makeSweepBbStub();
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--rich',
    '--branch', 'feature/x', '--since', '2026-09-20T18:42:10Z'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const call = sweepCalls(bb.callsFile)[0];
  // ALL THREE TERMS SURVIVE, joined by the conjunction the first two already use.
  assert.match(call, /state=%22MERGED%22/, 'the state clause is intact');
  assert.match(call, /source.branch.name=%22feature%2Fx%22/, 'the branch clause is intact');
  // THE OPERATOR TRAVELS LITERALLY AND THE VALUE IS ENCODED, which is the same
  // split the two clauses above already use: `state=` and `AND` are query
  // grammar, `%22MERGED%22` is a value. Encoding `>=` would break the filter
  // rather than protect it.
  assert.match(call, /%20AND%20updated_on>=%22/,
    'the window is a third term joined by AND, not a second q=');
  assert.equal(call.match(/q=/g).length, 1, 'exactly one q= parameter');
});

test('host: the sweep encodes the stamp, so a colon cannot end the filter', () => {
  // AN ISO STAMP IS NOT URL-SAFE, the same rule the branch name follows two
  // tests up: `:` and `-` are outside `url_encode`'s safe set, and the block
  // header records what an unencoded value costs — a `/` ends the filter early,
  // so the query asks about one thing and answers about another.
  const bb = makeSweepBbStub();
  const res = spawnSync('bash', [adapter, 'pr-list', '--state', 'merged', '--rich',
    '--branch', 'x', '--since', '2026-09-20T18:42:10Z'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const call = sweepCalls(bb.callsFile)[0];
  assert.match(call, /%222026-09-20T18%3A42%3A10Z%22/, 'the colons are encoded inside the value');
  assert.ok(!/18:42:10/.test(call), 'no raw colon survives inside the q= value');
});

// A `bb` stub that serves the windowed REST listing ONE PAGE PER CALL, as
// `bb api` does, and refuses `bb pr list` outright so a listing cannot pass by
// reaching for the old path.
//
// `pages` is the endpoint's own envelope per page: `size` is the server's match
// count over the whole window, and a page with a following one carries `next`
// as the absolute URL Bitbucket returns. The page asked for is read from a
// `page=N` parameter; a path without one is page 1. Payloads are files, for
// `makeSweepBbStub`'s `MAX_ARG_STRLEN` reason.
const BB_BASE = 'https://api.bitbucket.org/2.0';
function makeWindowBbStub({ size, pages, next = (n: any) => `${BB_BASE}/repositories/w/r/pullrequests?q=x&pagelen=50&page=${n}` }) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-window-')));
  const callsFile = path.join(dir, 'bb.calls');
  const files = pages.map((rows: string|any[], i: number) => {
    const f = path.join(dir, `page-${i + 1}.json`);
    const env = { size: size ?? rows.length, page: i + 1, pagelen: 50, values: rows };
    if (i + 1 < pages.length) env.next = next(i + 2);
    writeFileSync(f, JSON.stringify(env));
    return f;
  });
  const body = `#!/usr/bin/env bash
if [[ "$*" == *"--version"* ]]; then echo "bb version 1.9.0"; exit 0; fi
if [[ "$*" == *"--help"* ]]; then echo "bb pr list help"; exit 0; fi
printf '%s\\n' "$*" >> ${JSON.stringify(callsFile)}
if [ "$1" != "api" ]; then echo "stub: bb pr list must not be called on a window" >&2; exit 9; fi
page=1
[[ "$2" =~ [\\&\\?]page=([0-9]+) ]] && page="\${BASH_REMATCH[1]}"
f="${dir}/page-$page.json"
[ -f "$f" ] || { echo "error: HTTP 404 — no page $page" >&2; exit 1; }
cat "$f"
`;
  writeFileSync(path.join(dir, 'bb'), body);
  chmodSync(path.join(dir, 'bb'), 0o755);
  return { dir, callsFile };
}

const mergedRows = (from: number, n: number) => Array.from({ length: n }, (_, i) => restPr(from + i, `feature/w${from + i}`));

const runWindow = (bb: { dir: any; callsFile?: string; }, args: string[]) => spawnSync('bash', [adapter, 'pr-list', ...args], {
  encoding: 'utf8',
  env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
});

test('host: a bitbucket LISTING narrows through q=, and says nothing about ignoring --since', () => {
  // THE DONE-WHEN THIS SLICE REVERSES. `bb pr list` has no query flag, so this
  // test asserted that a windowed listing answered in full and said so. The
  // REST endpoint `bb_branch_query` already asks takes the same window without
  // the branch clause, and on `quatico/quaweb-website` it answered `size: 9`
  // where the listing answers 895.
  const bb = makeWindowBbStub({ pages: [mergedRows(900, 3)] });
  const res = runWindow(bb, ['--rich', '--state', 'merged', '--since', '2026-09-20T18:42:10Z']);
  assert.equal(res.status, 0, res.stderr);
  assert.doesNotMatch(res.stderr, /ignores --since/, 'the window was applied, so nothing is reported as ignored');
  const calls = sweepCalls(bb.callsFile);
  assert.equal(calls.length, 1, 'one request answers the window');
  const call = calls[0];
  assert.match(call, /^api \/repositories\/\{ws\}\/\{repo\}\/pullrequests\?q=/, 'the REST path, with its leading slash');
  assert.match(call, /q=%28state=%22MERGED%22%29%20AND%20updated_on>=%222026-09-20T18%3A42%3A10Z%22/,
    'the state and the window are two terms of one q=, the stamp encoded');
  assert.equal(call.match(/q=/g).length, 1, 'exactly one q= parameter');
  // BITBUCKET LETS q= SILENTLY OVERRIDE state=, so a state beside the filter
  // would look like it works while discarding the state.
  assert.ok(!/[?&]state=/.test(call), 'no state= parameter beside q=');
  assert.ok(!/q=[^&]*source\.branch\.name/.test(call), 'a listing carries no branch clause');
  assert.equal(res.stdout.trim().split('\n').length, 3, 'every row in the window is printed');
});

test('host: a whole window states its completeness, naming the state and the match count', () => {
  // THE GAP THIS SLICE CLOSES. `bb_window_listing` already refuses a short
  // page (see "a window that reads short of its size is refused" above), but
  // said nothing on its happy path — so `foldScanListing`'s `wholePage` check
  // read a real, complete window exactly like an unproven one. Compare
  // `pr_sweep_report`/`pr_list_report_truncation`'s "sweep complete"/"page
  // complete" notices, which this one joins.
  const bb = makeWindowBbStub({ size: 3, pages: [mergedRows(900, 3)] });
  const res = runWindow(bb, ['--rich', '--state', 'merged', '--since', '2026-09-20T18:42:10Z']);
  assert.equal(res.status, 0, res.stderr);
  const line = res.stderr.split('\n').find((l) => /window complete/.test(l));
  assert.ok(line, `a whole window says so: ${res.stderr}`);
  assert.match(line, /^plot-host: /, 'the same prefix every other notice carries');
  assert.match(line, /state=merged/, 'it names the state');
  assert.match(line, /3 matches/, 'and the match count it read whole');
});

test('host: a window that reads short of its size prints no completeness claim', () => {
  const bb = makeWindowBbStub({ size: 51, pages: [mergedRows(1, 50)] });
  const res = runWindow(bb, ['--rich', '--state', 'merged', '--since', '2026-09-20T18:42:10Z']);
  assert.notEqual(res.status, 0);
  assert.doesNotMatch(res.stderr, /window complete/, 'a refused window makes no completeness claim');
});

test('host: a window of more than 50 matches is read to its last page', () => {
  // THE TRAP. `bb api` returns ONE page, and a board that folds the first 50 of
  // 51 advances its watermark past the one it never saw. The answer's length is
  // the server's `size`, not a page length.
  const bb = makeWindowBbStub({ size: 51, pages: [mergedRows(1, 50), mergedRows(51, 1)] });
  const res = runWindow(bb, ['--rich', '--state', 'merged', '--limit', '1000',
    '--since', '2026-09-20T18:42:10Z']);
  assert.equal(res.status, 0, res.stderr);
  const rows = res.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(rows.length, 51, 'the server counted 51 matches and 51 rows are printed');
  assert.equal(new Set(rows.map((r) => r.number)).size, 51, 'each once');
  const calls = sweepCalls(bb.callsFile);
  assert.equal(calls.length, 2, 'one request per page');
  // `bb api` prefixes its own base, so the absolute `next` loses it.
  assert.match(calls[1], /^api \/repositories\/w\/r\/pullrequests\?q=x&pagelen=50&page=2$/);
  // A WHOLE ANSWER IS NOT CALLED POSSIBLY TRUNCATED, and `--limit` capped
  // nothing: both notices describe a listing's fixed page.
  assert.doesNotMatch(res.stderr, /possibly truncated/);
  assert.doesNotMatch(res.stderr, /ignores --limit/);
});

test('host: a window that reads short of its size is refused, never printed as whole', () => {
  // The last page says there is no next one, yet the rows fall short of the
  // server's count. Printing 50 as the window would lose the 51st until the
  // next full read.
  const bb = makeWindowBbStub({ size: 51, pages: [mergedRows(1, 50)] });
  const res = runWindow(bb, ['--rich', '--state', 'merged', '--since', '2026-09-20T18:42:10Z']);
  assert.notEqual(res.status, 0, 'a short window is a failed state');
  assert.equal(res.stdout.trim(), '', 'and nothing is printed as if it were the answer');
  assert.match(res.stderr, /50 of 51/, 'the shortfall is named');
});

test('host: a next page outside the API base is refused', () => {
  // `bb api` would prefix its base to the whole URL and ask for nonsense; the
  // window could then never be read to the end.
  const bb = makeWindowBbStub({ size: 51, pages: [mergedRows(1, 50), mergedRows(51, 1)],
    next: (n) => `https://elsewhere.example/page=${n}` });
  const res = runWindow(bb, ['--rich', '--state', 'merged', '--since', '2026-09-20T18:42:10Z']);
  assert.notEqual(res.status, 0);
  assert.equal(res.stdout.trim(), '');
  assert.equal(sweepCalls(bb.callsFile).length, 1, 'the foreign URL is never requested');
});

test('host: a windowed --state all asks once, every state inside one q=', () => {
  // `pr_list_states` hands every state to one request; the window adds none.
  const bb = makeWindowBbStub({ pages: [[]] });
  const res = runWindow(bb, ['--rich', '--state', 'all', '--since', '2026-09-20T18:42:10Z']);
  assert.equal(res.status, 0, res.stderr);
  const calls = sweepCalls(bb.callsFile);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes('q=%28state=%22OPEN%22%20OR%20state=%22MERGED%22%20OR%20state=%22DECLINED%22%29%20AND%20updated_on>='),
    'every state asked inside one q=');
  assert.ok(calls[0].includes(`&fields=${BB_FIELDS}`), 'with the fields filter');
});

test('host: a windowed --state all that every state answers is a clean delta', () => {
  // THE JOIN BETWEEN THIS ADAPTER AND THE FOLD, and the half `--state all` above
  // does not assert. The board reads a windowed Bitbucket answer as `delta`
  // only if every state answered, which means exit 0 and NO partial sentence —
  // `pr_list_states` returns `PR_LIST_PARTIAL_RC` (7) the moment one state
  // fails, and a 7 makes `answerKind` say `partial` and unproves the store.
  //
  // So a healthy Bitbucket board keeps its store whole after a window, exactly
  // as a GitHub one does. Before this slice the comment at `plot-host.sh:89`
  // said Bitbucket's bulk listing could not narrow at all.
  const bb = makeWindowBbStub({ pages: [mergedRows(900, 2)] });
  const res = runWindow(bb, ['--rich', '--state', 'all', '--limit', '1000',
    '--since', '2026-09-20T18:42:10Z']);

  assert.equal(res.status, 0, `every state answered, so the answer is whole: ${res.stderr}`);
  // THE SENTENCE THAT WOULD MAKE IT PARTIAL. `refreshPrs` reads `said.answer`
  // and turns a partial one into `partialSaid`, which outranks the window.
  assert.doesNotMatch(res.stderr, /missing:/, 'no state is reported missing');
  assert.doesNotMatch(res.stderr, /answered [0-9]+ of/, 'no partial tally');
  assert.doesNotMatch(res.stderr, /ignores --since/, 'the window was applied');
  // The states narrowed through `bb_window_listing`, so this is a delta and not
  // a full listing wearing a window's name.
  const calls = sweepCalls(bb.callsFile);
  assert.equal(calls.length, 1, 'one windowed request carries every state');
  for (const c of calls) {
    assert.match(c, /updated_on>=%222026-09-20T18%3A42%3A10Z%22/, 'each call carries the window');
  }
  // And the rows arrived, so the fold has something to merge.
  const rows = res.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(rows.length, 2, 'the one request\'s two rows');
});

test('host: an unanswered windowed --state all is a failure, never whole', () => {
  // THE OTHER SIDE OF THE SAME JOIN. A request that did not answer means rows
  // may exist the store has never seen, and the window would never see them
  // either because they did not change — so the answer must never reach the
  // board as whole. One request carries every state, so it fails whole: the
  // exit code is the failure's own, never 7, and no row is printed.
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-window-partial-')));
  const callsFile = path.join(dir, 'bb.calls');
  writeFileSync(path.join(dir, 'bb'), `#!/usr/bin/env bash
if [[ "$*" == *"--version"* ]]; then echo "bb version 1.9.0"; exit 0; fi
if [[ "$*" == *"--help"* ]]; then echo "bb pr list help"; exit 0; fi
printf '%s\\n' "$*" >> ${JSON.stringify(callsFile)}
echo "error: HTTP 500 — the request did not answer" >&2; exit 1
`);
  chmodSync(path.join(dir, 'bb'), 0o755);

  const res = runWindow({ dir }, ['--rich', '--state', 'all', '--limit', '1000',
    '--since', '2026-09-20T18:42:10Z']);
  assert.notEqual(res.status, 0, res.stderr);
  assert.notEqual(res.status, 7, 'no state answered on its own, so nothing is partial');
  assert.match(res.stderr, /no state answered/);
  assert.doesNotMatch(res.stderr, /window complete/, 'and no completeness claim');
  assert.equal(res.stdout.trim(), '');
  assert.equal(callsOf(callsFile).length, 1, 'one request');
});

test('host: a windowed state the host refuses keeps the host\'s own words', () => {
  // The raw stderr travels to `pr_list_call`, which classifies once — so a
  // Bitbucket rate limit keeps its burst code (6), as it does through the
  // sweep, and never reads as a generic failure (3).
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-window-429-')));
  writeFileSync(path.join(dir, 'bb'), `#!/usr/bin/env bash
if [[ "$*" == *"--version"* ]]; then echo "bb version 1.9.0"; exit 0; fi
if [[ "$*" == *"--help"* ]]; then echo "bb pr list help"; exit 0; fi
echo "error: HTTP 429 — Rate limit for this resource has been exceeded" >&2; exit 1
`);
  chmodSync(path.join(dir, 'bb'), 0o755);
  const res = runWindow({ dir }, ['--rich', '--state', 'merged', '--since', '2026-09-20T18:42:10Z']);
  assert.equal(res.status, 6, res.stderr);
  assert.match(res.stderr, /Rate limit for this resource has been exceeded/);
});

test('host: a bitbucket listing with no window asks one page', () => {
  // No window, nothing to narrow: one `bb api` request for the state at
  // `pagelen=50` with the fields filter, no `q=`, and no window notice.
  const bb = makeStrictBbStub({ json: '[]' });
  const res = spawnSync('bash', [adapter, 'pr-list', '--rich', '--state', 'open'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.doesNotMatch(res.stderr, /since/i);
  const calls = callsOf(bb.callsFile);
  assert.deepEqual(calls, [`api /repositories/{ws}/{repo}/pullrequests?state=OPEN&pagelen=50&fields=${BB_FIELDS}`]);
  assert.ok(!calls.some((c) => c.includes('q=')), 'and the REST window is not');
});

// --- default-branch: the host is asked, on both backends ------------------
//
// THIS OP HAD NO TEST AT ALL until 2026-09-25, which is how the Bitbucket arm's
// fallback stayed dead code. `git symbolic-ref … | sed … || bb repo view …`
// takes the PIPELINE's exit status — `sed`'s — and `sed` exits 0 on empty input,
// so `bb` had never once been reached. A Bitbucket clone with no `origin/HEAD`
// printed an empty line and exited 0, and a caller read that as a branch named "".
//
// AND THE ORDER IS THE CONTRACT, NOT MERELY THE OUTPUT. `origin/HEAD` is a cache
// written at clone time; asking it first means this op answers from the very
// cache `adoption-notices-a-stale-default-branch` exists to bypass, so on
// Bitbucket the two readings could never disagree and the defect was invisible.
// Each test below therefore pins WHICH source answered, in a repo that has both.

/** A repo with a real `origin/HEAD`, so a cache-first implementation has something to find. */
function repoWithOriginHead(cacheSays: string) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-defbr-')));
  execFileSync('git', ['init', '-q', '-b', 'main', '.'], { cwd: dir });
  execFileSync('git', ['remote', 'add', 'origin', 'git@bitbucket.org:acme/thing.git'], { cwd: dir });
  // A symbolic ref may be set without the remote branch existing.
  execFileSync('git', ['symbolic-ref', 'refs/remotes/origin/HEAD', `refs/remotes/origin/${cacheSays}`], { cwd: dir });
  return dir;
}

/** A `bb` that answers `repo view --json` and records every call. */
function bbRepoStub(mainbranch: string, { fail = false } = {}) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-bbrepo-')));
  const calls = path.join(dir, 'bb.calls');
  writeFileSync(path.join(dir, 'bb'), `#!/usr/bin/env bash
if [[ "$*" == *"--version"* ]]; then echo "bb version 1.9.0"; exit 0; fi
if [[ "$*" == *"--help"* ]]; then echo "bb pr list help"; exit 0; fi
printf '%s\\n' "$*" >> "${calls}"
${fail ? 'echo "An error occurred: repository not found" >&2; exit 1'
       : `printf '%s' '{"mainbranch":{"name":"${mainbranch}"}}'`}
`);
  chmodSync(path.join(dir, 'bb'), 0o755);
  return { dir, calls };
}

// `callsOf` is declared once, at the top of this file.

test('host: default-branch asks bb BEFORE origin/HEAD on bitbucket', () => {
  // THE REGRESSION LOCK FOR ROUTE 1. The cache says `main` and the host says
  // `develop` — the reported shape. A cache-first arm answers `main` and never
  // calls `bb`, which is what this asserts against on both counts.
  const repo = repoWithOriginHead('main');
  const stub = bbRepoStub('develop');
  const res = spawnSync('bash', [adapter, 'default-branch'], {
    cwd: repo, encoding: 'utf8',
    env: { ...process.env, PATH: `${stub.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), 'develop', "the host's answer wins over the clone-time cache");
  assert.ok(callsOf(stub.calls).some((c) => c.includes('repo view')),
    'bb was actually asked — a cache-first arm never reaches it');
  rmSync(repo, { recursive: true, force: true });
});

test('host: default-branch falls back to origin/HEAD when bb cannot answer', () => {
  // THE FALLBACK IS REACHABLE NOW, which it provably was not: this is the case
  // whose `||` never fired. Every caller — plot-open-pr.sh, plot-approve.sh,
  // plot-deliver.sh, plot-reap.sh, plot-release-refs.sh — needs a usable branch
  // name, and worked from this reading alone before the host was asked at all.
  const repo = repoWithOriginHead('trunk');
  const stub = bbRepoStub('', { fail: true });
  const res = spawnSync('bash', [adapter, 'default-branch'], {
    cwd: repo, encoding: 'utf8',
    env: { ...process.env, PATH: `${stub.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), 'trunk', 'the cache answers where the host cannot');
  rmSync(repo, { recursive: true, force: true });
});

test('host: default-branch prints nothing when neither the host nor the cache can answer', () => {
  // AND IT EXITS 0 DOING IT, which is why `plot-detect-repo.sh` checks the VALUE
  // as well as the status: a reader testing the exit code alone reads this empty
  // line as an answer.
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-nohead-')));
  execFileSync('git', ['init', '-q', '-b', 'main', '.'], { cwd: dir });
  execFileSync('git', ['remote', 'add', 'origin', 'git@bitbucket.org:acme/thing.git'], { cwd: dir });
  const stub = bbRepoStub('', { fail: true });
  const res = spawnSync('bash', [adapter, 'default-branch'], {
    cwd: dir, encoding: 'utf8',
    env: { ...process.env, PATH: `${stub.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, 'a caller that needs a name is not made to handle an exit code');
  assert.equal(res.stdout.trim(), '', 'and the absence is honest rather than invented');
  rmSync(dir, { recursive: true, force: true });
});

test('host: default-branch reads a null mainbranch as no answer, never as a branch named null', () => {
  // `jq -r` PRINTS THE WORD `null` for an absent field. A `[ -n "$x" ]` guard
  // accepts it, and a branch named `null` reaches five callers that would then
  // push, merge and delete against it.
  const repo = repoWithOriginHead('trunk');
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-bbnull-')));
  writeFileSync(path.join(dir, 'bb'), `#!/usr/bin/env bash
if [[ "$*" == *"--version"* ]]; then echo "bb version 1.9.0"; exit 0; fi
if [[ "$*" == *"--help"* ]]; then echo "bb pr list help"; exit 0; fi
printf '%s' '{"slug":"thing"}'
`);
  chmodSync(path.join(dir, 'bb'), 0o755);
  const res = spawnSync('bash', [adapter, 'default-branch'], {
    cwd: repo, encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.stdout.trim(), 'trunk', 'a payload with no mainbranch falls through to the cache');
  rmSync(repo, { recursive: true, force: true });
  rmSync(dir, { recursive: true, force: true });
});

test('host: default-branch asks the host on github too, over a stale cache', () => {
  const repo = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-ghdefbr-')));
  execFileSync('git', ['init', '-q', '-b', 'main', '.'], { cwd: repo });
  execFileSync('git', ['remote', 'add', 'origin', 'git@github.com:acme/thing.git'], { cwd: repo });
  execFileSync('git', ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main'], { cwd: repo });
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-ghstub-')));
  writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env bash\nprintf '%s' develop\n`);
  chmodSync(path.join(dir, 'gh'), 0o755);
  const res = spawnSync('bash', [adapter, 'default-branch'], {
    cwd: repo, encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(res.stdout.trim(), 'develop');
  rmSync(repo, { recursive: true, force: true });
  rmSync(dir, { recursive: true, force: true });
});

// --- pr-list: whose PR it is ------------------------------------------------
//
// The author travels in the same call on both backends. An author that reached
// the board on GitHub and was dropped on Bitbucket would make every Bitbucket
// row unknown for a reason nothing reported.

const ghAuthored = JSON.stringify([
  { number: 7, title: 'T', state: 'OPEN', headRefName: 'feature/x', isDraft: false, statusCheckRollup: [],
    mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: '', url: 'u', updatedAt: 't',
    author: { login: 'jwloka', name: 'Jan Wloka', is_bot: false } },
  { number: 8, title: 'U', state: 'OPEN', headRefName: 'feature/y', isDraft: false, statusCheckRollup: [],
    mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: '', url: 'v', updatedAt: 't',
    author: null },
]);

const bbAuthored = JSON.stringify([
  { id: 11, title: 'T', state: 'OPEN', source: { branch: { name: 'feature/x' } }, draft: false,
    links: { html: { href: 'https://bitbucket.org/x/11' } }, updated_on: 't',
    author: { display_name: 'Pat Example', nickname: 'pexample', account_id: '557058:x', uuid: '{u}' } },
  { id: 12, title: 'U', state: 'OPEN', source: { branch: { name: 'feature/y' } }, draft: false,
    links: { html: { href: 'https://bitbucket.org/x/12' } }, updated_on: 't' },
]);

const rowsOf = (out: string) => out.trim().split('\n').filter(Boolean).map((l: string) => JSON.parse(l));

for (const rich of [true, false]) {
  const flag = rich ? ['--rich'] : [];
  const label = rich ? 'pr-list --rich' : 'pr-list';

  test(`host: github ${label} carries the author's login, and "" where the host names none`, () => {
    const stubs = makeStubs({ ghJson: ghAuthored });
    const rows = rowsOf(run(['pr-list', ...flag], { env: { PLOT_HOST: 'github' }, stubs }));
    assert.deepEqual(rows.map((r: { author: any; }) => r.author), ['jwloka', '']);
    const fields = argvOf(stubs.ghArgv)[argvOf(stubs.ghArgv).indexOf('--json') + 1];
    assert.ok(fields.split(',').includes('author'), `author is asked in the same call: ${fields}`);
  });

  test(`host: bitbucket ${label} carries the author's nickname, and "" where the host names none`, () => {
    const stubs = makeStubs({ bbJson: bbAuthored });
    const rows = rowsOf(run(['pr-list', '--state', 'open', ...flag], { env: { PLOT_HOST: 'bitbucket' }, stubs }));
    assert.deepEqual(rows.map((r: { author: any; }) => r.author), ['pexample', '']);
  });
}

// --- plot-pr-merged.sh: an empty branch is not asked -------------------------
//
// `gh pr list --head ""` applies NO FILTER, so every PR in the repository
// matches. Measured 2026-10-01 on `origin/main` (`56a978ea`): `pr_merged ""`
// exited 0 — *merged*. The guard that fixes it sits in the two lookups and is
// pinned here.
//
// WHY THE STUB ANSWERS EVERY CALL THE SAME. The `gh` written below ignores its
// arguments, exactly as the real `gh` does for `--head ""`, so these cases
// reproduce the DEFECT rather than a stub's idea of it. It carries one merged
// row and one open row in one listing, and both rows hold `mergedAt`, `number`
// and `headRefOid` together: a real `gh` returns only the fields `--json`
// asked for, and a stub that answered only one lookup's fields would make the
// other read `none` for the wrong reason.
//
// AND IT RECORDS ITS ARGV ON EVERY CALL, so a missing `gh.argv` is positive
// proof that no call was made. That is the assertion a naive implementation
// fails: a guard placed AFTER `command -v gh`, or one that answers `none` after
// asking, passes every return-value check below and writes the file anyway.

// The two lookups are SOURCED, not run, so they need their own runner rather
// than the `run` helper above, which spawns `plot-host.sh` directly. They now
// ask through `plot-host.sh` themselves (`bash "$_plot_host_sh" …`), so a
// stub placed on `PATH` answers THAT call, not a direct `gh`/`bb` invocation
// from the sourced script.
const prMergedLib = path.join(here, '..', '..', 'skills', 'plot', 'scripts', 'plot-pr-merged.sh');

function sourcedPrMerged(script: string, stubDir: string, extraEnv = {}) {
  const res = spawnSync('bash', ['-c', `source ${JSON.stringify(prMergedLib)}\n${script}`], {
    encoding: 'utf8',
    // An empty budget record in the stub's own directory: the operator's record
    // can read GraphQL at 0, and `pr-list` would then ask REST, which these
    // stubs do not answer.
    env: { ...process.env, PATH: `${stubDir}:${process.env.PATH}`, PLOT_BUDGET_HOME: path.join(stubDir, 'budget-home'), ...extraEnv },
  });
  return { code: res.status, stdout: res.stdout, stderr: res.stderr };
}

// One merged PR and one open PR, both on `feature/x`, shaped as
// `plot-host.sh`'s GitHub arm emits them — `--json mergedAt` for `pr-merged`,
// the full field set for `pr-list`. One `gh` stub answers both calls by
// branching on `--state all` (pr-merged) vs `--state open` (pr-list).
function makeGhPrMergedStub() {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-prmerged-gh-')));
  const argvFile = path.join(dir, 'gh.argv');
  writeFileSync(
    path.join(dir, 'gh'),
    `#!/usr/bin/env bash
printf '%s\\n' "$@" >> ${JSON.stringify(argvFile)}
if [[ "$*" == *"/pulls?state=all"* ]]; then
  printf '%s' '${JSON.stringify([restRow({ number: 4, merged_at: '2026-01-01T00:00:00Z' })])}'
elif [[ "$*" == *"--state open"* ]]; then
  printf '%s' '[{"number":5,"title":"t","state":"OPEN","headRefName":"feature/x","isDraft":false,"url":"u","updatedAt":"x","author":{"login":"a"},"headRefOid":"${'c'.repeat(40)}","mergedAt":null}]'
fi
`,
  );
  chmodSync(path.join(dir, 'gh'), 0o755);
  return { dir, argvFile };
}

test('plot-pr-merged: an empty branch refuses, and the host is never asked', () => {
  const stub = makeGhPrMergedStub();

  // `unaskable`, never `none`. `rules/landed.ts` defines `unaskable` as *the
  // lookup did not run, or did not answer*, and a lookup that refuses an empty
  // branch did not run. `none` would claim the host spoke and found nothing,
  // which `mayRemove` reads as permission to remove.
  const merged = sourcedPrMerged('_plot_merged_lookup ""', stub.dir, { PLOT_HOST: 'github' });
  assert.equal(merged.stdout.trim(), 'unaskable', 'an empty branch is unaskable, not none');
  const open = sourcedPrMerged('_plot_open_lookup ""', stub.dir, { PLOT_HOST: 'github' });
  assert.equal(open.stdout.trim(), 'unaskable', 'an empty branch is unaskable, not none');

  // `pr_merged ""` returning 0 is the defect: every caller reads 0 as *merged*,
  // and `plot-release-refs.sh` deletes remote refs on that answer.
  assert.equal(sourcedPrMerged('pr_merged ""', stub.dir, { PLOT_HOST: 'github' }).code, 1, 'pr_merged "" refuses');

  // `pr_open` VETOES, so 1 releases the veto — safe only because `pr_merged ""`
  // refuses on the same branch, which `mayRemove` asserts. Returning 0 here to
  // be "conservative" would block nothing real and contradict the plan.
  assert.equal(
    sourcedPrMerged('pr_open ""', stub.dir, { PLOT_HOST: 'github' }).code, 1, 'pr_open "" has no veto to cast',
  );

  // THE ASSERTION A NAIVE GUARD FAILS. The stub appends its argv on every
  // invocation, so the file exists if and only if `gh` ran at least once —
  // through `plot-host.sh`, which is the only thing left able to call it.
  assert.equal(
    existsSync(stub.argvFile), false,
    `no gh call is made for an empty branch; argv recorded: ${
      existsSync(stub.argvFile) ? readFileSync(stub.argvFile, 'utf8') : ''}`,
  );
});

test('plot-pr-merged: a non-empty branch with a merged PR still reads as merged', () => {
  // THE POLARITY CHECK. A guard with the test inverted, or one that refuses
  // every branch, passes every assertion above and fails here.
  const stub = makeGhPrMergedStub();

  assert.equal(
    sourcedPrMerged('_plot_merged_lookup feature/x', stub.dir, { PLOT_HOST: 'github' }).stdout.trim(), 'found',
    'a real branch still reaches the host',
  );
  assert.equal(
    sourcedPrMerged('_plot_open_lookup feature/x', stub.dir, { PLOT_HOST: 'github' }).stdout.trim(), 'found',
    'a real branch still reaches the host',
  );
  assert.equal(
    sourcedPrMerged('pr_merged feature/x', stub.dir, { PLOT_HOST: 'github' }).code, 0,
    'a merged PR still reads as merged',
  );

  // And the guard did not swallow the call.
  assert.ok(existsSync(stub.argvFile), 'a non-empty branch does reach gh');
  assert.ok(
    readFileSync(stub.argvFile, 'utf8').includes('feature/x'),
    'the branch travels in the call',
  );
});

// `url_encode` in `plot-host.sh`: only `[a-zA-Z0-9.~_-]` pass through, so `! ' ( ) *`
// are percent-encoded, which `encodeURIComponent` leaves alone. Every other byte
// becomes `%XX` per UTF-8 byte, so the result holds no bash pattern metacharacter.
const urlEncodeLikeHost = (raw: WithImplicitCoercion<string>) => [...Buffer.from(raw, 'utf8')]
  .map((b) => {
    const c = String.fromCharCode(b);
    return /[a-zA-Z0-9.~_-]/.test(c) ? c : `%${b.toString(16).toUpperCase().padStart(2, '0')}`;
  })
  .join('');

// --- plot-pr-merged.sh: the Bitbucket arm, and it is asked with no `gh` on
// `PATH` at all ---------------------------------------------------------
//
// THIS IS THE MEASURED DEFECT. On a Bitbucket remote `_plot_merged_lookup`
// called `gh` directly, which either fails or answers about the wrong host;
// `PATH` here is built WITHOUT a `gh` entry rather than with one stubbed to
// fail, so a routing that still shells to `gh` anywhere is caught by `gh`
// simply not existing, not by a stub choosing to refuse.
function makeBbOnlyStub({ mergedBranch = null, openRows = [] } = {}) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-prmerged-bb-')));
  const argvFile = path.join(dir, 'bb.argv');
  const mergedRows = mergedBranch
    ? JSON.stringify([{ source: { branch: { name: mergedBranch } } }])
    : '[]';
  const openValues = JSON.stringify(openRows.map((branch, i) => ({
    id: i + 1,
    title: 't',
    state: 'OPEN',
    source: { branch: { name: branch }, commit: { hash: 'c'.repeat(40) } },
    updated_on: '2026-01-01T00:00:00Z',
    author: { nickname: 'a' },
    links: { html: { href: 'u' } },
  })));
  // `pr-merged` asks per branch (`bb_branch_query`): one `api …/pullrequests`
  // call whose `q=` names the MERGED state and the branch, both URL-encoded.
  const mergedValues = JSON.stringify(mergedBranch ? [{
    id: 99,
    title: 't',
    state: 'MERGED',
    source: { branch: { name: mergedBranch }, commit: { hash: 'd'.repeat(40) } },
    destination: { branch: { name: 'main' } },
    merge_commit: { hash: 'e'.repeat(40) },
    updated_on: '2026-01-01T00:00:00Z',
    author: { nickname: 'a' },
    links: { html: { href: 'u' } },
  }] : []);
  // The arm exists only when a merged branch does: with none, the pattern is
  // empty and `[[ … == ]]` is a bash syntax error that fails every call.
  const mergedArm = mergedBranch ? `if [[ "$*" == *"api "*"/pullrequests"* && "$*" == *MERGED*"${urlEncodeLikeHost(`"${mergedBranch}"`)}"* ]]; then
  printf '{"values":%s}' ${JSON.stringify(mergedValues)}
  exit 0
fi
` : '';
  writeFileSync(
    path.join(dir, 'bb'),
    `#!/usr/bin/env bash
if [[ "$*" == *"--version"* ]]; then echo "bb version 1.9.0"; exit 0; fi
if [[ "$*" == *"--help"* ]]; then echo "bb pr list help"; exit 0; fi
printf '%s\\n' "$@" >> ${JSON.stringify(argvFile)}
if [[ "$*" == "pr list --state merged --json" ]]; then
  printf '%s' ${JSON.stringify(mergedRows)}
  exit 0
fi
${mergedArm}if [[ "$*" == *"api "*"/pullrequests"* && "$*" == *MERGED* ]]; then
  printf '{"values":[]}'
  exit 0
fi
if [[ "$*" == *"api "*"/pullrequests"* ]]; then
  printf '{"values":%s}' ${JSON.stringify(openValues)}
  exit 0
fi
echo "unexpected bb call: $*" >&2
exit 9
`,
  );
  chmodSync(path.join(dir, 'bb'), 0o755);
  return { dir, argvFile };
}

// DROPPING A WHOLE DIRECTORY IS WRONG WHEN `gh` SHARES ONE WITH `bash` ITSELF.
// On GitHub's `ubuntu-latest` runners `gh` ships via apt into `/usr/bin`,
// the same directory as `bash`, `env` and `grep` — so filtering out any
// directory containing `gh` (the prior approach) left `spawnSync('bash', …)`
// unable to resolve `bash` at all: `status: null`, `error.code: 'ENOENT'`,
// which is indistinguishable from a real test failure in the TAP summary.
// Measured 2026-10-20, CI run 39456622654.
//
// So the exclusion is a symlink farm, not a directory list: every executable
// reachable on the real PATH is linked into one fresh directory, except `gh`
// itself. `bash`, `env`, `node` (`_plot_landed` shells to it) and everything
// else stay resolvable; only `gh` is gone.
function pathWithoutGh() {
  const farm = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-no-gh-')));
  for (const dir of process.env.PATH.split(':')) {
    if (!dir) continue;
    let entries;
    try {
      entries = readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (name === 'gh') continue;
      const dest = path.join(farm, name);
      if (existsSync(dest)) continue;
      try {
        symlinkSync(path.join(dir, name), dest);
      } catch {
        // A broken source link or a races-with-itself name — skip it.
      }
    }
  }
  return farm;
}

test('plot-pr-merged: a Bitbucket branch with a merged PR reads as merged, with no gh on PATH', () => {
  const stub = makeBbOnlyStub({ mergedBranch: 'infra/x' });
  const noGhPath = `${stub.dir}:${pathWithoutGh()}`;
  const ghCheck = spawnSync('bash', ['-c', 'command -v gh'], { env: { ...process.env, PATH: noGhPath } });
  assert.notEqual(ghCheck.status, 0, 'the test PATH must not resolve gh at all');

  const res = sourcedPrMerged('pr_merged infra/x', stub.dir, { PLOT_HOST: 'bitbucket', PATH: noGhPath });
  assert.equal(res.code, 0, `a Bitbucket merge reads as merged: ${res.stderr}`);
});

test('plot-pr-merged: a Bitbucket branch with no merged PR reads as not merged', () => {
  const stub = makeBbOnlyStub({ mergedBranch: 'infra/other' });

  assert.equal(
    sourcedPrMerged('_plot_merged_lookup infra/x', stub.dir, { PLOT_HOST: 'bitbucket' }).stdout.trim(), 'none',
    'a branch with no merged PR of its own reads as none, even though another branch merged',
  );
  assert.equal(
    sourcedPrMerged('pr_merged infra/x', stub.dir, { PLOT_HOST: 'bitbucket' }).code, 1,
    'no merged PR for this branch means pr_merged refuses',
  );
});

test('plot-pr-merged: a branch name with ! \' ( ) * is encoded as url_encode does, and still reads as merged', () => {
  const branch = "bug/it's-(a)*!";
  const stub = makeBbOnlyStub({ mergedBranch: branch });
  assert.equal(
    sourcedPrMerged(`_plot_merged_lookup ${JSON.stringify(branch)}`, stub.dir, { PLOT_HOST: 'bitbucket' }).stdout.trim(),
    'found',
    'the stub matches the query bb_branch_query sends for the five characters encodeURIComponent leaves bare',
  );
});

test('plot-pr-merged: a Bitbucket branch with an open PR reads as found, and one without reads as none', () => {
  const stub = makeBbOnlyStub({ openRows: ['feature/x'] });
  const env = { PLOT_HOST: 'bitbucket' };
  assert.equal(sourcedPrMerged('_plot_open_lookup feature/x', stub.dir, env).stdout.trim(), 'found');
  assert.equal(
    sourcedPrMerged('_plot_open_lookup feature/other', stub.dir, env).stdout.trim(), 'none',
    'a row for another branch is not an open PR on this one',
  );
});

test('plot-pr-merged: a failing bb and an absent bb both read as unaskable, not none', () => {
  // A FAILING bb, stderr carrying a message `is_lookup_miss` does not
  // recognise as a genuine miss.
  const failDir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-prmerged-bbfail-')));
  writeFileSync(
    path.join(failDir, 'bb'),
    `#!/usr/bin/env bash
if [[ "$*" == *"--version"* ]]; then echo "bb version 1.9.0"; exit 0; fi
if [[ "$*" == *"--help"* ]]; then echo "bb pr list help"; exit 0; fi
echo "dial tcp: connection refused" >&2
exit 1
`,
  );
  chmodSync(path.join(failDir, 'bb'), 0o755);

  assert.equal(
    sourcedPrMerged('_plot_merged_lookup infra/x', failDir, { PLOT_HOST: 'bitbucket' }).stdout.trim(), 'unaskable',
  );
  assert.equal(
    sourcedPrMerged('_plot_open_lookup infra/x', failDir, { PLOT_HOST: 'bitbucket' }).stdout.trim(), 'unaskable',
  );
  assert.equal(sourcedPrMerged('pr_merged infra/x', failDir, { PLOT_HOST: 'bitbucket' }).code, 1);
  assert.equal(sourcedPrMerged('pr_open infra/x', failDir, { PLOT_HOST: 'bitbucket' }).code, 1);

  // AN ABSENT bb, on a PATH that resolves neither CLI.
  const emptyDir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-prmerged-none-')));
  assert.equal(
    sourcedPrMerged('_plot_merged_lookup infra/x', emptyDir, { PLOT_HOST: 'bitbucket' }).stdout.trim(), 'unaskable',
  );
  assert.equal(
    sourcedPrMerged('_plot_open_lookup infra/x', emptyDir, { PLOT_HOST: 'bitbucket' }).stdout.trim(), 'unaskable',
  );
  assert.equal(sourcedPrMerged('pr_merged infra/x', emptyDir, { PLOT_HOST: 'bitbucket' }).code, 1);
  assert.equal(sourcedPrMerged('pr_open infra/x', emptyDir, { PLOT_HOST: 'bitbucket' }).code, 1);
});

// --- plot-pr-merged.sh: the open lookup's row match and truncation guard ----
//
// `--branch` never filters `gh pr list`'s rows on GitHub (confirmed against
// the adapter directly: the flag is forwarded only to `--rich-open`'s
// recursive self-call), so `_plot_open_lookup` must match `.head` itself —
// these three cases are what a missing head filter fails.
test('plot-pr-merged: open lookup matches the asked branch, not just any open PR', () => {
  const stub = makeGhPrMergedStub();
  assert.equal(
    sourcedPrMerged('_plot_open_lookup feature/x', stub.dir, { PLOT_HOST: 'github' }).stdout.trim(), 'found',
    'an open PR on the asked branch',
  );
});

test('plot-pr-merged: open lookup reads none when the only open PR is on a different branch', () => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-prmerged-ghother-')));
  writeFileSync(
    path.join(dir, 'gh'),
    `#!/usr/bin/env bash
if [[ "$*" == *"--state open"* ]]; then
  printf '%s' '[{"number":5,"title":"t","state":"OPEN","headRefName":"feature/other","isDraft":false,"url":"u","updatedAt":"x","author":{"login":"a"},"headRefOid":"${'c'.repeat(40)}","mergedAt":null}]'
fi
`,
  );
  chmodSync(path.join(dir, 'gh'), 0o755);

  assert.equal(
    sourcedPrMerged('_plot_open_lookup feature/x', dir, { PLOT_HOST: 'github' }).stdout.trim(), 'none',
    'an open PR that is not on the asked branch must not read as found',
  );
});

test('plot-pr-merged: open lookup reads unaskable when the page is possibly truncated', () => {
  // `_plot_open_lookup` always asks `--limit 100`, so proving the truncation
  // guard fires needs a stub that returns exactly 100 rows — the boundary
  // `plot-host.sh` itself cannot prove complete (`pr_list_report_truncation`:
  // count == limit is unprovable; count < limit is proven complete).
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-prmerged-trunc-')));
  const rows = Array.from({ length: 100 }, (_, i) => ({
    number: i + 1, title: 't', state: 'OPEN', headRefName: `feature/other-${i}`, isDraft: false, url: 'u',
    updatedAt: 'x', author: { login: 'a' }, headRefOid: 'c'.repeat(40), mergedAt: null,
  }));
  writeFileSync(
    path.join(dir, 'gh'),
    `#!/usr/bin/env bash
if [[ "$*" == *"--state open"* ]]; then
  printf '%s' ${JSON.stringify(JSON.stringify(rows))}
fi
`,
  );
  chmodSync(path.join(dir, 'gh'), 0o755);

  const res = sourcedPrMerged('_plot_open_lookup feature/x', dir, { PLOT_HOST: 'github' });
  assert.equal(
    res.stdout.trim(), 'unaskable',
    'a page the host could not prove complete must not be read as none, even though feature/x is absent from it',
  );
});

// ---------------------------------------------------------------------------
// WHO LISTS THE ISSUES — `issue-list` and `issue-view` ask the domain.
//
// THE TESTS REPLAY 2026-10-01 (#1131). Both ops tested `tracker_scheme = jira`
// and sent every other scheme to the git host, so
// `PLOT_HOST=github PLOT_TRACKER=linear issue-list` exited 0 having called
// `gh issue list` — a repository tracking in Linear shown GitHub's issues
// under Linear's name. `issueSource` had decided this since #1132 and the
// shell had no way to ask it.
//
// EVERY REFUSAL ASSERTS THE ABSENT CALL, not just the exit code. A fix that
// prints the reason and exits 4 AFTER spending the host call passes an
// exit-code test and still leaks the request; `argvOf` returns null only when
// the stub was never invoked, which is the fact that cannot be faked.
// ---------------------------------------------------------------------------

test('host: issue-list refuses a tracker no connector lists, and spends no host call', () => {
  // `linear` is the measured case from #1131: a real vendor with no connector.
  const stubs = makeStubs({ ghJson: '[]' });
  const res = runAllowFail(['issue-list', '--limit', '5'], {
    env: { PLOT_HOST: 'github', PLOT_TRACKER: 'linear' },
    stubs,
  });
  assert.equal(res.code, 4, `exit 4 says this cannot be asked at all: ${res.stderr}`);
  assert.match(res.stderr, /linear/, 'the refusal names the scheme that has no lister');
  assert.equal(argvOf(stubs.ghArgv), null, 'gh is never called for a tracker it does not own');
});

test('host: issue-list asks the github git host for Tracker: plot, same as no tracker', () => {
  // A repository declaring `plot` tracks in its own plans, and `plot` reads
  // the same as an empty declaration: the git host lists its own issues.
  const stubs = makeStubs({ ghJson: '[]' });
  const res = runAllowFail(['issue-list'], {
    env: { PLOT_HOST: 'github', PLOT_TRACKER: 'plot' },
    stubs,
  });
  assert.equal(res.code, 0, res.stderr);
  const argv = argvOf(stubs.ghArgv);
  assert.ok(argv, 'gh is called for a repository declaring Tracker: plot');
  assert.deepEqual(argv.slice(0, 2), ['issue', 'list']);
});

test('host: issue-list refuses github-issues on bitbucket, naming the host it needs', () => {
  // THE `onlyOnHost` CASE. An entry reading only the scheme would find
  // `github-issues` in the lister list and call `bb`, so this is what catches
  // a fix that ignores the host half of the rule.
  const stubs = makeStubs();
  const res = runAllowFail(['issue-list'], {
    env: { PLOT_HOST: 'bitbucket', PLOT_TRACKER: 'github-issues' },
    stubs,
  });
  assert.equal(res.code, 4, res.stderr);
  assert.match(res.stderr, /github/, 'the refusal names the git host the scheme needs');
  assert.equal(argvOf(stubs.bbArgv), null, 'bb never lists GitHub issues');
});

test('host: issue-view refuses a tracker no connector lists, and spends no host call', () => {
  // The same question with the same three answers and the same exit codes: a
  // consumer mapping 4 to `unsupported` needs no second table for this op.
  const stubs = makeStubs({ ghJson: '{}' });
  const res = runAllowFail(['issue-view', '7'], {
    env: { PLOT_HOST: 'github', PLOT_TRACKER: 'linear' },
    stubs,
  });
  assert.equal(res.code, 4, res.stderr);
  assert.match(res.stderr, /linear/);
  assert.equal(argvOf(stubs.ghArgv), null, 'gh issue view is never spent on a refused tracker');
});

test('host: an unaskable issue-source entry exits 1 and never falls through to the host', () => {
  // THE FALL-THROUGH IS THE DEFECT, so a bundle that cannot answer must not
  // reopen it. Exit 1 is what every caller already reads as *the question
  // failed*; exit 4 means *this host cannot be asked at all*, and collapsing
  // the two reproduces `an-outage-is-not-an-answer` — a list that says "none"
  // because it could not ask.
  //
  // The script is COPIED and the copy's bundle removed. Deleting the real
  // artifact would break every other test in this file and leave the checkout
  // dirty.
  const stubs = makeStubs({ ghJson: '[]' });
  const scripts = path.join(stubs.dir, 'scripts');
  cpSync(path.join(here, '..', '..', 'skills', 'plot', 'scripts'), scripts, { recursive: true });
  rmSync(path.join(scripts, 'board', 'plot-issue-source.mjs'));
  const res = spawnSync('bash', [path.join(scripts, 'plot-host.sh'), 'issue-list'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${stubs.dir}:${process.env.PATH}`,
      ...budgetEnvFor(stubs),
      // AN EMPTY TRACKER, which is the case that WOULD have reached the git
      // host: this proves the refusal comes from the unaskable rule and not
      // from a scheme nobody lists.
      PLOT_HOST: 'github',
      PLOT_TRACKER: '',
    },
  });
  assert.equal(res.status, 1, `the question failed, not the host: ${res.stderr}`);
  assert.match(res.stderr, /plot-issue-source\.mjs/, 'the sentence names the entry that could not answer');
  assert.equal(argvOf(stubs.ghArgv), null, 'an unaskable rule spends no host call');
});

test('host: an empty Tracker still asks the git host — absent is not false', () => {
  // THE REGRESSION LOCK for the rule's one permissive answer. A repository
  // that declared no tracker asks its git host, and empty stdin is a COMPLETE
  // answer to the entry rather than a failure.
  const stubs = makeStubs({ ghJson: '[]' });
  const res = runAllowFail(['issue-list'], {
    env: { PLOT_HOST: 'github', PLOT_TRACKER: '' },
    stubs,
  });
  assert.equal(res.code, 0, res.stderr);
  const argv = argvOf(stubs.ghArgv);
  assert.ok(argv, 'gh is called for a repository that declared no tracker');
  assert.deepEqual(argv.slice(0, 2), ['issue', 'list']);
});

test('host: issue-list with Tracker: github-issues on github still calls gh', () => {
  // The lister whose host matches is unaffected — the arm it always took.
  const stubs = makeStubs({ ghJson: '[]' });
  const res = runAllowFail(['issue-list'], {
    env: { PLOT_HOST: 'github', PLOT_TRACKER: 'github-issues' },
    stubs,
  });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(argvOf(stubs.ghArgv).slice(0, 2), ['issue', 'list']);
});

// --- pr-list --rich-open: the verdicts of the open PRs only -----------------
//
// THE MEASUREMENT BEHIND THE FLAG. 2026-10-01 on this repository,
// `--rich --state all --limit 1000` took 43.0 s and the same call without the
// rich fields took 7.3 s, while all 1000 rows were terminal (964 `MERGED`, 36
// `CLOSED`, 0 `OPEN`) — so 36 s bought four verdicts about heads nobody can act
// on. Re-measured 2026-10-02 with 3 PRs open: `--rich --state open` is
// 2.6-3.3 s and `--state all` is 8.6-10.5 s.
//
// The four rich fields are verdicts about a PR's HEAD, and a terminal head is
// finished: no check will run against it and no review will change. So they are
// asked of the open pull requests and everything else comes back plain.

/**
 * A `gh` stub that answers the two calls `--rich-open` makes, and records both.
 *
 * APPENDS one line per invocation, where `makeStubs` overwrites: the whole
 * contract here is that TWO calls go out with different field lists, and an
 * overwriting record would show only the second and hide the first entirely.
 *
 * A state may FAIL rather than answer, which is the shape the failure
 * assertions need — a failing open call and a failing all call are two
 * different implementations' bugs and must each exit non-zero with no rows.
 */
const makeSplitGhStub = ({ open = '[]', all = '[]', failOpen = null, failAll = null } = {}) => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-split-')));
  const argvFile = path.join(dir, 'gh.argv');
  const q = (s: string) => s.replace(/'/g, `'\\''`);
  const arm = (payload: string, fail: null) => (fail != null
    ? `  printf '%s\\n' '${q(fail)}' >&2\n  exit 1\n`
    : `  printf '%s' '${q(payload)}'\n  exit 0\n`);
  writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "${argvFile}"
if [[ "$*" == *"--state open"* ]]; then
${arm(open, failOpen)}fi
if [[ "$*" == *"--state all"* ]]; then
${arm(all, failAll)}fi
printf '%s' '[]'
`);
  chmodSync(path.join(dir, 'gh'), 0o755);
  return { dir, ghArgv: argvFile };
};

/** The `gh pr list` invocations one stub saw, in order. */
const prListCallsOf = (stub: { dir?: any; ghArgv: any; }) =>
  (argvOf(stub.ghArgv) ?? []).filter((l) => l.startsWith('pr list'));

const OPEN_RICH_ROW = '[{"number":7,"title":"Open","state":"OPEN",'
  + '"headRefName":"feature/open","isDraft":false,'
  + '"statusCheckRollup":[{"conclusion":"SUCCESS"}],'
  + '"mergeable":"MERGEABLE","mergeStateStatus":"CLEAN","reviewDecision":"APPROVED",'
  + '"url":"https://example.invalid/7","updatedAt":"2026-10-01T12:00:00Z",'
  + '"author":{"login":"jwloka"}}]';

// `--state all` returns the open PR TOO — the host does not know about the
// split — plus the terminal rows. The plain field list is what the plain arm
// asks for.
const ALL_PLAIN_ROWS = '[{"number":7,"title":"Open","state":"OPEN",'
  + '"headRefName":"feature/open","isDraft":false,"url":"https://example.invalid/7",'
  + '"updatedAt":"2026-10-01T12:00:00Z","author":{"login":"jwloka"}},'
  + '{"number":6,"title":"Merged","state":"MERGED","headRefName":"feature/merged",'
  + '"isDraft":false,"url":"https://example.invalid/6",'
  + '"updatedAt":"2026-09-30T09:00:00Z","author":{"login":"jwloka"}},'
  + '{"number":5,"title":"Closed","state":"CLOSED","headRefName":"feature/closed",'
  + '"isDraft":true,"url":"https://example.invalid/5",'
  + '"updatedAt":"2026-09-29T09:00:00Z","author":{"login":"eins78"}}]';

const splitRows = (stub: { dir: any; ghArgv: string; }) =>
  run(['pr-list', '--rich-open', '--state', 'all', '--limit', '1000'],
    { env: { PLOT_HOST: 'github' }, stubs: stub })
    .trim().split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l));

test('host: pr-list --rich-open asks the rich fields of --state open only', () => {
  const stub = makeSplitGhStub({ open: OPEN_RICH_ROW, all: ALL_PLAIN_ROWS });
  splitRows(stub);
  const calls = prListCallsOf(stub);
  assert.equal(calls.length, 2, `two calls, got: ${JSON.stringify(calls)}`);

  const openCall = calls.find((c) => c.includes('--state open'));
  const allCall = calls.find((c) => c.includes('--state all'));
  assert.ok(openCall, 'one call asks --state open');
  assert.ok(allCall, 'one call asks --state all');

  // THE RICH FIELD IS THE EXPENSIVE ONE, and it is what separates the two
  // calls. `statusCheckRollup` is a per-row resolution; everything else on the
  // plain list is a scalar column on the PR node.
  assert.ok(openCall.includes('statusCheckRollup'),
    'the open call asks for the rollup');
  assert.ok(!allCall.includes('statusCheckRollup'),
    'the all call does NOT ask for the rollup — that is the 36 s');
  assert.ok(!allCall.includes('mergeable'), 'nor for mergeability');
  assert.ok(!allCall.includes('reviewDecision'), 'nor for the review decision');
});

test('host: pr-list --rich-open gives a terminal row every field a rich row has', () => {
  // A TERMINAL ROW MUST CARRY EVERY FIELD A RICH ROW CARRIES, so one shape
  // reaches every consumer and nobody has to ask which call produced a row.
  const stub = makeSplitGhStub({ open: OPEN_RICH_ROW, all: ALL_PLAIN_ROWS });
  const rows = splitRows(stub);
  const merged = rows.find((r) => r.number === 6);
  assert.ok(merged, 'the merged row is emitted');

  // The plain GitHub arm now asks for these, so they are REAL rather than absent.
  assert.equal(merged.draft, false, 'draft comes from isDraft');
  assert.equal(merged.url, 'https://example.invalid/6');
  assert.equal(merged.updatedAt, '2026-09-30T09:00:00Z',
    'updatedAt travels, or the store could never advance its watermark');
  assert.equal(merged.head, 'feature/merged');
  assert.equal(merged.author, 'jwloka');

  // The four verdicts take the ABSENT values the Bitbucket arm already emits.
  // `unknown` means NOT ASKED, never *no checks* — the board's fold takes the
  // verdict it already holds for the same number.
  assert.equal(merged.checks, 'unknown');
  assert.equal(merged.mergeable, 'unknown');
  assert.equal(merged.review, '');
  assert.deepEqual(merged.failing_checks, []);

  // A CLOSED row is terminal for the same reason, and its own `isDraft` travels.
  const closed = rows.find((r) => r.number === 5);
  assert.equal(closed.state, 'CLOSED');
  assert.equal(closed.draft, true, 'the plain arm answers isDraft per row');
  assert.equal(closed.checks, 'unknown');
  assert.equal(closed.author, 'eins78');
});

test('host: pr-list --rich-open keeps the open row RICH and emits it once', () => {
  // A PR THAT IS OPEN APPEARS IN BOTH PAYLOADS. The plain half is filtered to
  // the terminal states, so the open row is emitted once — from the rich call —
  // and no plain row can overwrite a rich one. Filtered rather than ordered,
  // because a consumer that de-dupes differently must not reach a different
  // answer.
  const stub = makeSplitGhStub({ open: OPEN_RICH_ROW, all: ALL_PLAIN_ROWS });
  const rows = splitRows(stub);
  const sevens = rows.filter((r) => r.number === 7);
  assert.equal(sevens.length, 1, 'the open PR is emitted exactly once');
  assert.equal(sevens[0].checks, 'green', 'and it carries the verdict the rich call bought');
  assert.equal(sevens[0].mergeable, 'mergeable');
  assert.equal(sevens[0].review, 'APPROVED');

  const numbers = rows.map((r) => r.number).sort((a, b) => a - b);
  assert.deepEqual(numbers, [5, 6, 7], 'every PR once, none lost and none doubled');
});

test('host: pr-list --rich-open exits non-zero and prints no rows when the OPEN call fails', () => {
  const stub = makeSplitGhStub({
    all: ALL_PLAIN_ROWS, failOpen: 'gh: could not list open pull requests',
  });
  const res = runAllowFail(['pr-list', '--rich-open', '--state', 'all', '--limit', '1000'],
    { env: { PLOT_HOST: 'github' }, stubs: stub });
  assert.notEqual(res.code, 0, 'a failed half is not a whole answer');
  assert.equal(res.stdout.trim(), '', 'no rows — the terminal half must not stand in');
});

test('host: pr-list --rich-open exits non-zero and prints no rows when the ALL call fails', () => {
  // THE FIXTURE THAT CATCHES THE STREAMING IMPLEMENTATION. The open call
  // SUCCEEDS here, so an adapter that printed its rows as they arrived would
  // leave three open PRs on stdout and a caller reading emptiness would take
  // that for the whole history. Both payloads are buffered and printed only
  // after both calls answer.
  const stub = makeSplitGhStub({
    open: OPEN_RICH_ROW, failAll: 'gh: could not list pull requests',
  });
  const res = runAllowFail(['pr-list', '--rich-open', '--state', 'all', '--limit', '1000'],
    { env: { PLOT_HOST: 'github' }, stubs: stub });
  assert.notEqual(res.code, 0, 'a failed half is not a whole answer');
  assert.equal(res.stdout.trim(), '',
    'the open rows are NOT printed — a short list reported as whole is the quiet wrong answer');
});

test('host: pr-list --rich-open carries the caller\'s window to both calls', () => {
  // A WINDOW THE CALLER SET APPLIES TO BOTH HALVES, or the two would answer
  // about different populations and the union would be neither.
  const stub = makeSplitGhStub({ open: OPEN_RICH_ROW, all: ALL_PLAIN_ROWS });
  run(['pr-list', '--rich-open', '--state', 'all', '--limit', '1000',
    '--since', '2026-09-20T18:42:10Z'], { env: { PLOT_HOST: 'github' }, stubs: stub });
  const calls = prListCallsOf(stub);
  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.ok(call.includes('updated:>2026-09-20T18:42:10Z'),
      `the window reaches every call: ${call}`);
    assert.ok(call.includes('--limit 1000'), `so does the limit: ${call}`);
  }
});

test('host: pr-list --rich-open over --state open makes ONE call', () => {
  // THE SPLIT IS ONLY WORTH MAKING OVER A SET THAT HOLDS TERMINAL ROWS. Asked
  // about the open PRs alone, both calls would list the same population and the
  // second would be pure waste, so this collapses to plain `--rich`.
  const stub = makeSplitGhStub({ open: OPEN_RICH_ROW });
  const out = run(['pr-list', '--rich-open', '--state', 'open'],
    { env: { PLOT_HOST: 'github' }, stubs: stub });
  assert.equal(prListCallsOf(stub).length, 1, 'one call, not two');
  assert.equal(JSON.parse(out.trim()).checks, 'green', 'and it is the rich one');
});

test('host: bitbucket --rich-open emits the same rows as --rich', () => {
  // BITBUCKET ASKS THE HOST NO VERDICT, so its rows are already `unknown`
  // whatever the state and there is no second call to save. The flag therefore
  // answers exactly as `--rich` does rather than growing a Bitbucket-shaped
  // variant of a GitHub problem.
  const bbRow = '[{"id":9,"title":"T","state":"MERGED",'
    + '"source":{"branch":{"name":"feature/y"}},"updated_on":"2026-09-30T09:00:00Z",'
    + '"links":{"html":{"href":"https://example.invalid/9"}},'
    + '"author":{"nickname":"jwloka"}}]';
  const env = { PLOT_HOST: 'bitbucket' };
  const rich = run(['pr-list', '--rich', '--state', 'merged'],
    { env, stubs: makeStubs({ bbJson: bbRow }) });
  const richOpen = run(['pr-list', '--rich-open', '--state', 'merged'],
    { env, stubs: makeStubs({ bbJson: bbRow }) });
  assert.equal(richOpen, rich, 'byte-identical output');
  const row = JSON.parse(richOpen.trim());
  assert.equal(row.checks, 'unknown', 'unknown because the host cannot say, not because of the split');
  assert.equal(row.head, 'feature/y');
});

test('host: pr-list --rich-open bounds each call, so the union may exceed --limit', () => {
  // THE BEHAVIOUR CHANGE THE PLAN DID NOT ANTICIPATE, measured 2026-10-02 on
  // this repository: with 5 PRs open, `--rich-open --limit 5` answered 6 rows
  // where `--rich --limit 5` answered 5. The open call returned an open PR that
  // fell outside the plain call's newest-5 page, so the union is larger than
  // either page.
  //
  // IT IS NOT TRIMMED, AND THAT IS THE DECISION RATHER THAN AN OVERSIGHT.
  // Trimming to `--limit` would drop either a verdict the rich call just bought
  // or a terminal row the store needs, and this op cannot say which the caller
  // wants. Over-answering is the safe direction: a caller joining against refs
  // reads a row it did not expect, where a dropped row reads as *no PR* — the
  // failure `pr_list_report_truncation` and #333 are both about.
  //
  // HARMLESS FOR EVERY CALLER TODAY. The board is the only one passing the flag
  // and asks 1000 against 5 open.
  const stub = makeSplitGhStub({
    // The open call answers one PR the plain page does not carry.
    open: '[{"number":99,"title":"Old open","state":"OPEN","headRefName":"feature/old-open",'
      + '"isDraft":false,"statusCheckRollup":[{"conclusion":"SUCCESS"}],'
      + '"mergeable":"MERGEABLE","mergeStateStatus":"CLEAN","reviewDecision":"",'
      + '"url":"https://example.invalid/99","updatedAt":"2026-01-01T00:00:00Z",'
      + '"author":{"login":"jwloka"}}]',
    // The plain page is full of terminal rows and does NOT include #99.
    all: '[{"number":6,"title":"M","state":"MERGED","headRefName":"feature/m",'
      + '"isDraft":false,"url":"u6","updatedAt":"2026-09-30T09:00:00Z",'
      + '"author":{"login":"jwloka"}}]',
  });
  const rows = run(['pr-list', '--rich-open', '--state', 'all', '--limit', '1'],
    { env: { PLOT_HOST: 'github' }, stubs: stub })
    .trim().split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((r) => r.number).sort((a, b) => a - b), [6, 99],
    'both calls contribute; neither page is trimmed to the other');
  // The open row keeps the verdict the rich call bought.
  assert.equal(rows.find((r) => r.number === 99).checks, 'green');
  // The terminal row carries the absent values.
  assert.equal(rows.find((r) => r.number === 6).checks, 'unknown');
});

// --- issue-list --state closed ---------------------------------------------
//
// The closed read is the same op with a state, a lower bound and a page token.
// Three arms, three answers: GitHub searches, Jira needs `Ticket prefixes`
// declared and exits 4 without one (running no curl), Bitbucket exits 4 and
// runs no `bb`. The stubs record argv, so "ran nothing" is asserted.

const runGh = (args: string[], stub: { dir: any; ghArgv?: string; bbArgv?: string; }, extraEnv = {}) =>
  spawnSync('bash', [adapter, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stub.dir}:${process.env.PATH}`, PLOT_HOST: 'github', ...extraEnv },
  });

test('host: issue-list github --state closed searches by close date, asks no sort, and carries closedAt', () => {
  const stubs = makeStubs({
    ghJson: JSON.stringify([
      { number: 7, title: 'Done thing', url: 'u', createdAt: '2026-08-01T00:00:00Z', closedAt: '2026-09-02T10:00:00Z' },
    ]),
  });
  const res = runGh(['issue-list', '--state', 'closed', '--since', '2026-09-01T00:00:00Z'], stubs);
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(JSON.parse(res.stdout.trim()), {
    number: 7, title: 'Done thing', url: 'u', createdAt: '2026-08-01T00:00:00Z',
    status: 'closed', statusCategory: 'Done', assignees: [], releases: [], closedAt: '2026-09-02T10:00:00Z',
  });
  const argv = readFileSync(stubs.ghArgv, 'utf8').split('\n');
  assert.equal(argv[argv.indexOf('--state') + 1], 'closed');
  // GitHub search ignores `sort:closed-desc` (measured 2026-10-13), so no sort
  // qualifier is sent and the adapter sorts by `closedAt`.
  assert.equal(argv[argv.indexOf('--search') + 1], 'closed:>=2026-09-01T00:00:00Z');
  assert.equal(argv[argv.indexOf('--json') + 1], 'number,title,url,createdAt,assignees,issueType,milestone,closedAt,labels');
});

// --- issue-list github: a `gh` too old for `issueType` -------------------
//
// A `gh` that does not know `issueType` refuses the whole `--json` call, so a
// single attempt lost every row. The stub keys on the `--json` argument, never
// on call order: a stub that failed the first call and answered the second
// would also pass an adapter that retried on any failure.
const issueTypeGhStub = (stubs: { dir: any; ghArgv?: string; bbArgv?: string; }, { other = null } = {}) => {
  const log = path.join(stubs.dir, 'issue-calls');
  const rows = JSON.stringify([{ number: 9, title: 'Old gh', url: 'u9', createdAt: 'c9', assignees: [{ login: 'alice' }] }]);
  writeFileSync(path.join(stubs.dir, 'gh'),
    `#!/usr/bin/env bash\n` +
    `echo "$*" >> "${log}"\n` +
    (other === null ? '' : `echo '${other}' >&2; exit 1\n`) +
    `for a in "$@"; do case "$a" in *issueType*) echo 'Unknown JSON field: "issueType"' >&2; exit 1 ;; esac; done\n` +
    `printf '%s' '${rows}'\n`);
  chmodSync(path.join(stubs.dir, 'gh'), 0o755);
  return log;
};

test('host: issue-list github asks again without issueType where gh does not know the field', () => {
  const stubs = makeStubs();
  const log = issueTypeGhStub(stubs);
  const res = runGh(['issue-list'], stubs);
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(JSON.parse(res.stdout.trim()), {
    number: 9, title: 'Old gh', url: 'u9', createdAt: 'c9',
    status: 'open', statusCategory: 'To Do', assignees: ['alice'], releases: [],
  });
  const calls = readFileSync(log, 'utf8').trim().split('\n');
  assert.equal(calls.length, 2);
  assert.match(calls[0], /--json number,title,url,createdAt,assignees,issueType,milestone$/);
  assert.match(calls[1], /--json number,title,url,createdAt,assignees,milestone$/);
});

test('host: issue-list github asks once where gh fails for a reason other than issueType', () => {
  const stubs = makeStubs();
  const log = issueTypeGhStub(stubs, { other: 'API rate limit exceeded for user ID 1' });
  const res = runGh(['issue-list'], stubs);
  assert.notEqual(res.status, 0);
  assert.equal(res.stdout, '');
  assert.match(res.stderr, /rate limit/);
  assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 1);
});

test('host: issue-list github open rows carry no closedAt and ask for none', () => {
  const stubs = makeStubs({ ghJson: JSON.stringify([{ number: 1, title: 't', url: 'u', createdAt: 'c' }]) });
  const res = runGh(['issue-list'], stubs);
  assert.equal(res.status, 0, res.stderr);
  assert.ok(!('closedAt' in JSON.parse(res.stdout.trim())));
  assert.ok(!readFileSync(stubs.ghArgv, 'utf8').includes('--search'));
});

test('host: issue-list --state closed without --since, or with a bad one, is a usage error', () => {
  const stubs = makeStubs({ ghJson: '[]' });
  for (const args of [
    ['issue-list', '--state', 'closed'],
    ['issue-list', '--state', 'closed', '--since', '2026-09-01" OR 1=1'],
    ['issue-list', '--state', 'closed', '--since', '2026-09-01T12'],
    ['issue-list', '--state', 'merged'],
  ]) {
    const res = runGh(args, stubs);
    assert.notEqual(res.status, 0, args.join(' '));
    assert.notEqual(res.status, 3);
    assert.notEqual(res.status, 4);
    assert.equal(res.stdout, '');
  }
});

test('host: issue-list bitbucket --state closed exits 4 with a reason and runs no bb', () => {
  const stub = makeStubs();
  const res = runBb(['issue-list', '--state', 'closed', '--since', '2026-09-01T00:00:00Z'], stub);
  assert.equal(res.status, 4, res.stderr);
  assert.equal(res.stdout, '');
  assert.match(res.stderr, /\S/);
  assert.ok(!existsSync(stub.bbArgv), 'bb must not run');
});

test('host: issue-list bitbucket --state changed exits 4 with a reason and runs no bb', () => {
  const stub = makeStubs();
  const res = runBb(['issue-list', '--state', 'changed', '--since', '2026-09-01T00:00:00Z'], stub);
  assert.equal(res.status, 4, res.stderr);
  assert.equal(res.stdout, '');
  assert.match(res.stderr, /\S/);
  assert.ok(!existsSync(stub.bbArgv), 'bb must not run');
});

test('host: issue-list jira --state closed without Ticket prefixes exits 4 and runs no curl', () => {
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJira(['issue-list', '--state', 'closed', '--since', '2026-09-01T00:00:00Z'], stub, {
    PLOT_TICKET_PREFIXES: '',
  });
  assert.equal(res.status, 4, res.stderr);
  assert.equal(res.stdout, '');
  assert.match(res.stderr, /Ticket prefixes/);
  assert.ok(!existsSync(stub.argvFile), 'curl must not run');
});

test('host: issue-list jira --state closed scopes by prefix, reads resolutiondate and prints the next token', () => {
  const body = JSON.stringify({
    issues: [{ key: 'PROJ-5', fields: {
      summary: 'Shipped', created: '2026-08-01T09:00:00.000+0000',
      resolutiondate: '2026-09-02T10:00:00.000+0000',
      status: { name: 'Done', statusCategory: { key: 'done', name: 'Done' } },
    } }],
    nextPageToken: 'tok-2',
  });
  const stub = makeJiraCurlStub({ body });
  const res = runJira(
    ['issue-list', '--state', 'closed', '--since', '2026-09-01T08:30:00Z', '--page-token', 'tok-1'],
    stub,
    { PLOT_TICKET_PREFIXES: 'PROJ' },
  );
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines, [
    {
      number: 'PROJ-5', title: 'Shipped', url: 'https://acme.atlassian.net/browse/PROJ-5',
      createdAt: '2026-08-01T09:00:00.000+0000', status: 'Done', statusCategory: 'Done', assignees: [], releases: [],
      closedAt: '2026-09-02T10:00:00.000+0000',
    },
    { nextPageToken: 'tok-2' },
  ]);
  const argv = readFileSync(stub.argvFile, 'utf8').split('\n');
  // D20: the closed read drops the person clause with the open read's, once a
  // project scope exists — the lanes show every ticket of the declared
  // projects, not just the reader's own.
  assert.ok(argv.includes('jql=resolved >= "2026-09-01 08:30" AND project IN (PROJ) ORDER BY resolved DESC'));
  assert.ok(argv.includes('fields=summary,created,status,assignee,issuetype,fixVersions,resolution,resolutiondate'));
  assert.ok(argv.includes('maxResults=100'));
  assert.ok(argv.includes('nextPageToken=tok-1'));
});

test('host: issue-list jira --state closed with a date-only --since sends the date alone, and a last page prints no token', () => {
  const body = JSON.stringify({ issues: [{ key: 'PROJ-6', fields: {
    summary: 'Shipped', created: 'c', resolutiondate: '2026-09-03T10:00:00.000+0000',
    status: { name: 'Done', statusCategory: { key: 'done', name: 'Done' } },
  } }] });
  const stub = makeJiraCurlStub({ body });
  const res = runJira(['issue-list', '--state', 'closed', '--since', '2026-09-01'], stub, { PLOT_TICKET_PREFIXES: 'PROJ' });
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(res.stdout.trim().split('\n').map((l) => JSON.parse(l).number), ['PROJ-6']);
  const argv = readFileSync(stub.argvFile, 'utf8').split('\n');
  assert.ok(argv.includes('jql=resolved >= "2026-09-01" AND project IN (PROJ) ORDER BY resolved DESC'), argv.join('\n'));
});

test('host: issue-list jira --state changed sends since as relative minutes, so the reader\'s profile zone cannot shift it', () => {
  const body = JSON.stringify({ issues: [{ key: 'PROJ-7', fields: {
    summary: 'Edited', created: 'c', updated: '2026-09-03T10:00:00.000+0000',
    status: { name: 'To Do', statusCategory: { key: 'new', name: 'To Do' } },
  } }] });
  const stub = makeJiraCurlStub({ body });
  const since = new Date(Date.now() - 90 * 60_000).toISOString();
  const res = runJira(['issue-list', '--state', 'changed', '--since', since], stub, { PLOT_TICKET_PREFIXES: 'PROJ' });
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(res.stdout.trim().split('\n').map((l) => JSON.parse(l).updatedAt), ['2026-09-03T10:00:00.000+0000']);
  const argv = readFileSync(stub.argvFile, 'utf8').split('\n');
  const jql = argv.find((line) => line.startsWith('jql='));
  const match = /^jql=updated >= "-(\d+)m" AND project IN \(PROJ\) ORDER BY updated DESC$/.exec(jql ?? '');
  assert.ok(match, jql);
  // 90 minutes back plus the 5-minute skew margin, rounded up; a run that
  // crosses a minute boundary reads one more.
  assert.ok(Number(match[1]) >= 95 && Number(match[1]) <= 97, jql);
});

// THE LIST READS CLOSED AS issue-view DOES: `statusCategory.key == "done"` or a
// resolution, never the localised `name`. Each ticket is also asked through
// `issue-view`, so the shared rule is proved to answer both arms alike.
const LOCALISED = [
  { key: 'PROJ-21', fields: { summary: 'a', created: 'c', updated: 'u1', resolutiondate: 'r1', status: { name: 'Fertig', statusCategory: { key: 'done', name: 'Fertig' } } } },
  { key: 'PROJ-22', fields: { summary: 'b', created: 'c', updated: 'u2', status: { name: 'In Arbeit', statusCategory: { key: 'indeterminate', name: 'In Arbeit' } } } },
  { key: 'PROJ-23', fields: { summary: 'c', created: 'c', updated: 'u3', resolutiondate: 'r3', resolution: { name: 'Erledigt' }, status: { name: 'Offen', statusCategory: { key: 'new', name: 'Offen' } } } },
];

test('host: issue-list jira --state changed reads a localised done, an in-progress and a resolved To Do by key and resolution', () => {
  const stub = makeJiraCurlStub({ body: JSON.stringify({ issues: LOCALISED }) });
  const res = runJira(['issue-list', '--state', 'changed', '--since', new Date(Date.now() - 60_000).toISOString()], stub, { PLOT_TICKET_PREFIXES: 'PROJ' });
  assert.equal(res.status, 0, res.stderr);
  const rows = res.stdout.trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.number);
  assert.deepEqual(rows.map((r) => [r.number, r.statusCategory, r.closedAt]), [
    ['PROJ-21', 'Done', 'r1'],
    ['PROJ-22', 'In Progress', undefined],
    ['PROJ-23', 'Done', 'r3'],
  ]);
  const fields = readFileSync(stub.argvFile, 'utf8').split('\n').find((l) => l.startsWith('fields='));
  assert.ok(fields.split(/[=,]/).includes('resolution'), fields);
});

for (const [ticket, want] of [[LOCALISED[0], 'closed'], [LOCALISED[1], 'open'], [LOCALISED[2], 'closed']]) {
  test(`host: issue-view jira answers ${want} for ${ticket.key}, as the list reads it`, () => {
    const stub = makeJiraCurlStub({ body: JSON.stringify(ticket) });
    const res = runJira(['issue-view', ticket.key], stub);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(JSON.parse(res.stdout).state, want);
  });
}

test('host: issue-list jira --state changed without Ticket prefixes exits 4 and runs no curl', () => {
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJira(['issue-list', '--state', 'changed', '--since', '2026-09-01T00:00:00Z'], stub, {
    PLOT_TICKET_PREFIXES: '',
  });
  assert.equal(res.status, 4, res.stderr);
  assert.equal(res.stdout, '');
  assert.match(res.stderr, /Ticket prefixes/);
  assert.ok(!existsSync(stub.argvFile), 'curl must not run');
});

// --- Jira versions: `version-list` and `issue-list --fix-version` -----------
//
// The two shell halves of `Tracker.versionRead`. The adapter decides whether a
// name is known; these tests pin what the shell sends and prints.

test('host: version-list jira asks one project and prints name, released and releaseDate per version', () => {
  const body = JSON.stringify([
    { id: '1', name: 'kus-portal-101', released: true, releaseDate: '2026-09-30' },
    { id: '2', name: 'kus-portal-102' },
  ]);
  const stub = makeJiraCurlStub({ body });
  const res = runJira(['version-list', 'PROJ'], stub);
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(res.stdout.trim().split('\n').map((l) => JSON.parse(l)), [
    { name: 'kus-portal-101', released: true, releaseDate: '2026-09-30' },
    { name: 'kus-portal-102', released: false, releaseDate: null },
  ]);
  assert.ok(readFileSync(stub.argvFile, 'utf8').split('\n').includes('https://acme.atlassian.net/rest/api/2/project/PROJ/versions'));
});

test('host: version-list jira exits 3 on a 404 and on a 200 that is not JSON, never 0 or 2', () => {
  for (const [body, status] of [['{"errorMessages":["No project could be found with key \'PROJ\'."]}', 404], ['<html>proxy</html>', 200]]) {
    const res = runJira(['version-list', 'PROJ'], makeJiraCurlStub({ body, status }));
    assert.equal(res.status, 3, `${status}: ${res.stderr}`);
    assert.equal(res.stdout, '');
  }
});

test('host: version-list exits 4 where the tracker is not Jira', () => {
  const stub = makeJiraCurlStub({ body: '[]' });
  const res = runJira(['version-list', 'PROJ'], stub, { PLOT_TRACKER: 'github-issues' });
  assert.equal(res.status, 4, res.stderr);
  assert.ok(!existsSync(stub.argvFile), 'curl must not run');
});

test('host: issue-list jira --fix-version scopes by project, escapes the name and prints the next token', () => {
  const name = 'kus "102" \\ x';
  const searchBody = JSON.stringify({
    issues: [{ key: 'PROJ-8', fields: { summary: 'In the release', created: 'c', status: { name: 'Done', statusCategory: { key: 'done', name: 'Done' } } } }],
    nextPageToken: 'tok-2',
  });
  const stub = makeVersionAwareCurlStub({ versions: { PROJ: [{ name }], OTHER: [{ name: 'unrelated' }] }, searchBody });
  const res = runJira(['issue-list', '--fix-version', name, '--limit', '500'], stub, { PLOT_TICKET_PREFIXES: 'PROJ, OTHER' });
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(res.stdout.trim().split('\n').map((l) => JSON.parse(l)), [
    { number: 'PROJ-8', title: 'In the release', url: 'https://acme.atlassian.net/browse/PROJ-8', createdAt: 'c', status: 'Done', statusCategory: 'Done', assignees: [], releases: [] },
    { nextPageToken: 'tok-2' },
  ]);
  const argv = readFileSync(stub.argvFile, 'utf8').split('\n');
  assert.ok(argv.includes('jql=fixVersion = "kus \\"102\\" \\\\ x" AND project IN (PROJ, OTHER) ORDER BY created DESC'), argv.join('\n'));
  assert.ok(argv.includes('maxResults=100'));
});

// A shared instance where OTHER also holds a version named `kus-portal-102`.
// The stub answers like Jira: a query with no project clause matches both
// projects' issues, and a query scoped to PROJ matches PROJ's alone.
test('host: issue-list jira --fix-version leaves out a same-named version of a project not in Ticket prefixes', () => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-jira-')));
  const issue = (key: string) => ({ key, fields: { summary: key, created: 'c', status: { name: 'Done', statusCategory: { key: 'done', name: 'Done' } } } });
  const both = Buffer.from(JSON.stringify({ issues: [issue('PROJ-1'), issue('OTHER-1')] })).toString('base64');
  const own = Buffer.from(JSON.stringify({ issues: [issue('PROJ-1')] })).toString('base64');
  const versions = Buffer.from(JSON.stringify([{ name: 'kus-portal-102' }])).toString('base64');
  writeFileSync(path.join(dir, 'curl'), `#!/usr/bin/env bash
body='${both}'
for a in "$@"; do case "$a" in
  */project/PROJ/versions) printf '%s' "$(printf '%s' '${versions}' | base64 -d)"; printf '\\n200'; exit 0 ;;
  jql=*"project IN (PROJ)"*) body='${own}' ;;
esac; done
printf '%s' "$body" | base64 -d; printf '\\n200'
`);
  chmodSync(path.join(dir, 'curl'), 0o755);
  const res = runJira(['issue-list', '--fix-version', 'kus-portal-102'], { dir }, { PLOT_TICKET_PREFIXES: 'PROJ' });
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(res.stdout.trim().split('\n').map((l) => JSON.parse(l).number), ['PROJ-1']);
});

test('host: issue-list jira --fix-version without Ticket prefixes exits 4 and runs no curl', () => {
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJira(['issue-list', '--fix-version', 'kus-portal-102'], stub, { PLOT_TICKET_PREFIXES: '' });
  assert.equal(res.status, 4, res.stderr);
  assert.match(res.stderr, /Ticket prefixes/);
  assert.ok(!existsSync(stub.argvFile), 'curl must not run');
});

// --- the --fix-version existence check, before the issue search is spent ---
//
// `fixVersion = "<name>"` alone matches nothing for a name Jira has never
// heard of and still exits 0 with no rows (measured 2026-10-21). The checks
// below pin the refusal, its placement before the search, and the cases a
// naive "empty means unknown" implementation would get wrong.

// A stub that answers differently per URL: `.../versions` for the existence
// check, `/search/jql` for the issue search — so a test can tell whether the
// search ran at all, not just what it returned.
function makeVersionAwareCurlStub({ versions = {}, searchBody = JIRA_SEARCH_OK, versionsStatus = 200 } = {}) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-jira-')));
  const argvFile = path.join(dir, 'curl.argv');
  const toB64 = (s: WithImplicitCoercion<string>) => Buffer.from(s, 'utf8').toString('base64');
  const cases = Object.entries(versions)
    .map(([project, list]) => `*"/project/${project}/versions"*) body='${toB64(JSON.stringify(list))}'; status='${versionsStatus}' ;;`)
    .join('\n');
  writeFileSync(path.join(dir, 'curl'), `#!/usr/bin/env bash
printf '%s\\n' "$@" >> "${argvFile}"
printf '===\\n' >> "${argvFile}"
body='${toB64(searchBody)}'; status='200'
for a in "$@"; do case "$a" in
${cases}
esac; done
printf '%s' "$(printf '%s' "$body" | base64 -d)"
printf '\\n%s' "$status"
`);
  chmodSync(path.join(dir, 'curl'), 0o755);
  return { dir, argvFile };
}

const callCount = (argvFile: PathOrFileDescriptor) => readFileSync(argvFile, 'utf8').split('===\n').filter((c) => c.trim() !== '').length;

test('host: issue-list jira --fix-version answers when the name is a known version', () => {
  const stub = makeVersionAwareCurlStub({ versions: { PROJ: [{ name: 'kus-portal-101' }, { name: 'kus-portal-102' }] } });
  const res = runJira(['issue-list', '--fix-version', 'kus-portal-102'], stub, { PLOT_TICKET_PREFIXES: 'PROJ' });
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(res.stdout.trim().split('\n').map((l) => JSON.parse(l).number), ['PROJ-123', 'PROJ-99']);
});

test('host: issue-list jira --fix-version exits 4 naming version-not-found and never reaches the issue search', () => {
  const stub = makeVersionAwareCurlStub({ versions: { PROJ: [{ name: 'kus-portal-101' }] } });
  const res = runJira(['issue-list', '--fix-version', 'kus-portal-102'], stub, { PLOT_TICKET_PREFIXES: 'PROJ' });
  assert.equal(res.status, 4, res.stderr);
  assert.equal(res.stdout, '');
  assert.match(res.stderr, /version-not-found: kus-portal-102/);
  const argv = readFileSync(stub.argvFile, 'utf8');
  assert.ok(!argv.includes('/search/jql'), 'the issue search must not run once the version is unknown');
});

test('host: issue-list jira --fix-version only counts a same-named version inside Ticket prefixes projects', () => {
  const stub = makeVersionAwareCurlStub({ versions: { PROJ: [{ name: 'other-name' }], OTHER: [{ name: 'kus-portal-102' }] } });
  const res = runJira(['issue-list', '--fix-version', 'kus-portal-102'], stub, { PLOT_TICKET_PREFIXES: 'PROJ' });
  assert.equal(res.status, 4, res.stderr);
  assert.match(res.stderr, /version-not-found: kus-portal-102/);
});

test('host: issue-list jira --fix-version propagates a failed version-list rather than reading it as not-found', () => {
  const stub = makeVersionAwareCurlStub({ versions: { PROJ: [{ name: 'irrelevant' }] }, versionsStatus: 500 });
  const res = runJira(['issue-list', '--fix-version', 'kus-portal-102'], stub, { PLOT_TICKET_PREFIXES: 'PROJ' });
  assert.equal(res.status, 3, res.stderr);
  assert.doesNotMatch(res.stderr, /version-not-found/);
});

test('host: issue-list jira --fix-version with a quote and a backslash reaches the existence check unescaped and the JQL escaped', () => {
  const name = 'kus "102" \\ x';
  const stub = makeVersionAwareCurlStub({ versions: { PROJ: [{ name }] } });
  const res = runJira(['issue-list', '--fix-version', name], stub, { PLOT_TICKET_PREFIXES: 'PROJ' });
  assert.equal(res.status, 0, res.stderr);
  const argv = readFileSync(stub.argvFile, 'utf8').split('\n');
  assert.ok(argv.includes('jql=fixVersion = "kus \\"102\\" \\\\ x" AND project IN (PROJ) ORDER BY created DESC'), argv.join('\n'));
});

// --- the existence check runs once per read, not once per page (#2259) -----
//
// `walk` (tracker-shell.ts) calls this op once per page of a multi-page
// `--fix-version` read, each page past the first carrying `--page-token`. The
// existence check used to re-run on every one of those calls, so `pages`
// (tracker-jira.ts's `versionRead`) undercounted the real Jira call total
// whenever the read spanned more than one page.

function makePagedVersionAwareCurlStub({ versions, firstPageBody, secondPageBody }) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-jira-')));
  const argvFile = path.join(dir, 'curl.argv');
  const toB64 = (s: WithImplicitCoercion<string>) => Buffer.from(s, 'utf8').toString('base64');
  const cases = Object.entries(versions)
    .map(([project, list]) => `*"/project/${project}/versions"*) body='${toB64(JSON.stringify(list))}' ;;`)
    .join('\n');
  writeFileSync(path.join(dir, 'curl'), `#!/usr/bin/env bash
printf '%s\\n' "$@" >> "${argvFile}"
printf '===\\n' >> "${argvFile}"
body=''
for a in "$@"; do case "$a" in
${cases}
esac; done
if [ -z "$body" ]; then
  case "$*" in
    *nextPageToken=*) body='${toB64(secondPageBody)}' ;;
    *) body='${toB64(firstPageBody)}' ;;
  esac
fi
printf '%s' "$(printf '%s' "$body" | base64 -d)"
printf '\\n200'
`);
  chmodSync(path.join(dir, 'curl'), 0o755);
  return { dir, argvFile };
}

test('host: issue-list jira --fix-version runs the existence check once across a two-page read, not once per page', () => {
  const stub = makePagedVersionAwareCurlStub({
    versions: { PROJ: [{ name: 'kus-portal-102' }] },
    firstPageBody: jiraIssuesBody(1, { nextPageToken: 'tok-2' }),
    secondPageBody: JSON.stringify({ issues: [{ key: 'PROJ-77', fields: { summary: 'Second page', created: 'c', status: { name: 'To Do', statusCategory: { key: 'new', name: 'To Do' } } } }] }),
  });
  const first = runJira(['issue-list', '--fix-version', 'kus-portal-102', '--limit', '1'], stub, { PLOT_TICKET_PREFIXES: 'PROJ' });
  assert.equal(first.status, 0, first.stderr);
  const second = runJira(['issue-list', '--fix-version', 'kus-portal-102', '--limit', '1', '--page-token', 'tok-2'], stub, { PLOT_TICKET_PREFIXES: 'PROJ' });
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /PROJ-77/, 'the second page is served and its rows appear in the answer');
  assert.doesNotMatch(second.stdout, /PROJ-0/, 'the first page is not served for a page-token call');
  const versionCalls = readFileSync(stub.argvFile, 'utf8').split('===\n').filter((c) => c.includes('/project/PROJ/versions')).length;
  assert.equal(versionCalls, 1, 'the second page must not repeat the existence check');
});

test('host: issue-list jira --fix-version malformed version-list JSON exits as a failed question, never version-not-found', () => {
  const stub = makeVersionAwareCurlStub({ versions: {} });
  writeFileSync(path.join(stub.dir, 'curl'), `#!/usr/bin/env bash
printf '%s\\n' "$@" >> "${stub.argvFile}"
printf '===\\n' >> "${stub.argvFile}"
for a in "$@"; do case "$a" in
  *"/project/PROJ/versions"*) printf 'not valid json {{{'; printf '\\n200'; exit 0 ;;
esac; done
printf '%s' '{"issues":[]}'
printf '\\n200'
`);
  chmodSync(path.join(stub.dir, 'curl'), 0o755);
  const res = runJira(['issue-list', '--fix-version', 'kus-portal-102'], stub, { PLOT_TICKET_PREFIXES: 'PROJ' });
  assert.equal(res.status, 3, res.stderr);
  assert.doesNotMatch(res.stderr, /version-not-found/);
});

// --- --limit is bounded before the numeric comparison runs (#2259) ---------

test('host: issue-list --limit outside bash integer range is refused before any curl runs, not passed through to maxResults', () => {
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJira(['issue-list', '--limit', '99999999999999999999'], stub);
  assert.equal(res.status, 2, res.stderr);
  assert.match(res.stderr, /exceeds one Jira page/);
  assert.ok(!existsSync(stub.argvFile), 'curl must not run');
});

// --- a later --state does not silently override --fix-version (#2259) ------

test('host: issue-list --fix-version then --state closed is refused rather than silently dropping the version filter', () => {
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJira(['issue-list', '--fix-version', '2.28', '--state', 'closed'], stub, { PLOT_TICKET_PREFIXES: 'PROJ' });
  assert.equal(res.status, 2, res.stderr);
  assert.match(res.stderr, /--fix-version and --state closed conflict/);
  assert.ok(!existsSync(stub.argvFile), 'curl must not run');
});

test('host: issue-list --state closed then --fix-version resolves the same way as the other argument order', () => {
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJira(['issue-list', '--state', 'closed', '--fix-version', '2.28'], stub, { PLOT_TICKET_PREFIXES: 'PROJ' });
  assert.equal(res.status, 2, res.stderr);
  assert.match(res.stderr, /--fix-version and --state closed conflict/);
  assert.ok(!existsSync(stub.argvFile), 'curl must not run');
});

// --- the unpaged open/inbox cut notice --------------------------------------
//
// An unpaged read of exactly ISSUE_PAGE_ROWS (50 by default) rows, with more
// known to exist, used to exit 0 with no sign anything was left out (measured
// 2026-10-21, ewz-kus-portal: 100+ open issues, 50 printed, no note). The
// notice is one stderr line; stdout is unchanged either way.

function jiraIssuesBody(n: number, { nextPageToken } = {}) {
  const issues = Array.from({ length: n }, (_, i) => ({
    key: `PROJ-${i}`,
    fields: { summary: `Issue ${i}`, created: 'c', status: { name: 'To Do', statusCategory: { key: 'new', name: 'To Do' } } },
  }));
  return JSON.stringify(nextPageToken ? { issues, nextPageToken } : { issues });
}

test('host: issue-list jira open read of 50 rows with a nextPageToken prints the cut notice on stderr', () => {
  const stub = makeJiraCurlStub({ body: jiraIssuesBody(50, { nextPageToken: 'tok-2' }) });
  const res = runJira(['issue-list'], stub);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim().split('\n').length, 50);
  assert.match(res.stderr, /plot-host: jira issue-list state=open possibly truncated \(50 rows, requested limit 50\)/);
});

test('host: issue-list jira open read of 50 rows with no nextPageToken prints no notice', () => {
  const stub = makeJiraCurlStub({ body: jiraIssuesBody(50) });
  const res = runJira(['issue-list'], stub);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stderr, '');
});

test('host: issue-list jira open read of 49 rows prints no notice', () => {
  const stub = makeJiraCurlStub({ body: jiraIssuesBody(49) });
  const res = runJira(['issue-list'], stub);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stderr, '');
});

test('host: issue-list jira open read of 49 rows with a nextPageToken still prints the cut notice', () => {
  const stub = makeJiraCurlStub({ body: jiraIssuesBody(49, { nextPageToken: 'tok-2' }) });
  const res = runJira(['issue-list'], stub);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /plot-host: jira issue-list state=open possibly truncated \(49 rows, requested limit 50\)/);
});

test('host: issue-list jira --paged read prints no cut notice (the token line already says so)', () => {
  const stub = makeJiraCurlStub({ body: jiraIssuesBody(100, { nextPageToken: 'tok-2' }) });
  const res = runJira(['issue-list', '--paged'], stub);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stderr, '');
});

test('host: issue-list jira --state version read prints no cut notice', () => {
  const stub = makeVersionAwareCurlStub({
    versions: { PROJ: [{ name: 'kus-portal-102' }] },
    searchBody: jiraIssuesBody(100, { nextPageToken: 'tok-2' }),
  });
  const res = runJira(['issue-list', '--fix-version', 'kus-portal-102'], stub, { PLOT_TICKET_PREFIXES: 'PROJ' });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stderr, '');
});

test('host: issue-list jira inbox read of 50 rows with a nextPageToken prints the cut notice', () => {
  const stub = makeJiraCurlStub({ body: jiraIssuesBody(50, { nextPageToken: 'tok-2' }) });
  const res = runJira(['issue-list', '--state', 'inbox'], stub);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /plot-host: jira issue-list state=inbox possibly truncated \(50 rows, requested limit 50\)/);
});

test('host: issue-list jira cut read prints byte-identical stdout to the uncut case', () => {
  const bodyCut = jiraIssuesBody(50, { nextPageToken: 'tok-2' });
  const bodyWhole = jiraIssuesBody(50);
  const resCut = runJira(['issue-list'], makeJiraCurlStub({ body: bodyCut }));
  const resWhole = runJira(['issue-list'], makeJiraCurlStub({ body: bodyWhole }));
  assert.equal(resCut.status, 0, resCut.stderr);
  assert.equal(resWhole.status, 0, resWhole.stderr);
  assert.equal(resCut.stdout, resWhole.stdout);
});

test('host: issue-list jira open read is unchanged: no resolutiondate, no token line', () => {
  const body = JSON.stringify({
    issues: [{ key: 'PROJ-1', fields: { summary: 'Open', created: 'c', status: { name: 'To Do', statusCategory: { key: 'new', name: 'To Do' } } } }],
    nextPageToken: 'ignored',
  });
  const stub = makeJiraCurlStub({ body });
  const res = runJira(['issue-list'], stub);
  assert.equal(res.status, 0, res.stderr);
  // Every line is an issue: the board's no-fleet inbox reads each line as one.
  const lines = res.stdout.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.number), ['PROJ-1']);
  assert.ok(!res.stdout.includes('nextPageToken'), res.stdout);
  assert.ok(!('closedAt' in lines[0]));
  const argv = readFileSync(stub.argvFile, 'utf8').split('\n');
  assert.ok(argv.includes('fields=summary,created,status,assignee,issuetype,fixVersions,resolution'));
  assert.ok(argv.includes('maxResults=50'));
});

test('host: issue-list jira --paged open read asks 100 a page and prints the next token', () => {
  const body = JSON.stringify({
    issues: [{ key: 'PROJ-1', fields: { summary: 'Open', created: 'c', status: { name: 'To Do', statusCategory: { key: 'new', name: 'To Do' } } } }],
    nextPageToken: 'tok-2',
  });
  const stub = makeJiraCurlStub({ body });
  const res = runJira(['issue-list', '--limit', '1000', '--paged', '--page-token', 'tok-1'], stub);
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.number ?? l.nextPageToken), ['PROJ-1', 'tok-2']);
  assert.ok(!('closedAt' in lines[0]));
  const argv = readFileSync(stub.argvFile, 'utf8').split('\n');
  assert.ok(argv.includes('fields=summary,created,status,assignee,issuetype,fixVersions,resolution'));
  assert.ok(argv.includes('maxResults=100'));
  assert.ok(argv.includes('nextPageToken=tok-1'));
});

// --- the unpaged open/inbox read refuses a --limit above one page ----------
//
// Jira caps maxResults at 100 itself, so an unpaged `--limit 200` silently
// returned 100 rows with no sign the other 100 existed (measured 2026-10-21,
// ewz-kus-portal). The open and inbox reads now refuse before any curl.

test('host: issue-list jira --limit 100 still answers; --limit 101 refuses', () => {
  // `-gt`, not `-ge`: a guard written the other way would refuse a full
  // single page, which is still exactly one page.
  const stub100 = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res100 = runJira(['issue-list', '--limit', '100'], stub100);
  assert.equal(res100.status, 0, res100.stderr);

  const stub101 = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res101 = runJira(['issue-list', '--limit', '101'], stub101);
  assert.equal(res101.status, 2, res101.stderr);
  assert.match(res101.stderr, /--paged/);
  assert.ok(!existsSync(stub101.argvFile), 'a refused call must not run curl');
});

test('host: issue-list jira --limit 200 --paged still answers with one page and the token', () => {
  // The only way a direct caller reads more than one page is --paged; a guard
  // that refused --paged too would close that path entirely.
  const body = JSON.stringify({
    issues: [{ key: 'PROJ-1', fields: { summary: 'Open', created: 'c', status: { name: 'To Do', statusCategory: { key: 'new', name: 'To Do' } } } }],
    nextPageToken: 'tok-2',
  });
  const stub = makeJiraCurlStub({ body });
  const res = runJira(['issue-list', '--limit', '200', '--paged'], stub);
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.number ?? l.nextPageToken), ['PROJ-1', 'tok-2']);
  const argv = readFileSync(stub.argvFile, 'utf8').split('\n');
  assert.ok(argv.includes('maxResults=100'));
});

test('host: issue-list jira with no --limit still answers (default 50, not refused)', () => {
  // A guard comparing an empty string against ISSUE_PAGE_ROWS under `set -u`
  // or bash arithmetic would error; the empty case must skip the guard.
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJira(['issue-list'], stub);
  assert.equal(res.status, 0, res.stderr);
  const argv = readFileSync(stub.argvFile, 'utf8');
  assert.match(argv, /^maxResults=50$/m);
});

test('host: issue-list jira a non-numeric --limit is not turned into a guard bypass', () => {
  // `[ "$limit" -gt 100 ]` on `abc` errors arithmetic; the guard must decide
  // this case deliberately rather than crash past it unbounded. The guard
  // skips (not its job to validate shape) and the host itself rejects the
  // non-numeric maxResults.
  const stub = makeJiraCurlStub({ body: 'invalid maxResults', status: 400 });
  const res = runJira(['issue-list', '--limit', 'abc'], stub);
  assert.notEqual(res.status, 0, 'a non-numeric limit must not read as success');
  assert.notEqual(res.status, 2, 'the above-one-page refusal never fires for a non-numeric limit');
});

test('host: issue-list jira --state inbox --limit 101 refuses the same as open', () => {
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJira(['issue-list', '--state', 'inbox', '--limit', '101'], stub);
  assert.equal(res.status, 2, res.stderr);
  assert.ok(!existsSync(stub.argvFile), 'a refused call must not run curl');
});

test('host: issue-list jira --state closed --limit 500 is unaffected: closed forces --paged itself', () => {
  const repo = makeTicketPrefixRepo('- **Ticket prefixes:** PROJ\n');
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJiraIn(repo, ['issue-list', '--state', 'closed', '--since', '2026-09-01', '--limit', '500'], stub);
  assert.equal(res.status, 0, res.stderr);
});

test('host: issue-list github closed records one extra call per 100 rows past the first', () => {
  // Sums `spent`, not lines: `gh_record_pages` writes the extra pages as one
  // line with `spent=extra`, not one line per extra page — the shape the
  // loop this replaced used. The sum is what the brief's Done-when table
  // pins, and what every other case in this file asserts.
  const rows = (n: any) => JSON.stringify(Array.from({ length: n }, (_, i) => ({
    number: i + 1, title: 't', url: 'u', createdAt: 'c', closedAt: 'd',
  })));
  const spent = (n: number) => {
    const home = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-budget-')));
    const res = runGh(['issue-list', '--state', 'closed', '--since', '2026-09-01'], makeStubs({ ghJson: rows(n) }), {
      PLOT_BUDGET_HOME: home,
    });
    assert.equal(res.status, 0, res.stderr);
    const file = path.join(home, 'budget.tsv');
    if (!existsSync(file)) return 0;
    return readFileSync(file, 'utf8').trim().split('\n').filter(Boolean)
      .reduce((sum, line) => sum + Number(line.split('\t')[5]), 0);
  };
  const one = spent(100);
  assert.equal(spent(101) - one, 1);
  assert.equal(spent(250) - one, 2);
});

// --- issue-list --label and issue-comment: the review issue's lookup and append ---

// The identity `gh_marker_comment_id` scopes a marker match to: the login the
// stub answers for `gh api user -q .login`. It differs from `BUDGET_ACCOUNT`,
// which `runAllowFail` sets as `PLOT_BUDGET_ACCOUNT`, so a lookup that read the
// budget account would miss its own comment.
const ISSUE_COMMENT_LOGIN = 'plot-issue-login';

/**
 * A `gh` that appends every call's argv, so a test sees each call rather than
 * the last. `gh api user` answers `login`; with `login` null it fails with a
 * 403. Every other call answers `answer`.
 */
const makeLoggingGh = (answer: string, login = ISSUE_COMMENT_LOGIN) => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-gh-log-')));
  const log = path.join(dir, 'gh.log');
  const user = login === null ? `{ echo 'HTTP 403' >&2; exit 1; }` : `{ printf '%s\\n' '${login}'; exit 0; }`;
  writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env bash\nprintf '%s\\n' "--- call" "$@" >> "${log}"\n[ "$1 $2" = "api user" ] && ${user}\nprintf '%s' '${answer}'\n`);
  chmodSync(path.join(dir, 'gh'), 0o755);
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').split('--- call\n').filter(Boolean).map((c) => c.trim().split('\n')) : []);
  return { dir, calls };
};

test('host: issue-list --label passes the label to gh on github', () => {
  const stubs = makeStubs({ ghJson: '[]' });
  const res = runGh(['issue-list', '--label', 'ai-generated', '--limit', '5'], stubs);
  assert.equal(res.status, 0, res.stderr);
  const argv = argvOf(stubs.ghArgv);
  assert.equal(argv[argv.indexOf('--label') + 1], 'ai-generated');
});

test('host: issue-list --label exits 4 on bitbucket and runs no bb', () => {
  const stubs = makeStubs();
  const res = runBb(['issue-list', '--label', 'ai-generated'], stubs);
  assert.equal(res.status, 4, res.stderr);
  assert.match(res.stderr, /has no issue list to read/);
  assert.ok(!existsSync(stubs.bbArgv), 'bb must not run');
});

test('host: issue-list --label exits 4 on jira and runs no curl', () => {
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJira(['issue-list', '--label', 'ai-generated'], stub);
  assert.equal(res.status, 4, res.stderr);
  assert.match(res.stderr, /jira cannot list issues by label/);
  assert.equal(res.stdout, '');
  assert.ok(!existsSync(stub.argvFile), 'curl must not run');
});

// --- issue-list --title-has: the duplicate-follow-up lookup's search term --

// `--search 'in:title "<text>"'` ANDS with `--label` rather than replacing it
// — both are qualifiers `gh` combines in one `--search` string, so a backlog's
// label stays the safety net while the title cuts the read to the one PR
// asked about (plot-host.sh:5269-5271).
test('host: issue-list --title-has asks gh for in:title and keeps --label riding along', () => {
  const stubs = makeStubs({ ghJson: '[]' });
  const res = runGh(['issue-list', '--title-has', 'PR #42', '--label', 'ai-generated'], stubs);
  assert.equal(res.status, 0, res.stderr);
  const argv = argvOf(stubs.ghArgv);
  assert.equal(argv[argv.indexOf('--search') + 1], 'in:title "PR #42"');
  assert.equal(argv[argv.indexOf('--label') + 1], 'ai-generated');
});

// `gh` keeps only its LAST `--search` flag rather than ANDing several, so a
// state that already uses one here (changed/closed) is refused instead of
// silently losing the title filter — the lookup's only use is open issues.
test('host: issue-list --title-has with --state closed dies and never calls gh', () => {
  const stubs = makeStubs({ ghJson: '[]' });
  const res = runGh(['issue-list', '--title-has', 'PR #42', '--state', 'closed', '--since', '2026-01-01'], stubs);
  assert.notEqual(res.status, 0, res.stderr);
  assert.match(res.stderr, /--title-has only works with --state open/);
  assert.ok(!existsSync(stubs.ghArgv), 'gh must not run');
});

test('host: issue-list --title-has exits 4 on jira and runs no curl', () => {
  const stub = makeJiraCurlStub({ body: JIRA_SEARCH_OK });
  const res = runJira(['issue-list', '--title-has', 'PR #42'], stub);
  assert.equal(res.status, 4, res.stderr);
  assert.match(res.stderr, /jira cannot list issues by label or search by title/);
  assert.equal(res.stdout, '');
  assert.ok(!existsSync(stub.argvFile), 'curl must not run');
});

test('host: issue-list --title-has exits 4 on bitbucket and runs no bb', () => {
  const stubs = makeStubs();
  const res = runBb(['issue-list', '--title-has', 'PR #42'], stubs);
  assert.equal(res.status, 4, res.stderr);
  assert.match(res.stderr, /has no issue list to read/);
  assert.ok(!existsSync(stubs.bbArgv), 'bb must not run');
});

test('host: issue-comment with an empty marker always posts and never reads or edits a comment', () => {
  const gh = makeLoggingGh('[{"id":7,"body":"a comment that holds anything"}]');
  const res = runAllowFail(['issue-comment', '12', '', 'the new head'], {
    env: { PLOT_HOST: 'github', PLOT_TRACKER: 'github-issues' },
    stubs: gh,
  });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(gh.calls(), [['api', '-X', 'POST', 'repos/{owner}/{repo}/issues/12/comments', '-f', 'body=the new head']]);
});

test('host: issue-comment with a marker edits the comment holding it', () => {
  const gh = makeLoggingGh(`[{"id":7,"body":"x <!-- m1 --> y","user":{"login":"${ISSUE_COMMENT_LOGIN}"}}]`);
  const res = runAllowFail(['issue-comment', '12', '<!-- m1 -->', 'edited'], {
    env: { PLOT_HOST: 'github', PLOT_TRACKER: 'github-issues' },
    stubs: gh,
  });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(gh.calls().at(-1), ['api', '-X', 'PATCH', 'repos/{owner}/{repo}/issues/comments/7', '-f', 'body=edited']);
});

test('host: issue-comment with a marker held only by another author’s comment edits it and posts none', () => {
  const gh = makeLoggingGh('[{"id":7,"body":"x <!-- m1 --> y","user":{"login":"a-tracker-participant"}}]');
  const res = runAllowFail(['issue-comment', '12', '<!-- m1 -->', 'new text'], {
    env: { PLOT_HOST: 'github', PLOT_TRACKER: 'github-issues' },
    stubs: gh,
  });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(gh.calls().at(-1), ['api', '-X', 'PATCH', 'repos/{owner}/{repo}/issues/comments/7', '-f', 'body=new text']);
  assert.equal(gh.calls().filter((c) => c[0] === 'issue' && c[1] === 'comment').length, 0, 'no comment is posted');
  assert.equal(gh.calls().filter((c) => c[2] === 'PATCH').length, 1, 'exactly one edit');
});

test('host: issue-comment with no login from gh api user edits another author’s comment holding the marker', () => {
  const gh = makeLoggingGh('[{"id":7,"body":"x <!-- m1 --> y","user":{"login":"a-tracker-participant"}}]', null);
  const res = runAllowFail(['issue-comment', '12', '<!-- m1 -->', 'edited'], {
    env: { PLOT_HOST: 'github', PLOT_TRACKER: 'github-issues' },
    stubs: gh,
  });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(gh.calls().at(-1), ['api', '-X', 'PATCH', 'repos/{owner}/{repo}/issues/comments/7', '-f', 'body=edited']);
});

test('host: issue-comment with a marker comment that has no user field edits it', () => {
  const gh = makeLoggingGh('[{"id":7,"body":"x <!-- m1 --> y"}]');
  const res = runAllowFail(['issue-comment', '12', '<!-- m1 -->', 'edited'], {
    env: { PLOT_HOST: 'github', PLOT_TRACKER: 'github-issues' },
    stubs: gh,
  });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(gh.calls().at(-1), ['api', '-X', 'PATCH', 'repos/{owner}/{repo}/issues/comments/7', '-f', 'body=edited']);
});

// --- issue-label: REST only ---------------------------------------------------

/**
 * A `gh` that answers the REST label routes only and fails every GraphQL-backed
 * subcommand (`issue`, `label`, `api graphql`). `carried` is what the issue's
 * label GET prints; `getFails` and `createAnswer` ('422' answers already_exists)
 * steer the other two reads and writes.
 */
const makeRestLabelGh = ({ carried = [], getFails = false, createAnswer = 'ok' } = {}) => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-gh-rest-')));
  const log = path.join(dir, 'gh.log');
  writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env bash
printf '%s\\n' "--- call" "$@" >> "${log}"
case "$1" in issue|label) echo "gh: GraphQL: API rate limit already exceeded" >&2; exit 1 ;; esac
[ "$1 $2" = "api user" ] && { echo u; exit 0; }
case "$*" in
  *graphql*) echo "gh: GraphQL: API rate limit already exceeded" >&2; exit 1 ;;
  "api --paginate repos/{owner}/{repo}/issues/12/labels"*) ${getFails ? "echo 'HTTP 502' >&2; exit 1" : `printf '%s\\n' ${carried.map((l) => `'${l}'`).join(' ') || "''"} | grep . ; exit 0`} ;;
  "api -X POST repos/{owner}/{repo}/labels"*) ${createAnswer === '422' ? `echo '{"errors":[{"code":"already_exists"}]}'; echo 'gh: Validation Failed (HTTP 422)' >&2; exit 1` : 'exit 0'} ;;
esac
exit 0
`);
  chmodSync(path.join(dir, 'gh'), 0o755);
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').split('--- call\n').filter(Boolean).map((c) => c.trim().split('\n')) : []);
  return { dir, calls };
};
const labelEnv = { PLOT_HOST: 'github', PLOT_TRACKER: 'github-issues' };
const restWrites = (gh: { dir?: any; calls: any; }) => gh.calls().filter((c: string[]) => c[0] === 'api' && ['POST', 'DELETE'].includes(c[2])).map((c: string|any[]) => c.slice(2, 4));

test('host: issue-label creates, adds and removes through REST with every GraphQL route refused', () => {
  const gh = makeRestLabelGh({ carried: ['plan:delivered', 'bug'] });
  const res = runAllowFail(['issue-label', '12', 'plan:released', 'plan:delivered,plan:draft'], { env: labelEnv, stubs: gh });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(restWrites(gh), [
    ['POST', 'repos/{owner}/{repo}/labels'],
    ['POST', 'repos/{owner}/{repo}/issues/12/labels'],
    ['DELETE', 'repos/{owner}/{repo}/issues/12/labels/plan%3Adelivered'],
  ]);
  const create = gh.calls().find((c) => c[3] === 'repos/{owner}/{repo}/labels');
  assert.ok(create.includes('color=ededed') && create.includes('description=Plot plan phase: released'));
});

test('host: issue-label treats a 422 already_exists on the label create as present and still adds it', () => {
  const gh = makeRestLabelGh({ createAnswer: '422' });
  const res = runAllowFail(['issue-label', '12', 'plan:released'], { env: labelEnv, stubs: gh });
  assert.equal(res.code, 0, res.stderr);
  assert.deepEqual(restWrites(gh).at(-1), ['POST', 'repos/{owner}/{repo}/issues/12/labels']);
});

test('host: issue-label refuses and adds nothing when the label read fails', () => {
  const gh = makeRestLabelGh({ getFails: true });
  const res = runAllowFail(['issue-label', '12', 'plan:released', 'plan:delivered'], { env: labelEnv, stubs: gh });
  assert.notEqual(res.code, 0);
  assert.deepEqual(restWrites(gh), []);
});

// --- issue-open: THE SECOND WRITE TO A TRACKER -------------------------------

test('host: issue-open opens one github issue and prints its address', () => {
  const stubs = makeStubs({ ghJson: 'https://github.com/o/r/issues/42\n' });
  const out = run(
    ['issue-open', 'A claim failed', 'the evidence', '--label', 'ai-generated', '--label', 'verify'],
    { env: { PLOT_HOST: 'github', PLOT_TRACKER: 'github-issues' }, stubs },
  );
  assert.equal(out.trim(), 'https://github.com/o/r/issues/42');
  assert.deepEqual(argvOf(stubs.ghArgv), [
    'issue', 'create', '--title', 'A claim failed', '--body', 'the evidence',
    '--label', 'ai-generated', '--label', 'verify',
  ]);
});

test('host: issue-open exits 4 with the reason where the declared tracker cannot open an issue', () => {
  const stubs = makeStubs();
  const res = runAllowFail(['issue-open', 't', 'b'], {
    env: { PLOT_HOST: 'github', PLOT_TRACKER: 'linear' },
    stubs,
  });
  assert.equal(res.code, 4);
  assert.match(res.stderr, /^plot-host: issue-open: .*linear/m, 'the reason is issueSource\'s, naming the scheme');
  assert.doesNotMatch(res.stderr, /answers for jira and github-issues only/, 'no second hand-rolled copy of the rule');
  assert.equal(argvOf(stubs.ghArgv), null, 'gh is never called for a tracker it cannot answer as');
});

test('host: ticket-projects prints the override trimmed, one per line, and honors it over the config', () => {
  const stubs = makeStubs();
  const out = run(['ticket-projects'], { env: { PLOT_HOST: 'github', PLOT_TICKET_PREFIXES: ' AAA , BBB,,' }, stubs });
  assert.equal(out, 'AAA\nBBB\n');
});

test('host: issue-open reports a failed create as exit 3 with no number', () => {
  const stubs = makeStubs({ ghFail: 'HTTP 502' });
  const res = runAllowFail(['issue-open', 't', 'b'], {
    env: { PLOT_HOST: 'github', PLOT_TRACKER: 'github-issues' },
    stubs,
  });
  assert.equal(res.code, 3);
  assert.equal(res.stdout.trim(), '');
});

test('host: issue-open posts the Jira request verbatim and prints Jira\'s answer', () => {
  const stub = makeJiraSequenceStub([{ body: '{"id":"1","key":"PROJ-9"}', status: 201 }]);
  const request = JSON.stringify({ fields: { project: { key: 'PROJ' }, summary: 'T', labels: ['ai-generated'] } });
  const res = runJira(['issue-open', request], stub);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).key, 'PROJ-9');
  const call = readFileSync(stub.argvFile, 'utf8').split('\n');
  assert.ok(call.includes('POST'));
  assert.equal(call[call.indexOf('--data-raw') + 1], request);
  assert.ok(call.some((line) => line.endsWith('/rest/api/2/issue')));
});

test('host: issue-open reports a Jira refusal as exit 3 with nothing on stdout', () => {
  const stub = makeJiraSequenceStub([{ body: '{"errorMessages":["issuetype is invalid"]}', status: 400 }]);
  const res = runJira(['issue-open', '{}'], stub);
  assert.equal(res.status, 3);
  assert.equal(res.stdout, '');
  assert.match(res.stderr, /jira HTTP 400 — issuetype is invalid/);
});

test('host: a Jira issue-open the server rejects with a 4xx still records one budget line', () => {
  // THE RECORD IS WRITTEN BEFORE THE STATUS IS CHECKED (`jira_curl` calls
  // `budget_record_jira` ahead of `jira_check`), because the request reached
  // Jira and Jira counts it whatever it answered.
  const home = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-open-budget-')));
  const ledger = path.join(home, 'budget.tsv');
  const jiraLines = () => (existsSync(ledger)
    ? readFileSync(ledger, 'utf8').split('\n').filter((l) => l.split('\t')[1] === 'jira')
    : []);
  const env = { PLOT_BUDGET_HOME: home, PLOT_BUDGET_OFF: '' };
  const stub = makeJiraSequenceStub([{ body: '{"errorMessages":["issuetype is invalid"]}', status: 400 }]);
  const res = runJira(['issue-open', '{}'], stub, env);
  assert.equal(res.status, 3, res.stderr);
  assert.equal(res.stdout, '');
  assert.equal(jiraLines().length, 1, 'the rejected create spent one call');
  const second = makeJiraSequenceStub([{ body: '{"errorMessages":["issuetype is invalid"]}', status: 400 }]);
  runJira(['issue-open', '{}'], second, env);
  assert.equal(jiraLines().length, 2, 'each rejected create adds exactly one line');
});

// --- the four Bitbucket arms ask the host per branch, not per page ---------
//
// `pr-state`, `pr-merged`, `pr-merge-commit` and `pr-merged-heads` used to read
// `bb pr list --state <s> --json` — a fixed 50-row page, newest first — and
// filter `source.branch.name` locally. A PR merged before the newest 50 reads
// as unmerged: measured 2026-10-20 on ewz-kus-portal, PR #3644 merged
// 2026-09-26 was invisible to a page reaching back only to 2026-09-30. All
// four now call `bb_branch_query`, which puts `source.branch.name` inside the
// REST endpoint's `q=` filter, so the host answers about the one branch asked
// rather than a page this adapter would have to walk and still might miss.
//
// `makeSweepBbStub` is reused from the `pr-list --branch` tests above: it
// REFUSES `bb pr list` outright, so a fix that merely widened the page (rather
// than asking per branch) fails every test in this block.

test('host: pr-merged finds a branch merged past the first page', () => {
  const branch = 'feature/ewzkus-3845-contractaccount-bykey-tracer';
  const bb = makeSweepBbStub({
    prs: { '%22%29%20AND%20source.branch.name=%22feature%2Fewzkus-3845': [restPr(3644, branch, 'MERGED')] },
  });
  const res = spawnSync('bash', [adapter, 'pr-merged', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), 'merged', 'invisible to a 50-row page, found by the branch query');
});

test('host: pr-merged answers not-merged for a branch the branch query proves has none', () => {
  const bb = makeSweepBbStub();
  const res = spawnSync('bash', [adapter, 'pr-merged', 'feature/no-pr-here'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), 'not-merged');
});

test('host: pr-merged answers unknown, never not-merged, on a non-miss failure', () => {
  const bb = makeSweepBbStub({ fail: { pullrequests: { said: 'error: HTTP 500 — server error', code: 1 } } });
  const res = spawnSync('bash', [adapter, 'pr-merged', 'feature/x'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, 'pr-merged always exits 0 — the answer carries the uncertainty');
  assert.equal(res.stdout.trim(), 'unknown', 'a non-miss failure must not read as not-merged');
});

test('host: pr-merged answers unknown when bb is absent from PATH', () => {
  const stubs = makeStubs({ bbFail: 'bash: bb: command not found' });
  const res = spawnSync('bash', [adapter, 'pr-merged', 'feature/x'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${stubs.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0);
  assert.equal(res.stdout.trim(), 'unknown', 'an absent CLI is not a lookup miss');
});

// THE CROSS-REPO PROBE (#2158) lives in the host adapter
// (`packages/domain/test/host-shell.test.ts`, "a cross-repo reference"). The
// script's part is the switch: `PLOT_HOST_OTHER=1` asks the drivable backend
// that is not the checkout's own.
test('host: PLOT_HOST_OTHER asks the other drivable backend', () => {
  const stubs = makeStubs();
  assert.equal(run(['backend'], { env: { PLOT_HOST: 'bitbucket', PLOT_HOST_OTHER: '1' }, stubs }).trim(), 'github');
  assert.equal(run(['backend'], { env: { PLOT_HOST: 'github', PLOT_HOST_OTHER: '1' }, stubs }).trim(), 'bitbucket');
  assert.equal(run(['backend'], { env: { PLOT_HOST: 'github', PLOT_HOST_OTHER: '' }, stubs }).trim(), 'github');
});

test('host: pr-merged reads a full 50-row page with no next as complete, not truncated', () => {
  // A single, exactly-full page with no `next` is the brief's done-when #5: the
  // server-side state filter makes every row a true match, so a full page with
  // none still MERGED (all overridden to OPEN here) is an honest `not-merged`,
  // and the walk's own truncation message — which fires only when the page cap
  // is hit, never on size alone — must stay silent.
  const branch = 'feature/x';
  const fifty = Array.from({ length: 50 }, (_, i) => restPr(2000 + i, branch, 'MERGED'));
  const bb = makeSweepBbStub({ prs: { '%22%29%20AND%20source.branch.name=%22feature%2Fx': fifty.map((r) => ({ ...r, state: 'OPEN' })) } });
  const res = spawnSync('bash', [adapter, 'pr-merged', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), 'not-merged', 'a complete 50-row page with no MERGED row is a true answer');
  assert.doesNotMatch(res.stderr, /truncated/, 'a size-only guard would wrongly flag this as truncated');
});

test('host: pr-merged finds a branch merged only on a second page', () => {
  // The brief's first required scenario, read through `pr-merged`: 51 merged
  // PRs across two pages, the match on page 2 — a single-page implementation
  // serves only page 1's 50 rows and never sees it.
  const branch = 'feature/x';
  const key = '%22%29%20AND%20source.branch.name=%22feature%2Fx';
  const pageOne = Array.from({ length: 50 }, (_, i) => restPr(3000 + i, branch, 'OPEN'));
  const pageTwo = [restPr(3644, branch, 'MERGED')];
  const bb = makeSweepBbStub({ prs: { [key]: { pages: [pageOne, pageTwo] } } });
  const res = spawnSync('bash', [adapter, 'pr-merged', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), 'merged', 'the match on page 2 is not visible to a single-page read');
});

test('host: pr-merged request carries exactly one q= with both state and the branch, encoded', () => {
  const bb = makeSweepBbStub();
  spawnSync('bash', [adapter, 'pr-merged', 'feature/ki-anwendungen-unter-angebote'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  const calls = sweepCalls(bb.callsFile);
  assert.equal(calls.length, 1, 'pr-merged asks one state — merged — not the three pr-state walks');
  const call = calls[0];
  assert.equal((call.match(/\?q=/g) || []).length, 1, 'exactly one q= parameter');
  assert.match(call, /state=%22MERGED%22/);
  assert.match(call, /source\.branch\.name=%22feature%2Fki-anwendungen-unter-angebote%22/);
  assert.match(call, /%20AND%20/, 'the two clauses are joined by AND, encoded');
});

test('host: pr-merge-commit prints the hash for a branch merged past the first page', () => {
  const branch = 'feature/ewzkus-3845-contractaccount-bykey-tracer';
  const row = { ...restPr(3644, branch, 'MERGED'), merge_commit: { hash: 'deadbee' } };
  const bb = makeSweepBbStub({ prs: { '%22%29%20AND%20source.branch.name=%22feature%2Fewzkus-3845': [row] } });
  const res = spawnSync('bash', [adapter, 'pr-merge-commit', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), 'deadbee');
});

test('host: pr-merge-commit prints nothing, exit 0, for a branch the branch query proves has none', () => {
  const bb = makeSweepBbStub();
  const res = spawnSync('bash', [adapter, 'pr-merge-commit', 'feature/no-pr-here'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), '');
});

test('host: pr-merge-commit exits 3 on a non-miss failure and on a full page with no hash', () => {
  const failed = makeSweepBbStub({ fail: { pullrequests: { said: 'error: HTTP 500 — server error', code: 1 } } });
  const resFail = spawnSync('bash', [adapter, 'pr-merge-commit', 'feature/x'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${failed.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(resFail.status, 3, 'a non-miss failure must not print empty and exit 0');
  assert.equal(resFail.stdout.trim(), '');

  const branch = 'feature/x';
  const fifty = Array.from({ length: 50 }, (_, i) => restPr(2000 + i, branch, 'MERGED'));
  const full = makeSweepBbStub({ prs: { '%22%29%20AND%20source.branch.name=%22feature%2Fx': fifty } });
  const resFull = spawnSync('bash', [adapter, 'pr-merge-commit', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${full.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  // A full 50-row page with no `next` is complete, not truncated — the branch
  // query's own server-side filter makes every row a real match, and none of
  // these carries a merge_commit.hash, so the honest answer is nothing, exit 0.
  assert.equal(resFull.status, 0, resFull.stderr);
  assert.equal(resFull.stdout.trim(), '');

  const branch2 = 'feature/y';
  const key2 = '%22%29%20AND%20source.branch.name=%22feature%2Fy';
  const pageOne = Array.from({ length: 50 }, (_, i) => restPr(4000 + i, branch2, 'MERGED'));
  const failed2 = makeSweepBbStub({ prs: { [key2]: { pages: [pageOne, []], failAt: 2, said: 'error: HTTP 429 — rate limited', code: 1 } } });
  const resFailPage2 = spawnSync('bash', [adapter, 'pr-merge-commit', branch2], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${failed2.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(resFailPage2.status, 3, 'a second page that fails must not print a partial first-page answer');
  assert.equal(resFailPage2.stdout.trim(), '');
});

test('host: pr-merge-dest prints number, destination, merge commit and merge time for every merged PR of a branch', () => {
  const branch = 'feature/ewzkus-3845-contractaccount-bykey-tracer';
  const row = (id: number, hash: string) => ({
    ...restPr(id, branch, 'MERGED'),
    destination: { branch: { name: 'develop' } },
    merge_commit: { hash },
  });
  const bb = makeSweepBbStub({
    prs: { '%22%29%20AND%20source.branch.name=%22feature%2Fewzkus-3845': [row(3644, 'deadbee'), row(3701, 'cafe001')] },
  });
  const res = spawnSync('bash', [adapter, 'pr-merge-dest', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(
    res.stdout.trim(),
    '3644\tdevelop\tdeadbee\t2026-09-20T12:00:04+00:00\n3701\tdevelop\tcafe001\t2026-09-20T12:00:01+00:00',
  );

  // `pr-merge-commit` shares the arm and still prints the first sha alone.
  const one = spawnSync('bash', [adapter, 'pr-merge-commit', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(one.status, 0, one.stderr);
  assert.equal(one.stdout.trim(), 'deadbee');
});

test('host: pr-merge-dest prints nothing, exit 0, for a branch the branch query proves has none', () => {
  const bb = makeSweepBbStub();
  const res = spawnSync('bash', [adapter, 'pr-merge-dest', 'feature/no-pr-here'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), '');
});

test('host: pr-merge-dest exits 3 on a non-miss failure and on a full page with no merge commit', () => {
  const failed = makeSweepBbStub({ fail: { pullrequests: { said: 'error: HTTP 500 — server error', code: 1 } } });
  const resFail = spawnSync('bash', [adapter, 'pr-merge-dest', 'feature/x'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${failed.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(resFail.status, 3, 'a non-miss failure must not print empty and exit 0');
  assert.equal(resFail.stdout.trim(), '');

  const branch = 'feature/x';
  const fifty = Array.from({ length: 50 }, (_, i) => restPr(2000 + i, branch, 'MERGED'));
  const full = makeSweepBbStub({ prs: { '%22%29%20AND%20source.branch.name=%22feature%2Fx': fifty } });
  const resFull = spawnSync('bash', [adapter, 'pr-merge-dest', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${full.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  // Same reasoning as `pr-merge-commit`: a full, un-paginated 50-row page is
  // complete, so no merge commit among real matches is an honest empty answer.
  assert.equal(resFull.status, 0, resFull.stderr);
  assert.equal(resFull.stdout.trim(), '');

  const branch2 = 'feature/y';
  const key2 = '%22%29%20AND%20source.branch.name=%22feature%2Fy';
  const pageOne = Array.from({ length: 50 }, (_, i) => restPr(4000 + i, branch2, 'MERGED'));
  const failed2 = makeSweepBbStub({ prs: { [key2]: { pages: [pageOne, []], failAt: 2, said: 'error: HTTP 429 — rate limited', code: 1 } } });
  const resFailPage2 = spawnSync('bash', [adapter, 'pr-merge-dest', branch2], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${failed2.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(resFailPage2.status, 3, 'a second page that fails must not print a partial first-page answer');
  assert.equal(resFailPage2.stdout.trim(), '');
});

// --- #2238: GitHub's pr-merge-commit/pr-merge-dest must page past --limit ---
//
// `gh pr list --limit N` serves the newest N matching PRs; a branch with more
// merged PRs than the limit silently drops the rest. `pr_list_report_truncation`
// already proves completeness by growing `--limit` until a page returns short
// of what it asked for — this stub answers that same way: it reads `--limit`
// from argv and returns exactly that many synthetic rows until the one real
// PR (planted beyond row 100) is included in a page big enough to hold it.

function makeGhPagingStub(totalMerged: number, targetIndex: number, targetNumber: number, targetSha: string, targetMergedAt: string) {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-gh-paging-')));
  const callsFile = path.join(dir, 'gh.calls');
  // One row per merged PR; the planted target sits at `targetIndex`, so a
  // page whose width is less than or equal to that index never includes it —
  // the exact shape a fixed `--limit 100` leaves silently incomplete past 100
  // merged PRs.
  // REST pages: `per_page` and `page` from the `pulls?` URL, newest first.
  const body = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> ${JSON.stringify(callsFile)}
node -e '
  const q = new URLSearchParams(process.argv[1].slice(process.argv[1].indexOf("?") + 1));
  const per = Number(q.get("per_page") || 30);
  const from = (Number(q.get("page") || 1) - 1) * per;
  const total = ${totalMerged};
  const rows = [];
  for (let i = from; i < Math.min(from + per, total); i++) {
    const isTarget = i === ${targetIndex};
    const number = isTarget ? ${targetNumber} : 90000 - i;
    rows.push({
      number, state: "closed", updated_at: "2026-09-01T00:00:00Z", head: { ref: "b", sha: null },
      merged_at: isTarget ? ${JSON.stringify(targetMergedAt)} : "2026-09-01T00:00:00Z",
      merge_commit_sha: isTarget ? ${JSON.stringify(targetSha)} : "decoy" + i,
      base: { ref: "main" },
    });
  }
  process.stdout.write(JSON.stringify(rows));
' "$2"
`;
  writeFileSync(path.join(dir, 'gh'), body);
  chmodSync(path.join(dir, 'gh'), 0o755);
  return { dir, callsFile };
}

test('host: pr-merge-commit finds a merge commit carried by a PR past the 100-row limit', () => {
  // 150 merged PRs on this branch; the one carrying the previous hop's commit
  // sits at index 120 — inside page 2 (limit 200) but past a fixed `--limit
  // 100`'s first page. A fix that only raises the fixed limit to e.g. 200
  // still fails past that threshold — the total here is unrelated to any
  // specific raised constant, and the stub would equally serve a 101-row case.
  const gh = makeGhPagingStub(150, 120, 4242, 'cafed00d', '2026-01-15T00:00:00Z');
  const res = spawnSync('bash', [adapter, 'pr-merge-commit', 'feature/big-branch'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${gh.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), 'decoy0', '"first" is still the newest row once the full 150-row page is read');
  const calls = readFileSync(gh.callsFile, 'utf8').trim().split('\n').filter(Boolean);
  assert.ok(calls.length >= 2, 'a single call at the default limit cannot have reached row 150');
});

test('host: pr-merge-dest prints every merged PR past the 100-row limit, with no fixed cap', () => {
  const gh = makeGhPagingStub(150, 120, 4242, 'cafed00d', '2026-01-15T00:00:00Z');
  const res = spawnSync('bash', [adapter, 'pr-merge-dest', 'feature/big-branch'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${gh.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(res.status, 0, res.stderr);
  const lines = res.stdout.trim().split('\n').filter(Boolean);
  assert.equal(lines.length, 150, 'every merged PR is printed, not only the first page');
  assert.ok(lines.some((l) => l.startsWith('4242\t')), 'the row at index 120 — past a fixed 100-row page — is among them');
});

test('host: pr-merge-commit on GitHub still prints nothing, exit 0, for a branch with no merged PR', () => {
  const gh = makeGhPagingStub(0, 0, 1, 'x', '2026-01-01T00:00:00Z');
  const res = spawnSync('bash', [adapter, 'pr-merge-commit', 'feature/none'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${gh.dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), '', 'an empty page is an answer, not a failure');
});

test('host: pr-merge-commit on GitHub exits 3 on a non-miss failure, never printing stale data', () => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-gh-paging-fail-')));
  writeFileSync(path.join(dir, 'gh'),
    `#!/usr/bin/env bash\nprintf '%s\\n' 'error: HTTP 500 — server error' >&2\nexit 1\n`);
  chmodSync(path.join(dir, 'gh'), 0o755);
  const res = spawnSync('bash', [adapter, 'pr-merge-commit', 'feature/x'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, PLOT_HOST: 'github' },
  });
  assert.equal(res.status, 3, 'a non-miss failure must not print empty and exit 0');
  assert.equal(res.stdout.trim(), '');
});

test('host: pr-merged-heads prints the head for a branch merged past the first page', () => {
  const branch = 'feature/ewzkus-3845-contractaccount-bykey-tracer';
  const row = { ...restPr(3644, branch, 'MERGED'), source: { branch: { name: branch }, commit: { hash: 'ccc333' } } };
  const bb = makeSweepBbStub({ prs: { '%22%29%20AND%20source.branch.name=%22feature%2Fewzkus-3845': [row] } });
  const res = spawnSync('bash', [adapter, 'pr-merged-heads', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), 'ccc333');
});

test('host: pr-merged-heads prints nothing, exit 0, for a branch the branch query proves has none', () => {
  const bb = makeSweepBbStub();
  const res = spawnSync('bash', [adapter, 'pr-merged-heads', 'feature/no-pr-here'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), '');
});

test('host: pr-merged-heads exits 3 on a non-miss failure and on a full page with no head', () => {
  const failed = makeSweepBbStub({ fail: { pullrequests: { said: 'error: HTTP 500 — server error', code: 1 } } });
  const resFail = spawnSync('bash', [adapter, 'pr-merged-heads', 'feature/x'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${failed.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(resFail.status, 3);
  assert.equal(resFail.stdout.trim(), '');

  const branch = 'feature/x';
  const fifty = Array.from({ length: 50 }, (_, i) => restPr(2000 + i, branch, 'MERGED'));
  const full = makeSweepBbStub({ prs: { '%22%29%20AND%20source.branch.name=%22feature%2Fx': fifty } });
  const resFull = spawnSync('bash', [adapter, 'pr-merged-heads', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${full.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  // A full, un-paginated 50-row page is complete — every row already matches
  // the branch filter, so no row carrying a source.commit.hash is an honest
  // "no merged head", not a truncated read.
  assert.equal(resFull.status, 0, resFull.stderr);
  assert.equal(resFull.stdout.trim(), '');

  const branch2 = 'feature/y';
  const key2 = '%22%29%20AND%20source.branch.name=%22feature%2Fy';
  const pageOne = Array.from({ length: 50 }, (_, i) => restPr(5000 + i, branch2, 'MERGED'));
  const failed2 = makeSweepBbStub({ prs: { [key2]: { pages: [pageOne, []], failAt: 2, said: 'error: HTTP 429 — rate limited', code: 1 } } });
  const resFailPage2 = spawnSync('bash', [adapter, 'pr-merged-heads', branch2], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${failed2.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(resFailPage2.status, 3, 'a second page that fails must not print partial heads');
  assert.equal(resFailPage2.stdout.trim(), '', 'no partial heads on stdout when page 2 fails');
});

test('host: pr-merged-heads prints all 51 heads across two pages, not just the first 50', () => {
  // The brief's first required scenario, verbatim: a single-page implementation
  // prints 50 and exits 0; the fix must follow `next` and print 51.
  const branch = 'feature/x';
  const key = '%22%29%20AND%20source.branch.name=%22feature%2Fx';
  const headFor = (id: number) => ({ ...restPr(id, branch, 'MERGED'), source: { branch: { name: branch }, commit: { hash: `sha${id}` } } });
  const pageOne = Array.from({ length: 50 }, (_, i) => headFor(6000 + i));
  const pageTwo = [headFor(6050)];
  const bb = makeSweepBbStub({ prs: { [key]: { pages: [pageOne, pageTwo] } } });
  const res = spawnSync('bash', [adapter, 'pr-merged-heads', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const heads = res.stdout.trim().split('\n').filter(Boolean);
  assert.equal(heads.length, 51, 'a single-page implementation would print 50 and stop here');
  assert.equal(heads[0], 'sha6000');
  assert.equal(heads[50], 'sha6050', 'the 51st head, on page 2, is not visible to a single-page read');
});

test('host: pr-merged-heads reports possibly truncated and exits non-zero when the walk hits the page cap', () => {
  // The brief's second required scenario: a walk long enough to hit
  // `BB_BRANCH_QUERY_PAGE_CAP` (20) must report truncation on stderr and exit
  // non-zero — never return the prefix it already read with exit 0.
  const branch = 'feature/x';
  const key = '%22%29%20AND%20source.branch.name=%22feature%2Fx';
  const headFor = (id: number) => ({ ...restPr(id, branch, 'MERGED'), source: { branch: { name: branch }, commit: { hash: `sha${id}` } } });
  // 21 full 50-row pages: the cap (20) stops the walk before a 21st page, which
  // never needs to exist, so no `next` is given on page 20.
  const pages = Array.from({ length: 21 }, (_, p) => Array.from({ length: 50 }, (_, i) => headFor(7000 + p * 100 + i)));
  const bb = makeSweepBbStub({ prs: { [key]: { pages } } });
  const res = spawnSync('bash', [adapter, 'pr-merged-heads', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.notEqual(res.status, 0, 'an implementation that returns the prefix exits 0 — this must not');
  assert.equal(res.stdout.trim(), '', 'no partial heads once the walk refuses to guess at the rest');
  assert.match(res.stderr, /possibly truncated/);
  assert.match(res.stderr, /page cap 20/);
});

test('host: pr-state by branch finds a PR merged past the first page', () => {
  const branch = 'feature/ewzkus-3845-contractaccount-bykey-tracer';
  const key = '%22%29%20AND%20source.branch.name=%22feature%2Fewzkus-3845';
  const bb = makeSweepBbStub({
    prs: {
      [key]: [{ ...restPr(3644, branch, 'MERGED'), links: { html: { href: 'https://bitbucket.org/x/3644' } } }],
    },
  });
  const res = spawnSync('bash', [adapter, 'pr-state', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);
  assert.equal(out.number, 3644, 'invisible to a 50-row page, found by the branch query');
  assert.equal(out.state, 'MERGED');
});

test('host: pr-state by branch reports NONE only once its request answered, never on a failure', () => {
  const bb = makeSweepBbStub();
  const miss = spawnSync('bash', [adapter, 'pr-state', 'feature/no-pr-here'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(miss.status, 0, miss.stderr);
  assert.equal(JSON.parse(miss.stdout).state, 'NONE');
  assert.equal(sweepCalls(bb.callsFile).length, 1, 'one request asks every state before answering NONE');

  const failed = makeSweepBbStub({ fail: { pullrequests: { said: 'error: HTTP 500 — server error', code: 1 } } });
  const res = spawnSync('bash', [adapter, 'pr-state', 'feature/x'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${failed.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.notEqual(res.status, 0, 'a failed query must never answer NONE');
  assert.equal(res.stdout.trim(), '');
});

test('host: pr-state by branch resolves a full page of real matches, not an error', () => {
  // `pr-state`'s branch query asks every state in one request and takes the
  // first row (`bb_branch_query` already filtered to this branch, so every row
  // matches), so a 50-row OPEN page is 50 real answers, not a truncated non-match — the
  // "full page, cannot prove absence" guard belongs to the single-state arms
  // below, where a full page can genuinely hide whether a MERGED row exists
  // beyond row 50. Here the first row still answers correctly.
  const branch = 'feature/x';
  const fifty = Array.from({ length: 50 }, (_, i) => ({ ...restPr(2000 - i, branch, 'OPEN'), links: { html: { href: `https://bitbucket.org/x/${2000 - i}` } } }));
  const key = '%22%29%20AND%20source.branch.name=%22feature%2Fx';
  const bb = makeSweepBbStub({ prs: { [key]: fifty } });
  const res = spawnSync('bash', [adapter, 'pr-state', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(res.status, 0, res.stderr);
  const out = JSON.parse(res.stdout);
  assert.equal(out.state, 'OPEN');
  assert.equal(sweepCalls(bb.callsFile).length, 1, 'one request — a full matching page still answers');
});

test('host: pr-state by branch still resolves open-before-merged with the branch query', () => {
  const branch = 'feature/a';
  // The host answers newest first, so the merged row arrives ahead of the open
  // one; the state rank puts the open row first.
  const key = '%22%29%20AND%20source.branch.name=%22feature%2Fa';
  const bb = makeSweepBbStub({
    prs: {
      [key]: [
        { ...restPr(9, branch, 'MERGED'), links: { html: { href: 'https://bitbucket.org/x/9' } } },
        { ...restPr(4, branch, 'OPEN'), links: { html: { href: 'https://bitbucket.org/x/4' } } },
      ],
    },
  });
  const state = spawnSync('bash', [adapter, 'pr-state', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(state.status, 0, state.stderr);
  const out = JSON.parse(state.stdout);
  assert.equal(out.number, 4, 'the open PR still outranks the older merged one');
  assert.equal(out.state, 'OPEN');
  assert.equal(sweepCalls(bb.callsFile).length, 1, 'one request carries every state');

  const merged = spawnSync('bash', [adapter, 'pr-merged', branch], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  assert.equal(merged.status, 0, merged.stderr);
  assert.equal(merged.stdout.trim(), 'merged', 'pr-merged asks only the merged state directly');
});

test('host: pr-state by branch request carries exactly one q= with both state and the branch, encoded', () => {
  const bb = makeSweepBbStub();
  spawnSync('bash', [adapter, 'pr-state', 'feature/ki-anwendungen-unter-angebote'], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bb.dir}:${process.env.PATH}`, PLOT_HOST: 'bitbucket' },
  });
  const calls = sweepCalls(bb.callsFile);
  assert.equal(calls.length, 1, 'no PR in any state — one request asks all three');
  assert.equal((calls[0].match(/\?q=/g) || []).length, 1, 'exactly one q= parameter');
  assert.match(calls[0], /q=%28state=%22OPEN%22%20OR%20state=%22MERGED%22%20OR%20state=%22DECLINED%22%29%20AND%20/);
  assert.match(calls[0], /source\.branch\.name=%22feature%2Fki-anwendungen-unter-angebote%22/);
  assert.ok(calls[0].endsWith(`&fields=${BB_FIELDS}`), 'with the fields filter');
});

// A repository with more open PRs than one page: the repo-wide listing is a
// full page of OTHER branches, so only a `--head` ask can see `feature/x`.
// The stub answers like `gh`: `--head` filters on the branch, no `--head`
// returns the full page that omits it.
test('plot-pr-merged: an open PR is found past a full repository-wide page', () => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-prmerged-gh-')));
  const argvFile = path.join(dir, 'gh.argv');
  const row = (head: string) => `{"number":5,"title":"t","state":"OPEN","headRefName":"${head}","isDraft":false,"url":"u","updatedAt":"x","author":{"login":"a"},"headRefOid":"${'c'.repeat(40)}","mergedAt":null}`;
  const page = JSON.stringify(Array.from({ length: 100 }, (_, i) => JSON.parse(row(`other/${i}`))));
  writeFileSync(
    path.join(dir, 'gh'),
    `#!/usr/bin/env bash
printf '%s\\n' "$@" >> ${JSON.stringify(argvFile)}
if [[ "$*" == *"--head feature/x"* ]]; then
  printf '%s' '[${row('feature/x')}]'
else
  printf '%s' '${page}'
fi
`,
  );
  chmodSync(path.join(dir, 'gh'), 0o755);
  const env = { PLOT_HOST: 'github' };
  assert.equal(sourcedPrMerged('_plot_open_lookup feature/x', dir, env).stdout.trim(), 'found',
    'the branch own PR is found although the repository-wide page omits it');
  assert.ok(readFileSync(argvFile, 'utf8').includes('--head'), 'the branch is asked as --head');
  // A branch with no PR reads none from a whole one-branch answer, never unaskable.
  const none = sourcedPrMerged('_plot_open_lookup feature/y', dir, env);
  assert.equal(none.stdout.trim(), 'unaskable', 'a full unfiltered page stays unaskable');
});

// --- a throttled GraphQL budget is not "this PR does not exist" -------------
//
// Observed 2026-11-06: with the GraphQL budget spent, `pr-state 3198` printed
// `{"number":0,"state":"NONE",...}` for an open PR, and `plot-review` answered
// "3198 has no pull request". The REST fallback asked `repos/TODO/pulls/3198`,
// the host answered 404 for a repository that does not exist, and that 404 read
// as a lookup miss. The stub answers 404 for any path outside the remote's own
// repository, the way the host does.
const throttledGh = (rest: string) => {
  const dir = trackTemp(mkdtempSync(path.join(tmpdir(), 'plot-host-throttle-')));
  const callsFile = path.join(dir, 'gh.calls');
  const q = (v: string) => String(v).replace(/'/g, `'\\''`);
  const restArm = {
    open: `printf 'HTTP/2.0 200 OK\\r\\n\\r\\n'; printf '%s' '${q(JSON.stringify({ number: 3198, state: 'open', draft: false, html_url: 'u', merged: false, merge_commit_sha: null }))}'`,
    listed: `printf 'HTTP/2.0 200 OK\\r\\n\\r\\n'; printf '%s' '${q(JSON.stringify([{ number: 3198, state: 'open', draft: false, html_url: 'u', merged_at: null }]))}'`,
    throttled: `echo 'gh: API rate limit exceeded for user ID 870334. (HTTP 403)' >&2; exit 1`,
    missing: `echo 'gh: Not Found (HTTP 404)' >&2; exit 1`,
  }[rest];
  writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "${callsFile}"
case "$1" in
  pr) echo 'GraphQL: API rate limit already exceeded for user ID 870334.' >&2; exit 1 ;;
  repo) printf '%s' '{"nameWithOwner":"owner/repo"}'; exit 0 ;;
  api) case "$2" in *check-runs*|*/status*) [ "${rest}" = throttled ] && { echo 'gh: API rate limit exceeded (HTTP 403)' >&2; exit 1; }; printf '{}' ;; 'repos/{owner}/{repo}/'*) ${restArm} ;; *) echo 'gh: Not Found (HTTP 404)' >&2; exit 1 ;; esac ;;
esac
`);
  chmodSync(path.join(dir, 'gh'), 0o755);
  return { dir, callsFile };
};

test('host: pr-state under a throttled GraphQL budget asks REST for the remote repo, never answers NONE', () => {
  const stubs = throttledGh('open');
  const res = runAllowFail(['pr-state', '3198'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).state, 'OPEN', 'an open PR stays open while GraphQL is throttled');
  assert.equal(JSON.parse(res.stdout).number, 3198);
  assert.ok(callsOf(stubs.callsFile).some((c) => c.startsWith('api repos/{owner}/{repo}/pulls/3198')),
    `REST names the remote's repository; calls were:\n${callsOf(stubs.callsFile).join('\n')}`);
});

test('host: pr-state by branch under a throttled GraphQL budget reads the REST list', () => {
  const stubs = throttledGh('listed');
  const res = runAllowFail(['pr-state', 'feature/x'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).state, 'OPEN');
});

test('host: pr-state with both budgets throttled exits non-zero and prints no NONE', () => {
  const stubs = throttledGh('throttled');
  const res = runAllowFail(['pr-state', '3198'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.notEqual(res.code, 0, 'a read that never arrived is not an answer');
  assert.doesNotMatch(res.stdout, /NONE/, 'a failed read must not read as absence');
  assert.match(res.stderr, /rate limit/i, "the host's own words reach the caller");
});

test('host: pr-state still answers NONE when REST arrives and finds no PR', () => {
  const stubs = throttledGh('missing');
  const res = runAllowFail(['pr-state', '3198'], { env: { PLOT_HOST: 'github' }, stubs });
  assert.equal(res.code, 0, res.stderr);
  assert.equal(JSON.parse(res.stdout).state, 'NONE');
});

// The base branch of a pull request travels on every `pr-list` row, so a hold on
// a red default branch can tell a PR into `sprint/x` from one into `main`. The
// fixture base differs from `main`, which a hard-coded `main` would not survive.
const BASE_PR = { number: 7, title: 't', state: 'OPEN', headRefName: 'feature/x', baseRefName: 'sprint/card-1', isDraft: false, url: 'u' };

for (const [flags, label] of [[[], 'plain'], [['--rich'], '--rich'], [['--rich-open'], '--rich-open']]) {
  test(`host: pr-list github ${label} carries base from the PR's base branch`, () => {
    const stubs = makeStubs({
      ghJson: JSON.stringify([{ ...BASE_PR, statusCheckRollup: [], mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: null }]),
    });
    const out = JSON.parse(run(['pr-list', ...flags], { env: { PLOT_HOST: 'github' }, stubs }));
    assert.equal(out.base, 'sprint/card-1');
  });
}

test('host: pr-list github reads a PR with no base as an empty base', () => {
  const { baseRefName, ...bare } = BASE_PR;
  const stubs = makeStubs({ ghJson: JSON.stringify([bare]) });
  assert.equal(JSON.parse(run(['pr-list'], { env: { PLOT_HOST: 'github' }, stubs })).base, '');
});

test('host: pr-list bitbucket carries base from the destination branch', () => {
  const stubs = makeStubs({
    bbJson: '[{"id":3,"title":"A","state":"OPEN","source":{"branch":{"name":"feature/a"}},"destination":{"branch":{"name":"sprint/card-1"}}}]',
  });
  assert.equal(JSON.parse(run(['pr-list'], { env: { PLOT_HOST: 'bitbucket' }, stubs })).base, 'sprint/card-1');
});
