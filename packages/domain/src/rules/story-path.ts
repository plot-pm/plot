const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const normalDir = (dir: string): string => dir.replace(/^\.\//, '').replace(/\/+$/, '');

/**
 * Whether a repository path names an archived story file: exactly
 * `<storyDir>/archived/<slug>/STORY-<name>.md`.
 *
 * @param relPath - the file's path relative to the repository root, with `/` separators.
 * @param storyDir - the declared story directory, relative to the repository root;
 *   a leading `./` and a trailing `/` are ignored.
 * @returns `true` for a file one directory below `<storyDir>/archived/`; `false`
 *   for every other path, including a `STORY-*.md` at another depth or under an
 *   `archived` directory anywhere else (`<storyDir>/x/archived/STORY-x.md`).
 */
export const isArchivedStoryPath = (relPath: string, storyDir: string): boolean =>
  new RegExp(`^${escaped(normalDir(storyDir))}/archived/[^/]+/STORY-[^/]+\\.md$`).test(relPath);

/**
 * Whether a repository path names a live story file: exactly
 * `<storyDir>/<slug>/STORY-<name>.md` with `<slug>` not `archived`. The shape is
 * the archived shape one directory up, decided by `isArchivedStoryPath`.
 *
 * @param relPath - the file's path relative to the repository root, with `/` separators.
 * @param storyDir - the declared story directory, relative to the repository root.
 * @returns `true` for a file one directory below `<storyDir>/` outside `archived/`;
 *   `false` for every other path.
 */
export const isLiveStoryPath = (relPath: string, storyDir: string): boolean => {
  const dir = normalDir(storyDir);
  if (!relPath.startsWith(`${dir}/`)) return false;
  const rest = relPath.slice(dir.length + 1);
  return !rest.startsWith('archived/') && isArchivedStoryPath(`${dir}/archived/${rest}`, dir);
};
