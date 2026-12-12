import { describe, expect, it } from 'vitest';
import { checkSprintMembers, type TreeReader } from '../../src/server/entry/sprint-member-check.js';

/**
 * `checkSprintMembers` takes changed plans and sprints only from files
 * directly in the plan and sprint directories. A symlink under
 * `docs/plans/active/` or `docs/plans/delivered/` has a blob holding its
 * target string, so reading it as a plan reports an empty `Sprint:` field.
 */

const PLAN = 'docs/plans/2026-12-11-a.md';
const SPRINT = 'docs/sprints/2026-W50-demo.md';
const ACTIVE = 'docs/plans/active/a.md';
const DELIVERED = 'docs/plans/delivered/a.md';

const sprintText = `# Sprint: Demo\n\n## Status\n\n- **State:** Active\n- **Start:** 2026-12-07\n\n### Must Have\n\n- [ ] [a] Item\n`;
const planText = `# A\n\n## Status\n\n- **State:** Approved\n- **Sprint:** demo\n- **Type:** feature\n`;

const fakeReader = (files: Record<string, string>, reads: string[]): TreeReader => ({
  list: async (dir) => Object.keys(files).filter((p) => p.startsWith(`${dir}/`) && !p.slice(dir.length + 1).includes('/')),
  before: async () => null,
  after: async (path) => {
    reads.push(path);
    return files[path] ?? null;
  },
});

describe('checkSprintMembers reads direct children only', () => {
  it('never reads an index symlink the change touched', async () => {
    const reads: string[] = [];
    const reader = fakeReader(
      { [PLAN]: planText, [SPRINT]: sprintText, [ACTIVE]: '../2026-12-11-a.md', [DELIVERED]: '../2026-12-11-a.md' },
      reads,
    );
    const answer = await checkSprintMembers(reader, [PLAN, SPRINT, ACTIVE, DELIVERED], 'docs/plans', 'docs/sprints');
    expect(reads).not.toContain(ACTIVE);
    expect(reads).not.toContain(DELIVERED);
    expect(answer.refusals).toEqual([]);
  });

  it('takes no changed sprint from a subdirectory of the sprint directory', async () => {
    const reads: string[] = [];
    const nested = 'docs/sprints/archive/old.md';
    const reader = fakeReader({ [nested]: sprintText }, reads);
    const answer = await checkSprintMembers(reader, [nested], 'docs/plans', 'docs/sprints');
    expect(reads).not.toContain(nested);
    expect(answer).toEqual({ refusals: [], notices: [] });
  });

  it('still refuses a member whose plan field is empty', async () => {
    const reads: string[] = [];
    const empty = planText.replace('- **Sprint:** demo\n', '');
    const reader = fakeReader({ [PLAN]: empty, [SPRINT]: sprintText, [ACTIVE]: '../2026-12-11-a.md' }, reads);
    const answer = await checkSprintMembers(reader, [PLAN, SPRINT, ACTIVE], 'docs/plans', 'docs/sprints');
    expect(answer.refusals).toHaveLength(1);
    expect(reads).not.toContain(ACTIVE);
  });
});
