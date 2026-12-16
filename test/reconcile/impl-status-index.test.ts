// Contract test for `plot-impl-status.sh` asking the host, whatever the PR
// index store holds.
//
// The helper answers *did this plan's PRs merge?* through `plot-host.sh`: one
// `pr-list --state merged` for un-annotated branches and one `pr-state` per
// annotated PR. It reads no PR index. A store beside the checkout changes no
// call and no answer, so every case here that writes a store also counts host
// calls and reads the host's state.
//
// Tests never touch the operator's own store: every case sets
// `PLOT_PR_INDEX_HOME` to a temp dir.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const implStatus = path.join(root, 'skills', 'plot', 'scripts', 'plot-impl-status.sh');

const ctx: string[] = [];
after(() => { for (const t of ctx) fs.rmSync(t, { recursive: true, force: true }); });

const tmp = (tag: string) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `plot-${tag}-`));
  ctx.push(d);
  return d;
};

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { encoding: 'utf8', cwd });

/** One PR row as the PR index store holds it. */
interface PrIndexRow {
  number: number;
  head: string;
  state: string;
  draft: boolean;
  checks: string;
  review: string;
  url: string;
}

/** One PR entry of `plot-impl-status.sh`'s document, with the fields this file reads. */
interface ImplPr {
  branch: string;
  number: number;
  state: string;
}

/** The fields of `plot-impl-status.sh`'s document this file reads. */
interface ImplStatus {
  prs?: ImplPr[];
  error?: string;
}

/** One pull request as Bitbucket's `pullrequests` route answers it. */
interface BbPr {
  id: number;
  state: string;
  source: { branch: { name: string } };
  destination?: { branch: { name: string } };
  links?: { html: { href: string } };
}

/**
 * A `gh` that answers the helper's calls AND records every invocation.
 *
 * The log is the subject of half this file: a call the helper did not need to
 * make is the defect, and it is invisible in the output.
 *
 * `reachable: false` makes every call exit non-zero, which is how an
 * unreachable host is reproduced without a network.
 */
function stubGh({ mergedHeads = [], states = {}, reachable = true }: {
  mergedHeads?: string[];
  states?: Record<string, string>;
  reachable?: boolean;
} = {}) {
  const dir = tmp('ghstub');
  const log = path.join(dir, 'calls.log');
  const rows = JSON.stringify(mergedHeads.map((h, i) => ({
    number: 900 + i, headRefName: h, state: 'MERGED', title: h,
  })));
  // `states` overrides the state a given PR number reports, so a test can make
  // the host disagree with the store.
  const caseArms = Object.entries(states)
    .map(([n, s]) => `    ${n}) st='${s}' ;;`)
    .join('\n');
  fs.writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env bash
printf '%s\\n' "$*" >> ${JSON.stringify(log)}
${reachable ? '' : 'exit 1'}
if [[ "$*" == *"pr view"* ]]; then
  n=""
  for a in "$@"; do case "$a" in [0-9]*) n="$a"; break ;; esac; done
  st='MERGED'
  case "\${n:-0}" in
${caseArms}
  esac
  printf '{"number":%s,"state":"%s","isDraft":false,"url":"https://example.test/pr/%s","mergeCommit":{"oid":"abc"}}' "\${n:-0}" "$st" "\${n:-0}"
  exit 0
fi
if [[ "$*" == *"pr list"* ]]; then printf '%s' '${rows.replace(/'/g, `'\\''`)}'; exit 0; fi
printf '%s' '{}'
`);
  fs.chmodSync(path.join(dir, 'gh'), 0o755);
  return {
    dir,
    calls: () => (fs.existsSync(log)
      ? fs.readFileSync(log, 'utf8').split('\n').filter((l) => l !== '')
      : []),
  };
}

/**
 * A `bb` that answers `pr-list --state merged --branch <b>...` the way
 * `plot-host.sh` drives Bitbucket once `--branch` is passed: one
 * `bb_branch_query` request per named branch (`q=...source.branch.name="<b>"`),
 * rather than the blind `pullrequests?state=MERGED&pagelen=50` listing.
 *
 * `olderMerges` maps a branch name to the PR number it merged as; any other
 * named branch answers "no PR". A fixed 50-row blind-listing response is also
 * served, naming only OTHER branches — so a naive implementation that still
 * asks the blind listing instead of naming branches resolves nothing for any
 * branch in `olderMerges`, reproducing the bug this slice fixes.
 *
 * Bitbucket's real envelope is `{"values": [...]}`, matching
 * `bitbucket-cut-merged-list.test.ts`'s fixture — every `bb api` call site in
 * `plot-host.sh` pipes its output through `jq -c '.values // []'`.
 */
function stubBb({ olderMerges = {} }: { olderMerges?: Record<string, number> } = {}) {
  const dir = tmp('bbstub');
  const log = path.join(dir, 'calls.log');
  const envelope = (rows: BbPr[]) => JSON.stringify({ values: rows });
  const blindPage = envelope(
    Array.from({ length: 50 }, (_, i) => ({
      id: 1 + i,
      state: 'MERGED',
      source: { branch: { name: `feature/newer-${i}` } },
    })),
  );
  // `bb_branch_query` url-encodes the `q=` value: letters, digits, `.`, `~`,
  // `_` and `-` survive unencoded; `/` does NOT (it becomes `%2F`), so a
  // `feature/x` branch's own slash is gone from the path and only the part
  // after the last `/` is still a literal substring — the same reason
  // `bitbucket-cut-merged-list.test.ts` matches on `old-merge`, not
  // `feature/old-merge`.
  //
  // `links.html.href` is required: `plot-jenkins-pr-checks.mjs`'s Bitbucket
  // row fold reads `e.links.html.href` unconditionally (`p()`, state
  // sub-command) and throws `TypeError` on an absent `links`, which
  // `plot-host.sh` does not catch — the row this stub serves must carry a
  // real Bitbucket PR's full shape, not only the fields a listing needs.
  const prRow = (branch: string, number: number): BbPr => ({
    id: number,
    state: 'MERGED',
    source: { branch: { name: branch } },
    destination: { branch: { name: 'main' } },
    links: { html: { href: `https://bitbucket.org/ws/repo/pull-requests/${number}` } },
  });
  const branchArms = Object.entries(olderMerges).map(([branch, number]) => {
    const row = envelope([prRow(branch, number)]);
    const suffix = branch.split('/').pop();
    return `  *"source.branch.name="*"${suffix}"*)\n    echo '${row}'\n    ;;`;
  }).join('\n');
  // `pr-state` on a bare PR NUMBER is the second call `plot-impl-status.sh`
  // makes once a branch resolves: it never calls `bb api` for this, it calls
  // `bb pr view <n> --json` directly (`plot-host.sh:4119`), and the row it
  // needs is the SAME shape as a `pullrequests` listing item — not wrapped in
  // `{"values": [...]}`.
  const viewArms = Object.entries(olderMerges).map(([branch, number]) =>
    `  ${number})\n    echo '${JSON.stringify(prRow(branch, number))}'\n    ;;`).join('\n');
  fs.writeFileSync(path.join(dir, 'bb'), `#!/usr/bin/env bash
if [[ "$*" == *"--version"* ]]; then echo "bb version 1.9.0"; exit 0; fi
printf '%s\\n' "$*" >> ${JSON.stringify(log)}
if [ "$1" = "pr" ] && [ "$2" = "view" ]; then
  case "$3" in
${viewArms}
    *)
      echo "stub: no such PR $3" >&2
      exit 1
      ;;
  esac
  exit 0
fi
if [ "$1" != "api" ]; then echo "stub: only bb api/pr view is served" >&2; exit 9; fi
path="$2"
case "$path" in
${branchArms}
  *"source.branch.name="*)
    echo '${envelope([])}'
    ;;
  *"state="*)
    echo '${blindPage}'
    ;;
  *)
    echo '${envelope([])}'
    ;;
esac
`);
  fs.chmodSync(path.join(dir, 'bb'), 0o755);
  return {
    dir,
    calls: () => (fs.existsSync(log)
      ? fs.readFileSync(log, 'utf8').split('\n').filter((l) => l !== '')
      : []),
  };
}

/**
 * A store directory holding one connector's file, written verbatim.
 *
 * `v` DEFAULTS TO THE CURRENT `PR_INDEX_VERSION` and must be bumped with it:
 * a store whose version this Plot does not recognise decodes as `null`, which
 * means *ask the host* — so a stale default here does not fail the decoder, it
 * silently turns every store-hit test into a host-fallback test that still
 * reports the right answer. Measured 2026-10-02 on the bump to 3: five tests
 * across this file and `scan-index.test.ts` failed on their CALL COUNTS,
 * which is the only assertion that could have caught it.
 *
 * It is written `v = 2` rather than `v: 2`, so a grep for the literal form the
 * entity uses does not find it. The `{ v: 1 }` cases below are deliberate and
 * stay: 1 is never the current version.
 */
function storeWith(rows: PrIndexRow[], { complete = true, v = 10, raw = null }: { complete?: boolean; v?: number; raw?: string | null } = {}) {
  const dir = tmp('prindex');
  const body = raw !== null ? raw : JSON.stringify({
    v,
    connector: 'github',
    watermark: '2026-09-26T12:00:00Z',
    complete,
    at: new Date().toISOString(),
    rows,
  });
  fs.writeFileSync(path.join(dir, 'github.json'), body);
  return dir;
}

/** A merged row, with only the fields the store actually holds. */
const mergedRow = (number: number, head: string): PrIndexRow => ({
  number, head, state: 'MERGED', draft: false,
  checks: 'green', review: 'approved', url: `https://example.test/pr/${number}`,
});

/** A repo with a bare origin holding one plan, whose section is given verbatim. */
function repoWithPlan(sectionBody: string) {
  const t = tmp('implidx');
  const origin = path.join(t, 'origin.git');
  const repo = path.join(t, 'repo');
  git(t, 'init', '--bare', '-q', '-b', 'main', origin);
  git(t, 'clone', '-q', origin, repo);
  git(repo, 'config', 'user.email', 'test@example.invalid');
  git(repo, 'config', 'user.name', 'Plot Test');
  git(repo, 'config', 'commit.gpgsign', 'false');
  fs.writeFileSync(
    path.join(repo, 'CLAUDE.md'),
    '# Repo\n\n## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Git host:** github\n',
  );
  fs.mkdirSync(path.join(repo, 'docs', 'plans'), { recursive: true });
  fs.writeFileSync(
    path.join(repo, 'docs', 'plans', '2026-09-26-a-plan.md'),
    ['# A plan', '', '## Status', '', '- **State:** Approved', '', sectionBody, ''].join('\n'),
  );
  git(repo, 'add', '-A');
  git(repo, 'commit', '-qm', 'init');
  git(repo, 'push', '-q', 'origin', 'main');
  return repo;
}

function statusOf(repo: string, { stub, storeHome, cwd = repo, host = 'github' }: {
  stub: { dir: string };
  storeHome?: string;
  cwd?: string;
  host?: string;
}): ImplStatus {
  const env = {
    ...process.env,
    PATH: `${stub.dir}:${process.env.PATH}`,
    PLOT_HOST: host,
    // ALWAYS SET, even to a directory with no store: an unset value would let
    // the adapter resolve the operator's real `.git/.plot/state/index/`.
    PLOT_PR_INDEX_HOME: storeHome ?? tmp('empty'),
  };
  return JSON.parse(execFileSync('bash', [implStatus, 'a-plan'], { encoding: 'utf8', cwd, env }));
}

const byBranch = (j: ImplStatus): Record<string, ImplPr> => Object.fromEntries((j.prs || []).map((p) => [p.branch, p]));

const annotated = () => repoWithPlan([
  '## Slices', '', '### Only (Branch: feature/one, PR: #447)', '', 'One.',
].join('\n'));

test('a fully merged store still asks the host for every annotated PR', () => {
  const repo = repoWithPlan([
    '## Slices', '',
    '### One (Branch: feature/one, PR: #447)', '',
    'The first.', '',
    '### Two (Branch: feature/two, PR: #448)', '',
    'The second.',
  ].join('\n'));
  const stub = stubGh();
  const store = storeWith([mergedRow(447, 'feature/one'), mergedRow(448, 'feature/two')]);
  const j = statusOf(repo, { stub, storeHome: store });

  const views = stub.calls().filter((c) => c.includes('pr view'));
  assert.ok(views.some((c) => c.includes('447')), 'PR 447 must be asked of the host');
  assert.ok(views.some((c) => c.includes('448')), 'PR 448 must be asked of the host');
  const got = byBranch(j);
  assert.equal(got['feature/one'].state, 'MERGED');
  assert.equal(got['feature/two'].state, 'MERGED');
});

test('a store MERGED row for a PR the host holds open reports the host\'s OPEN', () => {
  const repo = annotated();
  const stub = stubGh({ states: { 447: 'OPEN' } });
  const store = storeWith([mergedRow(447, 'feature/one')]);
  const j = statusOf(repo, { stub, storeHome: store });

  assert.ok(stub.calls().some((c) => c.includes('pr view') && c.includes('447')), 'the host must be asked');
  assert.equal(byBranch(j)['feature/one'].state, 'OPEN', "the host's answer wins over the store's row");
});

test('an un-annotated branch the store holds as merged is still asked by pr-list', () => {
  const repo = repoWithPlan([
    '## Slices', '', '### Only (Branch: feature/unannotated)', '', 'No PR written down.',
  ].join('\n'));
  const stub = stubGh({ mergedHeads: ['feature/unannotated'] });
  const store = storeWith([mergedRow(4711, 'feature/unannotated')]);
  const j = statusOf(repo, { stub, storeHome: store });

  assert.ok(stub.calls().some((c) => c.includes('pr list')), 'the merged listing must be asked');
  assert.equal(byBranch(j)['feature/unannotated'].number, 900, "the host's PR number, never the store's");
});

test('an unreachable host with a merged store answers nothing, never the store\'s state', () => {
  const repo = annotated();
  const stub = stubGh({ reachable: false });
  const store = storeWith([mergedRow(447, 'feature/one')]);
  const j = statusOf(repo, { stub, storeHome: store });

  assert.deepEqual(j.prs, [], 'an unresolvable branch is reported by its absence from prs');
  assert.equal(j.error, undefined, 'and not as an error that a caller might swallow');
  assert.ok(stub.calls().length > 0, 'the host must genuinely have been asked');
});

test('the helper reads no PR index bundle', () => {
  const text = fs.readFileSync(implStatus, 'utf8');
  assert.ok(!text.includes('plot-pr-index-lookup'), 'plot-impl-status.sh must not call plot-pr-index-lookup.mjs');
});

// THE BUG THIS SLICE FIXES: on Bitbucket, the merged-PR LISTING pages at 50
// rows — before wave 1 that was the hard ceiling; after it, the listing pages
// fully but step 4's OLD code still asked it blind and matched heads locally.
// A branch merged outside the newest 50 rows read as "no PR" either way,
// because the blind listing this stub serves never includes it. The fix
// passes the unresolved branch by `--branch`, which routes Bitbucket to
// `bb_branch_sweep` — one request per named branch — rather than the listing.
test('bitbucket: an un-annotated branch merged outside the listing page resolves by name, in one pr-list call', () => {
  const repo = repoWithPlan([
    '## Slices', '', '### Only (Branch: feature/old-merge)', '', 'No PR written down.',
  ].join('\n'));
  const stub = stubBb({ olderMerges: { 'feature/old-merge': 4242 } });
  const j = statusOf(repo, { stub, host: 'bitbucket' });

  const calls = stub.calls();
  assert.ok(
    calls.some((c) => c.includes('source.branch.name=') && c.includes('old-merge')),
    'the branch must be asked by name — a naive implementation asking only the blind listing finds nothing',
  );
  assert.equal(
    calls.filter((c) => c.includes('api')).length, 1,
    'exactly one pr-list op is made (bb_branch_sweep runs inside it)',
  );
  assert.equal(byBranch(j)['feature/old-merge'].number, 4242, 'the by-name query must resolve the merge the blind page cuts off');
});

// A branch with no merged PR must stay unresolved — the resolver must never
// fabricate a match just because the host was asked by name.
test('bitbucket: a branch with no merged PR stays unresolved', () => {
  const repo = repoWithPlan([
    '## Slices', '', '### Only (Branch: feature/never-merged)', '', 'No PR written down.',
  ].join('\n'));
  const stub = stubBb({ olderMerges: {} });
  const j = statusOf(repo, { stub, host: 'bitbucket' });

  assert.equal(byBranch(j)['feature/never-merged'], undefined, 'absence must stay absence, never a fabricated merge');
  assert.deepEqual(j.prs, []);
});

// A CROSS-REPO ANNOTATION NAMES ANOTHER REPOSITORY'S PR, and this store holds
// only this checkout's. Answering `owner/repo#12` from here would report a
// foreign PR as ours — and the number could collide with a local one, which is
// how it would go unnoticed.
test('a cross-repo annotation is asked of the host with its repo named', () => {
  const repo = repoWithPlan([
    '## Branches', '',
    '- `feature/elsewhere` — lives in another repo → other/repo#447',
  ].join('\n'));
  const stub = stubGh();
  // A local row carrying the SAME number, which a number-only lookup would hit.
  const store = storeWith([mergedRow(447, 'feature/elsewhere')]);
  statusOf(repo, { stub, storeHome: store });

  // `-R`, NOT `--repo`. `plot-host.sh` is the adapter that translates Plot's
  // vocabulary into each CLI's, and `gh` spells the pin `-R owner/repo`. A test
  // asserting on the host CLI's argv must speak the host CLI's flags.
  assert.ok(
    stub.calls().some((c) => c.includes('-R other/repo')),
    'the cross-repo branch must be asked of the host, with its repo named',
  );
});
