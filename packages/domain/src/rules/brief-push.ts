/**
 * Whether a command pushes a branch a `--brief-only` implement run must not
 * push. `claimedBranches` reads every remote branch as a claim, so a ref the
 * brief run pushes holds the slice with no agent behind it (#2162).
 */
import type { GitCallEntry } from './main-checkout-write.ts';

/** The variable a brief-only implement run's spawn sets to `1`. */
export const BRIEF_ONLY_ENV = 'PLOT_BRIEF_ONLY';

/**
 * Whether the brief-push gate applies to a process with this environment.
 *
 * @param env - the environment of the gate's process.
 * @returns whether the process is a brief-only implement run.
 */
export const gatesBriefPush = (env: Readonly<Record<string, string | undefined>>): boolean =>
  env[BRIEF_ONLY_ENV] === '1';

/** The `git push` options whose value is the next word when not written as `--opt=value`. */
const VALUE_OPTIONS: ReadonlySet<string> = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);

/** The branch a refspec writes on the remote: the part after `:`, minus a leading `+` and `refs/heads/`. */
const destination = (refspec: string): string =>
  (refspec.includes(':') ? refspec.slice(refspec.indexOf(':') + 1) : refspec.replace(/^\+/, '')).replace(/^refs\/heads\//, '');

/**
 * What one push call writes on the remote.
 *
 * - `every`: a `--all` or `--mirror` push, which writes every branch.
 * - `current`: the push writes the branch checked out where it runs — it
 *   names no refspec, or a refspec whose destination is `HEAD`.
 * - `branches`: the branch names the refspecs write. A delete (`:<branch>`,
 *   `--delete`, `-d`) and a `--tags` push with no refspec write none.
 */
type Writes =
  | { readonly kind: 'every' }
  | { readonly kind: 'branches'; readonly branches: readonly string[]; readonly current: boolean };

/**
 * What a push with these arguments writes on the remote. The value of each
 * option in {@link VALUE_OPTIONS} is skipped; the first operand is the remote
 * and every later operand a refspec.
 *
 * @param args - the arguments after `push`.
 * @returns the writes of the call.
 */
const writesOf = (args: readonly string[]): Writes => {
  if (args.some((word) => word === '--all' || word === '--mirror')) return { kind: 'every' };
  const operands: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i];
    if (VALUE_OPTIONS.has(word)) i += 1;
    else if (!word.startsWith('-')) operands.push(word);
  }
  const refspecs = operands.slice(1);
  if (args.some((word) => word === '--delete' || word === '-d')) return { kind: 'branches', branches: [], current: false };
  if (refspecs.length === 0) {
    const tagsOnly = args.includes('--tags');
    return { kind: 'branches', branches: [], current: !tagsOnly };
  }
  const written = refspecs.filter((spec) => !spec.startsWith(':')).map(destination);
  return {
    kind: 'branches',
    branches: written.filter((branch) => branch !== 'HEAD'),
    current: written.includes('HEAD'),
  };
};

/**
 * Why the brief-push gate refuses a command, or `null` where it allows it.
 *
 * - `brief-branch`: a push writes the branch the run briefs.
 * - `unplaced`: a push writes the branch checked out where it runs, and the
 *   command text does not give that directory.
 * - `not-default`: with no brief branch, a push writes a branch other than
 *   the default branch.
 * - `default-unread`: with no brief branch, the default branch could not be
 *   read, so no push can be shown to write only it.
 */
export type BriefPushFinding =
  | { readonly kind: 'brief-branch'; readonly branch: string }
  | { readonly kind: 'unplaced' }
  | { readonly kind: 'not-default'; readonly branch: string; readonly defaultBranch: string }
  | { readonly kind: 'default-unread' };

/**
 * The directories whose checked-out branch {@link briefPushFinding} reads:
 * one per placed call that writes the branch checked out where it runs.
 *
 * @param calls - the `git push` calls of the command, as `gitCallsAny` places them.
 * @returns the distinct directories, `null` for the process's working directory.
 */
export const briefPushDirs = (calls: readonly GitCallEntry[]): readonly (string | null)[] => [
  ...new Set(
    calls.flatMap((call) => {
      const writes = writesOf(call.args);
      return call.placed && (writes.kind === 'every' || writes.current) ? [call.dir] : [];
    }),
  ),
];

/**
 * Whether the push calls of a command write a branch a brief-only run must
 * not push.
 *
 * With a brief branch, a push refuses where it writes that branch, or every
 * branch. With none (`briefBranch` is `''`), a push refuses where it writes
 * any branch other than `defaultBranch`, and every push refuses where
 * `defaultBranch` is `''`. A push naming no refspec, or a destination of
 * `HEAD`, writes the branch checked out in that call's own directory; a call
 * whose directory the text does not give refuses as `unplaced`. An unread
 * branch (`''`) never equals the brief branch and never equals the default
 * branch.
 *
 * @param calls - the `git push` calls of the command, as `gitCallsAny` places them.
 * @param briefBranch - the branch the run briefs, `''` where the run names none.
 * @param defaultBranch - the repository's default branch, `''` where unread; read only where `briefBranch` is `''`.
 * @param currentBranchOf - the branch checked out in a directory from {@link briefPushDirs}, `''` where unread.
 * @returns the first refusal, or `null` where every call passes.
 */
export const briefPushFinding = (
  calls: readonly GitCallEntry[],
  briefBranch: string,
  defaultBranch: string,
  currentBranchOf: (dir: string | null) => string,
): BriefPushFinding | null => {
  if (briefBranch === '' && defaultBranch === '' && calls.length > 0) return { kind: 'default-unread' };
  for (const call of calls) {
    const writes = writesOf(call.args);
    if (writes.kind === 'every') {
      return briefBranch === ''
        ? { kind: 'not-default', branch: '--all', defaultBranch }
        : { kind: 'brief-branch', branch: briefBranch };
    }
    if (writes.current && !call.placed) return { kind: 'unplaced' };
    const branches = writes.current && call.placed ? [...writes.branches, currentBranchOf(call.dir)] : writes.branches;
    for (const branch of branches) {
      if (briefBranch !== '' && branch !== '' && branch === briefBranch) return { kind: 'brief-branch', branch };
      if (briefBranch === '' && branch !== defaultBranch) return { kind: 'not-default', branch, defaultBranch };
    }
  }
  return null;
};

/**
 * The refusal text for a push of the brief branch.
 *
 * @param briefBranch - the branch the run briefs.
 * @returns the text for stderr.
 */
export const briefPushRefusal = (briefBranch: string): string =>
  [
    `plot-brief-push-gate: this command pushes ${briefBranch}, the branch this --brief-only run briefs.`,
    '  A remote branch is a claim: the queue drops the slice and no agent works it.',
    '  Commit the brief and the Started record on the default branch and push that. The agent that takes the slice up pushes its own branch.',
    '',
  ].join('\n');

/**
 * The refusal text for a finding of {@link briefPushFinding}.
 *
 * @param finding - the refusal.
 * @returns the text for stderr.
 */
export const briefPushFindingRefusal = (finding: BriefPushFinding): string => {
  if (finding.kind === 'brief-branch') return briefPushRefusal(finding.branch);
  const tail = [
    '  A remote branch is a claim: the queue drops the slice and no agent works it.',
    '  Commit the brief and the Started record on the default branch and push that. The agent that takes the slice up pushes its own branch.',
    '',
  ];
  if (finding.kind === 'unplaced') {
    return [
      'plot-brief-push-gate: this push writes the branch checked out where it runs, and the command does not say which directory that is.',
      '  Name the branch explicitly: git push origin <default branch>.',
      ...tail,
    ].join('\n');
  }
  if (finding.kind === 'default-unread') {
    return [
      'plot-brief-push-gate: this --brief-only run names no brief branch, and the default branch could not be read.',
      '  Only a push of the default branch may pass, and an unread name cannot prove one.',
      ...tail,
    ].join('\n');
  }
  const what = finding.branch === '--all' ? 'every branch' : finding.branch === '' ? 'a branch git did not name' : finding.branch;
  return [
    `plot-brief-push-gate: this command pushes ${what}, and this --brief-only run names no brief branch, so only ${finding.defaultBranch} may be pushed.`,
    ...tail,
  ].join('\n');
};
