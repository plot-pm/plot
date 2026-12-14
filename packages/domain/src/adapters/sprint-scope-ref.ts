import { planSlug } from '../rules/auto-dispatch.ts';
import { sprintScope, type SprintScope } from '../rules/sprint-scope.ts';
import { isAnswered } from '../port-result.ts';
import type { Refs } from '../ports/refs.ts';
import type { Scripts } from '../ports/scripts.ts';
import { activeEntriesOf, resolveActiveEntry } from '../workflows/active-sprints.ts';

/** Where a sprint's `active/` directory sits, absent a configured one. */
const DEFAULT_SPRINT_DIR = 'docs/sprints';

/** The filename's own stem, stripped of its path and `.md` extension. */
const slugOf = (path: string): string => {
  const base = path.slice(path.lastIndexOf('/') + 1);
  return base.endsWith('.md') ? base.slice(0, -3) : base;
};

/**
 * Reads the active sprint's commitment from git, never the working tree.
 *
 * Every call re-resolves the `Sprint directory` config key, re-lists the
 * directory at `ref`, and re-reads the sprint file. It keeps no cache and no
 * state file, so only a commit that moves `ref` changes the answer.
 *
 * The entries of `<Sprint directory>/active/` ending in `.md` are the active
 * sprints. `plot-sprint-state.sh` writes each one as a symlink
 * `active/<slug>.md -> ../<dated>.md`, git mode `120000`. A symlink's text is
 * read from its target, resolved against `active/` by `resolveActiveEntry`,
 * the resolver `activeSprintFiles` shares; a regular file is read directly. The slug comes from the entry's own name. Zero entries or more
 * than one is the `none` case {@link sprintScope} reports, and no entry is
 * read then.
 *
 * @param refs - the ref reader.
 * @param scripts - the config reader, for the `Sprint directory` key.
 * @param ref - the revision to read at, such as `origin/main`.
 * @returns the scope `sprintScope` computes from what git holds at `ref`;
 *   `{ read: 'none', why: 'sprint-link-escapes' }` when the active link points
 *   outside the sprint directory; `{ read: 'none', why: 'sprint-link-missing' }`
 *   when its target is not a regular file at `ref`.
 */
export const sprintScopeRef = async (refs: Refs, scripts: Scripts, ref: string): Promise<SprintScope> => {
  const configured = await scripts.config('Sprint directory', DEFAULT_SPRINT_DIR);
  const sprintDir = isAnswered(configured) ? configured.value.trim().replace(/\/+$/, '') : DEFAULT_SPRINT_DIR;

  const listing = await refs.listBlobs(ref, sprintDir);
  const blobs = isAnswered(listing) ? listing.value : [];
  const entries = activeEntriesOf(blobs, sprintDir);

  // `sprintScope` refuses zero or more than one entry by COUNT alone, so a
  // placeholder per entry keeps that count without reading any content.
  let sprintTexts: { content: string; slug: string }[] = entries.map(() => ({ content: '', slug: '' }));
  if (entries.length === 1) {
    const [entry] = entries;
    const resolved = await resolveActiveEntry(refs, ref, entry!, sprintDir, blobs);
    if ('why' in resolved) return { read: 'none', why: resolved.why };
    const content = await refs.showFile(ref, resolved.path);
    sprintTexts = isAnswered(content) ? [{ content: content.value, slug: slugOf(entry!.path) }] : [];
  }

  const pulse = await refs.pulse();

  return sprintScope({
    sprintTexts,
    pulse: isAnswered(pulse) ? pulse.value : null,
    planSlug,
  });
};
