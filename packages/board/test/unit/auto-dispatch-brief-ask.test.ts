// AUTO-DISPATCH ASKS FOR THE BRIEF it skipped a plan for.
//
// The board claimed slices and never wrote briefs, so every dispatch needed an
// operator first. Measured 2026-09-12 across seven dispatches in one session:
// each reported `brief_asked=1 dispatched=0` on the first pass, and the claim
// followed 60-75 seconds later once a human's brief reached `origin/main`.
//
// IT NEVER RUNS A REAL BRIEF COMMAND. The configured command is a stub that
// records its arguments to a marker file, so no `claude -p` session starts and
// nothing is pushed. The detached spawn is settled for with a short wait — the
// idiom `auto-dispatch-spawn.test.ts` established, for its reason.
//
// THE FIXTURE STUBS `plot-config.sh` TOO, and that is what makes the unset arm
// free: `readConfig` shells to that script, so a fixture without it answers the
// fallback and the whole ask block does nothing. Every pre-existing test in
// `auto-dispatch-spawn.test.ts` is therefore unchanged and still passing — the
// new path is reachable only where a test deliberately configures a command.
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { firstBrieflessBranch } from '@plot-pm/domain';
import { maybeAutoDispatch } from '@plot-pm/fleet/shared/auto-dispatch';
import { briefSpentPath, readAllBriefSpent, readBriefSpent } from '@plot-pm/fleet/shared/brief-spent';
import { implementBranchStatePath, releaseImplementLock, takeImplementLock } from '@plot-pm/fleet/shared/implement-run';
import { askForBriefLogPath, briefAskPrompt } from '../../src/server/brief-ask.js';
import { boardRunsSettled, leaveBoardRunsToTheBoard } from '../../src/server/board-run.js';
import { run as askEntry } from '../../src/server/entry/main.js';
import { FleetReadingSchema, type FleetReading } from '../../src/contract/schema.js';
import type { AgentEntry } from '@plot-pm/fleet/shared/registry';
import type { FleetSettings } from '../../src/server/fleet-settings.js';
import { rmTree } from '../helpers.mjs';

const made: string[] = [];
const releases: Array<() => void> = [];
afterEach(async () => {
  // A `@writer` run waits for its release file; every run ends before its
  // fixture is removed.
  while (releases.length) releases.pop()?.();
  await boardRunsSettled();
  while (made.length) {
    const dir = made.pop();
    if (dir) rmTree(dir);
  }
});

/**
 * A scratch repo with briefs on `origin/main`, a stub dispatcher, and — when a
 * command is given — a stub `plot-config.sh` answering the `Brief command` key
 * plus a stub brief writer that records the arguments it was handed.
 *
 * `briefCommand` is a shell FRAGMENT, exactly as the config key holds one, so
 * the fixture writes a real script and names it in the fragment.
 */
function fixture(
  briefBranches: string[] = [],
  opts: { briefCommand?: string } = {},
): {
  opts: { repoRoot: string; scriptsDir: string };
  runs: () => string[];
  asks: () => string[];
  askArgv: () => string[][];
  land: (branch: string) => void;
  release: () => void;
  hold: () => void;
  originMain: () => string;
} {
  // Nested one level down: the board writes a repo's agent logs into its parent.
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-ask-repo-'));
  const repoRoot = path.join(parent, 'repo');
  fs.mkdirSync(repoRoot);
  const scriptsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-ask-scripts-'));
  made.push(parent, scriptsDir);

  execSync('git init --initial-branch=main', { cwd: repoRoot, stdio: 'ignore' });
  execSync('git config user.email "test@test.local"', { cwd: repoRoot, stdio: 'ignore' });
  execSync('git config user.name "Test"', { cwd: repoRoot, stdio: 'ignore' });

  const briefsDir = path.join(repoRoot, '.plot/briefs');
  fs.mkdirSync(briefsDir, { recursive: true });
  for (const branch of briefBranches) {
    const slug = branch.split('/').pop() ?? branch;
    fs.writeFileSync(path.join(briefsDir, `${slug}.md`), `# Brief for ${branch}\n`);
  }
  if (briefBranches.length > 0) {
    execSync('git add .plot/briefs', { cwd: repoRoot, stdio: 'ignore' });
  }
  fs.writeFileSync(path.join(repoRoot, 'README.md'), '# Test\n');
  execSync('git add README.md', { cwd: repoRoot, stdio: 'ignore' });
  execSync('git commit -m "initial"', { cwd: repoRoot, stdio: 'ignore' });
  execSync('git update-ref refs/remotes/origin/main HEAD', { cwd: repoRoot, stdio: 'ignore' });

  const marker = path.join(scriptsDir, 'dispatch-ran.txt');
  fs.writeFileSync(
    path.join(scriptsDir, 'plot-dispatch.sh'),
    `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> ${JSON.stringify(marker)}\n`,
    { mode: 0o755 },
  );

  // ONE ARGUMENT PER LINE, NUL-free, so a test can assert the prompt arrived as
  // ONE argument rather than as several words. `"$*"` would join them and hide
  // exactly the defect the shape exists to prevent.
  const askMarker = path.join(scriptsDir, 'brief-asked.txt');
  const record = `{ printf 'ARGC=%s\\n' "$#"; for a in "$@"; do printf 'ARG=%s\\n' "$a"; done; printf 'END\\n'; } >> ${JSON.stringify(askMarker)}\n`;
  // `@writer` RUNS UNTIL ITS RELEASE FILE EXISTS, as a real session that has
  // not finished yet: an end spends one ask, so a stub that exited at once
  // would race every assertion about an outstanding ask.
  const gate = path.join(scriptsDir, 'writer-release');
  const writer = path.join(scriptsDir, 'stub-brief-writer.sh');
  fs.writeFileSync(
    writer,
    `#!/usr/bin/env bash\n${record}while [ ! -e ${JSON.stringify(gate)} ]; do sleep 0.05; done\n`,
    { mode: 0o755 },
  );
  const release = () => fs.writeFileSync(gate, '');
  releases.push(release);

  // `@ends-briefless` ENDS AT ONCE, WITH CODE 0 AND NO BRIEF, as a run that
  // read no approved plan and wrote nothing.
  const briefless = path.join(scriptsDir, 'stub-ends-briefless.sh');
  fs.writeFileSync(briefless, `#!/usr/bin/env bash\n${record}exit 0\n`, { mode: 0o755 });

  // `@reads-plan-at` READS THE PLAN AT THE PINNED SHA, as `/plot-implement
  // --at <sha>` does, and writes, commits and lands the brief only where that
  // text says `State: Approved`. It never reads the working tree.
  const readsPlanAt = path.join(scriptsDir, 'stub-reads-plan-at.sh');
  fs.writeFileSync(
    readsPlanAt,
    `#!/usr/bin/env bash\n${record}` +
      `prompt="\${@: -1}"\n` +
      `slug=$(printf '%s' "$prompt" | sed -n 's|^/plot-implement \\([^ ]*\\) --at \\([0-9a-f]*\\) .*|\\1|p')\n` +
      `sha=$(printf '%s' "$prompt" | sed -n 's|^/plot-implement \\([^ ]*\\) --at \\([0-9a-f]*\\) .*|\\2|p')\n` +
      `brief=$(printf '%s' "$prompt" | grep -o '\\.plot/briefs/[^ ]*\\.md' | head -1)\n` +
      `git cat-file -e "$sha" || exit 3\n` +
      `plan=$(git ls-tree -r --name-only "$sha" docs/plans | grep -- "-$slug.md$" | head -1)\n` +
      `git show "$sha:$plan" | grep -q '^State: Approved' || exit 0\n` +
      `printf '# Brief\\n' > "$brief"\n` +
      `git add "$brief" && git commit -q -m brief -- "$brief" && git update-ref refs/remotes/origin/main HEAD\n`,
    { mode: 0o755 },
  );

  // THE SAME WRITER, ENDING AS A HARNESS DOES AT THE ACCOUNT'S USAGE LIMIT: the
  // limit line on stdout and a non-zero status. The reset is a time of day, which
  // the rule resolves to the next such instant within 24 hours. `@limited` resets
  // at 1am Berlin, two hours after the usage-limit block's pinned clock;
  // `@limited-11pm` resets at 11pm Berlin, 15 s before it.
  const limitedAt = (file: string, reset: string) => {
    const at = path.join(scriptsDir, file);
    fs.writeFileSync(
      at,
      `#!/usr/bin/env bash\n{ printf 'ARGC=%s\\n' "$#"; for a in "$@"; do printf 'ARG=%s\\n' "$a"; done; printf 'END\\n'; } >> ${JSON.stringify(askMarker)}\n` +
        `echo "You've hit your session limit · resets ${reset} (Europe/Berlin)"\nexit 1\n`,
      { mode: 0o755 },
    );
    return at;
  };
  const limited = limitedAt('stub-limited-brief-writer.sh', '1am');
  const limitedPast = limitedAt('stub-limited-11pm-brief-writer.sh', '11pm');

  if (opts.briefCommand !== undefined) {
    const value = opts.briefCommand === '@writer' ? writer
      : opts.briefCommand === '@ends-briefless' ? briefless
      : opts.briefCommand === '@reads-plan-at' ? readsPlanAt
      : opts.briefCommand === '@limited' ? limited
      : opts.briefCommand === '@limited-11pm' ? limitedPast : opts.briefCommand;
    fs.writeFileSync(
      path.join(scriptsDir, 'plot-config.sh'),
      `#!/usr/bin/env bash\n` +
        `if [ "$2" = "Brief command" ]; then printf '%s\\n' ${JSON.stringify(value)}; ` +
        `else printf '%s\\n' "$3"; fi\n`,
      { mode: 0o755 },
    );
  }

  const lines = (f: string) =>
    fs.existsSync(f) ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean) : [];

  // A brief reaching origin/main between two passes: committed and the remote
  // ref moved, because the gate reads origin/<main> and never the filesystem.
  const land = (branch: string) => {
    const slug = branch.split('/').pop() ?? branch;
    fs.writeFileSync(path.join(briefsDir, `${slug}.md`), `# Brief for ${branch}\n`);
    execSync('git add .plot/briefs', { cwd: repoRoot, stdio: 'ignore' });
    execSync(`git commit -m "brief ${slug}"`, { cwd: repoRoot, stdio: 'ignore' });
    execSync('git update-ref refs/remotes/origin/main HEAD', { cwd: repoRoot, stdio: 'ignore' });
  };

  return {
    opts: { repoRoot, scriptsDir },
    land,
    release,
    hold: () => fs.rmSync(gate, { force: true }),
    originMain: () => execSync('git rev-parse refs/remotes/origin/main', { cwd: repoRoot, encoding: 'utf8' }).trim(),
    runs: () => lines(marker),
    asks: () => lines(askMarker),
    // One inner array per invocation, holding that invocation's arguments.
    askArgv: () => {
      const out: string[][] = [];
      let cur: string[] | null = null;
      for (const line of lines(askMarker)) {
        if (line.startsWith('ARGC=')) cur = [];
        else if (line.startsWith('ARG=') && cur) cur.push(line.slice(4));
        else if (line === 'END' && cur) { out.push(cur); cur = null; }
      }
      return out;
    },
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Waits until `want` invocations have been recorded, or gives up.
 *
 * A FIXED SLEEP IS A RACE BY CONSTRUCTION. The spawn is detached, so the marker
 * file is written whenever the OS schedules the child — and these tests run in
 * parallel, each forking `git` several times in its fixture. Measured
 * 2026-09-12: `settle(400)` passed alone and failed in the full file, which is
 * the flake shape rather than a defect.
 *
 * So the condition is POLLED to a generous ceiling: a test that expects a spawn
 * waits only as long as it takes, and one that expects none pays the floor once
 * and then proves the absence held.
 */
const settle = async (
  got: () => number,
  want: number,
  ceilingMs = 5000,
): Promise<void> => {
  // `performance.now()`, not `Date.now()`: the usage-limit block freezes `Date`,
  // and a frozen deadline never passes.
  const deadline = performance.now() + ceilingMs;
  while (performance.now() < deadline && got() < want) await sleep(25);
  // A FLOOR FOR THE ZERO CASE. `want: 0` is satisfied immediately, so without
  // this an assertion of "nothing spawned" would be true before a spawn could
  // possibly have landed — and would pass against an implementation that did
  // spawn. The wait is what makes the absence evidence.
  if (want === 0) await sleep(400);
};

const slice = (
  name: string,
  verdict: 'complete' | 'eligible' | 'blocked',
  branches: Array<[string, 'open' | 'wip' | 'merged' | 'claimed' | 'deferred', boolean?]>,
) => ({
  name,
  verdict,
  branches: branches.map(([branch, state, ref_held]) => ({
    branch,
    state,
    deferred: state === 'deferred',
    claimed: state === 'claimed' ? 'someone' : '',
    ref_held: ref_held ?? false,
  })),
});

const pulse = (plans: Array<[string, string, ReturnType<typeof slice>[]]>): FleetReading =>
  FleetReadingSchema.parse({
    main: 'main',
    head: 'abc1234',
    plans: plans.map(([file, phase, slices]) => ({ file, phase, slices })),
    summary: { plans: plans.length, waves: 0, branches: 0, claimed: 0, eligible: 0, blocked: 0, deferred: 0 },
  });

const on = (parallelAgents: number): FleetSettings =>
  ({ autoDispatch: true, parallelAgents, machineOverride: false });

const running = (branch: string): AgentEntry => ({
  session: `s-${branch}`, identity: 'manifest', branch, worktree: `/wt/${branch}`, command: '',
  startedAt: '2026-08-23T00:00:00Z', pid: '1', previousPid: '', relaunches: 0, state: 'running',
});

/** One approved plan whose single eligible branch has no brief on origin/main. */
const brieflessPulse = () =>
  pulse([['2026-09-12-needs-a-brief.md', 'approved', [
    slice('W', 'eligible', [['feature/needs-a-brief', 'open']]),
  ]]]);

describe('maybeAutoDispatch — asking for the brief', () => {
  it('runs the Brief command for a plan it skipped as no-brief', async () => {
    // No brief for feature/needs-a-brief on origin/main, so the plan is
    // `no-brief` and the only thing between it and a worker is the file.
    const f = fixture([], { briefCommand: '@writer' });
    maybeAutoDispatch(f.opts, brieflessPulse(), on(5), [], new Set(), undefined, new Set());
    await settle(() => f.askArgv().length, 1);
    expect(f.askArgv()).toHaveLength(1);
  });

  it('THE PROMPT REACHES THE COMMAND AS ONE ARGUMENT', async () => {
    // The shape defect a working test would otherwise never notice: a plan slug
    // contains nothing that needs quoting, so interpolating the prompt into the
    // shell fragment would pass every other assertion here. The prompt is long
    // and carries backticks and spaces — as ONE argument it survives verbatim,
    // interpolated it becomes many words or a shell error.
    const f = fixture([], { briefCommand: '@writer' });
    const p = brieflessPulse();
    maybeAutoDispatch(f.opts, p, on(5), [], new Set(), undefined, new Set());
    await settle(() => f.askArgv().length, 1);

    const argv = f.askArgv();
    expect(argv).toHaveLength(1);
    expect(argv[0]).toHaveLength(1);
    // And it is the prompt the module composes, byte for byte.
    expect(argv[0]![0]).toBe(
      briefAskPrompt('needs-a-brief', 'feature/needs-a-brief', 'main', f.originMain()),
    );
    // The commit the gate read, so the run reads the plan there and not in the
    // working tree.
    expect(argv[0]![0]).toContain(`/plot-implement needs-a-brief --at ${f.originMain()} `);
    // The wording the shell's `brief_prompt()` uses, because both ask the same
    // thing of the same skill: /plot-implement, and commit-and-push because the
    // gate reads origin/<main>.
    expect(argv[0]![0]).toContain('/plot-implement needs-a-brief');
    expect(argv[0]![0]).toContain('.plot/briefs/needs-a-brief.md');
    expect(argv[0]![0]).toContain('origin/main');
  });

  it('THE PASS THAT ASKS CLAIMS NOTHING', async () => {
    // The brief has to reach origin/main before a claim can happen — the gate
    // reads git, not the filesystem. An implementation that spawned and then
    // dispatched the same branch would claim against a brief that is not there.
    const f = fixture([], { briefCommand: '@writer' });
    const next = maybeAutoDispatch(
      f.opts, brieflessPulse(), on(5), [], new Set(), undefined, new Set(),
    );
    await settle(() => f.askArgv().length, 1);
    expect(f.askArgv()).toHaveLength(1);
    expect(f.runs()).toEqual([]);
    expect(next.size).toBe(0);
  });

  it('A SECOND PASS WITH AN ASK OUTSTANDING SPAWNS NOTHING', async () => {
    // Catches the 2026-09-11 double-brief: a dispatch timed out at 2 minutes
    // while `timeout 300` on the inner script outlived it, and re-running
    // produced two `claude -p` briefs for one slug. Asserted ACROSS two calls,
    // because the first call's behaviour is identical either way.
    const f = fixture([], { briefCommand: '@writer' });
    const p = brieflessPulse();
    const asked = new Set<string>();

    maybeAutoDispatch(f.opts, p, on(5), [], new Set(), undefined, asked);
    await settle(() => f.askArgv().length, 1);
    expect(f.askArgv()).toHaveLength(1);
    expect(asked.has('feature/needs-a-brief')).toBe(true);

    // The same still-briefless pulse — the stub writer wrote no brief, exactly
    // as a real session that has not finished yet.
    maybeAutoDispatch(f.opts, p, on(5), [], new Set(), undefined, asked);
    await settle(() => f.askArgv().length, 2);
    expect(f.askArgv()).toHaveLength(1);
  });

  it('A HELD IMPLEMENT LOCK LEAVES THE BRANCH UNMARKED, so a later pass asks', async () => {
    // An implement holding the slug may end without writing the brief. Marking
    // the branch would leave it unasked until the board restarts.
    const f = fixture([], { briefCommand: '@writer' });
    const p = brieflessPulse();
    const asked = new Set<string>();
    const held = takeImplementLock(f.opts.repoRoot, 'needs-a-brief');
    expect(held).not.toBeNull();

    maybeAutoDispatch(f.opts, p, on(5), [], new Set(), undefined, asked);
    await settle(() => f.askArgv().length, 0);
    expect(f.askArgv()).toHaveLength(0);
    expect(asked.has('feature/needs-a-brief')).toBe(false);

    releaseImplementLock(f.opts.repoRoot, 'needs-a-brief', held!);
    maybeAutoDispatch(f.opts, p, on(5), [], new Set(), undefined, asked);
    await settle(() => f.askArgv().length, 1);
    expect(f.askArgv()).toHaveLength(1);
    expect(asked.has('feature/needs-a-brief')).toBe(true);
    f.release();
    await boardRunsSettled();
  });

  it('A SPENT BUDGET SPAWNS NOTHING, even with a no-brief plan eligible', async () => {
    // A brief writer is a `claude -p` process like any other, so asking while
    // the cap is spent starts work the operator capped.
    const f = fixture([], { briefCommand: '@writer' });
    maybeAutoDispatch(
      f.opts, brieflessPulse(), on(1), [running('feature/elsewhere')], new Set(),
      undefined, new Set(),
    );
    await settle(() => f.askArgv().length, 0);
    expect(f.askArgv()).toEqual([]);
  });

  it('an ask already outstanding is charged against the budget', async () => {
    // The asks themselves count, which is what stops N pulses from starting N
    // writers for N plans while none has landed. Cap 1, one ask outstanding for
    // another plan's branch whose brief is still missing: the budget is spent
    // before this plan is reached.
    const f = fixture([], { briefCommand: '@writer' });
    const p = pulse([
      ['2026-09-12-asked-before.md', 'approved', [
        slice('W', 'eligible', [['feature/asked-before', 'open']]),
      ]],
      ['2026-09-12-needs-a-brief.md', 'approved', [
        slice('W', 'eligible', [['feature/needs-a-brief', 'open']]),
      ]],
    ]);
    maybeAutoDispatch(
      f.opts, p, on(1), [], new Set(), undefined, new Set(['feature/asked-before']),
    );
    await settle(() => f.askArgv().length, 0);
    expect(f.askArgv()).toEqual([]);
  });

  it('AN UNSET Brief command SPAWNS NOTHING AND STILL LOGS THE SKIP', async () => {
    // Today's behaviour exactly: Principle 5, Plot hardcodes no agent tooling.
    // No `plot-config.sh` in the fixture, so `readConfig` answers the fallback.
    const f = fixture([]);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    maybeAutoDispatch(f.opts, brieflessPulse(), on(5), [], new Set(), undefined, new Set());
    await settle(() => f.askArgv().length, 0);
    expect(f.askArgv()).toEqual([]);
    const skips = log.mock.calls
      .map((c) => String(c[0]))
      .filter((l) => l.includes('nothing startable') && l.includes('no-brief'));
    expect(skips).toHaveLength(1);
    log.mockRestore();
  });

  it('THE NO-BRIEF LINE NAMES THE REF THE GATE READ, origin/develop for a develop clone', async () => {
    // The gate read the planning clone's `origin/develop`; a line naming
    // `origin/main` sends the reader to a branch the repository does not use.
    const f = fixture([]);
    const home = { root: f.opts.repoRoot, repo: 'acme/plans', main: 'develop', refs: ['origin/develop'] };
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    maybeAutoDispatch(
      f.opts, brieflessPulse(), on(5), [], new Set(), undefined, new Set(), new Map(), undefined, new Map(), new Set(), home,
    );
    await settle(() => f.askArgv().length, 0);
    const lines = log.mock.calls.map((c) => String(c[0])).filter((l) => l.includes('with no brief on'));
    log.mockRestore();
    expect(lines).toEqual([
      'auto-dispatch: skipping branch(es) with no brief on origin/develop (run /plot-implement first): feature/needs-a-brief',
    ]);
  });

  it('`none` SPAWNS NOTHING AND STILL LOGS THE SKIP', async () => {
    // `none` is the repo's spelling for *asked, and we do this by hand*. Running
    // it would spawn `none: command not found` and log that as the reason a
    // brief does not exist.
    const f = fixture([], { briefCommand: 'none' });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    maybeAutoDispatch(f.opts, brieflessPulse(), on(5), [], new Set(), undefined, new Set());
    await settle(() => f.askArgv().length, 0);
    expect(f.askArgv()).toEqual([]);
    const skips = log.mock.calls
      .map((c) => String(c[0]))
      .filter((l) => l.includes('nothing startable') && l.includes('no-brief'));
    expect(skips).toHaveLength(1);
    log.mockRestore();
  });

  it('the ask is reported, naming the plan', async () => {
    // An operator reading the console sees the fleet acting rather than idling.
    const f = fixture([], { briefCommand: '@writer' });
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    maybeAutoDispatch(f.opts, brieflessPulse(), on(5), [], new Set(), undefined, new Set());
    await settle(() => f.askArgv().length, 0);
    const said = log.mock.calls.map((c) => String(c[0])).filter((l) => l.includes('asked the Brief command'));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('needs-a-brief');
    expect(said[0]).toContain('claiming nothing this pass');
    log.mockRestore();
  });

  it('asks nothing for a plan skipped for any OTHER reason', async () => {
    // `ref-held` is somebody else's claim and `no-eligible-wave` asks for
    // nothing. A brief would not unblock either, and spawning one would spend an
    // agent on a plan that is not waiting for a brief.
    const f = fixture([], { briefCommand: '@writer' });
    const p = pulse([
      ['2026-09-12-held.md', 'approved', [slice('W', 'eligible', [['feature/held', 'open', true]])]],
      ['2026-09-12-nothing.md', 'approved', [slice('W', 'complete', [['feature/done', 'merged']])]],
    ]);
    maybeAutoDispatch(f.opts, p, on(5), [], new Set(), undefined, new Set());
    await settle(() => f.askArgv().length, 0);
    expect(f.askArgv()).toEqual([]);
  });

  it('a plan whose brief HAS landed is dispatched, not asked for', async () => {
    // The next pulse after an ask: the brief is on origin/main, so the plan is
    // no longer `no-brief` and the ordinary claim happens. The ask record
    // drops the branch because its brief landed, so a landed ask cannot block a
    // dispatch.
    const f = fixture(['feature/needs-a-brief'], { briefCommand: '@writer' });
    const asked = new Set(['feature/needs-a-brief']);
    const next = maybeAutoDispatch(
      f.opts, brieflessPulse(), on(5), [], new Set(), undefined, asked,
    );
    // Waits for the DISPATCH, which is what this test expects to happen — the
    // ask's absence is then asserted against a pass that demonstrably ran.
    await settle(() => f.runs().length, 1);
    expect(f.askArgv()).toEqual([]);
    expect(f.runs()).toEqual(['--max 1 needs-a-brief']);
    expect(next.has('feature/needs-a-brief')).toBe(true);
    expect(asked.size).toBe(0);
  });

  it('A LANDED BRIEF FREES ITS SLOT for the next plan\'s ask', async () => {
    // Measured 2026-10-02: after three asks the tally filled the budget and
    // never emptied, so 22 slices waited on `no-brief` until a board restart.
    // Cap 1: the first pass asks for plan A only. A's brief lands, and the
    // second pass asks for plan B, because A's ask no longer holds a slot.
    const f = fixture([], { briefCommand: '@writer' });
    const p = pulse([
      ['2026-10-02-plan-a.md', 'approved', [slice('W', 'eligible', [['feature/plan-a', 'open']])]],
      ['2026-10-02-plan-b.md', 'approved', [slice('W', 'eligible', [['feature/plan-b', 'open']])]],
    ]);
    const asked = new Set<string>();

    maybeAutoDispatch(f.opts, p, on(1), [], new Set(), undefined, asked);
    await settle(() => f.askArgv().length, 1);
    expect(f.askArgv()).toHaveLength(1);
    expect(f.askArgv()[0]![0]).toContain('/plot-implement plan-a');
    expect([...asked]).toEqual(['feature/plan-a']);

    f.land('feature/plan-a');

    maybeAutoDispatch(f.opts, p, on(1), [], new Set(), undefined, asked);
    await settle(() => f.askArgv().length, 2);
    expect(f.askArgv()).toHaveLength(2);
    expect(f.askArgv()[1]![0]).toContain('/plot-implement plan-b');
    expect([...asked]).toEqual(['feature/plan-b']);
  });

  it('A PLAN\'S LATER SLICE IS ASKED FOR after its first slice\'s brief landed', async () => {
    // The ask is keyed by branch, not by plan, so the plan's first ask does not
    // block the brief its second slice needs.
    const f = fixture([], { briefCommand: '@writer' });
    const asked = new Set<string>();
    const first = pulse([['2026-10-02-two-slices.md', 'approved', [
      slice('One', 'eligible', [['feature/slice-one', 'open']]),
      slice('Two', 'blocked', [['feature/slice-two', 'open']]),
    ]]]);

    maybeAutoDispatch(f.opts, first, on(5), [], new Set(), undefined, asked);
    await settle(() => f.askArgv().length, 1);
    expect(f.askArgv()).toHaveLength(1);
    expect(f.askArgv()[0]![0]).toContain('feature/slice-one');
    // Both slices share the plan's slug, and the first writer holds its lock
    // until its run records an end. The marker is written before the writer
    // exits, so a second pass started earlier finds the lock held and asks
    // nothing.
    f.release();
    await boardRunsSettled();
    f.hold();

    // Slice one's brief landed and the slice merged; slice two turns eligible.
    f.land('feature/slice-one');
    const later = pulse([['2026-10-02-two-slices.md', 'approved', [
      slice('One', 'complete', [['feature/slice-one', 'merged']]),
      slice('Two', 'eligible', [['feature/slice-two', 'open']]),
    ]]]);

    maybeAutoDispatch(f.opts, later, on(5), [], new Set(), undefined, asked);
    await settle(() => f.askArgv().length, 2);
    expect(f.askArgv()).toHaveLength(2);
    expect(f.askArgv()[1]![0]).toContain('feature/slice-two');
    expect([...asked]).toEqual(['feature/slice-two']);
  });

  it('A FREE AGENT DOES NOT BLOCK the brief it waits for', async () => {
    // Cap 1 and one live agent holding no branch: the dispatch budget counts it,
    // the brief budget does not.
    const f = fixture([], { briefCommand: '@writer' });
    const free: AgentEntry = { ...running(''), session: 's-free' };
    maybeAutoDispatch(f.opts, brieflessPulse(), on(1), [free], new Set(), undefined, new Set());
    await settle(() => f.askArgv().length, 1);
    expect(f.askArgv()).toHaveLength(1);
  });
});

describe('maybeAutoDispatch — a brief run that ended without a brief', () => {
  const BRANCH = 'feature/needs-a-brief';
  const PLAN = 'docs/plans/2026-09-12-needs-a-brief.md';

  /** One pass with every brief-ask record handed in, so the test owns them. */
  const pass = (
    f: ReturnType<typeof fixture>,
    asked: Set<string>,
    ends: Map<string, number>,
    spent: Set<string>,
    waits: Map<string, number> = new Map(),
  ) => maybeAutoDispatch(
    f.opts, brieflessPulse(), on(5), [], new Set(), undefined, asked, waits, undefined, ends, spent,
  );

  it('THE RUN READS THE PLAN AT THE PINNED SHA, not in the working tree', async () => {
    // origin/main holds the plan Approved; the main checkout's working tree
    // still holds it Draft, as a checkout nobody has merged into. The run must
    // get its brief on the first ask.
    const f = fixture([], { briefCommand: '@reads-plan-at' });
    const root = f.opts.repoRoot;
    fs.mkdirSync(path.join(root, 'docs/plans'), { recursive: true });
    fs.writeFileSync(path.join(root, PLAN), '# Needs a brief\n\nState: Approved\n');
    execSync(`git add ${PLAN} && git commit -q -m approve`, { cwd: root });
    execSync('git update-ref refs/remotes/origin/main HEAD', { cwd: root });
    fs.writeFileSync(path.join(root, PLAN), '# Needs a brief\n\nState: Draft\n');
    const asked = new Set<string>();
    const ends = new Map<string, number>();

    pass(f, asked, ends, new Set());
    await settle(() => f.askArgv().length, 1);
    await boardRunsSettled();

    expect(f.askArgv()).toHaveLength(1);
    expect(() => execSync(`git cat-file -e refs/remotes/origin/main:.plot/briefs/needs-a-brief.md`, { cwd: root, stdio: 'ignore' }))
      .not.toThrow();
    // The next pass reads the landed brief and dispatches rather than asking.
    const next = pass(f, asked, ends, new Set());
    await settle(() => f.runs().length, 1);
    expect(next.has(BRANCH)).toBe(true);
    expect(f.askArgv()).toHaveLength(1);
    expect(ends.size).toBe(0);
  });

  it('A REFUSED RUN IS ASKED ONCE MORE, AND A SECOND IS NOT ASKED A THIRD TIME', async () => {
    const f = fixture([], { briefCommand: '@ends-briefless' });
    const asked = new Set<string>();
    const ends = new Map<string, number>();
    const spent = new Set<string>();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    pass(f, asked, ends, spent);
    await settle(() => f.askArgv().length, 1);
    await boardRunsSettled();
    expect(ends.get(BRANCH)).toBe(1);
    expect(asked.has(BRANCH)).toBe(false);

    pass(f, asked, ends, spent);
    await settle(() => f.askArgv().length, 2);
    await boardRunsSettled();
    expect(f.askArgv()).toHaveLength(2);
    expect(ends.get(BRANCH)).toBe(2);

    pass(f, asked, ends, spent);
    pass(f, asked, ends, spent);
    await settle(() => f.askArgv().length, 0);
    expect(f.askArgv()).toHaveLength(2);

    const lines = log.mock.calls.map((c) => String(c[0])).filter((l) => l.includes('times without a brief'));
    log.mockRestore();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`ended 2 times without a brief for ${BRANCH}`);
    expect(lines[0]).toContain(askForBriefLogPath(f.opts.repoRoot, 'needs-a-brief', 'feature/needs-a-brief'));
    expect(readBriefSpent(f.opts.repoRoot, BRANCH)).toEqual({
      branch: BRANCH,
      slug: 'needs-a-brief',
      ends: 2,
      log: askForBriefLogPath(f.opts.repoRoot, 'needs-a-brief', 'feature/needs-a-brief'),
    });
  });

  it('A RESTART KEEPS THE BOUND: the spent file is read at start', async () => {
    const f = fixture([], { briefCommand: '@ends-briefless' });
    const asked = new Set<string>();
    const ends = new Map<string, number>();
    const spent = new Set<string>();
    for (let i = 1; i <= 2; i += 1) {
      pass(f, asked, ends, spent);
      await settle(() => f.askArgv().length, i);
      await boardRunsSettled();
    }
    pass(f, asked, ends, spent);
    expect(fs.existsSync(briefSpentPath(f.opts.repoRoot, BRANCH))).toBe(true);

    // A new daemon: empty memory, seeded from the files as `fleetAutoWrites` does.
    const freshEnds = new Map<string, number>();
    const freshSpent = new Set<string>();
    for (const r of readAllBriefSpent(f.opts.repoRoot)) {
      freshEnds.set(r.branch, r.ends);
      freshSpent.add(r.branch);
    }
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    pass(f, new Set(), freshEnds, freshSpent);
    await settle(() => f.askArgv().length, 0);
    const lines = log.mock.calls.map((c) => String(c[0])).filter((l) => l.includes('times without a brief'));
    log.mockRestore();
    expect(f.askArgv()).toHaveLength(2);
    expect(lines).toHaveLength(0);
  });

  it('A PERSON WHO REMOVES THE SPENT FILE frees the branch for the next pass', async () => {
    const f = fixture([], { briefCommand: '@ends-briefless' });
    const asked = new Set<string>();
    const ends = new Map<string, number>();
    const spent = new Set<string>();
    for (let i = 1; i <= 2; i += 1) {
      pass(f, asked, ends, spent);
      await settle(() => f.askArgv().length, i);
      await boardRunsSettled();
    }
    pass(f, asked, ends, spent);
    fs.rmSync(briefSpentPath(f.opts.repoRoot, BRANCH));

    pass(f, asked, ends, spent);
    expect(ends.has(BRANCH)).toBe(false);
    pass(f, asked, ends, spent);
    await settle(() => f.askArgv().length, 3);
    expect(f.askArgv()).toHaveLength(3);
  });

  it('A SUCCESSFUL RUN READ AS MISSING COSTS AT MOST ONE MORE ASK', async () => {
    // The first run pushed its brief, and the next pulse read origin/main
    // before the push landed. The second run finds the brief and ends; once
    // it is on origin/main the branch is dispatched, and no third ask starts.
    const f = fixture([], { briefCommand: '@ends-briefless' });
    const asked = new Set<string>();
    const ends = new Map<string, number>();
    const spent = new Set<string>();
    pass(f, asked, ends, spent);
    await settle(() => f.askArgv().length, 1);
    await boardRunsSettled();
    pass(f, asked, ends, spent);
    await settle(() => f.askArgv().length, 2);
    await boardRunsSettled();

    f.land(BRANCH);
    const next = pass(f, asked, ends, spent);
    await settle(() => f.runs().length, 1);
    expect(f.askArgv()).toHaveLength(2);
    expect(next.has(BRANCH)).toBe(true);
    expect(ends.size).toBe(0);
    expect(fs.existsSync(briefSpentPath(f.opts.repoRoot, BRANCH))).toBe(false);
  });

  it('A USAGE-LIMIT END WAITS AND SPENDS NO RETRY', async () => {
    const f = fixture([], { briefCommand: '@limited' });
    const asked = new Set<string>();
    const ends = new Map<string, number>();
    const waits = new Map<string, number>();
    pass(f, asked, ends, new Set(), waits);
    await settle(() => waits.size, 1);
    await boardRunsSettled();
    expect(waits.has(BRANCH)).toBe(true);
    expect(asked.has(BRANCH)).toBe(true);
    expect(ends.size).toBe(0);
  });

  it('A START THAT COULD NOT OPEN ITS LOG STAYS MARKED and spends no retry', async () => {
    // A broken start must not start a process per pulse.
    const f = fixture([], { briefCommand: '@ends-briefless' });
    fs.mkdirSync(askForBriefLogPath(f.opts.repoRoot, 'needs-a-brief', 'feature/needs-a-brief'), { recursive: true });
    const asked = new Set<string>();
    const ends = new Map<string, number>();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    pass(f, asked, ends, new Set());
    pass(f, asked, ends, new Set());
    await settle(() => f.askArgv().length, 0);
    await boardRunsSettled();
    log.mockRestore();
    expect(f.askArgv()).toEqual([]);
    expect(asked.has(BRANCH)).toBe(true);
    expect(ends.size).toBe(0);
  });

  it('A `refused` RUNNER CHOICE STAYS MARKED and spends no retry', async () => {
    const f = fixture([], { briefCommand: '@ends-briefless' });
    const asked = new Set<string>();
    const ends = new Map<string, number>();
    leaveBoardRunsToTheBoard(true);
    try {
      pass(f, asked, ends, new Set());
      await boardRunsSettled();
      await settle(() => f.askArgv().length, 0);
      pass(f, asked, ends, new Set());
      await boardRunsSettled();
    } finally {
      leaveBoardRunsToTheBoard(false);
    }
    expect(f.askArgv()).toEqual([]);
    expect(asked.has(BRANCH)).toBe(true);
    expect(ends.size).toBe(0);
  });
});

describe('maybeAutoDispatch — a brief ask that ended at the usage limit', () => {
  const BRANCH = 'feature/needs-a-brief';
  const nowEpoch = () => Math.floor(Date.now() / 1000);
  // 2026-11-05 23:00:15 CET, the instant CI run 42117422301 failed at (#3125).
  const PINNED = new Date('2026-11-05T22:00:15Z');
  // 1am Berlin on the next day, which the `@limited` stub prints.
  const RESET_1AM = Date.UTC(2026, 10, 6, 0, 0, 0) / 1000;

  beforeEach(() => {
    // `Date` only: the fixture's `sleep` and `settle` keep real timers.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(PINNED);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('RECORDS THE RESET EPOCH of a wait ending against the branch', async () => {
    const f = fixture([], { briefCommand: '@limited' });
    const asked = new Set<string>();
    const waits = new Map<string, number>();

    maybeAutoDispatch(f.opts, brieflessPulse(), on(5), [], new Set(), undefined, asked, waits);
    await settle(() => waits.size, 1);

    expect(waits.get(BRANCH)).toBe(RESET_1AM);
  });

  it('A RESET INSIDE THE GRACE RESOLVES TO NOW', async () => {
    // 11pm Berlin lies 15 s before the pinned clock, inside the 120 s grace.
    const f = fixture([], { briefCommand: '@limited-11pm' });
    const asked = new Set<string>();
    const waits = new Map<string, number>();

    maybeAutoDispatch(f.opts, brieflessPulse(), on(5), [], new Set(), undefined, asked, waits);
    await settle(() => waits.size, 1);

    expect(waits.get(BRANCH)).toBe(PINNED.getTime() / 1000);
  });

  it('A PULSE BEFORE THE RESET DOES NOT ASK AGAIN', async () => {
    const f = fixture([], { briefCommand: '@writer' });
    const asked = new Set([BRANCH]);
    const waits = new Map([[BRANCH, nowEpoch() + 3600]]);

    maybeAutoDispatch(f.opts, brieflessPulse(), on(5), [], new Set(), undefined, asked, waits);
    await settle(() => f.askArgv().length, 0);

    expect(f.askArgv()).toEqual([]);
    expect(waits.get(BRANCH)).toBeDefined();
  });

  it('THE FIRST PULSE AT THE RESET ASKS AGAIN, with no margin', async () => {
    const f = fixture([], { briefCommand: '@writer' });
    const asked = new Set([BRANCH]);
    const reset = nowEpoch();
    const waits = new Map([[BRANCH, reset]]);

    maybeAutoDispatch(f.opts, brieflessPulse(), on(5), [], new Set(), undefined, asked, waits, reset);
    await settle(() => f.askArgv().length, 1);

    expect(f.askArgv()).toHaveLength(1);
    expect(asked.has(BRANCH)).toBe(true);
    expect(waits.has(BRANCH)).toBe(false);
  });

  it('A SECOND WAIT REPLACES THE EPOCH rather than adding to it', async () => {
    const f = fixture([], { briefCommand: '@limited' });
    const asked = new Set([BRANCH]);
    const old = nowEpoch() - 10;
    const waits = new Map([[BRANCH, old]]);

    maybeAutoDispatch(f.opts, brieflessPulse(), on(5), [], new Set(), undefined, asked, waits);
    await settle(() => (waits.get(BRANCH) ?? 0) > old, 1);

    expect(waits.get(BRANCH)).toBe(RESET_1AM);
  });

  it('A BRIEF THAT LANDS CLEARS THE WAIT', async () => {
    const f = fixture([], { briefCommand: '@writer' });
    f.land(BRANCH);
    const asked = new Set([BRANCH]);
    const waits = new Map([[BRANCH, nowEpoch() + 3600]]);

    maybeAutoDispatch(f.opts, brieflessPulse(), on(5), [], new Set(), undefined, asked, waits);

    expect(asked.size).toBe(0);
    expect(waits.size).toBe(0);
  });
});

describe('maybeAutoDispatch — a landed brief ends its implement record', () => {
  it('removes the state file of a branch whose brief is on origin and keeps the one of a branch without', async () => {
    const f = fixture([], { briefCommand: '@writer' });
    const p = pulse([
      ['2026-10-02-plan-a.md', 'approved', [slice('W', 'eligible', [['feature/plan-a', 'open']])]],
      ['2026-10-02-plan-b.md', 'approved', [slice('W', 'eligible', [['feature/plan-b', 'open']])]],
    ]);
    const landed = implementBranchStatePath(f.opts.repoRoot, 'plan-a', 'feature/plan-a');
    const missing = implementBranchStatePath(f.opts.repoRoot, 'plan-b', 'feature/plan-b');
    for (const file of [landed, missing]) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, '1');
    }
    f.land('feature/plan-a');

    maybeAutoDispatch(f.opts, p, on(1), [], new Set(), undefined, new Set());

    expect(fs.existsSync(landed)).toBe(false);
    expect(fs.existsSync(missing)).toBe(true);
    await settle(() => f.askArgv().length + f.runs().length, 1);
  });
});

describe('firstBrieflessBranch', () => {
  it('names the first briefless branch in the pulse order', () => {
    const p = pulse([['2026-09-12-two.md', 'approved', [
      slice('W', 'eligible', [['feature/a', 'open'], ['feature/b', 'open']]),
    ]]]);
    // Both briefless: the first in the pulse's own order is named, which is the
    // one /plot-implement would reach first anyway.
    expect(firstBrieflessBranch(p, 'two', new Set(['feature/a', 'feature/b'])))
      .toBe('feature/a');
    // Only the second: the first is skipped rather than named blindly.
    expect(firstBrieflessBranch(p, 'two', new Set(['feature/b']))).toBe('feature/b');
  });

  it('answers undefined when the plan has no briefless branch', () => {
    // The guard for a caller that hands in a reason and a pulse that disagree.
    const p = pulse([['2026-09-12-one.md', 'approved', [
      slice('W', 'eligible', [['feature/a', 'open']]),
    ]]]);
    expect(firstBrieflessBranch(p, 'one', new Set())).toBeUndefined();
    expect(firstBrieflessBranch(p, 'no-such-plan', new Set(['feature/a']))).toBeUndefined();
  });

  it('reads only eligible slices of approved plans', () => {
    // The planner's own filters, in the planner's order — a different order
    // would name a branch the skip was not about.
    const draft = pulse([['2026-09-12-draft.md', 'draft', [
      slice('W', 'eligible', [['feature/a', 'open']]),
    ]]]);
    expect(firstBrieflessBranch(draft, 'draft', new Set(['feature/a']))).toBeUndefined();
    const blocked = pulse([['2026-09-12-blocked.md', 'approved', [
      slice('W', 'blocked', [['feature/a', 'open']]),
    ]]]);
    expect(firstBrieflessBranch(blocked, 'blocked', new Set(['feature/a']))).toBeUndefined();
  });
});

describe('the one-shot entry leaves the brief to the running board', () => {
  it('starts no brief writer, records why, and leaves nothing to wait for', async () => {
    const f = fixture([], { briefCommand: '@writer' });
    // The entry's `run` sets the switch first; a usage error returns before any scan.
    const code = await askEntry([], f.opts.scriptsDir, () => undefined);
    try {
      expect(code).toBe(2);
      maybeAutoDispatch(f.opts, brieflessPulse(), on(5), [], new Set(), undefined, new Set());
      const started = Date.now();
      await boardRunsSettled();
      expect(Date.now() - started).toBeLessThan(1000);
      await new Promise((r) => setTimeout(r, 300));
      expect(f.askArgv()).toEqual([]);
      expect(fs.readFileSync(askForBriefLogPath(f.opts.repoRoot, 'needs-a-brief', 'feature/needs-a-brief'), 'utf8')).toContain(
        'the brief run was left to the running board',
      );
    } finally {
      leaveBoardRunsToTheBoard(false);
    }
  });
});
