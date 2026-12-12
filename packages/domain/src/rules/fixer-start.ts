import { CI_WORKFLOW_DIR } from '../adapters/ci-workflow-path.ts';
import { FixerRerouteSchema, type FixerAttemptsRecord, type FixerReroute, type FixerRerunAnswer } from '../entities/fixer-attempts.ts';
import type { RoutedFinding } from './review-verdict.ts';
import { roleRunAlive, type PidCheck } from './role-run-alive.ts';
import type { RunFailureCause } from './run-failure-cause.ts';

/** The most characters of review findings a fixer prompt carries; the rest is cut with a note. */
export const FIXER_FINDINGS_MAX = 60_000;

/**
 * What the fixer is started to answer: the review's findings, the failing CI
 * checks, or a conflict with the base branch `base` at the tip `baseTip`.
 *
 * A CI-red start carries the answer of the head's last re-run in `rerun`;
 * absent or `'none'` where no re-run was recorded. It carries the cause
 * `runFailureCause` read from the head's failed runs in `cause`; absent where
 * the tick read none.
 *
 * A HIGH start carries the head's routed findings in `routed`, as
 * `reviewRoutes` read them from that head's verdict; absent where the tick
 * read none.
 */
export type FixerEvidence =
  | { readonly kind: 'high'; readonly findings: string; readonly routed?: readonly RoutedFinding[] }
  | {
      readonly kind: 'ci-red';
      readonly failingChecks: readonly string[];
      readonly rerun?: FixerRerunAnswer | 'none';
      readonly cause?: RunFailureCause;
    }
  | { readonly kind: 'conflict'; readonly base: string; readonly baseTip: string };

/** The PR a fixer works on and the evidence it answers. */
export interface FixerPromptInput {
  /** The PR number. */
  readonly pr: number;
  /** The PR's URL; `''` where the index carries none. */
  readonly url: string;
  /** The PR's head branch, without a remote prefix. */
  readonly branch: string;
  /** The head SHA the fixer is started for. */
  readonly head: string;
  readonly evidence: FixerEvidence;
  /**
   * The `builds:` value of the plan slice that names the branch; absent or
   * `''` where no plan names the branch or the slice carries none.
   */
  readonly builds?: string;
}

/** The file a fixer writes in its worktree to reroute a head's HIGH findings instead of fixing them. */
export const FIXER_REROUTE_FILENAME = 'PLOT-REROUTE';

/** The prompt for one fixer run, or why none is built. */
export type FixerPrompt =
  | { read: 'prompt'; text: string }
  | { read: 'refused'; why: 'no-branch' | 'no-head' | 'findings-empty' | 'no-base' };

/**
 * The prompt a fixer run starts with.
 *
 * The prompt names the PR, its branch and the head SHA, says the worktree is a
 * detached checkout of that head, and says to push with
 * `git push origin HEAD:<branch>` and never with force. A HIGH run carries the
 * review findings verbatim, cut at {@link FIXER_FINDINGS_MAX} characters with
 * a note. Where the HIGH run carries routed findings, the prompt lists each
 * HIGH and each MEDIUM routed `fixer` with its key, route and reason, and no
 * LOW; with no routed findings, or none of those, it adds no list. A HIGH run
 * states the reroute rule: where any fix on the head must change something
 * outside the slice's `builds:` elements, or behaviour the plan's `Done when`
 * does not name, the fixer fixes nothing on the head, writes
 * {@link FIXER_REROUTE_FILENAME} with `ticket` or `next-sprint`, a colon and
 * its reason, and ends without a commit; the rule is all or nothing per head.
 * The rule names the slice's `builds:` value where `input.builds` carries one.
 * A CI-red run names the failing checks, or says the index named none,
 * and says the failed jobs were re-run once and failed again where the head's
 * re-run answered `asked`, or that no re-run ran where it answered `failed`,
 * `unaskable` or `no-failed-run`. It names the cause the tick read: a step of
 * the change for `change`, and no cause told from the steps for `unknown`.
 * A conflict run names the base and its tip, says to merge `origin/<base>`
 * into the head and never to rebase, to restore a generated bundle from
 * `git merge-base origin/<base> HEAD MERGE_HEAD` rather than rebuild it, and to stop and
 * report a conflict in a path the role gate protects, a refused push or a
 * `State:` line the state gate refuses.
 *
 * @param input - the PR, its branch and head, and the evidence.
 * @returns the prompt; `refused` for an empty branch, head or conflict base,
 *   or HIGH findings that hold no text.
 */
export const fixerPrompt = (input: FixerPromptInput): FixerPrompt => {
  const { pr, url, branch, head, evidence } = input;
  if (branch.trim() === '') return { read: 'refused', why: 'no-branch' };
  if (head.trim() === '') return { read: 'refused', why: 'no-head' };
  const where = url === '' ? `pull request #${pr}` : `pull request #${pr} (${url})`;
  const lines = [
    `You fix ${where} on branch \`${branch}\`.`,
    '',
    `fleetd started you for head ${head}. Your worktree is a detached checkout of that commit.`,
    `Commit your fix there, then push it with \`git push origin HEAD:${branch}\`.`,
    `Never force-push. If the branch has moved past ${head}, the push fails: stop and report that.`,
    '',
  ];
  if (evidence.kind === 'high') {
    const findings = evidence.findings.trim();
    if (findings === '') return { read: 'refused', why: 'findings-empty' };
    const cut = findings.length > FIXER_FINDINGS_MAX;
    const text = cut ? `${findings.slice(0, FIXER_FINDINGS_MAX)}\n\n…cut at ${FIXER_FINDINGS_MAX} characters.` : findings;
    lines.push(
      `The review of ${head} holds at least one HIGH finding. Fix every HIGH finding below; MEDIUM and LOW findings are not yours.`,
      '',
      '--- review findings ---',
      text,
      '--- end of review findings ---',
    );
    const listed = (evidence.routed ?? []).filter((f) => f.severity === 'HIGH' || (f.severity === 'MEDIUM' && f.route === 'fixer'));
    if (listed.length > 0) {
      lines.push(
        '',
        'The reviewer routed these findings. Fix each one listed here, a MEDIUM routed fixer included:',
        ...listed.map((f) => `- ${f.key} ${f.severity}, route ${f.route}: ${f.reason}`),
      );
    }
    const builds = (input.builds ?? '').trim();
    lines.push(
      '',
      '--- scope rule ---',
      ...(builds === '' ? [] : [`The slice builds: ${builds}`]),
      `Where any fix on ${head} must change something outside the slice's \`builds:\` elements, or behaviour the plan's \`Done when\` does not name, fix nothing on ${head}.`,
      `Instead write a file named \`${FIXER_REROUTE_FILENAME}\` at the root of your worktree. Its content is one line: \`ticket\` or \`next-sprint\`, a colon, and your reason, for example \`ticket: the fix changes the merge arm\`.`,
      'Write `ticket` where the fix belongs in this sprint but outside this slice, and `next-sprint` where it belongs in a later sprint.',
      `Then end without a commit and without a push. Do not commit the \`${FIXER_REROUTE_FILENAME}\` file.`,
      `The rule is all or nothing per head: fix every HIGH finding on ${head}, or fix none and write the file. Never fix part of them and write the file; fleetd refuses a reroute beside a pushed commit.`,
      '--- end of scope rule ---',
    );
  } else if (evidence.kind === 'conflict') {
    const base = evidence.base.trim();
    if (base === '' || evidence.baseTip.trim() === '') return { read: 'refused', why: 'no-base' };
    lines.push(
      `${head} conflicts with the base branch \`${base}\` at ${evidence.baseTip}. Merge the base into the branch:`,
      '',
      `1. Fetch the base with \`git fetch origin ${base}\`.`,
      `2. Merge it with \`git merge origin/${base}\`. Never rebase, and never force-push: the merge adds one commit and the push is a fast-forward.`,
      '3. Resolve every conflict, so that both sides keep what they changed.',
      `4. A generated bundle is marked \`-merge\` in \`.gitattributes\`. Never edit it and never commit a rebuild. Restore it from the merge base the merge commit will have, with \`git restore --staged --worktree --source="$(git merge-base origin/${base} HEAD MERGE_HEAD)" -- <path>\` (docs/definition-of-done.md, "Resolving a board artifact conflict").`,
      `5. Where a conflict sits in a path the role gate protects (\`${CI_WORKFLOW_DIR}\`, \`.claude/\`, \`scripts/check-*.sh\`), stop: abort the merge with \`git merge --abort\` and report the path.`,
      `6. Commit the merge, then push it with \`git push origin HEAD:${branch}\`.`,
      '',
      'The role gate refuses a push that forces, deletes, or names another branch (`rolePushViolation` in `role-gate.ts`). Where your push is refused, stop and report the refusal; do not retry it another way.',
      'Where a conflict sits on a `State:` line, the state gate plot-state-gate.sh refuses the commit. Stop and report it; do not retry.',
    );
  } else {
    const named = evidence.failingChecks.filter((name) => name.trim() !== '');
    lines.push(
      named.length === 0
        ? `CI is red on ${head}, and the index named no failing check. Read the checks with \`gh pr checks ${pr}\`.`
        : `CI is red on ${head}. The failing checks: ${named.join(', ')}. Read their logs with \`gh pr checks ${pr}\`.`,
      'Fix the cause on the branch, not the check.',
    );
    if (evidence.cause === 'change') {
      lines.push(`fleetd read the failed jobs' steps on ${head}: at least one job failed in a step of the change, not in a runner step.`);
    } else if (evidence.cause === 'unknown') {
      lines.push(`fleetd could not tell from the failed jobs' steps on ${head} whether the change or the runner caused the failure.`);
    }
    if (evidence.rerun === 'asked') {
      lines.push(`fleetd re-ran the failed jobs once on ${head}, and they failed again. Do not name a re-run as the next step.`);
    } else if (evidence.rerun === 'failed' || evidence.rerun === 'unaskable' || evidence.rerun === 'no-failed-run') {
      const why =
        evidence.rerun === 'failed'
          ? 'the CI system refused it'
          : evidence.rerun === 'unaskable'
            ? 'the CI system cannot re-run them from fleetd'
            : 'no CI run on it concluded as a failure the CI system re-runs';
      lines.push(`No re-run of the failed jobs ran on ${head}: ${why}. Where the failure is not caused by the branch, name a re-run as the next step for a person.`);
    }
  }
  return { read: 'prompt', text: `${lines.join('\n')}\n` };
};

/**
 * The attempts whose fixer has ended: an in-flight mark whose run
 * {@link roleRunAlive} reads as not alive.
 *
 * An unanswerable pid check reads as alive for the fixer, so an attempt the
 * process table cannot answer for stays in flight.
 *
 * @param record - the decoded record, or `'none'`/`'unreadable'`.
 * @param check - asks the process table about one pid.
 * @returns the positions in `attempts` of the ended runs; none for a missing or unreadable record.
 */
export const endedFixerAttempts = (
  record: FixerAttemptsRecord | 'none' | 'unreadable',
  check: (pid: string) => PidCheck,
): readonly number[] => {
  if (record === 'none' || record === 'unreadable') return [];
  return record.attempts.flatMap((attempt, index) =>
    attempt.inFlight !== undefined && !roleRunAlive({ role: 'fixer', pid: String(attempt.inFlight.pid), check }) ? [index] : [],
  );
};

/**
 * Reads the text of a {@link FIXER_REROUTE_FILENAME} file.
 *
 * The text is a route, a colon and a reason. The route is trimmed. The reason
 * may hold further colons; each run of whitespace in it, a line break
 * included, reads as one space, so the reason fits one run-log line.
 *
 * @param text - the file's content.
 * @returns the reroute; `unreadable` where the text holds no colon, the route
 *   is neither `ticket` nor `next-sprint`, or the reason is empty.
 */
export const parseFixerReroute = (text: string): FixerReroute | 'unreadable' => {
  const colon = text.indexOf(':');
  if (colon < 0) return 'unreadable';
  const parsed = FixerRerouteSchema.safeParse({ route: text.slice(0, colon).trim(), reason: text.slice(colon + 1).replace(/\s+/g, ' ').trim() });
  return parsed.success ? parsed.data : 'unreadable';
};
