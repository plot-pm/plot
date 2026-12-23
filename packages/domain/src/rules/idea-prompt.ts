/**
 * The `Issue:` value of a tracker key, in the tracker's own spelling.
 *
 * @param ticket - the tracker's key: `12` or `#12` on the git host, `PROJ-123` on Jira.
 * @returns `#12` for a number, the key verbatim otherwise.
 */
export const issueFieldOf = (ticket: string): string => {
  const key = ticket.trim();
  return /^#?\d+$/.test(key) ? `#${key.replace(/^#/, '')}` : key;
};

/** What the prompt for one ticket's plan run carries. */
export interface IdeaPromptInput {
  /** The tracker's key. */
  readonly ticket: string;
  /** The ticket's title. */
  readonly title: string;
  /** The PR whose review found the finding. */
  readonly pr: number;
  /** The reviewed head SHA. */
  readonly head: string;
  /** The finding lines, each starting with its severity, e.g. `F1 HIGH …`. */
  readonly findings: readonly string[];
}

/**
 * The prompt that asks an unattended `/plot-idea` to plan one ticket.
 *
 * It names `Type: bug`, because an unattended run with no type writes no
 * plan, and it carries no `Design:` line, so the plan stays a Draft and a
 * person decides on design.
 *
 * @param input - the ticket and its finding.
 * @returns the prompt text, newline-terminated.
 */
export const ideaPrompt = (input: IdeaPromptInput): string =>
  [
    `/plot-idea ${input.title}`,
    '',
    'Type: bug',
    `Issue: ${issueFieldOf(input.ticket)}`,
    '',
    `The review of PR #${input.pr} at head ${input.head} reported this finding:`,
    '',
    ...input.findings.map((line) => `    ${line}`),
    '',
    'Done when: the plan has a slice whose change removes the finding, and a test that fails while the finding is present.',
    'Write the plan and stop at Draft.',
    '',
  ].join('\n');
