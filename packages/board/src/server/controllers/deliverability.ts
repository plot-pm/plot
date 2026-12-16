import { deliver, refused, type DeliverBranchReading } from '@plot-pm/domain';
import type { Host, PlanStore, Refs } from '@plot-pm/domain';
import { carriedWorkOrCommits } from '@plot-pm/domain/rules/claim-only-slice';
import { commitVerdict, isForeignCommit } from '@plot-pm/domain/rules/commit-evidence';
import { crossRepoReferences, type CrossRepoReference } from '@plot-pm/domain/rules/cross-repo-reference';
import { reusedSliceBranches } from '@plot-pm/domain/rules/known-pr';
import { mergedRowByHead } from '@plot-pm/domain/rules/merged-row';
import type { PrIndexStore } from '@plot-pm/domain/ports/pr-index';

/**
 * What the shell asks about, and the shape it gets back.
 *
 * `refusal` is the sentence `plot-deliver.sh` used to compose itself, emitted
 * verbatim by the domain so the two cannot word the same rule differently.
 */
export interface DeliverabilityAnswer {
  /** The slug asked about. */
  slug: string;
  /** The plan file the slug resolved to, or `''` when none did. */
  file: string;
  /** Whether every non-deferred branch has landed. */
  deliverable: boolean;
  /** The rule that fired, or `''` when none did. */
  reason: string;
  /** Why it fired, ready to print. `''` when nothing refused. */
  refusal: string;
  /** Non-deferred branches, all of which merged when `deliverable`. */
  merged: number;
  /** Branches the plan gave up. */
  deferred: number;
  /** Branches still outstanding — empty when `deliverable`. */
  unmerged: string[];
  /**
   * Branches whose merged PR carried no implementation.
   *
   * A FINDING, NOT A REFUSAL. `deliverable` stays true beside a non-empty list:
   * the caller prints it and delivers. See the domain's `emptySlices`.
   */
  emptySlices: string[];
}

/** A branch a plan names, with whether the plan gave it up and the commits that complete it. */
interface NamedBranch {
  branch: string;
  deferred: boolean;
  /** Commits the slice line names as its completion; empty where it names none. */
  commits: readonly string[];
  /**
   * Every cross-repo PR the plan's lines name for this branch (`→ owner/repo#N`
   * or a heading's `PR: owner/repo#N`) — one per repository it is claimed in.
   * Empty where no line names one.
   */
  prRefs: readonly CrossRepoReference[];
}

/**
 * Every branch a plan names, with whether the plan gave it up.
 *
 * Read through `plot-plan-meta.sh`, the ONE parser that owns the plan format.
 * `plot-deliver.sh` carried its own `sed`/`grep` transcription of the same job
 * until this slice; the two disagreed on
 * `docs/plans/2026-08-21-waves-name-themselves.md`, whose design prose opens a
 * `## Waves` heading before the real `## Branches` section. The script's range
 * matched the first heading and closed at the next `## `, so it read three
 * example branch names out of illustrative prose — one of them `bug/one`, from
 * inside a code fence — and never reached the section that names the plan's
 * actual work.
 *
 * A branch named twice keeps every commit either mention names.
 *
 * @param meta the parsed plan, as `plot-plan-meta.sh` emitted it
 * @param refs every cross-repo PR reference each branch's slice lines name
 * @returns one reading per branch, merge state left for the host to fill
 */
const branchesOf = (
  plan: { slices: readonly { branches: readonly { branch: string; deferred: boolean; commits?: readonly string[] }[] }[] },
  refs: ReadonlyMap<string, readonly CrossRepoReference[]>,
): NamedBranch[] => {
  const seen = new Map<string, NamedBranch>();
  for (const slice of plan.slices) {
    for (const b of slice.branches) {
      // A branch named twice is deferred only if EVERY mention defers it —
      // the same direction the script's per-line grep resolved to, and the
      // safe one: a branch still owed by any slice is outstanding work.
      const held = seen.get(b.branch);
      seen.set(b.branch, {
        branch: b.branch,
        deferred: (held?.deferred ?? true) && b.deferred,
        commits: [...new Set([...(held?.commits ?? []), ...(b.commits ?? [])])],
        prRefs: refs.get(b.branch) ?? [],
      });
    }
  }
  return [...seen.values()];
};

/**
 * The directory that holds a plan file, as the plan file names it.
 *
 * @param planFile - the plan's path, relative to the repository root or absolute.
 * @returns the path before the last `/`, or `.` where the path has none.
 */
const planDirOf = (planFile: string): string => {
  const at = planFile.lastIndexOf('/');
  return at < 0 ? '.' : planFile.slice(0, at);
};

/**
 * Every plan in the directory that holds `planFile`, this plan included.
 *
 * Each path is built in the form `planFile` takes, so `reusedSliceBranches`
 * names this plan by the same string the caller passed.
 *
 * @param planStore - the store that lists the directory and reads the plans.
 * @param planFile - the plan's path, resolved in the configured plan directory.
 * @returns the parsed plans, or null where the directory cannot be listed or a plan cannot be read.
 */
const plansBeside = async (
  planStore: PlanStore,
  planFile: string,
): Promise<Parameters<typeof reusedSliceBranches>[0] | null> => {
  const dir = planDirOf(planFile);
  const names = await planStore.listDir(dir);
  if (!names.ok) return null;
  const files = names.value.filter((name) => name.endsWith('.md')).map((name) => (dir === '.' ? name : `${dir}/${name}`));
  if (!files.includes(planFile)) files.push(planFile);
  const records = await planStore.readPlans(files);
  return records.ok ? records.value : null;
};

/** How one branch's merge state resolved. */
type BranchMergeState = 'merged' | 'not-merged' | 'unknown';

/** One branch's merge state, and what a refusal names for it. */
interface BranchMerge {
  state: BranchMergeState;
  /**
   * The branch name; for a branch decided by cross-repo references, each
   * `owner/repo#N (branch)` whose own answer is `state`.
   */
  names: readonly string[];
}

/**
 * Whether the default branch of THIS repository contains every named commit.
 *
 * A commit in another repository (`owner/repo@abc1234`) reads `unknown`: the
 * host port has no operation that answers reachability in a foreign repository,
 * and this repository holds none of its objects. The slice stays open and the
 * refusal names the limit; it is never read as done. The default branch is
 * `ports.defaultBranch` where the caller resolved one, else the refs port's.
 *
 * @param ports - the refs to ask, and the default branch where the caller knows it
 * @param commits - the commit references the slice line names
 * @returns `merged` where every commit is contained, `not-merged` where one is not, `unknown` otherwise
 */
const commitMergeState = async (
  ports: { refs: Refs; defaultBranch?: string },
  commits: readonly string[],
): Promise<BranchMergeState> => {
  let main = ports.defaultBranch ?? '';
  if (main === '') {
    const named = await ports.refs.defaultBranch();
    main = named.ok ? named.value : '';
  }
  const reads = await Promise.all(
    commits.map(async (ref) => {
      if (isForeignCommit(ref) || main === '') return 'unknown' as const;
      const answer = await ports.refs.contains(ref, `origin/${main}`);
      return answer.ok ? answer.value : ('unknown' as const);
    }),
  );
  const verdict = commitVerdict(reads);
  return verdict === 'landed' ? 'merged' : verdict === 'missing' ? 'not-merged' : 'unknown';
};

/**
 * Which of these branches merged.
 *
 * A branch that names commits is decided by those commits. A branch with a
 * cross-repo reference is asked of the repository each reference names, through
 * `Host.prState`, and this repository's store is not read for it. A branch with
 * no reference is read from this repository's store first, and the host is
 * asked only for what the store could not answer.
 *
 * THE STORE NEVER SAYS NO. A branch with no row, a row that is not a terminal
 * `MERGED`, or no store at all all mean *ask the host* — never *not merged* —
 * which is `PrIndexStore`'s own contract and *A Decision Reads The Index* in
 * `CLAUDE.md`. Only a branch the store answers from a `MERGED` row costs no
 * host call; every other unreferenced branch asks `Host.prMerged`, ONE CALL PER BRANCH,
 * because that port is the question the domain already owns and a controller
 * may not spawn to answer it itself.
 *
 * `unknown` is reported rather than folded into `not-merged` — the defect
 * `deliverabilityOf` exists to fix: silence from the host is not permission to
 * refuse a delivery as unmerged, it is a reason to refuse as `cannot-tell`.
 *
 * @param ports - the store to read for an unreferenced branch, and the host to ask for the rest.
 * @param connector - which connector's store to read (the host's own backend word).
 * A branch in `reused` reads `unknown` where the store or the host says
 * `merged`: another plan's slice names the same branch, so a merged PR under
 * that name does not tell which plan it carried (`branch-name-reused`).
 *
 * @param branches - the plan's branch names.
 * @param reused - the branches whose merged answer does not confirm this plan's slice.
 * @returns one state per branch, keyed by branch name.
 */
const mergedBranches = async (
  ports: { host: Host; prIndex: PrIndexStore; refs: Refs; defaultBranch?: string },
  connector: string,
  branches: readonly NamedBranch[],
  reused: ReadonlySet<string> = new Set(),
): Promise<Map<string, BranchMerge>> => {
  const read = await ports.prIndex.read(connector);
  const held = read.ok ? read.value : null;

  const states = new Map<string, BranchMerge>();
  const set = (branch: string, state: BranchMergeState): void => {
    states.set(branch, { state, names: [branch] });
  };
  for (const { branch, commits, prRefs } of branches) {
    // A SLICE THAT NAMES COMMITS IS DECIDED BY THEM, and by nothing else. The
    // PR store and the host answer for a PR that carried the work; this slice
    // was completed by a direct push, so a PR under its name, merged or not,
    // says nothing about it. A named commit the default branch lacks keeps the
    // slice open.
    if (commits.length > 0) {
      set(branch, await commitMergeState(ports, commits));
      continue;
    }
    // A CROSS-REPO REFERENCE NAMES A PR ON A DIFFERENT HOST THAN THIS
    // CHECKOUT'S OWN. `Host.prMerged` asks only this checkout's backend for a
    // PR keyed by branch, which cannot locate a PR in another repository —
    // `Host.prState` takes the PR's own number and a `repo` to probe the other
    // drivable backend when the checkout's own answers a clean miss.
    //
    // ONE BRANCH CAN NAME SEVERAL REFERENCES — one per repository it is
    // claimed in — and EVERY ONE IS ASKED: a branch named in three repos with
    // two still-open PRs must refuse delivery, not merge-and-ignore the
    // stragglers. `unknown` wins over `not-merged`, which wins over `merged`,
    // so one host that could not answer is never masked by another that could.
    // Each reference stays its own entry, so a refusal names the `owner/repo#N`
    // still open rather than a branch name that six repositories share.
    if (prRefs.length > 0) {
      const answers = await Promise.all(
        prRefs.map((ref) => ports.host.prState(ref.number, { repo: ref.repo })),
      );
      const refStates = answers.map((answer): BranchMergeState => {
        if (!answer.ok) return 'unknown';
        return answer.value !== null && answer.value.state === 'MERGED' ? 'merged' : 'not-merged';
      });
      const state = refStates.includes('unknown') ? 'unknown' : refStates.includes('not-merged') ? 'not-merged' : 'merged';
      states.set(branch, {
        state,
        names: state === 'merged'
          ? [branch]
          : prRefs.filter((_, i) => refStates[i] === state).map((ref) => `${ref.repo}#${ref.number} (${branch})`),
      });
      continue;
    }
    // A BRANCH WITH NO REFERENCE IS READ FROM THIS REPOSITORY'S STORE. A row
    // there describes a PR of this repository, so it answers only for a branch
    // whose PR lives here.
    if (held !== null && mergedRowByHead(held, branch) !== undefined) {
      set(branch, reused.has(branch) ? 'unknown' : 'merged');
      continue;
    }
    const answer = await ports.host.prMerged(branch);
    const state = answer.ok ? answer.value : 'unknown';
    set(branch, state === 'merged' && reused.has(branch) ? 'unknown' : state);
  }
  return states;
};

/**
 * Whether a plan's work has landed — the question `plot-deliver.sh` used to
 * answer for itself.
 *
 * The reading is adaptation and stays in the scripts: `plot-plan-meta.sh` says
 * which branches the plan names, `plot-impl-status.sh` says which the host
 * merged. The DECISION — *these branches make the plan deliverable* — is the
 * domain's `deliver` workflow, asked here with those readings as plain values.
 *
 * Scoped to the branch question on purpose. `deliver` also decides what a
 * delivery would WRITE, and repointing the script's writes at it is the slice
 * after the refusals; asking for more than the gate needs would adopt two rules
 * on a branch that promised one.
 *
 * @param opts where the estate is
 * @param slug the plan to ask about
 * @param planFile the plan's path, already resolved by the caller
 * @returns the verdict, with the domain's own refusal sentence when it refuses
 */
/** The readings this controller needs, each behind its own port. */
export interface DeliverabilityPorts {
  /**
   * The repository's default branch, where the caller already resolved it. The
   * refs port's own answer falls back to the checked-out branch, which is the
   * wrong default for a gate that reads `origin/<default>`.
   */
  defaultBranch?: string;
  /** Reads the plan — which branches it names, and which it gave up. */
  planStore: PlanStore;
  /** Answers whether the host merged a branch, for what the store cannot. */
  host: Host;
  /** Reads what a merge commit changed. */
  refs: Refs;
  /** The checkout's record of what the host last said about its PRs. */
  prIndex: PrIndexStore;
}

export const deliverabilityOf = async (
  ports: DeliverabilityPorts,
  slug: string,
  planFile: string,
): Promise<DeliverabilityAnswer> => {
  const empty = {
    slug,
    file: planFile,
    merged: 0,
    deferred: 0,
    unmerged: [] as string[],
    emptySlices: [] as string[],
  };

  // THE CONTROLLER ASKS PORTS AND NEVER SPAWNS. It ran `plot-plan-meta.sh` and
  // `plot-impl-status.sh` itself until 2026-09-01, which is the layering rule
  // inverted: a controller calls the domain, an adapter calls the script, and
  // only an adapter may. Both readings already had ports — `PlanStore.readPlan`
  // and `Host.prMerged` — so nothing was designed here, only rewired.
  //
  // Awaiting is what that costs, and it is why this function is async: every
  // port method returns a Promise because the world is slow, and a controller
  // that could not wait would be one that had to reach the world itself.
  const read = await ports.planStore.readPlan(planFile);
  if (!read.ok) {
    return {
      ...empty,
      deliverable: false,
      reason: 'plan-unparseable',
      refusal: `cannot parse '${planFile}' — refusing rather than guessing.`,
    };
  }
  const plan = read.value;

  // The slice lines' cross-repo references come from the plan text. A plan
  // whose text cannot be read names none, and its branches ask `prMerged`.
  const text = await ports.planStore.readText(planFile);
  const named = branchesOf(plan, crossRepoReferences(text.ok && text.value !== null ? text.value : ''));
  // THE CONNECTOR IS THE HOST'S OWN WORD, the same string `pr-index-lookup.ts`
  // takes — `pr-index-file`'s store is kept one file per connector, and asking
  // under the wrong name would read (or write) a different host's rows.
  const backend = await ports.host.backend();
  const connector = backend.ok ? backend.value : 'github';
  // A DEFERRED BRANCH IS NOT ASKED. It is silent by rule, so its merge state
  // decides nothing, and asking it could only spend a host call or turn an
  // `unknown` into a `cannot-tell` refusal for a branch delivery ignores.
  // A BRANCH NAME ANOTHER PLAN'S SLICE ALSO NAMES DOES NOT CONFIRM. The other
  // plans are the ones beside this plan file, which the caller resolved in the
  // configured `Plan directory`; `PlanStore.listPlans` reads `docs/plans` only.
  // A plan directory that cannot be listed or read refuses as `cannot-tell`.
  const others = await plansBeside(ports.planStore, planFile);
  if (others === null) {
    return {
      ...empty,
      deliverable: false,
      reason: 'cannot-tell',
      refusal: `cannot read the plans in '${planDirOf(planFile)}' to tell whether another plan names a branch of '${planFile}' — refusing rather than guessing.`,
    };
  }
  const reused = new Set(
    reusedSliceBranches(others).filter((r) => r.plan === planFile).map((r) => r.branch),
  );
  const merged = await mergedBranches(
    { host: ports.host, prIndex: ports.prIndex, refs: ports.refs, defaultBranch: ports.defaultBranch },
    connector,
    named.filter((b) => !b.deferred),
    reused,
  );

  // A HOST THAT COULD NOT ANSWER REFUSES AS `cannot-tell`, NEVER AS UNMERGED.
  // Produced here, before `deliver` is asked, rather than inside the domain's
  // `DeliverRefusal` union: the workflow's branch reading is a plain boolean
  // and `allSlicesConfirmed`'s three-way mapping in `rules/deliverable.ts`
  // stays untouched either way, so the narrower change is the one this
  // controller can make alone.
  const stateOf = (branch: string): BranchMergeState | undefined => merged.get(branch)?.state;
  const unresolved = named
    .filter((b) => stateOf(b.branch) === 'unknown')
    .flatMap((b) => merged.get(b.branch)?.names ?? [b.branch]);
  if (unresolved.length > 0) {
    const confirmed = named.filter((b) => stateOf(b.branch) === 'merged').length;
    const names = unresolved.join(', ');
    const held = named.filter((b) => stateOf(b.branch) === 'unknown' && reused.has(b.branch)).map((b) => b.branch);
    const heldNote = held.length > 0
      ? ` ${held.join(', ')} hold as branch-name-reused: a slice of another plan names the same branch, so its merged PR does not tell which plan it carried. Rename the branch in one of the plans.`
      : '';
    return {
      ...empty,
      deliverable: false,
      reason: 'cannot-tell',
      refusal: `cannot tell whether ${unresolved.length} branch(es) merged: ${names}. The host did not answer — try again rather than treating silence as unmerged. A slice that names a commit in another repository (\`owner/repo@sha\`) cannot be read from here: mark it deferred, or name a commit of this repository.${heldNote}`,
      merged: confirmed,
    };
  }

  const branches: DeliverBranchReading[] = [];
  for (const b of named) {
    const didMerge = stateOf(b.branch) === 'merged';
    // AN UNMERGED CROSS-REPO BRANCH IS ONE READING PER OPEN REFERENCE, so the
    // domain's refusal and `unmerged` name `owner/repo#N (branch)` for each.
    if (!didMerge && !b.deferred) {
      for (const name of merged.get(b.branch)?.names ?? [b.branch]) {
        branches.push({ branch: name, deferred: false, merged: false, carriedWork: 'unknown' });
      }
      continue;
    }
    // ASKED ONLY WHERE IT COULD REPORT. A deferred branch is silent by rule and
    // an unmerged one refuses the delivery outright, so neither is worth a host
    // call — which is what keeps this inside the per-branch budget delivery
    // already spends.
    const carriedWork = didMerge && !b.deferred
      ? await carriedWorkOrCommits(ports, b.branch, b.commits)
      : 'unknown';
    branches.push({ branch: b.branch, deferred: b.deferred, merged: didMerge, carriedWork });
  }

  // Only the branch rule is asked for. The phase is the script's own refusal
  // and stays there until the refusals slice moves it, so `approved` is passed
  // unconditionally — a phase this function invented would be a second reading
  // of a fact the caller already holds.
  const outcome = deliver(
    {
      slug,
      file: planFile,
      parsed: true,
      phase: 'approved',
      branches,
      deliveredRecord: '',
      activeLink: '',
      deliveredLink: '',
      sprint: '',
      sprintFile: '',
      unreadBranchItems: plan.unreadBranchItems,
    },
    { on: '' },
  );

  const deferred = branches.filter((b) => b.deferred).length;
  if (refused(outcome)) {
    return {
      ...empty,
      deliverable: false,
      reason: outcome.reason,
      refusal: outcome.detail,
      deferred,
      unmerged: branches.filter((b) => !b.deferred && !b.merged).map((b) => b.branch),
    };
  }

  return {
    ...empty,
    deliverable: true,
    reason: '',
    refusal: '',
    merged: branches.length - deferred,
    deferred,
    // THE FINDING RIDES OUT WITH A SUCCESSFUL VERDICT, which is what makes it a
    // report rather than a gate: `deliverable` is true beside it.
    emptySlices: [...outcome.detail.emptySlices],
  };
};
