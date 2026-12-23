import type { PortResult } from '../port-result.ts';
import type { PulsePlan } from '../entities/fleet.ts';
import type { RemoteTipReading } from '../rules/checks-verdict.ts';

/** What one plan walk read: every plan that names a branch, and the revision it read them from. */
export interface Pulse {
  /** Each plan that names at least one branch, with its slices and their branches. */
  plans: PulsePlan[];
  /** The short commit of the revision the walk read the plans from, or `'unknown'`; absent where the reader does not say. */
  read_ref?: string;
}

/**
 * Whether a branch's work is on the default branch.
 *
 * Three values, never a boolean. A scan that could not fetch reads merged
 * branches as open, and `unknown` is what keeps that from being reported as a
 * claim about the branch.
 */
export type MergeStatus = 'merged' | 'not-merged' | 'unknown';

/**
 * One entry of a tree listing — a blob, with the mode that says what it is.
 *
 * The mode is carried rather than filtered out because a symlink and a file
 * are both blobs to git, and telling them apart is the caller's question: a
 * `120000` entry holds its target's PATH as its content, so a reader that
 * parsed one would be handed a line of text where a file should be.
 */
export interface TreeBlob {
  /** The six-digit git mode — `100644`, `100755`, `120000`. */
  mode: string;
  /** The blob's object name. */
  sha: string;
  /** The path, relative to the repository root. */
  path: string;
}

/**
 * One hunk of a line-level diff, read with no context lines.
 */
export interface DiffHunk {
  /** The nearest unindented line above the hunk, as git prints it after the second `@@`; `''` where none. */
  section: string;
  /** The lines the hunk removed, without their leading `-`. */
  removed: readonly string[];
  /** The lines the hunk added, without their leading `+`. */
  added: readonly string[];
}

/**
 * One file a commit changed against its merge base, at line level.
 *
 * `other` covers every change that is not a plain add, modify or delete: a
 * mode change, a type change, a binary file. A caller reads it as a change it
 * cannot judge by lines.
 */
export interface FileChange {
  /** The path, relative to the repository root. */
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'other';
  hunks: readonly DiffHunk[];
}

/**
 * One path the index holds staged against `HEAD`, with the status that says
 * what changed.
 *
 * The status travels WITH the path rather than being filtered out before the
 * caller sees it, for {@link TreeBlob}'s reason: a deleted path and an added
 * one are both "staged", and telling them apart is the caller's question. A
 * rename carries the path alone — its NEW path, because a bundle-commit rule
 * cares what the index will hold after the commit, not what it held before.
 */
export interface StagedPath {
  /** `added`, `modified`, or `renamed`. A delete never appears here. */
  status: 'added' | 'modified' | 'renamed';
  /** The path, relative to the repository root — the new path for a rename. */
  path: string;
  /** The path a rename left, relative to the repository root. Set only on `renamed`. */
  from?: string;
}

/**
 * One path the index holds staged against `HEAD`, with the mode each side
 * holds. Unlike {@link StagedPath}, a deletion is carried.
 */
export interface StagedEntry {
  /** `added` (a copy included), `modified` (a type change included), `renamed`, or `deleted`. */
  status: 'added' | 'modified' | 'renamed' | 'deleted';
  /** The path, relative to the repository root — the new path for a rename. */
  path: string;
  /** The path a rename left, relative to the repository root. Set only on `renamed`. */
  from?: string;
  /** The six-digit mode in `HEAD`, `000000` for an addition. */
  headMode: string;
  /** The six-digit mode in the index, `000000` for a deletion. */
  indexMode: string;
  /** The object name the index holds at the path, all zeros for a deletion. */
  indexSha: string;
}

/** The mode and object name a revision holds at one path. */
export interface TreeEntry {
  /** The six-digit git mode. */
  mode: string;
  /** The object name. */
  sha: string;
}

/** A branch and the commit its tip points at. */
export interface BranchTip {
  /** The branch name, without a remote prefix. */
  branch: string;
  /** The commit the tip resolves to. */
  sha: string;
}

/**
 * Whether a branch's remote-tracking ref existed at the last fetch.
 *
 * Three values, never a boolean: `unknown` is a call that failed, and it
 * proves neither presence nor absence — the caller that asks at hand-over time
 * must not read a failed call as `absent` and offer branch work nobody could
 * verify is finished.
 */
export type RemoteHeadAnswer = 'present' | 'absent' | 'unknown';

/**
 * What {@link Refs.remoteSha} read: the commit a remote branch points at, or
 * `unknown` where the read could not say.
 */
export type RemoteShaReading = { readonly sha: string } | 'unknown';

/**
 * What {@link Refs.remoteTips} read: the tip of the default branch and of every
 * `sprint/*` branch on the remote, keyed by branch name without `refs/heads/`,
 * or `unknown` where the read could not say.
 */
export type RemoteTipsReading = { readonly tips: Readonly<Record<string, string>> } | 'unknown';

/** One ref and the object it points at, as a signal reads the pair. */
export interface RefState {
  /** The full ref name, such as `refs/remotes/origin/main`. */
  ref: string;
  /** The object the ref resolves to. */
  sha: string;
  /** True on the one local branch the checkout has attached; absent on every other ref and on a detached HEAD. */
  head?: true;
}

/** A branch and when its tip was committed. */
export interface BranchDate {
  /** The branch name, without a remote prefix. */
  branch: string;
  /** The tip's committer date, as epoch seconds. */
  committedAt: number;
}

/** One commit, as a short log line reports it. */
export interface CommitLine {
  /** The abbreviated object name. */
  sha: string;
  /** The subject line. */
  subject: string;
}

/**
 * One commit, as {@link Refs.commitSubjects} reports it — carrying what the
 * claim vocabulary needs and no classification of it.
 *
 * **STRUCTURALLY A {@link CommitReading} WITH A TIME ADDED**, so a caller may
 * hand this array straight to `realCommits`/`isEmptyClaim` without mapping it.
 */
export interface CommitSubject {
  /** The commit's committer time, epoch milliseconds. */
  at: number;
  /** The commit's subject line. */
  subject: string;
  /** The commit's tree id. */
  tree: string;
  /**
   * The tree id of the commit's first parent, or `null` where the commit has
   * no parent or the parent's tree could not be read.
   */
  parentTree: string | null;
}

/**
 * One commit on a range's first-parent line, as {@link Refs.firstParentCommits}
 * reports it.
 */
export interface FirstParentCommit {
  /** The full object name. */
  sha: string;
  /** The commit's tree id. */
  tree: string;
  /** The commit's subject line; may contain `|`. */
  subject: string;
  /**
   * Whether the commit is a merge whose second parent lies outside the range,
   * on the range's excluded side. Such a merge carries the excluded side's
   * content and no commit of the range's own.
   */
  forward: boolean;
}

/** One merge commit, as a merges walk reports it. */
export interface MergeCommit {
  /** The full object name. */
  sha: string;
  /** The subject line, unparsed. */
  subject: string;
}

/**
 * Whether one commit is contained in another.
 *
 * Three values, never a boolean: `unknown` is a test git could not run, and it
 * proves nothing in either direction.
 */
export type Containment = 'yes' | 'no' | 'unknown';

/**
 * Which refs a state reading covers.
 *
 * `remote` is `origin` alone rather than every remote, because that is the
 * remote Plot derives branch state from — a fork's second remote moves for
 * reasons no Plot answer depends on, and hashing it would report an estate
 * change that changes nothing.
 */
export type RefScope = 'local' | 'remote' | 'both';

/**
 * Reads git refs — the DERIVED source of truth about branches.
 *
 * Every answer here comes from refs rather than from the host: a ref is local
 * evidence, so it survives an unreachable host, and it is why `Refs` and
 * `Host` are separate ports rather than one.
 */
export interface Refs {
  /**
   * Names the repository's default branch.
   *
   * @returns the branch name, such as `main`.
   */
  defaultBranch(): Promise<PortResult<string>>;

  /**
   * Lists the branches the repository holds.
   *
   * @param remote - when true, list `origin/*` rather than local branches.
   * @returns the branch names, without their remote prefix.
   */
  listBranches(remote: boolean): Promise<PortResult<readonly string[]>>;

  /**
   * Whether a branch is an ancestor of the default branch.
   *
   * Ancestry alone never clears a squash-merged branch — the rewrite leaves it
   * permanently ahead of the default branch — so a `not-merged` answer here is
   * evidence and not a verdict.
   *
   * @param branch - the branch to test.
   * @returns `merged`, `not-merged`, or `unknown` when the refs cannot be read.
   */
  isMergedByAncestry(branch: string): Promise<PortResult<MergeStatus>>;

  /**
   * Resolves a ref to its commit sha.
   *
   * @param ref - any revision git accepts.
   * @returns the full sha.
   */
  resolve(ref: string): Promise<PortResult<string>>;

  /**
   * The commit a checkout's `HEAD` names.
   *
   * @param dir - a directory inside the checkout to read; another tree of the
   *   repository included.
   * @returns the full sha; `unaskable` where `dir` lies in no repository;
   *   `failed` where `HEAD` names no commit.
   */
  headOf(dir: string): Promise<PortResult<string>>;

  /**
   * One git configuration value, as the repository reads it: its own setting,
   * then the user's and the system's.
   *
   * @param key - the configuration key, such as `user.name`.
   * @returns the value; `null` where no level sets the key; `unaskable` where
   *   the directory lies in no repository; `failed` where git could not read
   *   the configuration.
   */
  configValue(key: string): Promise<PortResult<string | null>>;

  /**
   * The best common ancestor of two revisions.
   *
   * **NOT {@link Refs.contains} or {@link Refs.isMergedByAncestry}.** Both of
   * those answer an ancestry TEST — `yes`/`no`/`unknown` or
   * `merged`/`not-merged`/`unknown` — by running `merge-base --is-ancestor`
   * and reading its exit code. Neither can hand back the merge-base commit
   * ITSELF, which a caller needs when the question is not "is A an ancestor
   * of B" but "what did this branch look like before it diverged".
   *
   * @param a - the first revision.
   * @param b - the second revision.
   * @param more - further revisions. `git merge-base A B C` answers the best
   *   common ancestor of `A` and a merge of `B` and `C`, which is the base a
   *   merge commit of `B` and `C` will have against `A`.
   * @returns the merge base's full sha; a failed result where the revisions
   *   share no history or either cannot be resolved.
   */
  mergeBase(a: string, b: string, ...more: readonly string[]): Promise<PortResult<string>>;

  /**
   * The mode and object name each path holds at a revision, in ONE read.
   *
   * A path the revision does not hold answers `null`, and that is a resolved
   * answer: a failed read fails the whole result instead, so a caller never
   * reads an unreadable revision as "holds nothing".
   *
   * @param ref - the revision to read.
   * @param paths - the paths, relative to the repository root.
   * @returns each requested path with its entry, or `null` where the revision
   *   does not hold it as a blob; a failed result where the revision cannot
   *   be read.
   */
  entriesAt(
    ref: string,
    paths: readonly string[],
  ): Promise<PortResult<Readonly<Record<string, TreeEntry | null>>>>;

  /**
   * Lists the files a branch changed against the default branch.
   *
   * @param branch - the branch to read.
   * @param against - the default branch's name, such as `main`, or a full object id naming the base commit. Absent, the
   *   adapter resolves it from `origin/HEAD`, which a checkout that fetched
   *   branches by refspec never sets.
   * @returns the paths, relative to the repository root.
   */
  changedFiles(branch: string, against?: string): Promise<PortResult<readonly string[]>>;

  /**
   * Reads what a commit changed since it left the default branch, at line level.
   *
   * The diff is `origin/<default>...<sha>` (three dots): the commit's changes
   * from its merge base, not the commits main gained since. The commit is
   * named by object id, never by a branch that can be force-pushed. Renames
   * read as a delete and an add.
   *
   * @param sha - the commit to read.
   * @returns the changed files; empty where the commit changed nothing against
   *   its merge base. A failed result where git cannot compute the diff,
   *   including a commit this checkout does not hold.
   */
  headChanges(sha: string): Promise<PortResult<readonly FileChange[]>>;

  /**
   * Lists the paths that would conflict if `branch` merged into `base`.
   *
   * `git merge-tree --write-tree` computes the merge in git's object database
   * and touches no worktree or index.
   *
   * @param base - the revision merged into, such as `origin/main`.
   * @param branch - the revision merged, such as `origin/feature/x`.
   * @returns the conflicting paths, sorted and without duplicates; empty
   *   where the merge is clean. A failed result where git cannot compute the
   *   merge, a git older than 2.38 included.
   */
  conflictPaths(base: string, branch: string): Promise<PortResult<readonly string[]>>;

  /**
   * Lists the paths the working tree changes against HEAD: modified, staged,
   * and untracked files. A renamed file is listed by its new path.
   *
   * @returns the paths, relative to the repository root.
   */
  workingChanges(): Promise<PortResult<readonly string[]>>;

  /**
   * Lists the paths the INDEX holds staged against `HEAD`, each with its
   * status.
   *
   * NOT {@link workingChanges}: that answers the working tree against `HEAD`
   * and reports a renamed file by its new path alone, with no way to tell an
   * add from a modify or either from a delete. A commit gate reads what the
   * commit about to be made will CONTAIN, which is the index, and needs the
   * status to never refuse a staged delete — "removing a generated path is
   * never the defect this gate exists for" — while still catching a rename
   * that lands a path it must refuse.
   *
   * A deleted path never appears in the answer: deletion is not a status this
   * type can carry, because no caller of this operation has needed to refuse
   * one.
   *
   * @returns each staged path with its status, relative to the repository root.
   */
  stagedPaths(): Promise<PortResult<readonly StagedPath[]>>;

  /**
   * Lists every path the index holds staged against `HEAD`, deletions
   * included, with the mode `HEAD` and the index hold for it. Rename
   * detection runs at git's default similarity, so a delete and an add below
   * it arrive as two entries.
   *
   * @returns each staged entry, relative to the repository root, in git's order.
   */
  stagedEntries(): Promise<PortResult<readonly StagedEntry[]>>;

  /**
   * Lists the untracked files `git add` would stage, honouring `.gitignore`.
   *
   * NOT {@link workingChanges}: that merges modified, staged and untracked
   * paths with no status, so a new file cannot be told from a tracked file
   * already modified. A commit gate that reads what a chained `git add` in the
   * same command would add needs only the new files.
   *
   * @param pathspec - a pathspec relative to the working directory, or `null`
   *   for every untracked file in the tree.
   * @returns the paths, relative to the repository root.
   */
  untrackedPaths(pathspec: string | null): Promise<PortResult<readonly string[]>>;

  /**
   * The working directory relative to the repository root.
   *
   * @returns the path with a trailing `/`, or `''` at the root.
   */
  showPrefix(): Promise<PortResult<string>>;

  /**
   * The checked-out branch's name.
   *
   * @returns the name, `HEAD` on a detached head, or a failure where no git answers.
   */
  currentBranch(): Promise<PortResult<string>>;

  /**
   * Whether the checkout is a linked worktree: its git directory differs from
   * the common directory every worktree shares. A main checkout, a submodule
   * and a repository whose git directory is not named `.git` answer `false`.
   *
   * @returns whether the git directory and the common directory differ.
   */
  linkedWorktree(): Promise<PortResult<boolean>>;

  /**
   * Lists the tracked files under the pathspecs that contain a fixed string.
   *
   * @param term - the text to find, matched literally.
   * @param globs - path globs to search under; `*` within one segment, `**` across.
   * @returns the matching paths, relative to the repository root; empty when none match.
   */
  filesNaming(term: string, globs: readonly string[]): Promise<PortResult<readonly string[]>>;

  /**
   * Lists the paths whose `merge` attribute is unset (`-merge` in
   * `.gitattributes`), which this estate uses to mark generated files.
   *
   * @param paths - the paths to test.
   * @returns the subset with `merge` unset.
   */
  mergeUnset(paths: readonly string[]): Promise<PortResult<readonly string[]>>;

  /**
   * Lists the files ONE COMMIT changed against its first parent.
   *
   * THE MERGE COMMIT, NOT THE BRANCH, and that is the whole reason this sits
   * beside {@link changedFiles} rather than being expressed through it. A
   * squash-merged branch loses its ref at merge — measured on both slices that
   * shipped empty on 2026-09-08 — so `origin/main...branch` cannot run for the
   * population this question is asked about. The merge commit survives.
   *
   * @param sha - the commit to read; any revision git accepts.
   * @param options - `noRenames` turns rename detection off, so a moved file
   *   lists both its old and its new path. Absent, git's default detection
   *   lists only the destination.
   * @returns the paths it changed, relative to the repository root. An empty
   *   list is an ANSWER: a commit that changed nothing. A commit that cannot be
   *   read is a failed result, never an empty one.
   */
  commitFiles(sha: string, options?: { noRenames?: boolean }): Promise<PortResult<readonly string[]>>;

  /**
   * The newest first-parent commit on the default branch whose diff ADDS a
   * filled value to a record field of a file.
   *
   * THE COMMIT THAT WROTE THE VALUE, not the newest commit touching the file.
   * A plan's `Delivered:` line outlives the commit that filled it, and later
   * edits to the file (a note, an annotation) would move a "newest touching"
   * answer forward with each one. A pin built on this answer stays on the
   * commit that delivered.
   *
   * A filled value is a non-empty one: the template's `<!-- YYYY-MM-DD -->`
   * placeholder and a bare `- **Field:**` do not count.
   *
   * @param file - the file to read, relative to the repository root.
   * @param field - the record's field name, as the file spells it, such as `Delivered`.
   * @param ref - the revision whose history is read, such as `origin/main`; a full
   *   object id reads that commit's history whatever the branch does afterwards.
   * @returns the commit's sha, or `null` when no commit on `ref` added a filled value — an ANSWER. A history that could not be read is a
   *   failed result, never `null`.
   */
  recordCommit(file: string, field: string, ref: string): Promise<PortResult<string | null>>;

  /**
   * Reads the fleet's whole state in one pass.
   *
   * The expensive operation on this port, and deliberately one call: the scan
   * derives every plan's slice verdicts together, and asking per plan would
   * re-walk the same refs once per plan.
   *
   * Reads git only: it asks the host about no pull request, so every branch
   * reading carries no PR state and the reading's `host` is `unasked`.
   *
   * @returns the pulse, as the scan derives it from git alone.
   */
  pulse(): Promise<PortResult<Pulse>>;


  /**
   * Lists the blobs a tree holds beneath a path.
   *
   * Returns the MODE and the SHA alongside each path, because both are answers
   * the same listing already carries and asking for them separately would cost
   * a second read per entry. The mode separates a file from the symlink
   * pointing at it; the sha is what {@link readBlobs} is given.
   *
   * @param ref - the revision to list at.
   * @param dir - the path to list beneath, relative to the repository root.
   * @returns the blobs, or a failure when the ref cannot be read.
   */
  listBlobs(ref: string, dir: string): Promise<PortResult<readonly TreeBlob[]>>;

  /**
   * Reads many blobs by object name, in ONE read.
   *
   * Batched deliberately, and the batch is the contract rather than an
   * optimisation of it: a git call costs ~55 ms of process spawn regardless of
   * how little work it does, so a per-object implementation of this signature
   * would cost that once per blob. Measured on this repository 2026-08-27:
   * ~1.5 s for a per-file loop against 0.011 s for one batch, 136x apart.
   *
   * A sha the repository does not hold is simply absent from the map — a
   * missing object is a reading, not a failure of the call.
   *
   * @param shas - the object names to read.
   * @returns each readable blob's content, keyed by its sha.
   */
  readBlobs(shas: readonly string[]): Promise<PortResult<ReadonlyMap<string, string>>>;

  /**
   * Lists remote-tracking branches matching ref patterns, with their tip shas.
   *
   * The tip comes back in the SAME listing as the name because it is free
   * there, and it is what lets a caller skip work when no branch has moved.
   *
   * @param patterns - full ref patterns, such as `refs/remotes/origin/idea/*`.
   * @returns the branches, without their `origin/` prefix.
   */
  branchTips(patterns: readonly string[]): Promise<PortResult<readonly BranchTip[]>>;

  /**
   * Names the repository this ref reader is reading.
   *
   * Answers where git resolved to, which need not be where the caller pointed
   * it: git searches UPWARDS from a directory, so a plans directory nested in
   * an unrelated checkout resolves to that checkout. A caller comparing this
   * against its own root is asking whether it is reading the repository it
   * meant to.
   *
   * @returns the repository's top-level path.
   */
  repoRoot(): Promise<PortResult<string>>;

  /**
   * How many commits the checkout's HEAD is behind a ref.
   *
   * `null` where the question has no answer rather than a count, and the
   * distinction is the whole of it: a detached HEAD parked at the ref's tip
   * reports 0 commits behind, which is indistinguishable from a current
   * branch. So HEAD is tested for being a branch FIRST, and the count is taken
   * only once the question is known to be answerable.
   *
   * @param ref - the revision to measure against.
   * @returns the count, or null where HEAD is not a branch.
   */
  countBehind(ref: string): Promise<PortResult<number | null>>;

  /**
   * How many commits the checkout's HEAD holds that a ref does not.
   *
   * `git rev-list --count <ref>..HEAD`, which equals the count from the
   * merge base of the two to HEAD.
   *
   * @param ref - the revision to measure from, such as `origin/main`.
   * @returns the count; a failed result where either revision cannot be read.
   */
  countAhead(ref: string): Promise<PortResult<number>>;

  /**
   * Reads a file's content at a ref, without checking it out.
   *
   * A phase read from `origin/<main>` is the gate `plot-phase-gate.sh` applies,
   * and it is a different question from the working tree's copy: an approval
   * nobody else can see is not one.
   *
   * @param ref - the revision to read at.
   * @param path - the file's path, relative to the repository root.
   * @returns the file's content.
   */
  showFile(ref: string, path: string): Promise<PortResult<string>>;

  /**
   * Whether git can be asked about this directory at all.
   *
   * A caller standing in a plain directory has no refs, no worktrees and no
   * remote — an ordinary case here, because every unit test builds one. It is a
   * different answer from *the repository could not be read*: the first says
   * there is nothing to ask, the second that the asking failed.
   *
   * @returns true where a git directory resolves.
   */
  isRepository(): Promise<PortResult<boolean>>;

  /**
   * Every ref and the object it points at.
   *
   * The SHA rather than the ref name, because a branch force-pushed between
   * two readings keeps its name and is a different estate. A caller comparing
   * two of these is asking whether anything moved.
   *
   * @param scope - which refs to read: local heads, remotes, or both.
   * @returns each ref with its object name, in git's order.
   */
  refState(scope: RefScope): Promise<PortResult<readonly RefState[]>>;

  /**
   * Every ref and its object, read on the CALLING THREAD.
   *
   * The synchronous twin, for the signals that gate a monitor's own cache and
   * are called from a synchronous pulse. The measurement that licenses it:
   * 275 refs in 0.007 s on this repository.
   *
   * @param scope - which refs to read.
   * @returns each ref with its object name.
   */
  refStateSync(scope: RefScope): PortResult<readonly RefState[]>;

  /**
   * How many commits a local branch holds that its remote does not.
   *
   * `refs/remotes/origin/<branch>..refs/heads/<branch>`, both endpoints named
   * explicitly. A branch with no local ref, no upstream, or an unreadable ref
   * database is a failed reading rather than a zero one — the two differ in
   * exactly the direction a caller renders, and zero reads as *nothing to
   * push*.
   *
   * @param branch - the branch to measure.
   * @returns the count.
   */
  countAheadSync(branch: string): PortResult<number>;

  /**
   * Hashes files as git objects, in ONE call.
   *
   * `hash-object --stdin-paths`, and the batch is the contract: 164 plans in
   * 0.014 s measured, against a spawn per file. It ABORTS at the first
   * unreadable path having already printed the oids before it, so a partial
   * answer is a failure of the call and never a short list a caller could
   * mistake for a complete one.
   *
   * @param paths - the paths to hash, relative to the repository root.
   * @returns each path's object name, keyed by the path as given.
   */
  hashFilesSync(paths: readonly string[]): PortResult<ReadonlyMap<string, string>>;

  /**
   * The newest commit on `HEAD` that changed a path.
   *
   * @param path - the path, relative to the repository root.
   * @returns the full sha; `''` where no commit on `HEAD` changed the path.
   */
  lastCommitTouching(path: string): Promise<PortResult<string>>;

  /**
   * Whether a ref holds an object at a path.
   *
   * `cat-file -e`, which answers without reading the content — the question is
   * presence, and a caller that fetched the blob to find out would pay for
   * bytes it discards.
   *
   * @param ref - the revision to look in.
   * @param path - the path, relative to the repository root.
   * @returns true where the object is there.
   */
  fileExistsSync(ref: string, path: string): PortResult<boolean>;

  /**
   * Lists remote branches with the date their tips were committed.
   *
   * The date arrives in the SAME listing as the name because it is free there,
   * which is the reason this is not two calls.
   *
   * @param patterns - full ref patterns, such as `refs/remotes/origin`.
   * @returns each branch with its tip's committer date.
   */
  branchDates(patterns: readonly string[]): Promise<PortResult<readonly BranchDate[]>>;

  /**
   * Lists the remote branches NOT merged into a ref.
   *
   * Ancestry, so a squash-merged branch reports unmerged here — the same
   * evidence {@link Refs.isMergedByAncestry} carries, and for the same reason
   * it is evidence rather than a verdict.
   *
   * @param ref - the revision to test against.
   * @returns the branch names, without their remote prefix.
   */
  unmergedBranches(ref: string): Promise<PortResult<readonly string[]>>;

  /**
   * The URL a remote fetches from.
   *
   * @param remote - the remote's name, such as `origin`.
   * @returns the configured URL.
   */
  remoteUrl(remote: string): Promise<PortResult<string>>;

  /**
   * The most recent commits in a range, newest first.
   *
   * Merges are excluded: a briefing wants what was written, and a merge commit
   * names no work of its own.
   *
   * @param dir - the checkout to read, absolute; its own refs, not the board's.
   * @param range - any range git accepts, such as `main..HEAD`.
   * @param max - how many commits to read at most.
   * @returns the commits, newest first.
   */
  commitsSync(dir: string, range: string, max: number): PortResult<readonly CommitLine[]>;

  /**
   * Every commit in a range, with its time, subject, tree and first parent's
   * tree — newest first, merges included.
   *
   * **NOT {@link Refs.commitsSync}.** That method is synchronous, excludes
   * merges, and reports `{ sha, subject }` only — other callers read its
   * `CommitLine` shape, and widening it would change their answer too. This is
   * a second method beside it rather than a wider one.
   *
   * **IT DECIDES NOTHING ABOUT THE COMMITS.** It answers what git recorded;
   * whether a commit is a claim marker is {@link isEmptyClaim}'s question, read
   * through `tree` and `parentTree`.
   *
   * **`parentTree` IS `null`, NOT EMPTY, where the first parent's tree cannot
   * be read** — a root commit, or a boundary this range's walk did not reach.
   * Absent is not false: a caller that read it as empty would count a commit
   * with a missing reading as a claim marker.
   *
   * @param range - any range git accepts, such as `origin/main..origin/<branch>`.
   * @returns the commits, newest first; empty for a range with none. A failed
   *   result for a range git could not read, such as one naming a ref that
   *   does not exist.
   */
  commitSubjects(range: string): Promise<PortResult<readonly CommitSubject[]>>;

  /**
   * Reads the first-parent line of a range, each commit with its tree.
   *
   * @param range - `<excluded>..<tip>`.
   * @returns the tip's first-parent commits inside the range, newest first,
   *   each with its subject; empty for a range with none. A failed result where git could not read
   *   the range.
   */
  firstParentCommits(range: string): Promise<PortResult<readonly FirstParentCommit[]>>;

  /**
   * The commit that first added each file under a directory, on one ref.
   *
   * A renamed file maps to the commit that added its ORIGINAL path, so a
   * retitled file keeps its first age. A file whose rename chain ends in no
   * add inside the walk is absent from the answer.
   *
   * @param ref - the revision to walk, such as `origin/main`.
   * @param dir - the directory, relative to the repository root.
   * @returns each file's repository-relative path to its adding commit.
   */
  planAdditions(ref: string, dir: string): Promise<PortResult<ReadonlyMap<string, string>>>;

  /**
   * The author of the commit that first added each file under a directory, on
   * one ref — the same walk {@link planAdditions} reads, carrying the
   * author's name through instead of the commit's sha.
   *
   * A renamed file maps to the author who added its ORIGINAL path, so a plan
   * edited or retitled by somebody else after it was added keeps its first
   * author. A file whose rename chain ends in no add inside the walk is
   * absent from the answer.
   *
   * @param ref - the revision to walk, such as `origin/main`.
   * @param dir - the directory, relative to the repository root.
   * @returns each file's repository-relative path to its adding commit's
   *   author name, as git's `%an` reports it.
   */
  planAuthors(ref: string, dir: string): Promise<PortResult<ReadonlyMap<string, string>>>;

  /**
   * The author of the commit that added each file under a directory inside
   * one range: the commits `tip` holds and `base` does not.
   *
   * A file renamed inside the range maps to the author who added its original
   * path, as {@link planAuthors} reads it. A file whose adding commit lies
   * outside the range is absent from the answer.
   *
   * @param base - the revision the range excludes, such as `origin/main`.
   * @param tip - the revision the range walks, such as `origin/idea/x`.
   * @param dir - the directory, relative to the repository root.
   * @returns each file's repository-relative path to its adding commit's
   *   author name, as git's `%an` reports it. A failure where either revision
   *   cannot be read.
   */
  branchPlanAuthors(base: string, tip: string, dir: string): Promise<PortResult<ReadonlyMap<string, string>>>;

  /**
   * The newest commit on a ref's first-parent line that added a file.
   *
   * A merge commit is diffed against its first parent, so a file a merged
   * branch added maps to the merge commit, and a squash-merged file maps to
   * the squash commit: in both cases the commit the default branch gained.
   *
   * @param ref - the revision to walk, such as `origin/main`.
   * @param path - the file's path, relative to the repository root.
   * @returns the full sha; `''` where no commit on that line added the path.
   *   A failure where the ref cannot be read.
   */
  firstParentAddition(ref: string, path: string): Promise<PortResult<string>>;

  /**
   * The merge commits on a ref, newest first.
   *
   * @param ref - the revision to walk, such as `origin/main`.
   * @param max - how many merges to read at most.
   * @returns each merge's full hash and subject.
   */
  mergeSubjects(ref: string, max: number): Promise<PortResult<readonly MergeCommit[]>>;

  /**
   * Whether one commit is an ancestor of another.
   *
   * Evidence, not a verdict: the caller decides what containment means.
   *
   * @param ancestor - the commit that may be contained.
   * @param descendant - the commit that may contain it.
   * @returns `yes`, `no`, or `unknown` where git could not answer.
   */
  contains(ancestor: string, descendant: string): Promise<PortResult<Containment>>;

  /**
   * Whether each of many commits is an ancestor of another, in one read.
   *
   * {@link Refs.contains} for a list: the answers are the same three values and
   * the same evidence, and the cost is one read per DISTINCT descendant rather
   * than one process per pair.
   *
   * **A refused repository answers `unknown` for every pair, never `no`.** A
   * shallow repository lacks the history an ancestry walk needs, and a
   * non-empty `refs/replace` rewrites the graph the walk reads; in either, a
   * `no` would be a claim about commits git cannot see. A commit this checkout
   * does not hold answers `unknown` for its own pairs alone.
   *
   * @param pairs - the ancestry questions; each `ancestor` and `descendant`
   *   is a revision git accepts.
   * @returns one answer per pair, in the order given; a failed result where
   *   git could not be asked at all.
   */
  containsMany(
    pairs: ReadonlyArray<{ ancestor: string; descendant: string }>,
  ): Promise<PortResult<readonly Containment[]>>;

  /**
   * A commit and its first-parent ancestors, newest first.
   *
   * Evidence, not a verdict: the caller decides what the line means. A local
   * read of the objects this checkout holds, so a commit not fetched yet fails
   * rather than answering an empty line.
   *
   * @param sha - the commit to start the walk at.
   * @param max - how many commits to read at most, the start included.
   * @returns the full object names, newest first; a failure where git could
   *   not walk from `sha`.
   */
  firstParentLine(sha: string, max: number): Promise<PortResult<readonly string[]>>;

  /**
   * Whether the branch's last-fetched remote-tracking ref,
   * `refs/remotes/origin/<branch>`, exists.
   *
   * **A LOCAL READ, NOT A NETWORK CALL.** The answer is only as current as the
   * last fetch, which the scan makes on its own timer. It reaches neither the
   * remote nor the host, so it spends no host rate limit.
   *
   * @param branch - the branch to ask about, without a remote prefix.
   * @returns `present` where the ref resolves to a commit; `absent` where no
   *   such ref exists; `unknown` where git could not answer.
   */
  remoteHead(branch: string): Promise<PortResult<RemoteHeadAnswer>>;

  /**
   * Lists the `vX.Y.Z` tags containing a commit, sorted by VERSION.
   *
   * **VERSION ORDER, NOT GIT'S OWN.** `git tag --contains` lists in no
   * dependable order, and the release that shipped a commit is the FIRST tag
   * by version among them — a later tag containing the same commit is a later
   * release that happens to still carry it, not the one that shipped it first.
   * A caller sorting this itself would be a second place reimplementing
   * version order.
   *
   * Only tags matching `v<major>.<minor>.<patch>` exactly are returned; any
   * other tag the commit is reachable from is not a release and is excluded.
   *
   * @param sha - the commit to test.
   * @returns the matching tags, oldest version first; empty where none contain
   *   it.
   */
  tagsContaining(sha: string): Promise<PortResult<readonly string[]>>;

  /**
   * The date a tag's commit was made, as `YYYY-MM-DD`.
   *
   * @param tag - the tag name.
   * @returns the committer date; a failure where the tag does not resolve.
   */
  tagDate(tag: string): Promise<PortResult<string>>;

  /**
   * The release tags reachable from a ref, in version order.
   *
   * Only tags matching `v<major>.<minor>.<patch>` exactly are returned.
   *
   * @param ref - the revision whose history is read.
   * @returns the matching tags, oldest version first; empty where none is
   *   reachable; a failure where the ref does not resolve.
   */
  releaseTagsMerged(ref: string): Promise<PortResult<readonly string[]>>;

  /**
   * Whether a branch's tip on the remote still equals a commit, read live.
   *
   * **`git ls-remote`, NOT {@link Refs.remoteHead} or {@link Refs.branchTips}.**
   * Both of those read the LAST-FETCHED `refs/remotes/origin/*`, so after a
   * person pushes on top of the agent's commit (#1199: `0e64fafd` over the
   * agent's `f743e573`) they still report the agent's own tip. This asks the
   * remote directly, which is the only reading that can see a push nobody here
   * has fetched yet.
   *
   * **THE COMPARISON IS EQUALITY, NOT ANCESTRY**, so it carries no
   * `plot-ancestry` declaration: `other` means a DIFFERENT commit sits at the
   * tip, whether or not it descends from the one pushed, and that is itself the
   * fact the loop's CI wait acts on — a settled run for the old tip is not
   * evidence about a tip that moved.
   *
   * @param branch - the branch to ask about, without a remote prefix.
   * @param pushedSha - the commit the caller pushed.
   * @returns `unaskable` from the board's instance (`refs-git.ts` holds no
   *   network call; the loop composes `refs-remote-git.ts` onto it), otherwise
   *   `pushed` where the remote tip still equals it, `other` where a
   *   different commit sits there now, and `unknown` where the read failed or
   *   timed out — never `other` for that case, because a failure to observe is
   *   not evidence the tip moved.
   */
  remoteTip(branch: string, pushedSha: string): Promise<PortResult<RemoteTipReading>>;

  /**
   * Fetches a branch from `origin`, then answers whether origin holds it.
   *
   * `git fetch -q origin <branch>`; where the fetch fails,
   * `git ls-remote --heads origin refs/heads/<branch>`. The order is the one
   * `plot-worker-loop.sh` uses after a rejected claim push. A successful fetch
   * also updates `refs/remotes/origin/<branch>`, so a later
   * {@link Refs.commitSubjects} over it reads what origin holds now.
   *
   * @param branch - the branch to ask about, without a remote prefix.
   * @returns `unaskable` from the board's instance, which holds no network
   *   call; otherwise `present` where the fetch succeeded, `absent` where it
   *   failed and `ls-remote` answered with no such ref, and `unknown` where
   *   neither call answered.
   */
  fetchRemoteHead(branch: string): Promise<PortResult<RemoteHeadAnswer>>;

  /**
   * The commit a branch points at on `origin`, read live.
   *
   * **`git ls-remote origin refs/heads/<branch>`, THE FULL REF MATCHED.** A bare
   * `main` pattern also lists `refs/heads/feature/main`, whose tip says nothing
   * about `main`. This is the one call the default-branch reading makes per
   * refresh, and it asks the remote rather than the last fetch for the reason
   * {@link Refs.remoteTip} does.
   *
   * @param branch - the branch to ask about, without a remote prefix.
   * @returns `unaskable` from the board's instance (`refs-git.ts` holds no
   *   network call; fleetd composes `refs-remote-git.ts` onto it); otherwise the
   *   sha, or `unknown` where the read failed, timed out or found no such
   *   branch.
   */
  remoteSha(branch: string): Promise<PortResult<RemoteShaReading>>;

  /**
   * One `git ls-remote origin refs/heads/<default> 'refs/heads/sprint/*'`: the
   * tip of the default branch and of every `sprint/*` branch. Each listed ref is
   * matched in full (`refs/heads/<default>` or `refs/heads/sprint/…`), so a
   * `feature/<default>` branch is not read as the default branch.
   *
   * @param defaultBranch - the default branch's name, without a remote prefix.
   * @returns `unaskable` from the board's instance; otherwise the tips by branch
   *   name, or `unknown` where the read failed or timed out. `unknown` is not
   *   "no branches".
   */
  remoteTips(defaultBranch: string): Promise<PortResult<RemoteTipsReading>>;

  /**
   * The parents of an in-progress merge, from `MERGE_HEAD`.
   *
   * **ONE LINE PER PARENT, OCTOPUS INCLUDED.** `git rev-parse MERGE_HEAD`
   * resolves only the first line of an octopus merge's `MERGE_HEAD`, which is
   * why this reads the file rather than resolving the ref. `--git-path` finds
   * it worktree-aware, the same way {@link Refs.linkedWorktree} does.
   *
   * `MERGE_HEAD` exists only between a merge that did not fast-forward and the
   * commit that completes it — precisely the window a commit gate runs in.
   *
   * @returns each parent's full sha, oldest first as the file lists them;
   *   empty where no merge is in progress.
   */
  mergeParents(): Promise<PortResult<readonly string[]>>;

  /**
   * The commit a rebase or cherry-pick is replaying, from `REBASE_HEAD` or
   * `CHERRY_PICK_HEAD`.
   *
   * **NOT `am`.** `git am --continue` leaves neither file, so a mailbox apply
   * reads as a plain commit here — the plan's own decision, since it carries
   * no picked commit a gate could compare against.
   *
   * `REBASE_HEAD` exists only between a rebase step that stopped on a conflict
   * and the commit that resolves it; `CHERRY_PICK_HEAD` the same, for a
   * cherry-pick. Both are read the way {@link Refs.mergeParents} reads
   * `MERGE_HEAD`, `--git-path` first so a linked worktree finds its own.
   *
   * @returns the full sha of the commit being replayed; `null` where neither
   *   file exists.
   */
  pickedHead(): Promise<PortResult<string | null>>;

  /**
   * The tree object the index holds, from `git write-tree`.
   *
   * @returns the full sha of the tree a commit made now would carry; a failed
   *   read where the index holds an unresolved conflict.
   */
  indexTree(): Promise<PortResult<string>>;
}
