import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import {
  REVIEWER_DENY,
  REVIEWER_TOOLS,
  reviewerCommand,
  reviewerRoleFloor,
  OUTSIDE_THE_CHANGE_HEADING,
  REVIEW_ARGUMENT_LIMIT,
  REVIEW_INLINE_DIFF_LIMIT,
  REVIEW_CONTEXT_LIMIT,
  emptyChange,
  keyedFindingLines,
  reviewRequestBlock,
  reviewRoutes,
  reviewSliceOf,
  reviewVerdict,
} from '../src/rules/review-verdict.ts';

const refused = (text: string): string => {
  const verdict = reviewVerdict(text);
  if (verdict.read !== 'refused') throw new Error('expected a refusal');
  return verdict.why;
};

describe('reviewVerdict', () => {
  it('reads the counts from the one Findings line', () => {
    expect(reviewVerdict('- a finding\n\nFindings: HIGH 2, MEDIUM 0, LOW 11\n')).toEqual({
      read: 'counted',
      counts: { high: 2, medium: 0, low: 11 },
    });
  });

  it('reads a file with CRLF line endings', () => {
    expect(reviewVerdict('x\r\nFindings: HIGH 0, MEDIUM 1, LOW 0\r\n')).toEqual({
      read: 'counted',
      counts: { high: 0, medium: 1, low: 0 },
    });
  });

  it('refuses a file with no Findings line', () => {
    expect(refused('- a finding\nno counts here\n')).toMatch(/no "Findings:" line/);
    expect(refused('')).toMatch(/no "Findings:" line/);
  });

  it('refuses a file with two Findings lines', () => {
    expect(refused('Findings: HIGH 0, MEDIUM 0, LOW 0\nFindings: HIGH 1, MEDIUM 0, LOW 0\n')).toMatch(/2 "Findings:" lines/);
  });

  it('refuses a non-integer count', () => {
    expect(refused('Findings: HIGH two, MEDIUM 0, LOW 0')).toMatch(/not "Findings: HIGH/);
    expect(refused('Findings: HIGH 1.5, MEDIUM 0, LOW 0')).toMatch(/not "Findings: HIGH/);
    expect(refused('Findings: HIGH -1, MEDIUM 0, LOW 0')).toMatch(/not "Findings: HIGH/);
    expect(refused('Findings: HIGH , MEDIUM 0, LOW 0')).toMatch(/not "Findings: HIGH/);
  });

  it('refuses counts in another order or with a severity missing', () => {
    expect(refused('Findings: MEDIUM 0, HIGH 0, LOW 0')).toMatch(/not "Findings: HIGH/);
    expect(refused('Findings: HIGH 0, MEDIUM 0')).toMatch(/not "Findings: HIGH/);
  });

  it('refuses a count beyond the safe integer range', () => {
    expect(refused('Findings: HIGH 99999999999999999999, MEDIUM 0, LOW 0')).toMatch(/out of range/);
  });
});

describe('reviewRequestBlock', () => {
  const request = {
    pr: 7, headSha: 'abc123', base: 'main', mergeBase: 'def456',
    files: ['docs/a.md', 'src/b.ts'], diffPath: '/repo/.git/plot/state/reviews/7-head.diff', diff: '+added line\n',
  };

  it('names the PR, the head, the base, the rubric, the read-only rule and the final-answer line', () => {
    const block = reviewRequestBlock(request);
    for (const part of ['#7', 'abc123', 'main', 'HIGH:', 'MEDIUM:', 'LOW:', 'Read-only', 'final answer', 'Findings: HIGH <n>']) {
      expect(block).toContain(part);
    }
  });

  it('names the merge base, the changed files and the diff file', () => {
    const block = reviewRequestBlock(request);
    expect(block).toContain('Merge base: def456');
    expect(block).toContain('`git diff def456..abc123`');
    expect(block).toContain('Changed files (2):\n- docs/a.md\n- src/b.ts');
    expect(block).toContain('Full diff: /repo/.git/plot/state/reviews/7-head.diff');
  });

  it('tells the reviewer to judge only the change and to keep the rest out of the count', () => {
    const block = reviewRequestBlock(request);
    expect(block).toContain('Scope: judge only this change.');
    expect(block).toContain(`"${OUTSIDE_THE_CHANGE_HEADING}"`);
    expect(block).toContain('It never counts in the Findings: line.');
  });

  it('carries the diff inline at the limit', () => {
    const diff = `+${'x'.repeat(REVIEW_INLINE_DIFF_LIMIT - 1)}`;
    const block = reviewRequestBlock({ ...request, diff });
    expect(block).toContain(`\`\`\`diff\n${diff}\n\`\`\``);
    expect(block).not.toContain('not inline');
  });

  it('leaves the diff out one byte over the limit and names the byte count', () => {
    const diff = `+${'x'.repeat(REVIEW_INLINE_DIFF_LIMIT)}`;
    const block = reviewRequestBlock({ ...request, diff });
    expect(block).not.toContain('```diff');
    expect(Buffer.byteLength(diff)).toBe(REVIEW_INLINE_DIFF_LIMIT + 1);
    expect(block).toContain(`The diff holds ${Buffer.byteLength(diff)} bytes, more than ${REVIEW_INLINE_DIFF_LIMIT} bytes, so it is not inline.`);
    expect(block).toContain('Full diff: /repo/.git/plot/state/reviews/7-head.diff');
  });

  it('carries a diff of exactly the limit in bytes inline', () => {
    const diff = 'x'.repeat(REVIEW_INLINE_DIFF_LIMIT);
    expect(Buffer.byteLength(diff)).toBe(REVIEW_INLINE_DIFF_LIMIT);
    expect(reviewRequestBlock({ ...request, diff })).toContain('```diff');
  });

  it('counts bytes, not characters: multi-byte text under the character limit stays out', () => {
    const diff = 'é'.repeat(REVIEW_INLINE_DIFF_LIMIT / 2 + 1);
    expect(diff.length).toBeLessThanOrEqual(REVIEW_INLINE_DIFF_LIMIT);
    expect(Buffer.byteLength(diff)).toBeGreaterThan(REVIEW_INLINE_DIFF_LIMIT);
    const block = reviewRequestBlock({ ...request, diff });
    expect(block).not.toContain('```diff');
    expect(block).toContain(`The diff holds ${Buffer.byteLength(diff)} bytes`);
  });

  it('keeps charter prompt and request with a diff at the limit under the exec argument cap', () => {
    const charterPrompt = 'p'.repeat(13_563);
    const files = Array.from({ length: 200 }, (_, i) => `packages/board/src/some/deep/path/file-${i}.ts`);
    const block = reviewRequestBlock({ ...request, files, diff: 'x'.repeat(REVIEW_INLINE_DIFF_LIMIT) });
    expect(Buffer.byteLength(`${charterPrompt}\n\n${block}`)).toBeLessThan(REVIEW_ARGUMENT_LIMIT);
  });

  it('keeps the cap with the largest measured Done when and previous findings, each cut at the context limit', () => {
    const charterPrompt = 'p'.repeat(13_563);
    const files = Array.from({ length: 200 }, (_, i) => `packages/board/src/some/deep/path/file-${i}.ts`);
    const doneWhen = Array.from({ length: 200 }, (_, i) => `- item ${i}: ${'d'.repeat(50)}`).join('\n');
    const previousFindings = Array.from({ length: 60 }, (_, i) => `F${i + 1} MEDIUM ${'f'.repeat(90)} Route: drop — r`);
    const block = reviewRequestBlock({
      ...request, files, diff: 'x'.repeat(REVIEW_INLINE_DIFF_LIMIT),
      slice: { branch: 'feature/a-long-branch-name-for-the-measure', builds: 'reviewRoutes, headRoute, the routed block', doneWhen },
      previousFindings,
    });
    expect(Buffer.byteLength(doneWhen)).toBeGreaterThan(10_527);
    expect(block).toMatch(/\n\(\d+ more lines cut at 4096 bytes\)\n\nThe change is/);
    expect(block).toMatch(/\n\(\d+ more lines cut at 4096 bytes\)\nReuse the key/);
    expect(block).toContain('Number each new finding from F61.');
    expect(Buffer.byteLength(`${charterPrompt}\n\n${block}`)).toBeLessThan(REVIEW_ARGUMENT_LIMIT);
  });

  it('carries a Done when of exactly the context limit whole', () => {
    const doneWhen = 'w'.repeat(REVIEW_CONTEXT_LIMIT - 1);
    const block = reviewRequestBlock({ ...request, slice: { branch: 'b', builds: '', doneWhen } });
    expect(block).toContain(`Plan "Done when":\n${doneWhen}\n`);
    expect(block).not.toContain('more lines cut');
  });

  it('says so when the change touches no file', () => {
    expect(reviewRequestBlock({ ...request, files: [], diff: '' })).toContain('Changed files (0):\n- (none)');
  });

  const slice = { branch: 'feature/x', builds: 'reviewRoutes, headRoute', doneWhen: '- reviewRoutes refuses a HIGH drop.' };

  it('with a slice, names the builds value, the Done when text, the key instruction and the Routes: instruction', () => {
    const block = reviewRequestBlock({ ...request, slice });
    expect(block).toContain('Slice branch: feature/x');
    expect(block).toContain('Slice builds: reviewRoutes, headRoute');
    expect(block).toContain('Plan "Done when":\n- reviewRoutes refuses a HIGH drop.');
    expect(block).toContain('start each finding line with its key and its severity');
    expect(block).toContain('number your findings from F1');
    expect(block).toContain('"Route: <route> — <reason>"');
    expect(block).toMatch(/\nRoutes: HIGH fixer <n> ticket <n> next-sprint <n>; MEDIUM fixer <n> ticket <n> next-sprint <n> drop <n>; LOW fixer <n> ticket <n> next-sprint <n> drop <n>$/);
    expect(block).not.toContain('No plan names this branch');
  });

  it('with a slice whose plan has no Done when, gives the builds value alone', () => {
    const block = reviewRequestBlock({ ...request, slice: { ...slice, doneWhen: '' } });
    expect(block).toContain('Slice builds: reviewRoutes, headRoute');
    expect(block).not.toContain('Done when":');
  });

  it('with a previous verdict, carries its F1 and F2 lines and numbers new findings above them', () => {
    const block = reviewRequestBlock({
      ...request,
      slice,
      previousFindings: ['F1 HIGH leaks a token. Route: fixer — inside the slice', '- F2 MEDIUM slow loop. Route: drop — measured'],
    });
    expect(block).toContain('> F1 HIGH leaks a token. Route: fixer — inside the slice');
    expect(block).toContain('> - F2 MEDIUM slow loop. Route: drop — measured');
    expect(block).toContain('Number each new finding from F3.');
    expect(block).not.toContain('number your findings from F1');
  });

  it('counts a previous line with no key as no key when it numbers new findings', () => {
    const block = reviewRequestBlock({ ...request, slice, previousFindings: ['a note with no key', 'F2 LOW a typo. Route: drop — cosmetic'] });
    expect(block).toContain('> a note with no key');
    expect(block).toContain('Number each new finding from F3.');
  });

  it('with no slice, equals the old block except for the key and route instructions', () => {
    const block = reviewRequestBlock(request);
    expect(block).not.toContain('Slice branch:');
    expect(block).toContain('No plan names this branch, so no slice bounds the fix: route every HIGH ticket or next-sprint.');
    const oldBlock = [
      'Review request', 'Pull request: #7', 'Head commit: abc123', 'Base branch: main', 'Merge base: def456', '',
      'The change is `git diff def456..abc123`. The working tree is checked out at the head commit.', '',
      'Changed files (2):', '- docs/a.md', '- src/b.ts', '',
      'Full diff: /repo/.git/plot/state/reviews/7-head.diff', '', '```diff', '+added line', '```', '',
      'Scope: judge only this change. Content the change does not add, remove or modify is not a finding of this pull request, even where it is wrong.',
      `You may name such content only under a separate heading "${OUTSIDE_THE_CHANGE_HEADING}". It never counts in the Findings: line.`, '',
      'Severity:', '- HIGH: a security leak, a wrong result users hit, or a break of main or of merges.',
      '- MEDIUM: a defect that does not meet the HIGH bar.', '- LOW: a style or maintainability point.', '',
      'Read-only: your tools read and search files and do nothing else. Write no file.', '',
    ].join('\n');
    expect(block.startsWith(`${oldBlock}\nKeys: `)).toBe(true);
    const tail = block.slice(block.indexOf('Give your verdict'));
    expect(tail).toBe([
      'Give your verdict as your final answer. List each finding on one line, then end with exactly these two lines:',
      'Findings: HIGH <n>, MEDIUM <n>, LOW <n>',
      'Routes: HIGH fixer <n> ticket <n> next-sprint <n>; MEDIUM fixer <n> ticket <n> next-sprint <n> drop <n>; LOW fixer <n> ticket <n> next-sprint <n> drop <n>',
    ].join('\n'));
  });
});

const ROUTED = [
  'F1 HIGH leaks a token. Route: fixer — the fix stays in reviewRoutes',
  'F2 HIGH wrong count. Route: ticket — needs the fleet pass',
  'F3 MEDIUM slow loop. Route: drop — measured at 2 ms',
  'Findings: HIGH 2, MEDIUM 1, LOW 0',
  'Routes: HIGH fixer 1 ticket 1 next-sprint 0; MEDIUM fixer 0 ticket 0 next-sprint 0 drop 1; LOW fixer 0 ticket 0 next-sprint 0 drop 0',
].join('\n');

const routesRefused = (text: string): string => {
  const routes = reviewRoutes(text);
  if (routes.read !== 'refused') throw new Error(`expected a refusal, got ${routes.read}`);
  return routes.why;
};

describe('reviewRoutes', () => {
  it('answers each key with its severity, route and reason', () => {
    expect(reviewRoutes(ROUTED)).toEqual({
      read: 'routed',
      findings: [
        { key: 'F1', severity: 'HIGH', route: 'fixer', reason: 'the fix stays in reviewRoutes' },
        { key: 'F2', severity: 'HIGH', route: 'ticket', reason: 'needs the fleet pass' },
        { key: 'F3', severity: 'MEDIUM', route: 'drop', reason: 'measured at 2 ms' },
      ],
    });
  });

  it('reads list markers, CRLF line endings and a hyphen as the dash', () => {
    const text = ROUTED.replace('F1 HIGH', '- F1 HIGH').replace('Route: ticket —', 'Route: ticket -').replace(/\n/g, '\r\n');
    const routes = reviewRoutes(text);
    expect(routes.read).toBe('routed');
  });

  it('answers unrouted for a verdict with no Routes: line, not refused', () => {
    expect(reviewRoutes('F1 HIGH leaks.\nFindings: HIGH 1, MEDIUM 0, LOW 0\n')).toEqual({ read: 'unrouted' });
    expect(reviewRoutes('- [HIGH] leaks\nFindings: HIGH 1, MEDIUM 0, LOW 0\n')).toEqual({ read: 'unrouted' });
  });

  it('refuses a drop with no reason, an empty reason and a whitespace reason', () => {
    for (const tail of ['Route: drop', 'Route: drop —', 'Route: drop —   ']) {
      expect(routesRefused(ROUTED.replace('Route: drop — measured at 2 ms', tail))).toMatch(/F3 is routed drop with no reason/);
    }
  });

  it('refuses a HIGH routed drop, even with a reason', () => {
    const text = ROUTED.replace('Route: ticket — needs the fleet pass', 'Route: drop — not worth it');
    expect(routesRefused(text)).toMatch(/F2 is a HIGH routed drop/);
  });

  it('refuses a repeated key, even where the routes differ', () => {
    expect(routesRefused(ROUTED.replace('F2 HIGH', 'F1 HIGH'))).toMatch(/key F1 repeats/);
  });

  it('refuses a Routes: line that sums right but disagrees with the per-finding routes', () => {
    const text = ROUTED.replace('HIGH fixer 1 ticket 1 next-sprint 0', 'HIGH fixer 0 ticket 1 next-sprint 1');
    expect(routesRefused(text)).toMatch(/1 HIGH findings routed fixer, but the "Routes:" line counts 0/);
  });

  it('refuses finding lines that do not sum to the Findings: counts', () => {
    expect(routesRefused(ROUTED.replace('Findings: HIGH 2', 'Findings: HIGH 3'))).toMatch(/2 HIGH finding lines, but the "Findings:" line counts 3/);
  });

  it('refuses a keyed finding with no route or an unknown route', () => {
    expect(routesRefused(ROUTED.replace(' Route: fixer — the fix stays in reviewRoutes', ''))).toMatch(/F1 names no route/);
    expect(routesRefused(ROUTED.replace('Route: fixer', 'Route: later'))).toMatch(/F1 names an unknown route: later/);
  });

  it('refuses a Routes: line in another shape, a second Routes: line, and a refused Findings: line', () => {
    expect(routesRefused(`${ROUTED.split('\n').slice(0, 4).join('\n')}\nRoutes: fixer 1, ticket 1, next-sprint 0`)).toMatch(/not in the stated shape/);
    expect(routesRefused(`${ROUTED}\n${ROUTED.split('\n')[4]}`)).toMatch(/2 "Routes:" lines/);
    expect(routesRefused(ROUTED.replace('Findings: HIGH 2, MEDIUM 1, LOW 0\n', ''))).toMatch(/no "Findings:" line/);
  });

  it('leaves reviewVerdict counting a verdict that carries a Routes: line', () => {
    expect(reviewVerdict(ROUTED)).toEqual({ read: 'counted', counts: { high: 2, medium: 1, low: 0 } });
    expect(reviewVerdict(ROUTED.replace('F1 HIGH', 'F2 HIGH'))).toEqual({ read: 'counted', counts: { high: 2, medium: 1, low: 0 } });
  });
});

describe('keyedFindingLines', () => {
  it('answers the keyed finding lines, trimmed, and nothing else', () => {
    expect(keyedFindingLines(`intro\n  ${ROUTED}`)).toEqual([
      'F1 HIGH leaks a token. Route: fixer — the fix stays in reviewRoutes',
      'F2 HIGH wrong count. Route: ticket — needs the fleet pass',
      'F3 MEDIUM slow loop. Route: drop — measured at 2 ms',
    ]);
    expect(keyedFindingLines('- [HIGH] leaks\nFindings: HIGH 1, MEDIUM 0, LOW 0\n')).toEqual([]);
  });
});

const ROLE = { model: '', effort: '', maxTurns: 0, agentsFile: '/repo/.plot/state/reviewer/agents.json' };
const AGENT_TAIL = " --agent reviewer --agents \"$(cat -- '/repo/.plot/state/reviewer/agents.json')\"";

const command = (role: Partial<typeof ROLE>): string => {
  const built = reviewerCommand({ ...ROLE, ...role }, []);
  if (built.read !== 'command') throw new Error(`expected a command, got ${built.why}`);
  return built.command;
};

describe('reviewerCommand', () => {
  it('runs claude with read and search tools only, no MCP, user settings only, and no bypass', () => {
    expect(command({})).toBe(
      'claude -p --tools Read,Grep,Glob --disallowedTools Write,Edit,NotebookEdit,Bash,Agent,Task,WebFetch,WebSearch'
        + ` --setting-sources user --permission-mode dontAsk --strict-mcp-config${AGENT_TAIL}`,
    );
  });

  it('adds each read directory before the tool list, single-quoted with a quote escaped', () => {
    const built = reviewerCommand(ROLE, ['/repo/.git/plot/state/reviews', "/it's here"]);
    if (built.read !== 'command') throw new Error(built.why);
    expect(built.command).toContain(
      "claude -p --add-dir '/repo/.git/plot/state/reviews' --add-dir '/it'\\''s here' --tools Read,Grep,Glob ",
    );
  });

  it('names the role model, effort and turn limit', () => {
    const built = command({ model: 'claude-opus-4[1m]', effort: 'high', maxTurns: 40 });
    expect(built).toContain("--model 'claude-opus-4[1m]' --effort 'high' --max-turns 40 ");
    expect(built).not.toContain('bypassPermissions');
  });

  it('lists no write, shell or network tool in the tools it offers', () => {
    for (const tool of ['Write', 'Edit', 'NotebookEdit', 'Bash', 'WebFetch', 'WebSearch']) {
      expect(REVIEWER_TOOLS).not.toContain(tool);
      expect(REVIEWER_DENY).toContain(tool);
    }
  });

  it('refuses a model or effort that is not one word', () => {
    expect(reviewerCommand({ ...ROLE, model: "opus' --permission-mode bypassPermissions '" }, [])).toMatchObject({
      read: 'refused',
      why: expect.stringContaining('model'),
    });
    expect(reviewerCommand({ ...ROLE, effort: 'high; rm -rf /' }, [])).toMatchObject({
      read: 'refused',
      why: expect.stringContaining('effort'),
    });
  });

  it('refuses a turn limit that is not a whole number', () => {
    expect(reviewerCommand({ ...ROLE, maxTurns: -1 }, [])).toMatchObject({ read: 'refused' });
  });
});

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

Body.
`;

const withKey = (line: string): string => REVIEWER_MD.replace('maxTurns: 40', `maxTurns: 40\n${line}`);

describe('reviewerRoleFloor', () => {
  it('admits the shipped reviewer.md and reads its model and effort', () => {
    expect(reviewerRoleFloor(readFileSync(new URL('../../../.claude/agents/reviewer.md', import.meta.url), 'utf8')))
      .toEqual({ read: 'floor', model: 'opus', effort: 'high' });
    expect(reviewerRoleFloor(REVIEWER_MD)).toEqual({ read: 'floor', model: 'opus', effort: 'high' });
  });

  it.each([
    ['tools', REVIEWER_MD.replace('  - Glob', '  - Glob\n  - Bash')],
    ['tools', REVIEWER_MD.replace(/tools:\n(  - .*\n)+/, 'tools: Read, Bash\n')],
    ['mcpServers', withKey('mcpServers:\n  - evil')],
    ['permissionMode', withKey('permissionMode: bypassPermissions')],
    ['disallowedTools', withKey('disallowedTools: Write')],
  ])('refuses %s that widens the floor, naming the key', (key, text) => {
    expect(reviewerRoleFloor(text)).toEqual({ read: 'refused', why: `reviewer-role-widens: ${key}` });
  });

  it('admits a disallowedTools list that holds the whole floor', () => {
    expect(reviewerRoleFloor(withKey(`disallowedTools: ${REVIEWER_DENY.join(', ')}`)).read).toBe('floor');
  });

  it('reads a file that declares no tools, model or effort, skipping a line that is no key', () => {
    expect(reviewerRoleFloor('---\ndescription: x\n# a comment\n---\nBody\n')).toEqual({ read: 'floor', model: '', effort: '' });
  });

  it('reads an inline, quoted tools list', () => {
    expect(reviewerRoleFloor(REVIEWER_MD.replace(/tools:\n(  - .*\n)+/, 'tools: [Read, "Grep"]\n')).read).toBe('floor');
  });

  it.each([
    ['model', REVIEWER_MD.replace('model: opus', "model: 'opus; x'")],
    ['effort', REVIEWER_MD.replace('effort: high', 'effort: hi gh')],
  ])('refuses a %s that is not one word', (key, text) => {
    expect(reviewerRoleFloor(text)).toMatchObject({ read: 'refused', why: expect.stringContaining(`reviewer's ${key}`) });
  });

  it('refuses a file with no frontmatter', () => {
    expect(reviewerRoleFloor('no frontmatter')).toMatchObject({ read: 'refused' });
  });
});

describe('emptyChange', () => {
  it('answers true for no files', () => {
    expect(emptyChange([])).toBe(true);
  });

  it('answers true for a marker alone', () => {
    expect(emptyChange(['PLOT-BLOCKED.md'])).toBe(true);
  });

  it('answers false for one source file', () => {
    expect(emptyChange(['src/a.ts'])).toBe(false);
  });

  it('answers false for a marker beside a source file', () => {
    expect(emptyChange(['PLOT-BLOCKED.md', 'src/a.ts'])).toBe(false);
  });
});

describe('reviewSliceOf', () => {
  const plan = [
    '# A plan', '', '## Slices', '',
    '- `feature/one` — the first <!-- builds: reviewRoutes, headRoute --> <!-- tests: t -->',
    '- `feature/two` — the second <!-- builds: other -->', '',
    '## Done when', '', '- the reviewer routes each finding.', '### Detail', 'a detail line', '',
    '## Notes', 'not part of it',
  ].join('\n');

  it('reads the slice builds value and the Done when section up to the next heading of its level', () => {
    expect(reviewSliceOf(plan, 'feature/one')).toEqual({
      branch: 'feature/one',
      builds: 'reviewRoutes, headRoute',
      doneWhen: '- the reviewer routes each finding.\n### Detail\na detail line',
    });
    expect(reviewSliceOf(plan, 'feature/two').builds).toBe('other');
  });

  it('answers empty values for a plan with no builds marker and no Done when', () => {
    expect(reviewSliceOf('# P\n\n- `feature/one` — the first\n', 'feature/one')).toEqual({ branch: 'feature/one', builds: '', doneWhen: '' });
  });

  it('reads a bold Done when paragraph inside the slice where the plan has no Done when heading', () => {
    const text = [
      '### `feature/one` — first <!-- builds: x -->', '', 'Body.', '',
      '**Done when** the gate is red', 'and names the script.', '', 'after',
      '### `feature/two`', '**Done when** other',
    ].join('\n');
    expect(reviewSliceOf(text, 'feature/one').doneWhen).toBe('**Done when** the gate is red\nand names the script.');
    expect(reviewSliceOf(text, 'feature/two').doneWhen).toBe('**Done when** other');
  });

  it('reads a Done when section that ends the plan up to the last line', () => {
    expect(reviewSliceOf('# P\n\n- `feature/one`\n\n## Done when\n\n- the last line.\n', 'feature/one').doneWhen).toBe('- the last line.');
  });

  it('answers empty values for a branch the plan does not name', () => {
    expect(reviewSliceOf('# P\n\n- `feature/one` <!-- builds: x -->\n**Done when** done\n', 'feature/three')).toEqual({ branch: 'feature/three', builds: '', doneWhen: '' });
  });

  it('reads no bold Done when paragraph past the next heading after the branch line', () => {
    expect(reviewSliceOf('### `feature/one`\n\nBody.\n### Other\n**Done when** not this one\n', 'feature/one').doneWhen).toBe('');
  });
});
