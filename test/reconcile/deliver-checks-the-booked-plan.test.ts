// A delivery decides on the plan text it writes onto.
//
// `plot-deliver` read the plan's slices from the caller's checkout and wrote
// the delivery onto the plan found at `origin/<default>`. A clone one commit
// behind delivered a plan whose default-branch copy named a slice that never
// merged (`docs/domain/model/repro-booking.sh`, finding 1). The booking now
// asks the slice question on the text in the booking worktree.
//
// Each case below has a bare origin, a clone A that is not pulled, and a clone
// B that adds a second slice to the plan on `main`. A fake `gh` on PATH stands
// for the host: it answers from two lists in its own directory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFailure } from './exec-failure.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const bundle = path.resolve(here, '../../skills/plot/scripts/board/plot-deliver.mjs');

const SLUG = 'deliver-me';
const REL = 'docs/plans/2026-12-01-deliver-me.md';
const PLAN = `# Deliver me

## Status

- **State:** Approved
- **Type:** feature
- **Review:** in-session
- **Impl:** own branches
- **Approved:** 2026-12-01, Sandbox Person, in-session
- **Started:**

## Slices

### Slice one
- \`feature/one\` — the first
`;

const made: string[] = [];
process.on('exit', () => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=Sandbox Person', '-c', 'user.email=sandbox@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

/**
 * The fake host. `pulls?...head=<owner>:<branch>` answers one merged PR for a
 * branch listed in `merged`, fails for a branch listed in `silent`, and answers
 * no PR for every other branch.
 */
const fakeGh = (stub: string): string => `#!/usr/bin/env bash
listed() { [ -f "${stub}/$1" ] && grep -qxF "$2" "${stub}/$1"; }
if [ "$1" = api ] && [[ "$2" == */pulls\\?* ]]; then
  branch="\${2##*head=*:}"; branch="\${branch%%&*}"
  if listed silent "$branch"; then echo "HTTP 502" >&2; exit 1; fi
  if listed merged "$branch"; then
    printf '%s' '[{"number":7,"title":"one","state":"closed","draft":false,"html_url":"https://example.invalid/pr/7","merged_at":"2026-12-01T10:00:00Z","updated_at":"2026-12-01T10:00:00Z","merge_commit_sha":"0123456789abcdef0123456789abcdef01234567","user":{"login":"x"},"head":{"ref":"'"$branch"'","sha":"89abcdef0123456789abcdef0123456789abcdef"},"base":{"ref":"main"}}]'
  else
    printf '[]'
  fi
elif [ "$1" = repo ] && [ "$2" = view ]; then
  printf 'main'
elif [ "$1" = pr ] && [ "$2" = view ]; then
  echo "no pull requests found" >&2; exit 1
elif [ "$1" = pr ] && [ "$2" = list ]; then
  printf '[]'
else
  printf '{}'
fi
`;

/**
 * A bare origin holding the plan with slice `feature/one`, clone A taken now,
 * and clone B that adds slice `feature/two` on `main` afterwards. Clone A is
 * not pulled, so its checkout still reads one slice.
 *
 * @param merged - the branches the host answers merged for.
 * @param silent - the branches the host fails to answer for.
 */
const staleEstate = (merged: readonly string[], silent: readonly string[] = []) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'plot-deliver-booked-')));
  made.push(root);
  const stub = path.join(root, 'stub');
  fs.mkdirSync(stub);
  fs.writeFileSync(path.join(stub, 'gh'), fakeGh(stub), { mode: 0o755 });
  fs.writeFileSync(path.join(stub, 'merged'), merged.map((b) => `${b}\n`).join(''));
  fs.writeFileSync(path.join(stub, 'silent'), silent.map((b) => `${b}\n`).join(''));

  const origin = path.join(root, 'origin.git');
  const seed = path.join(root, 'seed');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'clone', '-q', origin, seed);
  fs.mkdirSync(path.join(seed, 'docs/plans/active'), { recursive: true });
  fs.mkdirSync(path.join(seed, 'docs/plans/delivered'), { recursive: true });
  fs.writeFileSync(
    path.join(seed, 'CLAUDE.md'),
    '## Plot Config\n\n- **Plan directory:** docs/plans/\n- **Active index:** docs/plans/active/\n- **Delivered index:** docs/plans/delivered/\n- **Branch prefixes:** idea/, feature/, bug/, docs/, infra/\n',
  );
  fs.writeFileSync(path.join(seed, REL), PLAN);
  fs.writeFileSync(path.join(seed, 'docs/plans/delivered/.gitkeep'), '');
  fs.symlinkSync(`../${path.basename(REL)}`, path.join(seed, `docs/plans/active/${SLUG}.md`));
  git(seed, 'add', '-A');
  git(seed, 'commit', '-qm', 'plan');
  git(seed, 'push', '-q', 'origin', 'HEAD:main');

  const a = path.join(root, 'A');
  const b = path.join(root, 'B');
  git(root, 'clone', '-q', origin, a);
  git(root, 'clone', '-q', origin, b);
  fs.appendFileSync(path.join(b, REL), '- `feature/two` — the second, added after clone A was taken\n');
  git(b, 'commit', '-qam', 'plan: add slice feature/two');
  git(b, 'push', '-q', 'origin', 'HEAD:main');
  return { root, stub, origin, a };
};

/** The plan as `origin` holds it on `main`. */
const onOrigin = (origin: string): string => git(origin, 'show', `main:${REL}`);

/** Runs the deliver bundle in `cwd` with the fake host first on PATH. */
const deliver = (cwd: string, stub: string, ...args: string[]): { code: number; out: string } => {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${stub}:${process.env.PATH ?? ''}`,
    PLOT_HOST: 'github',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Sandbox Person',
    GIT_AUTHOR_EMAIL: 'sandbox@example.invalid',
    GIT_COMMITTER_NAME: 'Sandbox Person',
    GIT_COMMITTER_EMAIL: 'sandbox@example.invalid',
  };
  for (const key of ['PLOT_UNATTENDED', 'PLOT_REPO_ROOT', 'GH_TOKEN', 'GITHUB_TOKEN']) delete env[key];
  try {
    const out = execFileSync(process.execPath, [bundle, ...args], { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { code: 0, out };
  } catch (caught) {
    const e = execFailure(caught);
    return { code: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
};

test('a stale clone refuses a delivery whose plan on main names an unmerged slice', () => {
  const { stub, origin, a } = staleEstate(['feature/one']);
  const before = onOrigin(origin);
  assert.doesNotMatch(fs.readFileSync(path.join(a, REL), 'utf8'), /feature\/two/, 'clone A is behind');

  const { code, out } = deliver(a, stub, SLUG);

  assert.equal(code, 1, out);
  assert.match(out, /feature\/two/);
  assert.equal(onOrigin(origin), before, 'origin holds the same plan bytes');
  assert.match(onOrigin(origin), /- \*\*State:\*\* Approved\n/);
});

test('the same stale clone delivers when every slice on main merged', () => {
  const { stub, origin, a } = staleEstate(['feature/one', 'feature/two']);

  const { code, out } = deliver(a, stub, SLUG);

  assert.equal(code, 0, out);
  assert.match(onOrigin(origin), /- \*\*State:\*\* Delivered\n/);
});

test('a slice of the booked plan the host gives no answer for refuses as cannot-tell', () => {
  const { stub, origin, a } = staleEstate(['feature/one'], ['feature/two']);
  const before = onOrigin(origin);

  const { code, out } = deliver(a, stub, SLUG);

  assert.equal(code, 1, out);
  assert.match(out, /cannot tell whether 1 branch\(es\) merged: feature\/two/);
  assert.equal(onOrigin(origin), before, 'nothing was pushed');
});

test('a dry run from a stale clone writes nothing to origin', () => {
  const { stub, origin, a } = staleEstate(['feature/one']);
  const before = onOrigin(origin);

  const { code, out } = deliver(a, stub, '--dry-run', SLUG);

  assert.equal(code, 0, out);
  assert.match(out, /summary: phase=would/);
  assert.equal(onOrigin(origin), before);
});
