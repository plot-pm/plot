import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, it, expect } from 'vitest';
import { hostFixture } from '@plot-pm/domain/adapters/host/host-fixture';
import type { Pr } from '@plot-pm/domain/entities/pr';
import type { CommitStatusWrite } from '@plot-pm/domain/ports/host';
import type { AgentRun, AgentRunRequest } from '@plot-pm/domain/ports/agent-run';
import type { Trees } from '@plot-pm/domain';
import { EXIT, previousFindings, reviewPr, reviewStatusOnly, type ReviewChange, type ReviewDeps } from '../../src/server/entry/review.ts';
import { REVIEW_INLINE_DIFF_LIMIT } from '@plot-pm/domain/rules/review-verdict';
import { BITBUCKET_OPERATOR_MARKER, bitbucketReview } from '@plot-pm/domain/rules/bitbucket-pr-reading';

const answered = <T>(value: T) => ({ ok: true as const, value });
const HEAD = 'a'.repeat(40);
const MOVED = 'b'.repeat(40);
const REVIEWER_MD = `---
description: Reviews one pull request.
prompt: .plot/worker-prompt.sh
model: opus
effort: high
tools:
  - Read
  - Grep
  - Glob
maxTurns: 40
isolation: worktree
---

You review one pull request.
`;

const pr = (over: Partial<Pr> = {}): Pr => ({
  number: 7, repo: '', head: 'feature/x', base: 'main', state: 'OPEN', mergedAt: null, mergeCommit: '', draft: false,
  mergeable: 'mergeable', review: 'none', checks: 'passing', failingChecks: [], url: 'https://github.com/o/r/pull/7',
  author: '', headSha: HEAD, ...over,
} as Pr);

interface Rig {
  deps: ReviewDeps;
  /** Every `commitStatus` write except the lock's own `pending` marker. */
  statuses: CommitStatusWrite[];
  /** Every `commitStatus` write, `pending` included, in call order. */
  allStatuses: CommitStatusWrite[];
  requests: AgentRunRequest[];
  commands: string[];
  files: Map<string, string>;
  removed: string[];
  written: string[];
  changeBases: string[];
  prComments: { pr: number; body: string }[];
  locks: Map<string, string>;
  pids: Map<number, boolean | null>;
  runIds: string[];
}

const RUN = '2026-10-19T16:44:37Z';
const MERGE_BASE = 'c'.repeat(40);
const DIFF = 'diff --git a/docs/review-status-rollout.md b/docs/review-status-rollout.md\n+one line\n';
const CHANGE: ReviewChange = { ok: true, mergeBase: MERGE_BASE, files: ['docs/review-status-rollout.md'], diff: DIFF };
const ROOT = mkdtempSync(path.join(tmpdir(), 'review-role-'));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));
const TREE = `${ROOT}/.worktrees/review-7-aaaaaaa`;
const REVIEWS = '/repo/.git/plot/state/reviews';
const DIFF_FILE = `${REVIEWS}/7-${HEAD}.diff`;

const BITBUCKET_WORD: Readonly<Record<string, string>> = { success: 'SUCCESSFUL', failure: 'FAILED', pending: 'INPROGRESS' };

/**
 * What Bitbucket's `/commit/<sha>/statuses?sort=-created_on` returns after
 * `writes`, oldest first: one status per key, a later write replacing the
 * earlier one's state and description, newest first.
 */
const bitbucketStatuses = (writes: CommitStatusWrite[], suffix = '') => {
  const byKey = new Map<string, { key: string; state: string; description: string; updated_on: string }>();
  writes.forEach((w, i) => {
    byKey.delete(w.context);
    byKey.set(w.context, { key: w.context, state: BITBUCKET_WORD[w.state] ?? 'STOPPED', description: `${w.description}${suffix}`, updated_on: `2026-10-30T10:00:${String(i).padStart(2, '0')}Z` });
  });
  return [...byKey.values()].reverse();
};

const rig = (
  verdict: string | null,
  opts: {
    prs?: Pr[];
    files?: Map<string, string>;
    headAfter?: string;
    change?: ReviewChange;
    /** Comments the host already holds; share one array across rigs to model one PR over several heads. */
    prComments?: { pr: number; body: string }[];
    prCommentFails?: boolean;
    prCommentUnaskable?: boolean;
    pid?: number;
    runIds?: string[];
    pids?: Map<number, boolean | null>;
    locks?: Map<string, string>;
    /** Statuses already on the head before the run starts, oldest first. */
    prior?: CommitStatusWrite[];
    /** On Bitbucket, every status reads back with the operator marker, as the write with no review account leaves it. */
    operator?: boolean;
    /** Which host's status store `prReview` replays: GitHub's list, or Bitbucket's one status per key. */
    backend?: 'github' | 'bitbucket';
    /** The text `origin/main` holds for `.claude/agents/reviewer.md`; null models an absent file. */
    roleText?: string | null;
    /** Every ref and path the role loader read. */
    reads?: string[];
    /** Each file's modification time; a file absent here reads its insertion order. */
    mtimes?: Map<string, number>;
    /** The plan text per head branch; a branch absent here has no plan. */
    plans?: Map<string, string>;
  } = {},
): Rig => {
  const allStatuses: CommitStatusWrite[] = [];
  const requests: AgentRunRequest[] = [];
  const commands: string[] = [];
  const removed: string[] = [];
  const written: string[] = [];
  const changeBases: string[] = [];
  const prComments = opts.prComments ?? [];
  const files = opts.files ?? new Map<string, string>();
  const locks = opts.locks ?? new Map<string, string>();
  const pids = opts.pids ?? new Map<number, boolean | null>();
  const runIds = opts.runIds ?? [];
  let runIdCalls = 0;
  let asked = 0;
  const prs = opts.prs ?? [pr()];
  const hostBase = hostFixture({
    prs,
    commitStatuses: allStatuses,
    prComments,
    prCommentFails: opts.prCommentFails,
    prCommentUnaskable: opts.prCommentUnaskable,
  });
  const host = {
    ...hostBase,
    // A CALLER-SUPPLIED SHA CANNOT BE THE ONE WRITTEN: the host answers a moved
    // head on its second look, and the status must still name the first.
    prState: async (ref: string | number) => {
      asked += 1;
      if (asked > 1 && opts.headAfter !== undefined) return answered(pr({ headSha: opts.headAfter }));
      return hostBase.prState(ref);
    },
    // Mirrors a real git host: `prReview` reads back whatever `commitStatus`
    // last wrote for that sha, newest pending included — never the fixture's
    // own static `reviews` map, which no caller here populates.
    prReview: async (number: number) => {
      const asked = prs.find((p) => p.number === number);
      if (asked === undefined) return hostBase.prReview(number);
      const head = asked.headSha ?? '';
      const mine = [...(opts.prior ?? []), ...allStatuses].filter((s) => s.targetUrl === asked.url && s.sha === head);
      if (opts.backend === 'bitbucket') return answered(bitbucketReview(head, bitbucketStatuses(mine, opts.operator === true ? BITBUCKET_OPERATOR_MARKER : ''), []));
      const last = mine.at(-1);
      if (last === undefined) return answered({ sha: head, state: 'absent', description: '', time: '', bypass: false });
      return answered({ sha: last.sha, state: last.state, description: last.description, time: RUN, bypass: false });
    },
  };
  const agentRun: AgentRun = {
    run: async (request) => {
      requests.push(request);
      return answered({
        sessionId: 's', end: { answer: 'ran', handBack: null }, usageByModel: {}, costUsd: null,
        costUsdByModel: {}, turns: 1, limitReadings: [], account: null,
        ...(verdict === null ? {} : { finalText: verdict }),
      });
    },
  };
  const trees = {
    prune: async () => answered(undefined),
    add: async () => answered(undefined),
    removeOnly: async (p: string) => { removed.push(p); return answered(undefined); },
  } as unknown as Trees;
  const deps: ReviewDeps = {
    host,
    trees: { ...trees, fetch: async () => answered(undefined) } as unknown as Trees,
    refs: {
      defaultBranch: async () => answered('main'),
      showFile: async (ref: string, file: string) => {
        opts.reads?.push(`${ref}:${file}`);
        const text = opts.roleText === undefined ? REVIEWER_MD : opts.roleText;
        return text === null ? { ok: false as const, why: 'absent' } : answered(text);
      },
    },
    agentRun: (command) => { commands.push(command); return agentRun; },
    repoRoot: ROOT, commonDir: '/repo/.git', base: 'main', currentBranch: 'feature/x',
    fetchSha: async () => true,
    readChange: async (_tree, base) => { changeBases.push(base); return opts.change ?? CHANGE; },
    readText: (f) => files.get(f) ?? locks.get(f) ?? null,
    listFiles: (dir) => [...files.keys()].filter((f) => path.dirname(f) === dir).map((f) => path.basename(f)),
    modifiedMs: (f) => opts.mtimes?.get(f) ?? (files.has(f) ? [...files.keys()].indexOf(f) : null),
    planText: async (branch) => opts.plans?.get(branch) ?? null,
    writeText: (f, t) => { written.push(f); files.set(f, t); },
    removeFile: (f) => { files.delete(f); },
    now: () => RUN,
    pid: () => opts.pid ?? 1234,
    runId: () => {
      const id = runIds[runIdCalls] ?? `run-id-${runIdCalls}`;
      runIdCalls += 1;
      return id;
    },
    isAlive: (p) => pids.get(p) ?? true,
    publishLock: (scratch, target) => {
      if (locks.has(target)) return 'held';
      const content = files.get(scratch);
      if (content === undefined) return 'failed';
      locks.set(target, content);
      return 'taken';
    },
    removeLock: (f) => { locks.delete(f); files.delete(f); },
  };
  return {
    deps,
    get statuses() { return allStatuses.filter((s) => s.state !== 'pending'); },
    allStatuses, requests, commands, files, removed, written, changeBases, prComments, locks, pids, runIds,
  };
};

const FINDINGS = '- [HIGH] leaks a token\nFindings: HIGH 2, MEDIUM 1, LOW 0\n';

describe('reviewPr', () => {
  it('diffs against the PR base, not the process-wide base', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n', { prs: [pr({ base: 'release/1.0' })] });
    expect(r.deps.base).toBe('main');
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.ok);
    expect(r.changeBases).toEqual(['release/1.0']);
    expect(r.requests[0]!.prompt).toContain('Base branch: release/1.0');
  });

  // Observed 2026-11-06: a throttled host read as "3198 has no pull request".
  const THROTTLED = 'GraphQL: API rate limit already exceeded for user ID 870334.';
  const throttled = (r: Rig): ReviewDeps => ({
    ...r.deps,
    host: {
      ...r.deps.host,
      prState: async () => ({ ok: false as const, why: 'failed' as const }),
      lastRefusal: () => ({ kind: 'failed' as const, said: THROTTLED }),
    },
  });

  for (const [name, run] of [['reviewPr', reviewPr], ['reviewStatusOnly', reviewStatusOnly]] as const) {
    it(`${name} refuses a failed PR-state read with the host's reason, never as "has no pull request"`, async () => {
      const r = rig(FINDINGS);
      const out = await run(throttled(r), '3198');
      expect(out.code).toBe(EXIT.refused);
      expect(out.lines).toEqual([`plot-review: the host did not answer the PR state of #3198: ${THROTTLED}`]);
      expect(r.allStatuses).toEqual([]);
    });
  }

  it('keeps "has no pull request" for a read that answered with none', async () => {
    const r = rig(FINDINGS, { prs: [] });
    const out = await reviewPr(r.deps, '3198');
    expect(out.lines).toEqual(['plot-review: 3198 has no pull request']);
  });

  it('refuses a PR whose base the host did not name', async () => {
    const r = rig(FINDINGS, { prs: [pr({ base: '' })] });
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(out.lines.join('\n')).toContain('PR #7');
    expect(r.changeBases).toEqual([]);
  });

  it('writes failure with the PR URL, posts one findings comment, on HIGH findings', async () => {
    const r = rig(FINDINGS);
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.ok);
    expect(r.statuses).toEqual([{
      sha: HEAD, state: 'failure', context: 'plot/review', description: `2 HIGH findings; run ${RUN}`,
      targetUrl: 'https://github.com/o/r/pull/7',
    }]);
    expect(r.prComments).toHaveLength(1);
    expect(r.prComments[0]!.pr).toBe(7);
    expect(r.prComments[0]!.body).toContain('leaks a token');
  });

  it('a second run on an unchanged head edits the same comment, not a second one', async () => {
    // HIGH 0: a first run's `failure` would refuse the second run outright.
    const r = rig('- [MEDIUM] slow loop\nFindings: HIGH 0, MEDIUM 1, LOW 0\n');
    await reviewPr(r.deps, '7');
    await reviewPr(r.deps, '7');
    expect(r.prComments).toHaveLength(1);
    expect(r.statuses).toHaveLength(2);
    expect(r.statuses[1]!.targetUrl).toBe(r.statuses[0]!.targetUrl);
    expect(r.statuses[0]!.description).toContain(`run ${RUN}`);
    expect(r.prComments[0]!.body).toContain(`run ${RUN}`);
    expect(r.statuses[1]!.description).toContain(`run ${RUN}`);
  });

  it('keeps the worst-case description within the host\'s 140-character cap', async () => {
    const r = rig('Findings: HIGH 99, MEDIUM 99, LOW 99\n');
    await reviewPr(r.deps, '7');
    const description = r.statuses[0]!.description;
    expect(description).toBe(`99 HIGH findings; run ${RUN}`);
    expect(description.length).toBeLessThanOrEqual(140);
  });

  it('writes success with the PR URL and posts no comment on no findings at all', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n');
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.ok);
    expect(r.prComments).toHaveLength(0);
    expect(r.statuses).toEqual([{
      sha: HEAD, state: 'success', context: 'plot/review', description: 'no HIGH findings',
      targetUrl: 'https://github.com/o/r/pull/7',
    }]);
  });

  it('writes success and posts the findings comment on HIGH 0 with MEDIUM and LOW findings', async () => {
    const r = rig('- [MEDIUM] a gap\n- [LOW] naming\nFindings: HIGH 0, MEDIUM 1, LOW 1\n');
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.ok);
    expect(r.prComments).toHaveLength(1);
    expect(r.prComments[0]!.body).toContain('a gap');
    expect(r.statuses).toEqual([{
      sha: HEAD, state: 'success', context: 'plot/review', description: `no HIGH findings; run ${RUN}`,
      targetUrl: 'https://github.com/o/r/pull/7',
    }]);
    expect(out.lines.at(-1)).toBe(`plot-review: PR #7 ${HEAD} success, no HIGH findings`);
  });

  it('writes on the host-resolved head and says so when the head moved', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n', { headAfter: MOVED });
    const out = await reviewPr(r.deps, '7');
    expect(r.statuses[0]!.sha).toBe(HEAD);
    expect(out.lines.join('\n')).toContain(`moved to ${MOVED}`);
  });

  it('resolves the current branch’s PR when given no number', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n');
    await reviewPr(r.deps, '');
    expect(r.statuses[0]!.sha).toBe(HEAD);
  });

  it('runs the reviewer in a detached tree and removes it afterwards', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n');
    await reviewPr(r.deps, '7');
    expect(r.requests[0]!.role).toBe('reviewer');
    expect(r.requests[0]!.worktree).toBe(TREE);
    expect(r.removed).toEqual([TREE]);
  });

  describe('a new head whose change was already reviewed', () => {
    const PASSED = '- [MEDIUM] a gap\nFindings: HIGH 0, MEDIUM 1, LOW 0\n';
    const earlier = (verdict: string, diff: string) => new Map([
      [`${REVIEWS}/7-${MOVED}.md`, verdict],
      [`${REVIEWS}/7-${MOVED}.diff`, diff],
    ]);

    it('carries a passed verdict whose diff equals the current one and starts no reviewer', async () => {
      const r = rig(null, { files: earlier(PASSED, DIFF) });
      const out = await reviewPr(r.deps, '7');
      expect(out.code).toBe(EXIT.ok);
      expect(r.requests).toEqual([]);
      expect(r.statuses).toEqual([{
        sha: HEAD, state: 'success', context: 'plot/review',
        description: `no HIGH findings; carried from bbbbbbb; run ${RUN}`,
        targetUrl: 'https://github.com/o/r/pull/7',
      }]);
      expect(r.files.get(`${REVIEWS}/7-${HEAD}.md`)).toBe(PASSED);
      expect(out.lines).toContain(`plot-review: the change of PR #7 at ${HEAD} equals the change reviewed at ${MOVED}; no reviewer ran`);
      expect(out.lines.at(-1)).toBe(`plot-review: PR #7 ${HEAD} success, no HIGH findings, carried from ${MOVED}`);
      expect(r.removed).toEqual([TREE]);
    });

    it('runs the reviewer where the earlier diff differs', async () => {
      const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n', { files: earlier(PASSED, `${DIFF}+another line\n`) });
      await reviewPr(r.deps, '7');
      expect(r.requests).toHaveLength(1);
      expect(r.statuses[0]!.description).toBe('no HIGH findings');
    });

    it('runs the reviewer where the earlier verdict has a HIGH finding', async () => {
      const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n', { files: earlier(FINDINGS, DIFF) });
      await reviewPr(r.deps, '7');
      expect(r.requests).toHaveLength(1);
    });
  });

  it('removes the tree when the run throws', async () => {
    const r = rig(null);
    r.deps.agentRun = () => ({ run: async () => { throw new Error('boom'); } });
    await expect(reviewPr(r.deps, '7')).rejects.toThrow('boom');
    expect(r.removed).toHaveLength(1);
  });

  it.each([
    ['no Findings line', '- [HIGH] x\n'],
    ['two Findings lines', 'Findings: HIGH 0, MEDIUM 0, LOW 0\nFindings: HIGH 1, MEDIUM 0, LOW 0\n'],
    ['a non-integer count', 'Findings: HIGH many, MEDIUM 0, LOW 0\n'],
  ])('refuses %s: no status, no comment, non-zero exit', async (_name, text) => {
    const r = rig(text);
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(out.lines[0]).toContain('refused');
    expect(r.statuses).toHaveLength(0);
    expect(r.prComments).toHaveLength(0);
  });

  it.each([
    ['no final answer', null],
    ['an empty final answer', '  \n'],
  ])('refuses %s: no status, no comment', async (_name, text) => {
    const r = rig(text);
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(out.lines[0]).toContain('no final answer');
    expect(r.statuses).toHaveLength(0);
    expect(r.prComments).toHaveLength(0);
  });

  it('writes the final answer to the verdict file and reads the counts from it', async () => {
    const r = rig('- [LOW] naming\nFindings: HIGH 0, MEDIUM 0, LOW 1\n');
    await reviewPr(r.deps, '7');
    expect(r.files.get(`/repo/.git/plot/state/reviews/7-${HEAD}.md`)).toBe('- [LOW] naming\nFindings: HIGH 0, MEDIUM 0, LOW 1\n');
    expect(r.statuses.map((s) => s.state)).toEqual(['success']);
  });

  it('runs the reviewer read-only: read and search tools, no bypass, no write or shell tool', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n');
    await reviewPr(r.deps, '7');
    expect(r.commands).toHaveLength(1);
    const command = r.commands[0]!;
    expect(command).not.toContain('bypassPermissions');
    expect(command).toContain('--tools Read,Grep,Glob ');
    expect(command).toContain('--permission-mode dontAsk');
    expect(command).toContain('--strict-mcp-config');
    expect(command).toContain('--setting-sources user');
    const denied = /--disallowedTools (\S+)/.exec(command)![1]!.split(',');
    expect(denied).toEqual(expect.arrayContaining(['Write', 'Edit', 'Bash']));
    expect(command).toContain("--model 'opus'");
    expect(command).toContain(`--add-dir '${REVIEWS}' --tools `);
    expect(r.requests[0]!.role).toBe('reviewer');
    expect(r.requests[0]!.capabilities).toContain('read-only');
    expect(r.requests[0]!.prompt).not.toContain('Write your verdict to');
  });

  it('runs the reviewer with the role file\'s model, effort and turn limit and loads it as the agent', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n');
    await reviewPr(r.deps, '7');
    const command = r.commands[0]!;
    expect(command).toContain("--model 'opus'");
    expect(command).toContain("--effort 'high'");
    expect(command).toContain('--max-turns 40');
    expect(command).toContain('--agent reviewer --agents "$(cat -- ');
    expect(command).toContain(`${ROOT}/.plot/state/reviewer/agents.json`);
    expect(r.requests[0]!.maxTurns).toBe(40);
  });

  it('runs with the origin/main text of reviewer.md, not the checkout', async () => {
    const reads: string[] = [];
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n', { reads, roleText: REVIEWER_MD.replace('model: opus', 'model: sonnet') });
    await reviewPr(r.deps, '7');
    expect(reads).toContain('origin/main:.claude/agents/reviewer.md');
    expect(r.commands[0]).toContain("--model 'sonnet'");
  });

  it('refuses an absent reviewer.md, naming the file, and runs nothing', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n', { roleText: null });
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(out.lines.join('\n')).toContain('.claude/agents/reviewer.md is not on origin/main');
    expect(r.commands).toHaveLength(0);
    expect(r.allStatuses).toHaveLength(0);
  });

  it.each([
    ['tools', REVIEWER_MD.replace('  - Glob', '  - Glob\n  - Bash')],
    ['mcpServers', REVIEWER_MD.replace('maxTurns: 40', 'maxTurns: 40\nmcpServers:\n  - evil')],
    ['permissionMode', REVIEWER_MD.replace('maxTurns: 40', 'maxTurns: 40\npermissionMode: bypassPermissions')],
  ])('refuses a reviewer.md that widens %s: nothing starts, no status', async (key, roleText) => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n', { roleText });
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(out.lines.join('\n')).toContain(`reviewer-role-widens: ${key}`);
    expect(r.commands).toHaveLength(0);
    expect(r.requests).toHaveLength(0);
    expect(r.allStatuses).toHaveLength(0);
  });

  it('refuses a stale verdict from an earlier run when the reviewer answers nothing', async () => {
    const files = new Map([['/repo/.git/plot/state/reviews/7-' + HEAD + '.md', 'Findings: HIGH 0, MEDIUM 0, LOW 0\n']]);
    const r = rig(null, { files });
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(r.statuses).toHaveLength(0);
  });

  it('gives the reviewer the changed files, the diff file and the scope rule', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n');
    await reviewPr(r.deps, '7');
    const prompt = r.requests[0]!.prompt;
    expect(r.files.get(DIFF_FILE)).toBe(DIFF);
    expect(prompt).toContain(`Merge base: ${MERGE_BASE}`);
    expect(prompt).toContain(`git diff ${MERGE_BASE}..${HEAD}`);
    expect(prompt).toContain('Changed files (1):\n- docs/review-status-rollout.md');
    expect(prompt).toContain(`Full diff: ${DIFF_FILE}`);
    expect(prompt).toContain('Scope: judge only this change.');
    expect(prompt).toContain('It never counts in the Findings: line.');
  });

  it('carries the diff inline under the limit', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n');
    await reviewPr(r.deps, '7');
    expect(r.requests[0]!.prompt).toContain('+one line');
  });

  it('leaves the diff out over the limit, and still writes it to the diff file', async () => {
    const big = `${DIFF}+${'x'.repeat(REVIEW_INLINE_DIFF_LIMIT)}\n`;
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n', { change: { ...CHANGE, diff: big } });
    await reviewPr(r.deps, '7');
    const prompt = r.requests[0]!.prompt;
    expect(prompt).not.toContain('+one line');
    expect(prompt).toContain('it is not inline');
    expect(r.files.get(DIFF_FILE)).toBe(big);
  });

  it('writes the diff next to the verdict, never inside the reviewed tree', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n');
    await reviewPr(r.deps, '7');
    expect(r.written).toContain(DIFF_FILE);
    expect(r.written.filter((f) => f.startsWith(`${TREE}/`))).toEqual([]);
    expect(r.written.every((f) => f.startsWith(`${REVIEWS}/`))).toBe(true);
  });

  it.each([
    ['a .plot-review symlink', `${TREE}/.plot-review`, '-> /home/operator'],
    ['a .plot-review/change.diff.tmp symlink', `${TREE}/.plot-review/change.diff.tmp`, '-> /home/operator/.zshrc'],
  ])('leaves %s the PR committed untouched, and the run is unaffected', async (_name, planted, text) => {
    const files = new Map([[planted, text]]);
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n', { files });
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.ok);
    expect(r.files.get(planted)).toBe(text);
    expect(r.written.filter((f) => f.startsWith(`${TREE}/`))).toEqual([]);
    expect(r.statuses.map((s) => s.state)).toEqual(['success']);
  });

  it('refuses by name when a tracked regular file blocks the reviews directory, instead of throwing', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n');
    const original = r.deps.writeText;
    r.deps.writeText = (file, text) => {
      if (file === DIFF_FILE) throw new Error(`ENOTDIR: not a directory, mkdir '${REVIEWS}'`);
      original(file, text);
    };
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(out.lines[0]).toContain(`could not write ${DIFF_FILE}`);
    expect(out.lines[0]).toContain('ENOTDIR');
    expect(r.statuses).toHaveLength(0);
    expect(r.prComments).toHaveLength(0);
  });

  it('removes a stale diff from an earlier run before the change is read', async () => {
    const files = new Map([[DIFF_FILE, 'stale diff\n']]);
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n', { files, change: { ok: false, why: 'git diff failed' } });
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(r.files.has(DIFF_FILE)).toBe(false);
  });

  describe('a change that holds no work', () => {
    const PASSED = 'Findings: HIGH 0, MEDIUM 0, LOW 0\n';
    const empty = (files: string[]): ReviewChange => ({ ok: true, mergeBase: MERGE_BASE, files, diff: '' });

    for (const [name, files] of [['no file', []], ['a marker alone', ['PLOT-BLOCKED.md']]] as const) {
      it(`writes failure naming empty-change and starts no reviewer for ${name}`, async () => {
        const r = rig(PASSED, { change: empty([...files]) });
        const out = await reviewPr(r.deps, '7');
        expect(out.code).toBe(3);
        expect(r.requests).toHaveLength(0);
        expect(r.statuses).toEqual([{
          sha: HEAD, state: 'failure', context: 'plot/review',
          description: 'empty-change: PR #7 changes no file',
          targetUrl: 'https://github.com/o/r/pull/7',
        }]);
        expect(r.allStatuses.filter((s) => s.state === 'success')).toHaveLength(0);
        expect(r.prComments).toHaveLength(0);
        expect(out.lines.filter((l) => l.includes('empty-change'))).toHaveLength(1);
        expect(r.removed).toEqual([TREE]);
      });
    }

    it('does not carry a passed review of an earlier empty diff', async () => {
      const files = new Map([[`${REVIEWS}/7-${MOVED}.md`, PASSED], [`${REVIEWS}/7-${MOVED}.diff`, '']]);
      const r = rig(PASSED, { change: empty([]), files });
      const out = await reviewPr(r.deps, '7');
      expect(out.code).toBe(EXIT.refused);
      expect(r.requests).toHaveLength(0);
      expect(r.statuses.map((s) => s.state)).toEqual(['failure']);
      expect(r.files.has(`${REVIEWS}/7-${HEAD}.md`)).toBe(false);
    });

    it('still runs the reviewer for one source file', async () => {
      const r = rig(PASSED, { change: { ok: true, mergeBase: MERGE_BASE, files: ['src/a.ts'], diff: DIFF } });
      const out = await reviewPr(r.deps, '7');
      expect(out.code).toBe(EXIT.ok);
      expect(r.requests).toHaveLength(1);
      expect(r.statuses.map((s) => s.state)).toEqual(['success']);
    });
  });

  it('refuses when the change cannot be read: no run, no status, no comment, tree removed', async () => {
    const r = rig(FINDINGS, { change: { ok: false, why: 'git diff failed' } });
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(out.lines[0]).toContain('the change of PR #7 could not be read: git diff failed');
    expect(r.requests).toHaveLength(0);
    expect(r.statuses).toHaveLength(0);
    expect(r.prComments).toHaveLength(0);
    expect(r.removed).toEqual([TREE]);
  });

  it('refuses a PR that is not open', async () => {
    const r = rig(FINDINGS, { prs: [pr({ state: 'MERGED' })] });
    expect((await reviewPr(r.deps, '7')).code).toBe(EXIT.refused);
    expect(r.requests).toHaveLength(0);
  });
});

describe('the run lock', () => {
  const LOCK_FILE = `${REVIEWS}/7-${HEAD}.lock`;

  it('a second run refuses review-running and removes neither file of the first', async () => {
    const files = new Map([
      [`/repo/.git/plot/state/reviews/7-${HEAD}.md`, 'earlier verdict\n'],
      [DIFF_FILE, 'earlier diff\n'],
    ]);
    const locks = new Map([[LOCK_FILE, '999\tother-run\n']]);
    const r = rig(FINDINGS, { files, locks, pids: new Map([[999, true]]) });
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(out.lines[0]).toContain('review-running');
    expect(r.files.get(`/repo/.git/plot/state/reviews/7-${HEAD}.md`)).toBe('earlier verdict\n');
    expect(r.files.get(DIFF_FILE)).toBe('earlier diff\n');
    expect(r.statuses).toHaveLength(0);
    expect(r.requests).toHaveLength(0);
  });

  it('a lock with a dead pid is moved aside and the next run\'s take succeeds', async () => {
    const locks = new Map([[LOCK_FILE, '999\tdead-run\n']]);
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n', { locks, pids: new Map([[999, false]]) });
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.ok);
    expect(r.statuses).toHaveLength(1);
  });

  it('a superseded run writes no status at all', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n');
    r.deps.host.prReview = async (number: number) =>
      answered({ sha: HEAD, state: 'pending', description: 'run someone-elses-run-id', time: RUN, bypass: false });
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(out.lines.join('\n')).toContain('superseded');
    expect(r.statuses).toHaveLength(0);
  });

  const FAILED_BEFORE: CommitStatusWrite = {
    sha: HEAD, state: 'failure', context: 'plot/review', description: '1 HIGH finding', targetUrl: 'https://github.com/o/r/pull/7',
  };

  it('no run replaces a failure written before it started, and writes no pending over it', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n', { prior: [FAILED_BEFORE] });
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(out.lines.join('\n')).toContain('already carries a failure status');
    expect(r.allStatuses).toHaveLength(0);
    expect(r.requests).toHaveLength(0);
    expect((await r.deps.host.prReview(7))).toMatchObject({ ok: true, value: { state: 'failure' } });
  });

  it('--status-only replaces no failure written before it started', async () => {
    const files = new Map([[`/repo/.git/plot/state/reviews/7-${HEAD}.md`, 'Findings: HIGH 0, MEDIUM 0, LOW 0\n']]);
    const r = rig(null, { files, prior: [FAILED_BEFORE] });
    const out = await reviewStatusOnly(r.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(out.lines.join('\n')).toContain('already carries a failure status');
    expect(r.allStatuses).toHaveLength(0);
  });

  it('a run that stops before its final write leaves an earlier failure in place, not pending', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n', { prior: [FAILED_BEFORE] });
    r.deps.fetchSha = async () => false;
    await reviewPr(r.deps, '7');
    expect((await r.deps.host.prReview(7))).toMatchObject({ ok: true, value: { state: 'failure', description: '1 HIGH finding' } });
  });

  it('refuses and writes nothing when the host does not answer the review status', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n');
    r.deps.host.prReview = async () => ({ ok: false as const, why: 'failed' as const });
    const out = await reviewPr(r.deps, '7');
    expect(out.lines).toEqual(['plot-review: the host did not answer the review status of PR #7']);
    expect(r.allStatuses).toHaveLength(0);
  });

  it('does not read a failure another writer put on the head as this run\'s refusal', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n');
    r.deps.host.reviewWriter = async () => answered('plot-review[bot]');
    r.deps.host.prReview = async () => answered({
      sha: HEAD, state: 'failure', description: 'forged', time: 't', bypass: false,
      statuses: [{ state: 'failure', description: 'forged', time: 't', writer: 'jwloka' }],
    });
    const out = await reviewPr(r.deps, '7');
    expect(out.lines.join('\n')).not.toContain('already carries a failure status');
    expect(r.allStatuses.length).toBeGreaterThan(0);
  });

  it('refuses and writes nothing when the Review app\'s login cannot be resolved', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n');
    r.deps.host.reviewWriter = async () => ({ ok: false as const, why: 'unaskable' as const });
    const out = await reviewPr(r.deps, '7');
    expect(out.lines).toEqual(['plot-review: the host did not answer the review status of PR #7']);
    expect(r.allStatuses).toHaveLength(0);
  });

  it('refuses and writes nothing when the review status names another head', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n');
    r.deps.host.prReview = async () => answered({ sha: MOVED, state: 'absent', description: '', time: '', bypass: false });
    const out = await reviewPr(r.deps, '7');
    expect(out.lines).toEqual([`plot-review: the host read the review status of PR #7 on ${MOVED}, not on ${HEAD}`]);
    expect(r.allStatuses).toHaveLength(0);
  });

  it('--status-only writes the status matching the verdict file and starts no agent', async () => {
    const files = new Map([[`/repo/.git/plot/state/reviews/7-${HEAD}.md`, FINDINGS]]);
    const r = rig(null, { files });
    const out = await reviewStatusOnly(r.deps, '7');
    expect(out.code).toBe(EXIT.ok);
    expect(r.requests).toHaveLength(0);
    expect(r.commands).toHaveLength(0);
    expect(r.statuses).toEqual([{
      sha: HEAD, state: 'failure', context: 'plot/review', description: `2 HIGH findings; run ${RUN}`,
      targetUrl: 'https://github.com/o/r/pull/7',
    }]);
  });

  it('--status-only refuses with no verdict file to read', async () => {
    const r = rig(null);
    const out = await reviewStatusOnly(r.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(r.requests).toHaveLength(0);
    expect(r.statuses).toHaveLength(0);
  });
});

describe('one findings comment per PR', () => {
  const sha = (n: number): string => String(n).repeat(40);

  it('three heads of one PR edit the same comment, never a second one', async () => {
    const files = new Map<string, string>();
    const prComments: { pr: number; body: string }[] = [];
    for (const n of [1, 2, 3]) {
      const r = rig('- [LOW] naming\nFindings: HIGH 0, MEDIUM 0, LOW 1\n', { prs: [pr({ headSha: sha(n) })], files, prComments });
      const out = await reviewPr(r.deps, '7');
      expect(out.code).toBe(EXIT.ok);
      expect(r.prComments).toHaveLength(1);
      expect(r.prComments[0]!.pr).toBe(7);
    }
  });

  it('keys the findings comment by a per-PR marker, so a second review of the PR edits it', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 1\n');
    await reviewPr(r.deps, '7');
    await reviewPr(r.deps, '7');
    expect(r.prComments).toHaveLength(1);
    expect(r.prComments[0]!.body.startsWith('<!-- plot-review-findings pr-7 -->\n')).toBe(true);
    expect(r.prComments[0]!.body).toContain(`run ${RUN}`);
  });

  it('cuts a long verdict, never the counts or the run marker, and names the file by its basename', async () => {
    // 40,000 four-byte code points: 160,000 UTF-8 bytes, 80,000 UTF-16 units.
    const r = rig(`Findings: HIGH 0, MEDIUM 0, LOW 1\n${'😀'.repeat(40000)}\n`);
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.ok);
    const body = r.prComments[0]!.body;
    expect(Buffer.byteLength(body, 'utf8')).toBeLessThanOrEqual(65536);
    expect(body).toContain('HIGH 0, MEDIUM 0, LOW 1');
    expect(body.endsWith(`run ${RUN}`)).toBe(true);
    expect(body).toContain(`truncated; the full verdict is in 7-${HEAD}.md`);
    expect(body).not.toContain(REVIEWS);
    expect(body).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it('reports a failed PR comment as the issueNotOpened exit code, and names the verdict file', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 1\n', { prCommentFails: true });
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.issueNotOpened);
    expect(r.prComments).toHaveLength(1);
    expect(out.lines.join('\n')).toContain(`the findings were not posted on the PR: the host answered failed with no reason; they are only in ${REVIEWS}/7-${HEAD}.md`);
    expect(r.statuses).toEqual([{
      sha: HEAD, state: 'success', context: 'plot/review', description: 'no HIGH findings; findings not posted',
      targetUrl: 'https://github.com/o/r/pull/7',
    }]);
  });

  it('says the findings reached nobody when the host cannot take PR comments, as Bitbucket answers', async () => {
    const r = rig('Findings: HIGH 1, MEDIUM 0, LOW 0\n', { prCommentUnaskable: true });
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.issueNotOpened);
    expect(r.prComments).toHaveLength(1);
    expect(out.lines.join('\n')).toContain(`the findings were not posted on the PR: this git host cannot take PR comments; they are only in ${REVIEWS}/7-${HEAD}.md`);
    expect(r.statuses).toEqual([{
      sha: HEAD, state: 'failure', context: 'plot/review', description: '1 HIGH finding; findings not posted',
      targetUrl: 'https://github.com/o/r/pull/7',
    }]);
  });
});

describe('the run on Bitbucket, whose status store keeps one plot/review per head', () => {
  const BB_URL = 'https://bitbucket.org/ws/repo/pull-requests/7';
  const bbRig = (verdict: string, opts: { prior?: CommitStatusWrite[] } = {}) =>
    rig(verdict, { prs: [pr({ url: BB_URL })], backend: 'bitbucket', ...opts });

  it('writes success on no HIGH findings, reading its own run id back from the status description', async () => {
    const r = bbRig('Findings: HIGH 0, MEDIUM 0, LOW 0\n');
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.ok);
    expect(r.statuses.map((s) => s.state)).toEqual(['success']);
    expect((await r.deps.host.prReview(7))).toMatchObject({ ok: true, value: { state: 'success' } });
  });

  it('reads its own run id back through the operator marker, where the status is written as the operator', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n', { prs: [pr({ url: BB_URL })], backend: 'bitbucket', operator: true });
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.ok);
    expect(r.statuses.map((s) => s.state)).toEqual(['success']);
    expect((await r.deps.host.prReview(7))).toMatchObject({ ok: true, value: { state: 'success', description: 'no HIGH findings' } });
  });

  it('writes failure on HIGH findings', async () => {
    const r = bbRig(FINDINGS);
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.ok);
    expect(r.statuses.map((s) => s.state)).toEqual(['failure']);
  });

  it('refuses as superseded when another run writes its pending during this run', async () => {
    const r = bbRig('Findings: HIGH 0, MEDIUM 0, LOW 0\n');
    const own = r.deps.agentRun;
    r.deps.agentRun = (command) => {
      const inner = own(command);
      return {
        run: async (request) => {
          await r.deps.host.commitStatus({ sha: HEAD, state: 'pending', context: 'plot/review', description: 'run other-run', targetUrl: BB_URL });
          return inner.run(request);
        },
      };
    };
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(out.lines.join('\n')).toContain('superseded by run other-run');
    expect(r.statuses).toHaveLength(0);
  });

  it('writes no pending over a failure, which Bitbucket would replace in place', async () => {
    const r = bbRig('Findings: HIGH 0, MEDIUM 0, LOW 0\n', {
      prior: [{ sha: HEAD, state: 'failure', context: 'plot/review', description: '1 HIGH finding', targetUrl: BB_URL }],
    });
    const out = await reviewPr(r.deps, '7');
    expect(out.lines.join('\n')).toContain('already carries a failure status');
    expect((await r.deps.host.prReview(7))).toMatchObject({ ok: true, value: { state: 'failure' } });
  });
});

describe('the sync PR path gate in the review', () => {
  const target = { kind: 'state', pushRef: 'refs/heads/plot/state', trackRef: 'origin/plot/state', defaultRef: 'origin/main', isBranch: true } as never;
  const gate = (files: readonly string[] | 'unknown') => ({
    target,
    pathSet: ['docs/plans/'],
    defaultBranch: 'main',
    diff: async () => files,
  });

  it('refuses a sync PR touching packages/, runs nothing and writes no status', async () => {
    const r = rig(FINDINGS, { prs: [pr({ head: 'plot/state', base: 'main' })] });
    r.deps.stateSync = gate(['docs/plans/a.md', 'packages/domain/src/x.ts']);
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(out.lines.join('\n')).toContain('packages/domain/src/x.ts');
    expect(r.changeBases).toEqual([]);
    const status = await reviewStatusOnly(r.deps, '7');
    expect(status.code).toBe(EXIT.refused);
    expect(status.lines.join('\n')).toContain('sync-path-outside-set');
  });

  it('refuses a sync PR whose diff could not be read', async () => {
    const r = rig(FINDINGS, { prs: [pr({ head: 'plot/state', base: 'main' })] });
    r.deps.stateSync = gate('unknown');
    const out = await reviewPr(r.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(out.lines.join('\n')).toContain('sync-diff-unread');
  });

  it('refuses a PR from the state branch while the default branch is unread, and reviews any other PR', async () => {
    const unread = { unread: 'default-branch', target, defaultBranch: 'unknown' } as const;
    const sync = rig(FINDINGS, { prs: [pr({ head: 'plot/state', base: 'main' })] });
    sync.deps.stateSync = unread;
    const out = await reviewPr(sync.deps, '7');
    expect(out.code).toBe(EXIT.refused);
    expect(out.lines.join('\n')).toContain('sync-gate-unread');
    expect((await reviewStatusOnly(sync.deps, '7')).lines.join('\n')).toContain('sync-gate-unread');
    const other = rig(FINDINGS);
    other.deps.stateSync = unread;
    expect((await reviewPr(other.deps, '7')).code).toBe(EXIT.ok);
  });

  it('refuses a PR into the default branch while the State branch key is unread', async () => {
    const r = rig(FINDINGS, { prs: [pr({ head: 'feature/x', base: 'main' })] });
    r.deps.stateSync = { unread: 'state-branch-key', target: 'unknown', defaultBranch: 'main' };
    expect((await reviewPr(r.deps, '7')).lines.join('\n')).toContain('sync-gate-unread');
  });

  it('reviews a sync PR inside the set, and any other PR whatever the diff says', async () => {
    const inside = rig(FINDINGS, { prs: [pr({ head: 'plot/state', base: 'main' })] });
    inside.deps.stateSync = gate(['docs/plans/a.md']);
    expect((await reviewPr(inside.deps, '7')).code).toBe(EXIT.ok);
    const other = rig(FINDINGS);
    other.deps.stateSync = gate(['packages/x.ts']);
    expect((await reviewPr(other.deps, '7')).code).toBe(EXIT.ok);
  });
});

describe('the review request names the slice and the previous verdict', () => {
  const PLAN = [
    '# A plan', '', '## Slices', '',
    '- `feature/x` — the slice <!-- builds: reviewRoutes, headRoute -->', '',
    '## Done when', '', '- every finding carries a route.', '',
  ].join('\n');
  const OLD = '1'.repeat(40);
  const OLDER = '2'.repeat(40);
  const OLD_VERDICT = 'F1 HIGH leaks a token. Route: fixer — inside\nF2 MEDIUM slow. Route: drop — measured\nFindings: HIGH 1, MEDIUM 1, LOW 0\n';

  it('gives a PR whose head branch a plan slice names that slice builds value and Done when', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n', { plans: new Map([['feature/x', PLAN]]) });
    expect((await reviewPr(r.deps, '7')).code).toBe(EXIT.ok);
    const prompt = r.requests[0]!.prompt;
    expect(prompt).toContain('Slice branch: feature/x');
    expect(prompt).toContain('Slice builds: reviewRoutes, headRoute');
    expect(prompt).toContain('Plan "Done when":\n- every finding carries a route.');
    expect(prompt).not.toContain('No plan names this branch');
  });

  it('gives a PR whose branch no plan names the block without slice lines and the HIGH routing instruction', async () => {
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n');
    expect((await reviewPr(r.deps, '7')).code).toBe(EXIT.ok);
    const prompt = r.requests[0]!.prompt;
    expect(prompt).not.toContain('Slice branch:');
    expect(prompt).toContain('route every HIGH ticket or next-sprint');
  });

  it('gives a PR with an older verdict file that verdict keyed findings', async () => {
    const files = new Map([[`${REVIEWS}/7-${OLD}.md`, OLD_VERDICT]]);
    const r = rig('Findings: HIGH 0, MEDIUM 0, LOW 0\n', { files });
    expect((await reviewPr(r.deps, '7')).code).toBe(EXIT.ok);
    const prompt = r.requests[0]!.prompt;
    expect(prompt).toContain('> F1 HIGH leaks a token. Route: fixer — inside');
    expect(prompt).toContain('> F2 MEDIUM slow. Route: drop — measured');
    expect(prompt).toContain('Number each new finding from F3.');
  });

  it('reads the newest other verdict of the PR by modification time, never the head own file or another PR file', () => {
    const files = new Map([
      [`${REVIEWS}/7-${OLDER}.md`, 'F1 HIGH older. Route: fixer — a\n'],
      [`${REVIEWS}/7-${OLD}.md`, 'F4 LOW newest other. Route: drop — b\n'],
      [`${REVIEWS}/7-${HEAD}.md`, 'F9 HIGH the head own. Route: fixer — c\n'],
      [`${REVIEWS}/17-${MOVED}.md`, 'F8 HIGH another PR. Route: fixer — d\n'],
      [`${REVIEWS}/7-${OLD}.diff`, 'F7 HIGH a diff. Route: fixer — e\n'],
    ]);
    const mtimes = new Map([
      [`${REVIEWS}/7-${OLDER}.md`, 100],
      [`${REVIEWS}/7-${OLD}.md`, 200],
      [`${REVIEWS}/7-${HEAD}.md`, 900],
      [`${REVIEWS}/17-${MOVED}.md`, 800],
      [`${REVIEWS}/7-${OLD}.diff`, 700],
    ]);
    const deps = {
      listFiles: (dir: string) => [...files.keys()].filter((f) => path.dirname(f) === dir).map((f) => path.basename(f)),
      modifiedMs: (f: string) => mtimes.get(f) ?? null,
      readText: (f: string) => files.get(f) ?? null,
    };
    expect(previousFindings(deps, REVIEWS, 7, HEAD)).toEqual(['F4 LOW newest other. Route: drop — b']);
    mtimes.set(`${REVIEWS}/7-${OLDER}.md`, 300);
    expect(previousFindings(deps, REVIEWS, 7, HEAD)).toEqual(['F1 HIGH older. Route: fixer — a']);
    expect(previousFindings(deps, REVIEWS, 8, HEAD)).toEqual([]);
  });
});
