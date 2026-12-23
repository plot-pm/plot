import type { StoryRecord } from '../entities/board-readings.ts';
import { StoryStatusSchema } from '../entities/story.ts';
import { storyIssueValue } from './story-issue.ts';
import { storyPlanTableSlugs } from './story-plan-table.ts';
import { UNADMITTED_STATE } from './sprint-record.ts';

/**
 * Strips the surrounding quotes from a YAML flow scalar and decodes its escapes,
 * by the YAML rule: a pair is stripped only where the text between holds no
 * unescaped quote of the same kind.
 *
 * Inside a single-quoted value, `''` stands for `'` and any other `'` ends the
 * scalar. Inside a double-quoted value, `\"` stands for `"` and `\\` for `\`;
 * any other escape stays as written.
 *
 * @param value - a YAML scalar as written.
 * @returns the decoded value without its surrounding quotes. A value with no
 *   matching edge quotes, or with an unescaped quote of the same kind inside
 *   (`"a" and "b"`), is not one quoted scalar and returns unchanged.
 */
export const unquoteScalar = (value: string): string => {
  if (value.length < 2) return value;
  const q = value[0];
  if ((q !== '"' && q !== "'") || value[value.length - 1] !== q) return value;
  const inner = value.slice(1, -1);
  if (q === "'") return /^(?:[^']|'')*$/.test(inner) ? inner.replace(/''/g, "'") : value;
  return /^(?:[^"\\]|\\.)*$/.test(inner) ? inner.replace(/\\(["\\])/g, '$1') : value;
};

/**
 * Strips one pair of surrounding quotes from a prose text where the whole text
 * is one quoted run. Prose has no escapes, so nothing inside is decoded.
 *
 * @param text - a prose text as written, such as a story's objective.
 * @returns the text without its surrounding pair. A text whose edge quotes do
 *   not match, or that holds a quote of the same kind inside
 *   (`"Fast" beats "perfect"`), returns unchanged.
 */
export const unquoteProse = (text: string): string => {
  if (text.length < 2) return text;
  const q = text[0];
  if ((q !== '"' && q !== "'") || text[text.length - 1] !== q) return text;
  const inner = text.slice(1, -1);
  return inner.includes(q) ? text : inner;
};

/**
 * The body of a level-2 section, trimmed, up to the next level-1 or level-2
 * heading; `''` where the section is absent.
 */
const sectionOf = (content: string, heading: string): string => {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`^## ${escaped}\\s*\\n([\\s\\S]*?)(?=\\n## |\\n# |$(?![\\s\\S]))`, 'm');
  return pattern.exec(content)?.[1]?.trim() ?? '';
};

/** `text` cut to about `maxLen` characters at a word boundary, with an ellipsis where it was cut. */
const truncated = (text: string, maxLen: number): string => {
  if (text.length <= maxLen) return text;
  const cut = text.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 0 ? cut.slice(0, lastSpace) : cut) + '…';
};

/**
 * The `DESIGN-*.md` basenames that sit directly in `dir`, from a listing of
 * repository paths.
 *
 * @param paths - repository-relative file paths.
 * @param dir - the story's directory, relative to the repository root, without a trailing slash.
 * @returns the basenames in name order.
 */
export const designDocsIn = (paths: readonly string[], dir: string): string[] =>
  paths
    .filter((p) => p.startsWith(`${dir}/`))
    .map((p) => p.slice(dir.length + 1))
    .filter((name) => /^DESIGN-[^/]*\.md$/.test(name))
    .sort();

/**
 * Parses one story file's front matter and sections.
 *
 * @param content - the story file's text.
 * @param slug - the story's slug, from its filename.
 * @param relPath - the file's path relative to the repository root.
 * @param designDocs - the `DESIGN-*.md` basenames beside the file.
 * @param legacyIssueKey - the front-matter key read for the ticket where `issue:` names none.
 * @returns the story, with `tablePlans` the plan slugs its plan table names, `objectiveText` the whole `## Objective` section and
 *   `objective` that section cut to about 200 characters. The title falls back to the first `# ` heading, then to
 *   `slug`. A `status:` the domain does not admit reads as `UNKNOWN`.
 */
export const storyRecordOf = (
  content: string,
  slug: string,
  relPath: string,
  designDocs: readonly string[],
  legacyIssueKey: string,
): StoryRecord => {
  let title = '';
  let status = '';
  let author = '';
  let created = '';
  let updated = '';
  let issue = '';
  const fm = /^---\n([\s\S]*?)\n---/.exec(content);
  if (fm !== null) {
    const frontmatter = fm[1]!;
    const line = (key: string): string | undefined => new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(frontmatter)?.[1]?.trim();
    title = unquoteScalar(line('title') ?? '');
    const stated = line('status') ?? '';
    status = stated === '' ? '' : StoryStatusSchema.safeParse(stated).success ? stated : UNADMITTED_STATE;
    author = line('author') ?? '';
    created = unquoteScalar(line('created') ?? '');
    updated = unquoteScalar(line('updated') ?? '');
    const fieldValue = (key: string): string => {
      const match = new RegExp(`^${key}:[ \\t]*(.*)$`, 'm').exec(frontmatter);
      return match === null ? '' : unquoteScalar(match[1]!.replace(/\s+#.*$/, '').trim());
    };
    issue = storyIssueValue(fieldValue('issue'), fieldValue(legacyIssueKey));
  }
  if (title === '') title = /^# (.+)$/m.exec(content)?.[1]?.trim() ?? slug;
  const objectiveText = unquoteProse(sectionOf(content, 'Objective'));
  return {
    slug,
    title,
    status,
    declaredStatus: status,
    issue,
    author,
    created,
    updated,
    objective: truncated(objectiveText, 200),
    objectiveText,
    design: sectionOf(content, 'Design'),
    path: relPath,
    designDocs: [...designDocs],
    hasOpenPoints: /^## Open Points\s*$/m.test(content),
    hasSessionLog: /^## Session Log\s*$/m.test(content),
    tablePlans: storyPlanTableSlugs(content),
  };
};
