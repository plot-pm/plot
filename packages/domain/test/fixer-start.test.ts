import { describe, expect, it } from 'vitest';

import type { FixerAttemptsRecord } from '../src/entities/fixer-attempts.ts';
import { endedFixerAttempts, fixerPrompt, FIXER_FINDINGS_MAX, parseFixerReroute } from '../src/rules/fixer-start.ts';

const HEAD = 'a'.repeat(40);
const base = { pr: 7, url: 'https://host/pr/7', branch: 'feature/x', head: HEAD };

const textOf = (answer: ReturnType<typeof fixerPrompt>): string => {
  if (answer.read !== 'prompt') throw new Error(`refused: ${answer.why}`);
  return answer.text;
};

describe('fixerPrompt', () => {
  it('names the PR, the branch, the head, the detached checkout and the push without force', () => {
    const text = textOf(fixerPrompt({ ...base, evidence: { kind: 'high', findings: 'HIGH 1: x' } }));
    expect(text).toContain('pull request #7 (https://host/pr/7)');
    expect(text).toContain('`feature/x`');
    expect(text).toContain(`head ${HEAD}`);
    expect(text).toContain('detached checkout');
    expect(text).toContain('`git push origin HEAD:feature/x`');
    expect(text).toContain('Never force-push');
  });

  it('carries the HIGH findings verbatim', () => {
    const text = textOf(fixerPrompt({ ...base, evidence: { kind: 'high', findings: '\n**HIGH 1: nothing calls it.**\n' } }));
    expect(text).toContain('--- review findings ---\n**HIGH 1: nothing calls it.**\n--- end of review findings ---');
    expect(text).toContain('HIGH finding');
  });

  it('cuts findings longer than the cap and says so', () => {
    const findings = 'x'.repeat(FIXER_FINDINGS_MAX + 10);
    const text = textOf(fixerPrompt({ ...base, evidence: { kind: 'high', findings } }));
    expect(text).toContain(`${'x'.repeat(FIXER_FINDINGS_MAX)}\n\n…cut at ${FIXER_FINDINGS_MAX} characters.`);
    expect(text).not.toContain('x'.repeat(FIXER_FINDINGS_MAX + 1));
  });

  describe('with routed findings', () => {
    const findings = 'F1 HIGH x. Route: ticket — reaches the board\nF2 MEDIUM y. Route: fixer — inside the slice\nF3 LOW z. Route: drop — cosmetic';
    const routed = [
      { key: 'F1', severity: 'HIGH', route: 'ticket', reason: 'reaches the board' },
      { key: 'F2', severity: 'MEDIUM', route: 'fixer', reason: 'inside the slice' },
      { key: 'F3', severity: 'LOW', route: 'drop', reason: 'cosmetic' },
      { key: 'F4', severity: 'MEDIUM', route: 'drop', reason: 'not worth it' },
    ] as const;
    const routedText = textOf(fixerPrompt({ ...base, evidence: { kind: 'high', findings, routed } }));

    it('names a HIGH routed ticket with its key, route and reason', () => {
      expect(routedText).toContain('- F1 HIGH, route ticket: reaches the board');
    });

    it('lists a MEDIUM routed fixer and no LOW', () => {
      expect(routedText).toContain('- F2 MEDIUM, route fixer: inside the slice');
      expect(routedText).not.toContain('- F3');
      expect(routedText).not.toContain('- F4');
    });

    it('builds the prompt of today byte for byte with no routed list', () => {
      const expected = [
        'You fix pull request #7 (https://host/pr/7) on branch `feature/x`.',
        '',
        `fleetd started you for head ${HEAD}. Your worktree is a detached checkout of that commit.`,
        'Commit your fix there, then push it with `git push origin HEAD:feature/x`.',
        `Never force-push. If the branch has moved past ${HEAD}, the push fails: stop and report that.`,
        '',
        `The review of ${HEAD} holds at least one HIGH finding. Fix every HIGH finding below; MEDIUM and LOW findings are not yours.`,
        '',
        '--- review findings ---',
        findings,
        '--- end of review findings ---',
        '',
      ].join('\n');
      const text = textOf(fixerPrompt({ ...base, evidence: { kind: 'high', findings } }));
      expect(text.startsWith(expected)).toBe(true);
      expect(text.slice(expected.length).startsWith('\n--- scope rule ---\n')).toBe(true);
      expect(text).not.toContain('The reviewer routed these findings');
    });
  });

  describe('the reroute rule', () => {
    const high = { kind: 'high' as const, findings: 'HIGH 1: x' };

    it('tells a HIGH fixer to write PLOT-REROUTE with ticket or next-sprint and end without a commit', () => {
      const text = textOf(fixerPrompt({ ...base, evidence: high }));
      expect(text).toContain("outside the slice's `builds:` elements, or behaviour the plan's `Done when` does not name");
      expect(text).toContain('`PLOT-REROUTE`');
      expect(text).toContain('`ticket` or `next-sprint`, a colon, and your reason');
      expect(text).toContain('end without a commit and without a push');
      expect(text).toContain('all or nothing per head');
    });

    it("names the slice's builds value where one is given, and keeps the rule without one", () => {
      const named = textOf(fixerPrompt({ ...base, builds: 'highStep, ticketTick', evidence: high }));
      expect(named).toContain('The slice builds: highStep, ticketTick');
      for (const builds of [undefined, '', '  ']) {
        const bare = textOf(fixerPrompt({ ...base, ...(builds === undefined ? {} : { builds }), evidence: high }));
        expect(bare).not.toContain('The slice builds:');
        expect(bare).toContain('`PLOT-REROUTE`');
      }
    });

    it('gives a CI-red and a conflict fixer no reroute rule', () => {
      expect(textOf(fixerPrompt({ ...base, builds: 'x', evidence: { kind: 'ci-red', failingChecks: [] } }))).not.toContain('PLOT-REROUTE');
      expect(textOf(fixerPrompt({ ...base, builds: 'x', evidence: { kind: 'conflict', base: 'main', baseTip: 'b'.repeat(40) } }))).not.toContain('PLOT-REROUTE');
    });
  });

  it('names the failing checks for a CI-red run', () => {
    const text = textOf(fixerPrompt({ ...base, evidence: { kind: 'ci-red', failingChecks: ['test', ' ', 'lint'] } }));
    expect(text).toContain('The failing checks: test, lint.');
    expect(text).toContain('`gh pr checks 7`');
    expect(text).not.toContain('review findings');
  });

  it('names the answer of the head\'s re-run of the failed jobs', () => {
    const asked = textOf(fixerPrompt({ ...base, evidence: { kind: 'ci-red', failingChecks: ['test'], rerun: 'asked' } }));
    expect(asked).toContain('re-ran the failed jobs once');
    expect(asked).toContain('Do not name a re-run as the next step.');
    const refused = textOf(fixerPrompt({ ...base, evidence: { kind: 'ci-red', failingChecks: ['test'], rerun: 'failed' } }));
    expect(refused).toContain('the CI system refused it');
    const unaskable = textOf(fixerPrompt({ ...base, evidence: { kind: 'ci-red', failingChecks: ['test'], rerun: 'unaskable' } }));
    expect(unaskable).toContain('the CI system cannot re-run them from fleetd');
    const nothing = textOf(fixerPrompt({ ...base, evidence: { kind: 'ci-red', failingChecks: ['test'], rerun: 'no-failed-run' } }));
    expect(nothing).toContain('No re-run of the failed jobs ran on');
    expect(nothing).toContain('no CI run on it concluded as a failure the CI system re-runs');
    expect(nothing).not.toContain('Do not name a re-run');
    for (const rerun of [undefined, 'none'] as const) {
      expect(textOf(fixerPrompt({ ...base, evidence: { kind: 'ci-red', failingChecks: ['test'], rerun } }))).not.toContain('re-run');
    }
  });

  it('says the index named no failing check where none is named', () => {
    const text = textOf(fixerPrompt({ ...base, evidence: { kind: 'ci-red', failingChecks: [] } }));
    expect(text).toContain('the index named no failing check');
  });

  it('names the PR by number alone where the index carries no URL', () => {
    const text = textOf(fixerPrompt({ ...base, url: '', evidence: { kind: 'ci-red', failingChecks: [] } }));
    expect(text).toContain('You fix pull request #7 on branch');
  });

  it('refuses an empty branch, an empty head, and HIGH findings with no text', () => {
    expect(fixerPrompt({ ...base, branch: ' ', evidence: { kind: 'ci-red', failingChecks: [] } })).toEqual({ read: 'refused', why: 'no-branch' });
    expect(fixerPrompt({ ...base, head: '', evidence: { kind: 'ci-red', failingChecks: [] } })).toEqual({ read: 'refused', why: 'no-head' });
    expect(fixerPrompt({ ...base, evidence: { kind: 'high', findings: ' \n' } })).toEqual({ read: 'refused', why: 'findings-empty' });
  });
});

describe('fixerPrompt names the cause of a CI-red failure', () => {
  const ciRed = (cause?: 'change' | 'unknown' | 'runner') => ({ kind: 'ci-red' as const, failingChecks: ['test'], rerun: 'asked' as const, ...(cause === undefined ? {} : { cause }) });

  it('names a failure in the change', () => {
    expect(textOf(fixerPrompt({ ...base, evidence: ciRed('change') }))).toContain(
      `fleetd read the failed jobs' steps on ${HEAD}: at least one job failed in a step of the change, not in a runner step.`,
    );
  });

  it('names a cause it could not tell', () => {
    expect(textOf(fixerPrompt({ ...base, evidence: ciRed('unknown') }))).toContain(
      `fleetd could not tell from the failed jobs' steps on ${HEAD} whether the change or the runner caused the failure.`,
    );
  });

  it('names no cause where none was read', () => {
    expect(textOf(fixerPrompt({ ...base, evidence: ciRed() }))).not.toContain("failed jobs' steps");
  });
});

describe('fixerPrompt for a conflict', () => {
  const TIP = 'c'.repeat(40);
  const conflict = { kind: 'conflict', base: 'main', baseTip: TIP } as const;

  it('names the base and its tip, the merge, and the push as a fast-forward', () => {
    const text = textOf(fixerPrompt({ ...base, evidence: conflict }));
    expect(text).toContain(`conflicts with the base branch \`main\` at ${TIP}`);
    expect(text).toContain('`git fetch origin main`');
    expect(text).toContain('`git merge origin/main`');
    expect(text).toContain('Never rebase');
    expect(text).toContain('`git push origin HEAD:feature/x`');
  });

  it('names the restore of a generated bundle from the merge base', () => {
    const text = textOf(fixerPrompt({ ...base, evidence: conflict }));
    expect(text).toContain('`git restore --staged --worktree --source="$(git merge-base origin/main HEAD MERGE_HEAD)" -- <path>`');
    expect(text).not.toContain('git merge-base HEAD MERGE_HEAD');
    expect(text).toContain('never commit a rebuild');
    expect(text).toContain('Resolving a board artifact conflict');
  });

  it('names the stop on a protected path, a refused push and a State: line', () => {
    const text = textOf(fixerPrompt({ ...base, evidence: conflict }));
    expect(text).toContain('`.github/workflows/`, `.claude/`, `scripts/check-*.sh`');
    expect(text).toContain('`rolePushViolation`');
    expect(text).toContain('plot-state-gate.sh refuses the commit');
  });

  it('refuses a conflict with no base or no base tip', () => {
    expect(fixerPrompt({ ...base, evidence: { ...conflict, base: '' } })).toEqual({ read: 'refused', why: 'no-base' });
    expect(fixerPrompt({ ...base, evidence: { ...conflict, baseTip: ' ' } })).toEqual({ read: 'refused', why: 'no-base' });
  });
});

describe('endedFixerAttempts', () => {
  const record: FixerAttemptsRecord = {
    v: 1,
    pr: 7,
    attempts: [
      { headSha: HEAD, finding: { kind: 'high', hash: 'h' }, inFlight: { pid: 11, startedAt: 't' } },
      { headSha: HEAD, finding: { kind: 'high', hash: 'h' } },
      { headSha: HEAD, finding: { kind: 'ci', runId: 'r' }, inFlight: { pid: 12, startedAt: 't' } },
    ],
  };

  it('names the in-flight attempts whose process is dead', () => {
    expect(endedFixerAttempts(record, (pid) => (pid === '12' ? 'dead' : 'alive'))).toEqual([2]);
    expect(endedFixerAttempts(record, () => 'dead')).toEqual([0, 2]);
  });

  it('keeps an attempt in flight while its pid check is unanswerable', () => {
    expect(endedFixerAttempts(record, () => 'unanswerable')).toEqual([]);
  });

  it('names nothing for a missing or unreadable record', () => {
    expect(endedFixerAttempts('none', () => 'dead')).toEqual([]);
    expect(endedFixerAttempts('unreadable', () => 'dead')).toEqual([]);
  });
});

describe('parseFixerReroute', () => {
  it('reads a route and a trimmed reason, and keeps further colons in the reason', () => {
    expect(parseFixerReroute('ticket: changes the merge arm\n')).toEqual({ route: 'ticket', reason: 'changes the merge arm' });
    expect(parseFixerReroute(' next-sprint :a: b')).toEqual({ route: 'next-sprint', reason: 'a: b' });
    expect(parseFixerReroute('ticket: two\n  lines\n')).toEqual({ route: 'ticket', reason: 'two lines' });
  });

  it('reads an unknown route, an empty reason and a text with no colon as unreadable', () => {
    for (const text of ['fixer: x', 'ticket:', 'ticket:   \n', 'ticket', '', 'TICKET: x']) expect(parseFixerReroute(text)).toBe('unreadable');
  });
});
