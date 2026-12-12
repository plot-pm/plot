import { globToRegExp } from '../../rules/local-checks.js';
import type { FleetReading } from '../../entities/fleet.js';
import { answered, failed, unaskable, type PortResult } from '../../port-result.js';
import type { RemoteTipReading } from '../../rules/checks-verdict.js';
import type {
  BranchDate,
  BranchTip,
  CommitLine,
  CommitSubject,
  Containment,
  FileChange,
  FirstParentCommit,
  MergeCommit,
  MergeStatus,
  RefScope,
  RefState,
  Refs,
  RemoteHeadAnswer,
  RemoteShaReading,
  RemoteTipsReading,
  StagedEntry,
  StagedPath,
  TreeBlob,
  TreeEntry,
} from '../../ports/refs.js';

/** The estate a fixture `Refs` answers from. */
export interface RefsFixture {
  /** The default branch this estate reports. */
  defaultBranch?: string;
  /** The local branches. */
  branches?: readonly string[];
  /** The `origin/*` branches; absent means the same list as {@link branches}. */
  remoteBranches?: readonly string[];
  /**
   * The branches this estate reports as merged.
   *
   * Anything absent from the set reads `not-merged`. A branch that must read
   * `unknown` — the answer that keeps an unreadable ref from being reported as
   * a claim — is stated in {@link unknownMerge} instead, because a set alone
   * cannot express the difference between *no* and *cannot say*.
   */
  merged?: readonly string[];
  /** The branches whose merge status this estate cannot read. */
  unknownMerge?: readonly string[];
  /** Ref name to commit sha. A ref absent from the table cannot be resolved. */
  shas?: Readonly<Record<string, string>>;
  /** Branch name to the files it changed. */
  changedFiles?: Readonly<Record<string, readonly string[]>>;
  /** Commit sha to its line-level changes against the default branch, for {@link Refs.headChanges}. A sha absent here fails. */
  headChanges?: Readonly<Record<string, readonly FileChange[]>>;
  /**
   * `<base> <branch>` to the paths their merge would conflict on — for
   * {@link Refs.conflictPaths}. A pair absent here merges cleanly; a pair
   * named in {@link unknownConflicts} cannot be computed.
   */
  conflicts?: Readonly<Record<string, readonly string[]>>;
  /** The `<base> <branch>` pairs whose {@link Refs.conflictPaths} call fails. */
  unknownConflicts?: readonly string[];
  /** The working tree's changed paths. */
  workingChanges?: readonly string[];
  /** The paths staged against `HEAD`, each with its status — for {@link Refs.stagedPaths}. */
  stagedPaths?: readonly StagedPath[];
  /** The entries staged against `HEAD`, deletions included — for {@link Refs.stagedEntries}. */
  stagedEntries?: readonly StagedEntry[];
  /** The untracked, unignored paths — for {@link Refs.untrackedPaths}, filtered by the pathspec as a path prefix. */
  untrackedPaths?: readonly string[];
  /** The working directory relative to the repository root — for {@link Refs.showPrefix}. */
  showPrefix?: string;
  /** The checked-out branch — for {@link Refs.currentBranch}; absent fails. */
  currentBranch?: string;
  /** Whether the checkout is a linked worktree — for {@link Refs.linkedWorktree}; absent means `false`. */
  linkedWorktree?: boolean;
  /** The in-progress merge's parents — for {@link Refs.mergeParents}; absent means no merge in progress. */
  mergeParents?: readonly string[];
  /** The commit a rebase or cherry-pick is replaying — for {@link Refs.pickedHead}; absent means neither is in progress. */
  pickedHead?: string | null;
  /** The tree the index holds — for {@link Refs.indexTree}; absent means the read fails. */
  indexTree?: string;
  /** Directory to the commit its `HEAD` names — for {@link Refs.headOf}; a directory absent here is in no repository. */
  heads?: Readonly<Record<string, string>>;
  /** Configuration key to its value — for {@link Refs.configValue}; a key absent here is unset. */
  config?: Readonly<Record<string, string>>;
  /**
   * The space-joined revisions to their merge-base sha, for {@link Refs.mergeBase}.
   *
   * A pair absent from the table fails — the same reading the real adapter
   * gives when the revisions share no history or either does not resolve.
   */
  mergeBases?: Readonly<Record<string, string>>;
  /** Search term to the files containing it; the globs are applied to these. */
  filesNaming?: Readonly<Record<string, readonly string[]>>;
  /** The paths whose `merge` attribute is unset. */
  mergeUnset?: readonly string[];
  /** `<ref>:<path>` to the first-parent commit that added it; absent answers `''`. */
  firstParentAdditions?: Readonly<Record<string, string>>;
  /** Files each commit changed, keyed by sha — what `commitFiles` answers. */
  commitFiles?: Readonly<Record<string, readonly string[]>>;
  /** Files each commit changed with rename detection off, keyed by sha; a sha absent here answers from `commitFiles`. */
  commitFilesNoRenames?: Readonly<Record<string, readonly string[]>>;
  /** The commit that filled a record, keyed `<file>\t<field>` — what `recordCommit` answers. */
  recordCommits?: Readonly<Record<string, string>>;
  /** `<ref>:<path>` to that file's content at that ref. */
  files?: Readonly<Record<string, string>>;
  /**
   * The blobs each ref's tree holds, keyed by ref.
   *
   * Stated as full {@link TreeBlob}s rather than as paths, because the mode is
   * what separates a file from the symlink pointing at it and a fixture that
   * could not express a `120000` entry could not stand in for git on the one
   * question the listing exists to answer.
   */
  trees?: Readonly<Record<string, readonly TreeBlob[]>>;
  /** Object name to the blob's content, for {@link Refs.readBlobs}. */
  blobs?: Readonly<Record<string, string>>;
  /** Branch name to its tip sha, for {@link Refs.branchTips}. */
  tips?: Readonly<Record<string, string>>;
  /** The repository's top-level path; absent means it cannot be resolved. */
  repoRoot?: string;
  /**
   * How far the checkout sits behind each ref.
   *
   * A ref absent from the table answers `null` — *the question has no answer
   * here* — which is what a detached HEAD reports and is deliberately not the
   * same reading as zero.
   */
  behind?: Readonly<Record<string, number>>;
  /** How far the checkout's HEAD sits past each ref; a ref absent from the table is a failed reading. */
  headAhead?: Readonly<Record<string, number>>;
  /**
   * The fleet's whole state.
   *
   * Absent means the scan cannot be asked at all rather than that it answered
   * with nothing — an estate with no pulse is `unaskable`, which is what stops
   * a fixture that forgot to state one from reading as an empty fleet.
   */
  pulse?: FleetReading;
  /**
   * Whether git can be asked about this estate at all.
   *
   * Defaults to true. `false` is the plain-directory case every unit test
   * builds — an estate with no refs, which is a different answer from one whose
   * refs could not be read.
   */
  isRepository?: boolean;
  /**
   * How far ahead of its remote each local branch sits.
   *
   * A branch absent from the table is a FAILED reading rather than zero: zero
   * reads as *nothing to push*, which is a claim, and no local ref is not one.
   */
  ahead?: Readonly<Record<string, number>>;
  /** Path to the object name a hash of that file would produce. */
  oids?: Readonly<Record<string, string>>;
  /** The newest commit that changed each path, keyed by path; an absent path reads `''`. */
  lastCommits?: Readonly<Record<string, string>>;
  /** Branch name to its tip's committer date, as epoch seconds. */
  committedAt?: Readonly<Record<string, number>>;
  /** Remote name to its configured URL. */
  remotes?: Readonly<Record<string, string>>;
  /** `<dir>\0<range>` to the commits that range holds, newest first. */
  commits?: Readonly<Record<string, readonly CommitLine[]>>;
  /** Range to its first-parent line, newest first — {@link Refs.firstParentCommits}. */
  firstParentCommitLists?: Readonly<Record<string, readonly FirstParentCommit[]>>;
  /** Range to the commit subjects it holds, newest first — {@link Refs.commitSubjects}. */
  commitSubjects?: Readonly<Record<string, readonly CommitSubject[]>>;
  /** Each file's repository-relative path to the commit that first added it. */
  additions?: Readonly<Record<string, string>>;
  /** Each file's repository-relative path to its adding commit's author name. */
  authors?: Readonly<Record<string, string>>;
  /**
   * `<base>..<tip>` to each file's repository-relative path and the author
   * of the commit in that range that added it, for {@link Refs.branchPlanAuthors}.
   * A range absent here answers no file.
   */
  branchAuthors?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** The merge commits on the default branch, newest first. */
  merges?: readonly MergeCommit[];
  /**
   * `<ancestor> <descendant>` to whether the first is contained in the second.
   * A pair absent from the table reads `unknown`.
   */
  ancestry?: Readonly<Record<string, Containment>>;
  /** The operations that fail on this estate, by port member name. */
  failing?: readonly ('planAdditions' | 'planAuthors' | 'branchPlanAuthors' | 'mergeSubjects' | 'contains' | 'containsMany' | 'commitSubjects' | 'firstParentCommits' | 'commitFiles')[];
  /**
   * The branches whose `remoteHead` call fails, answering `unknown`.
   *
   * Separate from {@link remoteBranches} because the real adapter's failure is
   * a call that could not be made, not a ref the call found absent — a set
   * alone cannot express both.
   */
  unknownRemoteHead?: readonly string[];
  /** Commit sha to the `vN.N.N` tags that contain it, for {@link Refs.tagsContaining}. */
  tagsContaining?: Readonly<Record<string, readonly string[]>>;
  /** Tag name to its commit date, for {@link Refs.tagDate}. A tag absent fails. */
  tagDates?: Readonly<Record<string, string>>;
  /** Ref to the `vN.N.N` tags merged into it, oldest first, for {@link Refs.releaseTagsMerged}. A ref absent answers none. */
  releaseTagsMerged?: Readonly<Record<string, readonly string[]>>;
  /**
   * The branch's live remote tip, for {@link Refs.remoteTip}.
   *
   * A branch absent from the table answers `unknown` — the same reading a
   * failed or timed-out `git ls-remote` gives, since a fixture that never
   * asked about a branch cannot tell its caller any more than that.
   */
  remoteTips?: Readonly<Record<string, string>>;
  /**
   * The default branch's first-parent line, newest first, for
   * {@link Refs.firstParentLine}. A walk from a commit not on it fails, as git
   * fails on a commit this checkout does not hold.
   */
  firstParentLine?: readonly string[];
}

/** What a fixture reports when it was not told a default branch. */
const DEFAULT_BRANCH = 'main';

/**
 * Whether a full ref pattern names a remote branch.
 *
 * The patterns a caller passes are git's own — `refs/remotes/origin/idea/*` —
 * so the fixture strips the prefix it holds branches under and compares what is
 * left. A trailing `*` matches any suffix, which is the only wildcard
 * `for-each-ref` patterns use here.
 *
 * @param pattern - the full ref pattern.
 * @param branch - the branch name, without a remote prefix.
 * @returns true where git would have listed this branch for this pattern.
 */
const matchesRef = (pattern: string, branch: string): boolean => {
  const prefix = 'refs/remotes/origin/';
  if (!pattern.startsWith(prefix)) return false;
  const wanted = pattern.slice(prefix.length);
  // As git matches: a trailing `/` is a prefix, a trailing `*` stops at a `/`.
  if (wanted === '' || wanted.endsWith('/')) return branch.startsWith(wanted);
  if (wanted.endsWith('*')) {
    const head = wanted.slice(0, -1);
    return branch.startsWith(head) && !branch.slice(head.length).includes('/');
  }
  return branch === wanted;
};

/**
 * Answers ref questions from a table instead of git.
 *
 * An adapter like any other: the same port, a different world behind it. It is
 * on the DRIVEN side deliberately — nothing above the ports is told a mock
 * exists, so a controller written against `Refs` serves fixtures or the real
 * estate depending only on which adapter was constructed.
 *
 * It reads no environment. The estate is the argument, which is what lets a
 * caller hold exactly the estate it built regardless of what any global says.
 *
 * The three-valued merge answer is preserved rather than flattened: a fixture
 * that could only say merged or not could not stand in for git, whose
 * unreadable-refs case is the one `MergeStatus` exists for.
 *
 * @param fixture - the refs, branches and pulse this estate holds.
 * @returns a `Refs` backed by that fixture.
 */
export const refsFixture = (fixture: RefsFixture = {}): Refs => {
  const branches = fixture.branches ?? [];
  const remoteBranches = fixture.remoteBranches ?? branches;
  const merged = new Set(fixture.merged ?? []);
  const unknownMerge = new Set(fixture.unknownMerge ?? []);
  const shas = fixture.shas ?? {};
  const changedFiles = fixture.changedFiles ?? {};
  const commitFiles = fixture.commitFiles ?? {};
  const files = fixture.files ?? {};
  const trees = fixture.trees ?? {};
  const blobs = fixture.blobs ?? {};
  const tips = fixture.tips ?? {};
  const behind = fixture.behind ?? {};
  const ahead = fixture.ahead ?? {};
  const oids = fixture.oids ?? {};
  const committedAt = fixture.committedAt ?? {};
  const remotes = fixture.remotes ?? {};
  const commits = fixture.commits ?? {};
  const commitSubjects = fixture.commitSubjects ?? {};
  const firstParentCommitLists = fixture.firstParentCommitLists ?? {};
  const additions = fixture.additions ?? {};
  const authors = fixture.authors ?? {};
  const branchAuthors = fixture.branchAuthors ?? {};
  const merges = fixture.merges ?? [];
  const ancestry = fixture.ancestry ?? {};
  const failing = new Set(fixture.failing ?? []);
  const unknownRemoteHead = new Set(fixture.unknownRemoteHead ?? []);
  const remoteBranchSet = new Set(remoteBranches);

  /**
   * The ref/sha pairs a scope covers, derived from the branches and tips this
   * estate already holds.
   *
   * Derived rather than stated, so a fixture cannot list a branch under
   * `branches` and contradict itself under a second key. A branch with no tip
   * is absent — the estate knows the branch and not what it points at, which
   * is exactly what a ref listing would omit.
   */
  const refState = (scope: RefScope): readonly RefState[] => {
    const pairs: RefState[] = [];
    if (scope !== 'remote') {
      for (const branch of branches) {
        const sha = tips[branch];
        if (sha !== undefined) pairs.push({ ref: `refs/heads/${branch}`, sha });
      }
    }
    if (scope !== 'local') {
      for (const branch of remoteBranches) {
        const sha = tips[branch];
        if (sha !== undefined) pairs.push({ ref: `refs/remotes/origin/${branch}`, sha });
      }
    }
    return pairs;
  };

  return {
    defaultBranch: async () => answered(fixture.defaultBranch ?? DEFAULT_BRANCH),

    listBranches: async (remote) => answered(remote ? remoteBranches : branches),

    isMergedByAncestry: async (branch): Promise<PortResult<MergeStatus>> => {
      if (unknownMerge.has(branch)) return answered<MergeStatus>('unknown');
      return answered<MergeStatus>(merged.has(branch) ? 'merged' : 'not-merged');
    },

    resolve: async (ref) => {
      const sha = shas[ref];
      return sha === undefined ? failed<string>() : answered(sha);
    },

    mergeBase: async (a, b, ...more) => {
      const sha = fixture.mergeBases?.[[a, b, ...more].join(' ')];
      return sha === undefined ? failed<string>() : answered(sha);
    },

    entriesAt: async (ref, paths) => {
      const tree = trees[ref];
      if (tree === undefined) return failed<Readonly<Record<string, TreeEntry | null>>>();
      return answered(
        Object.fromEntries(
          paths.map((path) => {
            const blob = tree.find((candidate) => candidate.path === path);
            return [path, blob === undefined ? null : { mode: blob.mode, sha: blob.sha }];
          }),
        ),
      );
    },

    changedFiles: async (branch) => answered(changedFiles[branch] ?? []),

    headChanges: async (sha) => {
      const changes = fixture.headChanges?.[sha];
      return changes === undefined ? failed<readonly FileChange[]>() : answered(changes);
    },

    conflictPaths: async (base, branch) =>
      (fixture.unknownConflicts ?? []).includes(`${base} ${branch}`)
        ? failed<readonly string[]>()
        : answered(fixture.conflicts?.[`${base} ${branch}`] ?? []),

    workingChanges: async () => answered(fixture.workingChanges ?? []),

    stagedPaths: async () => answered<readonly StagedPath[]>(fixture.stagedPaths ?? []),

    stagedEntries: async () => answered<readonly StagedEntry[]>(fixture.stagedEntries ?? []),

    untrackedPaths: async (pathspec) =>
      answered(
        (fixture.untrackedPaths ?? []).filter(
          (path) => pathspec === null || path === pathspec || path.startsWith(`${pathspec.replace(/\/+$/, '')}/`),
        ),
      ),

    showPrefix: async () => answered(fixture.showPrefix ?? ''),

    currentBranch: async () =>
      fixture.currentBranch === undefined ? failed<string>() : answered(fixture.currentBranch),

    linkedWorktree: async () => answered(fixture.linkedWorktree === true),

    mergeParents: async () => answered(fixture.mergeParents ?? []),

    pickedHead: async () => answered(fixture.pickedHead ?? null),

    indexTree: async () =>
      fixture.indexTree === undefined ? failed<string>() : answered(fixture.indexTree),

    headOf: async (dir) => {
      const sha = fixture.heads?.[dir];
      return sha === undefined ? unaskable<string>(`${dir} is not in a repository`) : answered(sha);
    },

    configValue: async (key) => answered(fixture.config?.[key] ?? null),

    filesNaming: async (term, globs) => {
      const patterns = globs.map(globToRegExp);
      return answered((fixture.filesNaming?.[term] ?? []).filter((file) => patterns.some((p) => p.test(file))));
    },

    mergeUnset: async (paths) => {
      const unset = new Set(fixture.mergeUnset ?? []);
      return answered(paths.filter((path) => unset.has(path)));
    },

    commitFiles: async (sha, options) =>
      failing.has('commitFiles')
        ? failed<readonly string[]>()
        : answered((options?.noRenames ? fixture.commitFilesNoRenames?.[sha] : undefined) ?? commitFiles[sha] ?? []),
    recordCommit: async (file, field, _ref) => answered(fixture.recordCommits?.[`${file}\t${field}`] ?? null),

    pulse: async () =>
      fixture.pulse === undefined ? unaskable<FleetReading>() : answered(fixture.pulse),

    listBlobs: async (ref, dir) =>
      answered((trees[ref] ?? []).filter((blob) => blob.path.startsWith(dir))),

    readBlobs: async (shas) => {
      const found = new Map<string, string>();
      for (const sha of shas) {
        const content = blobs[sha];
        // A sha this estate does not hold is ABSENT, never empty: git answers
        // `<sha> missing` and carries no body, and a fixture that answered ''
        // would make an unreadable object indistinguishable from an empty file.
        if (content !== undefined) found.set(sha, content);
      }
      return answered<ReadonlyMap<string, string>>(found);
    },

    branchTips: async (patterns) => {
      const matched: BranchTip[] = [];
      for (const [branch, sha] of Object.entries(tips)) {
        if (patterns.some((pattern) => matchesRef(pattern, branch))) {
          matched.push({ branch, sha });
        }
      }
      return answered<readonly BranchTip[]>(matched);
    },

    repoRoot: async () =>
      fixture.repoRoot === undefined ? failed<string>() : answered(fixture.repoRoot),

    countBehind: async (ref) => answered<number | null>(behind[ref] ?? null),

    countAhead: async (ref) => {
      const count = fixture.headAhead?.[ref];
      return count === undefined ? failed<number>() : answered(count);
    },

    showFile: async (ref, path) => {
      const content = files[`${ref}:${path}`];
      return content === undefined ? failed<string>() : answered(content);
    },

    isRepository: async () => answered(fixture.isRepository ?? true),

    refState: async (scope) => answered(refState(scope)),

    refStateSync: (scope) => answered(refState(scope)),

    countAheadSync: (branch) => {
      const count = ahead[branch];
      return count === undefined ? failed<number>() : answered(count);
    },

    lastCommitTouching: async (path) => answered(fixture.lastCommits?.[path] ?? ''),

    hashFilesSync: (paths) => {
      const found = new Map<string, string>();
      for (const path of paths) {
        const oid = oids[path];
        // ALL OR NOTHING, matching git: `hash-object --stdin-paths` aborts at
        // the first unreadable path, so a fixture that returned the readable
        // subset would let a caller pass a test the real adapter fails.
        if (oid === undefined) return failed<ReadonlyMap<string, string>>();
        found.set(path, oid);
      }
      return answered<ReadonlyMap<string, string>>(found);
    },

    fileExistsSync: (ref, path) => answered(files[`${ref}:${path}`] !== undefined),

    branchDates: async (patterns) =>
      answered<readonly BranchDate[]>(
        Object.entries(committedAt)
          .filter(([branch]) => patterns.some((pattern) => matchesRef(pattern, branch)))
          .map(([branch, at]) => ({ branch, committedAt: at })),
      ),

    // Derived from `merged` rather than stated separately, so one estate cannot
    // answer the two merge questions differently.
    unmergedBranches: async () =>
      answered<readonly string[]>(remoteBranches.filter((branch) => !merged.has(branch))),

    remoteUrl: async (remote) => {
      const url = remotes[remote];
      return url === undefined ? failed<string>() : answered(url);
    },

    commitsSync: (dir, range, max) =>
      answered<readonly CommitLine[]>((commits[`${dir}\0${range}`] ?? []).slice(0, max)),

    commitSubjects: async (range) =>
      failing.has('commitSubjects')
        ? failed<readonly CommitSubject[]>()
        : answered<readonly CommitSubject[]>(commitSubjects[range] ?? []),

    firstParentCommits: async (range) =>
      failing.has('firstParentCommits')
        ? failed<readonly FirstParentCommit[]>()
        : answered<readonly FirstParentCommit[]>(firstParentCommitLists[range] ?? []),

    planAdditions: async (_ref, dir) => {
      if (failing.has('planAdditions')) return failed<ReadonlyMap<string, string>>();
      const prefix = dir.endsWith('/') ? dir : `${dir}/`;
      return answered<ReadonlyMap<string, string>>(
        new Map(Object.entries(additions).filter(([path]) => path.startsWith(prefix))),
      );
    },

    planAuthors: async (_ref, dir) => {
      if (failing.has('planAuthors')) return failed<ReadonlyMap<string, string>>();
      const prefix = dir.endsWith('/') ? dir : `${dir}/`;
      return answered<ReadonlyMap<string, string>>(
        new Map(Object.entries(authors).filter(([path]) => path.startsWith(prefix))),
      );
    },

    branchPlanAuthors: async (base, tip, dir) => {
      if (failing.has('branchPlanAuthors')) return failed<ReadonlyMap<string, string>>();
      const prefix = dir.endsWith('/') ? dir : `${dir}/`;
      return answered<ReadonlyMap<string, string>>(
        new Map(Object.entries(branchAuthors[`${base}..${tip}`] ?? {}).filter(([path]) => path.startsWith(prefix))),
      );
    },

    firstParentAddition: async (ref, path) =>
      answered((fixture.firstParentAdditions ?? {})[`${ref}:${path}`] ?? ''),

    mergeSubjects: async (_ref, max) =>
      failing.has('mergeSubjects')
        ? failed<readonly MergeCommit[]>()
        : answered<readonly MergeCommit[]>(merges.slice(0, max)),

    contains: async (ancestor, descendant) =>
      failing.has('contains')
        ? failed<Containment>()
        : answered<Containment>(ancestry[`${ancestor} ${descendant}`] ?? 'unknown'),

    containsMany: async (pairs) =>
      failing.has('containsMany')
        ? failed<readonly Containment[]>()
        : answered<readonly Containment[]>(
            pairs.map((p) => ancestry[`${p.ancestor} ${p.descendant}`] ?? 'unknown'),
          ),

    remoteHead: async (branch): Promise<PortResult<RemoteHeadAnswer>> =>
      unknownRemoteHead.has(branch)
        ? answered<RemoteHeadAnswer>('unknown')
        : answered<RemoteHeadAnswer>(remoteBranchSet.has(branch) ? 'present' : 'absent'),

    tagsContaining: async (sha) => answered(fixture.tagsContaining?.[sha] ?? []),

    tagDate: async (tag) => {
      const date = fixture.tagDates?.[tag];
      return date === undefined ? failed<string>() : answered(date);
    },

    releaseTagsMerged: async (ref) => answered(fixture.releaseTagsMerged?.[ref] ?? []),

    fetchRemoteHead: async (branch): Promise<PortResult<RemoteHeadAnswer>> =>
      unknownRemoteHead.has(branch)
        ? answered<RemoteHeadAnswer>('unknown')
        : answered<RemoteHeadAnswer>(remoteBranchSet.has(branch) ? 'present' : 'absent'),

    firstParentLine: async (sha, max) => {
      const line = fixture.firstParentLine ?? [];
      const at = line.indexOf(sha);
      return at === -1 ? failed<readonly string[]>() : answered<readonly string[]>(line.slice(at, at + max));
    },

    remoteTips: async (): Promise<PortResult<RemoteTipsReading>> => {
      return answered<RemoteTipsReading>({ tips: { ...(fixture.remoteTips ?? {}) } });
    },

    remoteSha: async (branch): Promise<PortResult<RemoteShaReading>> => {
      const tip = fixture.remoteTips?.[branch];
      return answered<RemoteShaReading>(tip === undefined ? 'unknown' : { sha: tip });
    },

    remoteTip: async (branch, pushedSha): Promise<PortResult<RemoteTipReading>> => {
      const tip = fixture.remoteTips?.[branch];
      if (tip === undefined) return answered<RemoteTipReading>('unknown');
      return answered<RemoteTipReading>(tip === pushedSha ? 'pushed' : 'other');
    },
  };
};
