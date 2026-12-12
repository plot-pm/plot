/**
 * Records a slice's PR number on the line that claims its branch in a plan file.
 *
 * ONE PURE TEXT TRANSFORM over the file's lines. The match is limited to the
 * slice sections (`## Slices`, `## Branches`, `## Waves`) outside code fences,
 * the walk `branchClaims` shares (`sectionLines`), and reads two shapes:
 *
 * - a heading claim, `### <name> (Branch: <branch>)` ({@link HEADING_CLAIM}):
 *   `, PR: #<number>` goes before the closing `)` of the `(Branch: …)` group,
 *   the shape `plot-plan-meta.sh` reads. A heading takes the short form only.
 * - a bullet claim, `- \`<branch>\` — <description>`, used where no heading
 *   names the branch: ` → #<number>` or ` → owner/repo#<number>` goes at the
 *   end of the line.
 *
 * A heading claim and one bullet directly under it that name the same branch
 * are one slice claim, and the PR goes into the heading. Two heading claims,
 * two bullets, or a bullet under another heading refuse `branch-claimed-twice`.
 *
 * A plan's `Started:` line also carries the branch in backticks, so the match
 * reads these two shapes only and never the first line that contains the name.
 * A slice that already carries a PR — in its heading, or on its bullet — is
 * refused rather than given a second one. An arrow inside an HTML comment or a
 * code span on the bullet is quoted, not a PR, and does not refuse.
 *
 * @concept slice-pr-annotation
 */

import { HEADING_CLAIM, sectionLines, unquoted, type SectionLine } from './cross-repo-reference.ts';

/** Why {@link annotateSlicePr} could not record the PR number. */
export type SlicePrAnnotationRefusal =
  /** No heading claim and no bulleted line inside a slice section names the branch. */
  | 'branch-unaddressed'
  /** More than one claim line inside a slice section names the branch; the result carries their line numbers. */
  | 'branch-claimed-twice'
  /** The branch's heading or bullet, or the heading of the bullet's slice, already carries a PR. */
  | 'already-annotated'
  /** A heading claim names the branch and a repository was given; a heading reads `PR: #N` only. */
  | 'heading-takes-no-repo';

/** The result of attempting to annotate a slice's line with its PR number. */
export type SlicePrAnnotationResult =
  | { readonly outcome: 'annotated'; readonly content: string }
  | { readonly outcome: 'refused'; readonly reason: Exclude<SlicePrAnnotationRefusal, 'branch-claimed-twice'> }
  | { readonly outcome: 'refused'; readonly reason: 'branch-claimed-twice'; readonly lines: readonly number[] };

const PR_ANNOTATION = /→\s*([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)?#[0-9]+/;
/** A heading's PR, as `plot-plan-meta.sh` reads it anywhere in a `### ` heading. */
const HEADING_PR = /\bPR:/;
const HEADING = /^#{3,}\s/;

/** The index of the `)` that closes a heading claim's `(Branch: …)` group, or `null` where the group is not closed. */
const groupClose = (line: string): number | null => {
  const close = line.indexOf(')', line.indexOf('(Branch:'));
  return close < 0 ? null : close;
};

/**
 * Records PR `pr` on the slice that claims `branch`, inside a slice section and
 * outside code fences. A heading claim, alone or with one bullet directly under
 * it that names the same branch, gets `, PR: #{pr}` inside its
 * `(Branch: …)` group; otherwise the bulleted line gets ` → #{pr}`, or
 * ` → {repo}#{pr}` where `repo` names another repository.
 *
 * @param content - the whole plan file.
 * @param branch - the branch whose claim line should carry the PR number.
 * @param pr - the PR number to record, as a string of digits.
 * @param repo - the PR's repository as `owner/repo`; `''` writes the short form.
 * @returns the edited content, or which refusal applies and nothing written: `branch-unaddressed`
 *   where no claim line names the branch, `branch-claimed-twice` (with the one-based line numbers)
 *   where several do, `already-annotated` where the slice carries a PR, and `heading-takes-no-repo`
 *   where a heading claims the branch and `repo` is not empty.
 */
export const annotateSlicePr = (content: string, branch: string, pr: string, repo = ''): SlicePrAnnotationResult => {
  const lines = content.split('\n');
  const section = sectionLines(content);
  const bullet = new RegExp(`^\\s*-\\s*\`${branch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\``);
  const headings = section.filter(({ line }) => HEADING_CLAIM.exec(line)?.[1] === branch);
  const bullets = section.filter(({ line }) => bullet.test(line));
  const headingOf = (at: number): SectionLine | undefined => section.filter(({ index, line }) => index < at && HEADING.test(line)).at(-1);
  const hits = [...headings, ...bullets].sort((a, b) => a.index - b.index);
  if (hits.length === 0) return { outcome: 'refused', reason: 'branch-unaddressed' };
  const underHeading = headings.length === 1 && bullets.length === 1 && headingOf(bullets[0]!.index)?.index === headings[0]!.index;
  if (hits.length > 1 && !underHeading) {
    return { outcome: 'refused', reason: 'branch-claimed-twice', lines: hits.map(({ index }) => index + 1) };
  }
  const out = [...lines];

  if (headings.length === 1) {
    const { index, line } = headings[0]!;
    const close = groupClose(line);
    if (close === null) return { outcome: 'refused', reason: 'branch-unaddressed' };
    if (HEADING_PR.test(line)) return { outcome: 'refused', reason: 'already-annotated' };
    if (underHeading && PR_ANNOTATION.test(unquoted(lines[bullets[0]!.index]))) return { outcome: 'refused', reason: 'already-annotated' };
    if (repo !== '') return { outcome: 'refused', reason: 'heading-takes-no-repo' };
    out[index] = `${line.slice(0, close).replace(/\s*$/, '')}, PR: #${pr}${line.slice(close)}`;
    return { outcome: 'annotated', content: out.join('\n') };
  }

  const hit = bullets[0]!.index;
  if (PR_ANNOTATION.test(unquoted(lines[hit]))) return { outcome: 'refused', reason: 'already-annotated' };
  const heading = headingOf(hit);
  if (heading !== undefined && HEADING_PR.test(heading.line)) return { outcome: 'refused', reason: 'already-annotated' };
  out[hit] = out[hit].replace(/\s*$/, '') + ` → ${repo}#${pr}`;
  return { outcome: 'annotated', content: out.join('\n') };
};
