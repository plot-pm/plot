import type { PlanStore } from '@plot-pm/domain/ports/plan-store';
import type { Refs } from '@plot-pm/domain/ports/refs';
import { draftLanded, type DraftLandedAnswer } from '@plot-pm/domain/rules/draft-landed';

/**
 * `plot-ask.mjs draft-landed --report <default> [--truncated 0|1]`: the
 * `/plot-reconcile` section that names each Draft plan the default branch
 * holds whose slice PR merged.
 *
 * Reads the merged-PR heads the scan already loaded on stdin, one
 * `<number> <head>` line each, so the section asks the host nothing of its own.
 */

/** The finding or unknown answers {@link draftLandedAnswerOf} keeps. */
export type DraftLandedFinding = Exclude<DraftLandedAnswer, { kind: 'clean' }>;

/**
 * The heads of the scan's merged-PR lines.
 *
 * @param text - `<number> <head>` lines.
 * @returns the head of every non-blank line.
 */
export const mergedHeadsFrom = (text: string): ReadonlySet<string> =>
  new Set(text.split('\n').map((line) => line.trim().split(/\s+/)[1] ?? '').filter((head) => head !== ''));

/**
 * Asks {@link draftLanded} of every Draft plan in the plan store.
 *
 * @param plans - the plan store to list and read.
 * @param entriesAt - reads which plan files `origin/<default>` holds.
 * @param defaultBranch - the default branch's name.
 * @param mergedHeads - the heads of the PRs the host answers merged.
 * @param truncated - whether the host said the merged list may be incomplete;
 *   a head absent from an incomplete list reads `unknown`.
 * @returns the `draft-landed` and `unknown` answers in plan file order, or
 *   null where the plans could not be listed or read.
 */
export const draftLandedAnswerOf = async (
  plans: Pick<PlanStore, 'listPlans' | 'readPlans'>,
  entriesAt: Refs['entriesAt'],
  defaultBranch: string,
  mergedHeads: ReadonlySet<string>,
  truncated: boolean,
): Promise<DraftLandedFinding[] | null> => {
  const files = await plans.listPlans();
  const records = files.ok ? await plans.readPlans(files.value) : null;
  if (records === null || !records.ok) return null;
  const drafts = records.value.filter((record) => record.phase.toLowerCase() === 'draft');
  if (drafts.length === 0) return [];
  const tree = await entriesAt(`origin/${defaultBranch}`, drafts.map((record) => record.file));
  const merged = (branch: string): boolean | 'unknown' => (mergedHeads.has(branch) ? true : truncated ? 'unknown' : false);
  return drafts
    .map((record) => draftLanded({
      file: record.file,
      phase: record.phase,
      onDefaultBranch: tree.ok ? tree.value[record.file] != null : 'unknown',
      slices: record.slices.flatMap((slice) => slice.branches.filter((line) => !line.deferred))
        .map((line) => ({ branch: line.branch, merged: merged(line.branch) })),
    }))
    .filter((answer): answer is DraftLandedFinding => answer.kind !== 'clean');
};

/**
 * The section lines for the answers of {@link draftLandedAnswerOf}.
 *
 * @param defaultBranch - the default branch's name.
 * @param answers - the answers, or null where the plans could not be read.
 * @returns two lines per finding (the finding and its fix), one
 *   `(not evaluated …)` line per unknown answer, one `(none …)` line where
 *   there is no answer, or one `(not evaluated — plans-unread)` line.
 */
export const draftLandedReportOf = (defaultBranch: string, answers: readonly DraftLandedFinding[] | null): string[] => {
  if (answers === null) return ['  (not evaluated — plans-unread)'];
  if (answers.length === 0) return [`  (none — no Draft plan on ${defaultBranch} has a merged slice)`];
  return answers.flatMap((answer) => answer.kind === 'unknown'
    ? [`  (not evaluated — ${answer.file}: ${answer.reason})`]
    : [
        `  ${answer.file} — Draft on ${defaultBranch}, slice PR merged: ${answer.merged.join(', ')}${answer.pending.length > 0 ? `; not merged: ${answer.pending.join(', ')}` : ''}`,
        `    fix: ${answer.fix}`,
      ]);
};

/**
 * Reads the whole of stdin.
 *
 * @returns the text, `''` where stdin is empty.
 */
export const stdinText = async (): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
};
