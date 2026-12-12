import { answered, type PortResult, type Refs } from '@plot-pm/domain';

/**
 * Holds `Refs.recordCommit` answers for the life of the process.
 *
 * An answer is held per file, field and the commit the asked ref resolved to,
 * within one generation: the `origin/<main>` commit {@link RecordCommitMemo.build}
 * read last. A build that reads another commit, or reads none, drops every held
 * answer. A failed read is never held, and `Refs.recordCommit` stays the one
 * reader of the record.
 */
export interface RecordCommitMemo {
  /**
   * Starts a build at `origin/<defaultBranch>` and drops every held answer
   * where it names another commit than the last build read, or none.
   *
   * @param refs - the ref reader.
   * @param defaultBranch - the default branch's name, without `origin/`.
   * @param tip - the commit `origin/<defaultBranch>^{commit}` resolved to in
   *   this build, or `null` where it did not resolve; read from `refs` where
   *   omitted.
   */
  build(refs: Refs, defaultBranch: string, tip?: string | null): Promise<void>;
  /**
   * Answers `Refs.recordCommit(file, field, ref)` from a held answer where one
   * exists for the commit `ref` resolves to, and asks otherwise. Each ref is
   * resolved at most once per build, and `origin/<defaultBranch>` not at all.
   *
   * @param refs - the ref reader.
   * @param file - the file to read, relative to the repository root.
   * @param field - the record's field name.
   * @param ref - the revision whose history is read.
   * @returns what `Refs.recordCommit` answered, now or for an earlier build.
   */
  recordCommit(refs: Refs, file: string, field: string, ref: string): Promise<PortResult<string | null>>;
}

/**
 * Creates an empty {@link RecordCommitMemo}.
 *
 * @returns the memo.
 */
export const recordCommitMemo = (): RecordCommitMemo => {
  let main: string | null = null;
  const held = new Map<string, string | null>();
  /** The commit each ref resolved to in the current build. */
  let commits = new Map<string, string>();
  const commitOf = async (refs: Refs, ref: string): Promise<string | null> => {
    const known = commits.get(ref);
    if (known !== undefined) return known;
    const read = await refs.resolve(`${ref}^{commit}`);
    if (!read.ok || read.value.trim() === '') return null;
    commits.set(ref, read.value.trim());
    return read.value.trim();
  };
  return {
    build: async (refs, defaultBranch, tip) => {
      commits = new Map();
      const sha = tip === undefined ? await commitOf(refs, `origin/${defaultBranch}`) : tip;
      if (sha !== main || sha === null) held.clear();
      main = sha;
      if (sha !== null) commits.set(`origin/${defaultBranch}`, sha);
    },
    recordCommit: async (refs, file, field, ref) => {
      if (main === null) return refs.recordCommit(file, field, ref);
      const commit = await commitOf(refs, ref);
      if (commit === null) return refs.recordCommit(file, field, ref);
      const key = `${file}\0${field}\0${commit}`;
      if (held.has(key)) return answered(held.get(key) ?? null);
      const found = await refs.recordCommit(file, field, ref);
      if (found.ok) held.set(key, found.value);
      return found;
    },
  };
};
