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
   * Reads `origin/<defaultBranch>` for this build and drops every held answer
   * where it names another commit than the last build read.
   *
   * @param refs - the ref reader.
   * @param defaultBranch - the default branch's name, without `origin/`.
   */
  build(refs: Refs, defaultBranch: string): Promise<void>;
  /**
   * Answers `Refs.recordCommit(file, field, ref)` from a held answer where one
   * exists for the commit `ref` resolves to, and asks otherwise.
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
  return {
    build: async (refs, defaultBranch) => {
      const tip = await refs.resolve(`origin/${defaultBranch}^{commit}`);
      const sha = tip.ok && tip.value.trim() !== '' ? tip.value.trim() : null;
      if (sha !== main || sha === null) held.clear();
      main = sha;
    },
    recordCommit: async (refs, file, field, ref) => {
      if (main === null) return refs.recordCommit(file, field, ref);
      const tip = await refs.resolve(`${ref}^{commit}`);
      if (!tip.ok || tip.value.trim() === '') return refs.recordCommit(file, field, ref);
      const key = `${file}\0${field}\0${tip.value.trim()}`;
      if (held.has(key)) return answered(held.get(key) ?? null);
      const found = await refs.recordCommit(file, field, ref);
      if (found.ok) held.set(key, found.value);
      return found;
    },
  };
};
