/**
 * Which repository an automatic delivery runs in, and where the chain after it
 * finds the plan.
 *
 * @concept delivery-home
 */

/**
 * Where a fleet reads its plans, as the planning-clone reader answers.
 *
 * `refs` is the reader over the clone. This rule passes it through and never
 * calls it.
 */
export type DeliveryHomeAnswer<R> =
  | { readonly kind: 'own' }
  | {
      readonly kind: 'source';
      readonly root: string;
      readonly repo: string;
      readonly mainBranch: string;
      readonly planDir: string;
      readonly refs: R;
    }
  | { readonly kind: 'unknown'; readonly sentence: string };

/** Where the chain after a delivery reads the delivered plan's text. */
export interface ChainPlanSource<R> {
  /** The reader over the planning clone. */
  readonly refs: R;
  /** The ref the plan is read at, `origin/<default>` of the clone. */
  readonly ref: string;
  /** The clone's `Plan directory`, with a trailing slash. */
  readonly planDir: string;
}

/** The roots one automatic delivery pass uses. */
export type DeliveryHome<R> =
  | {
      readonly kind: 'deliver';
      /** The checkout `plot-deliver.sh` runs in, and the root of its action receipt. */
      readonly deliverRoot: string;
      /** Environment the `Deliver command` agent gets for that checkout: `PLOT_REPO_ROOT` for a clone, else nothing. */
      readonly deliverEnv: Readonly<Record<string, string>>;
      /** The checkout the reap and the ref release run in: always this repository. */
      readonly chainRoot: string;
      /** The plan text the chain reads, or `null` where the chain finds the plan itself. */
      readonly chainPlan: ChainPlanSource<R> | null;
      /** The repository a log line names: `''` for this repository, else ` in <owner/repo>`. */
      readonly where: string;
      /** Whether the restriction hold asks this repository's host about its default branch. */
      readonly asksRestriction: boolean;
    }
  /** Not known: the pass starts nothing and prints `sentence`. */
  | { readonly kind: 'refused'; readonly sentence: string };

/**
 * Decides where an automatic delivery runs.
 *
 * With no `Plan source`, every root is `repoRoot`, as before the key existed.
 * For a planning clone, the delivery and its receipt go to the clone, because
 * the clone holds the plan file and runs the state gate that reads the
 * receipt. The reap and the ref release stay in `repoRoot`, because the desks
 * and the branch refs live there, and they read the plan from the clone at
 * `origin/<default>`. The restriction hold asks nothing for a clone: this
 * repository's host answers for this repository's default branch, not for the
 * clone's. An `unknown` answer refuses with the reader's sentence and never
 * reads as this repository.
 *
 * @param answer - the planning-clone reader's answer.
 * @param repoRoot - this repository's checkout.
 * @returns the roots, or the refusal.
 */
export const deliveryHome = <R>(answer: DeliveryHomeAnswer<R>, repoRoot: string): DeliveryHome<R> => {
  if (answer.kind === 'unknown') return { kind: 'refused', sentence: answer.sentence };
  if (answer.kind === 'own') {
    return { kind: 'deliver', deliverRoot: repoRoot, deliverEnv: {}, chainRoot: repoRoot, chainPlan: null, where: '', asksRestriction: true };
  }
  return {
    kind: 'deliver',
    deliverRoot: answer.root,
    deliverEnv: { PLOT_REPO_ROOT: answer.root },
    chainRoot: repoRoot,
    chainPlan: { refs: answer.refs, ref: `origin/${answer.mainBranch}`, planDir: withSlash(answer.planDir) },
    where: ` in ${answer.repo}`,
    asksRestriction: false,
  };
};

/**
 * The path of a plan in the clone's `Plan directory`.
 *
 * @param planDir - the clone's `Plan directory`, with or without a trailing slash.
 * @param file - the plan's path as the pulse names it; only its basename is used.
 * @returns the path relative to the clone's root.
 */
export const chainPlanPath = (planDir: string, file: string): string =>
  `${withSlash(planDir)}${file.slice(file.lastIndexOf('/') + 1)}`;

const withSlash = (dir: string): string => (dir === '' || dir.endsWith('/') ? dir : `${dir}/`);
