/**
 * The shape a plan records: the `- **Shape:**` line in `## Status`, the
 * `shape:` key in the YAML front matter, and the `<!-- shape: X -->`
 * annotation on a slice's branch line.
 *
 * Every read runs over the line with inline code masked, so a shape quoted in
 * backticks is not a shape. The line matchers are exported so that a reader and
 * a strip of the same text agree on what a shape line is.
 *
 * @concept plan-shape
 */

/** The five feature shapes a plan can name. */
export type ShapeLetter = 'V' | 'A' | 'H' | 'I' | 'O';

/** A shape read: a letter, `NONE` where nothing is recorded, or `UNKNOWN` where the value names no letter. */
export type ShapeRead = ShapeLetter | 'NONE' | 'UNKNOWN';

/** The region of a plan a line belongs to. */
export type PlanLineRegion = 'front-matter' | 'status' | 'slices' | 'body';

/** One branch line of a slice section, with its shape where the line carries an annotation. */
export interface SliceShape {
  /** The backticked branch name the line claims. */
  readonly branch: string;
  /** The annotation's shape; absent where the line carries no annotation. */
  readonly shape?: ShapeRead;
}

/** What {@link planShape} reports. */
export interface PlanShape {
  /** The plan's shape. */
  readonly shape: ShapeRead;
  /** The value as written on the line that gave {@link shape}, code spans included; `''` where no line exists. */
  readonly shape_raw: string;
  /** Every branch line under `## Slices` or `## Branches`, in file order. */
  readonly slices: readonly SliceShape[];
}

/** A line whose key is `shape`, in the spellings `- **Shape:**`, `* Shape:` and `**Shape**:`. Match it against a masked line. */
export const SHAPE_KEY_LINE = /^[ \t]*[-*]?[ \t]*\**shape[:*]/i;

/** A slice's shape annotation; group 1 holds the value. Match it against a masked line. */
export const SLICE_SHAPE_ANNOTATION = /<!--[ \t]*shape:[ \t]*(.*?)[ \t]*-->/i;

/** A branch line of a slice section; group 1 holds the branch name. Match it against the line as written. */
export const BRANCH_LINE = /^[ \t]*-[ \t]+`([^`/\s]+\/[^`]+)`/;

const LETTERS: ReadonlySet<string> = new Set(['v', 'a', 'h', 'i', 'o']);

const FENCE = /^---[ \t]*$/;

/**
 * Blanks backtick-delimited inline code. A run of backticks closes against a
 * run of the same length; an unpaired run leaves the rest of the line as written.
 *
 * @param line - one line of a plan.
 * @returns the line with every closed code span removed.
 */
export const maskCode = (line: string): string => {
  let out = '';
  let rest = line;
  for (let n = rest.indexOf('`'); n >= 0; n = rest.indexOf('`')) {
    out += rest.slice(0, n);
    rest = rest.slice(n);
    const tick = /^`+/.exec(rest)![0];
    rest = rest.slice(tick.length);
    const shut = rest.indexOf(tick);
    if (shut < 0) return out + tick + rest;
    rest = rest.slice(shut + tick.length);
  }
  return out + rest;
};

/**
 * Reads a shape value by the value rule: a value that starts with `<!--` or is
 * empty is `NONE`; otherwise its first whitespace-separated word, case-folded,
 * must be one of `v a h i o`.
 *
 * @param raw - the value as written, trimmed.
 * @returns the upper-case letter, `NONE`, or `UNKNOWN`.
 */
export const normalizeShape = (raw: string): ShapeRead => {
  if (raw === '' || raw.startsWith('<!--')) return 'NONE';
  const word = raw.split(/\s/)[0]!.toLowerCase();
  return LETTERS.has(word) ? (word.toUpperCase() as ShapeLetter) : 'UNKNOWN';
};

/**
 * Labels each line of a plan with its region. Front matter runs from a `---`
 * first line to the next `---` line, delimiters included. `## Status`,
 * `## Slices` and `## Branches` run from the line after their heading to the
 * next `## ` heading. Every other line, headings included, is `body`.
 *
 * @param text - the plan's text.
 * @returns one region per line of `text.split('\n')`.
 */
export const planLineRegions = (text: string): PlanLineRegion[] => {
  const lines = text.split('\n').map((l) => l.replace(/\r$/, ''));
  let section: PlanLineRegion = 'body';
  let front = FENCE.test(lines[0]!);
  return lines.map((line, i) => {
    if (front) {
      if (i > 0 && FENCE.test(line)) front = false;
      return 'front-matter';
    }
    const heading = /^##[ \t]+(.*?)[ \t]*$/.exec(line);
    if (heading) {
      const name = heading[1]!.toLowerCase();
      section = name === 'status' ? 'status' : name === 'slices' || name === 'branches' ? 'slices' : 'body';
      return 'body';
    }
    return section;
  });
};

/**
 * The value of a masked shape key line: the text after the first colon, with
 * leading bold markers and surrounding quotes removed.
 */
const valueOf = (masked: string): string =>
  masked
    .slice(masked.indexOf(':') + 1)
    .replace(/^\**[ \t]*/, '')
    .replace(/^"/, '')
    .replace(/"$/, '')
    .trim();

/**
 * Reads the shape a plan records, and the shape of each slice.
 *
 * The first shape key line in `## Status` decides; where it reads `NONE`, the
 * first `shape:` key in the front matter decides. A line that only quotes the
 * key in inline code is not read. Lines elsewhere in the plan are not read.
 *
 * @param text - the plan's text.
 * @returns the shape, the value as written, and every slice branch line with its
 *   annotation's shape where it carries one. Never throws: a plan without the
 *   field reads `NONE` with `shape_raw` `''`.
 */
export const planShape = (text: string): PlanShape => {
  const lines = text.split('\n').map((l) => l.replace(/\r$/, ''));
  const regions = planLineRegions(text);
  // The key holds no backtick, so the first colon of the masked line and of the
  // line as written is the same character: the raw value keeps its code spans.
  const first = (region: PlanLineRegion): { raw: string; shape: ShapeRead } | undefined => {
    const at = lines.findIndex((line, i) => regions[i] === region && SHAPE_KEY_LINE.test(maskCode(line)));
    return at < 0 ? undefined : { raw: valueOf(lines[at]!), shape: normalizeShape(valueOf(maskCode(lines[at]!))) };
  };
  const status = first('status');
  const front = first('front-matter');
  const decided = (status !== undefined && status.shape !== 'NONE' ? status : (front ?? status)) ?? { raw: '', shape: 'NONE' };

  const slices = lines.flatMap((line, i): SliceShape[] => {
    const claim = regions[i] === 'slices' ? BRANCH_LINE.exec(line) : null;
    if (!claim) return [];
    const note = SLICE_SHAPE_ANNOTATION.exec(maskCode(line));
    return [note ? { branch: claim[1]!, shape: normalizeShape(note[1]!) } : { branch: claim[1]! }];
  });

  return { shape: decided.shape, shape_raw: decided.raw, slices };
};

/**
 * Blanks backtick-delimited inline code with one space per character, so every
 * offset in the result is the same offset in the line. A run of backticks
 * closes against a run of the same length; an unpaired run leaves the rest of
 * the line as written. Removing the inserted spaces gives {@link maskCode}'s
 * text less its own spaces.
 *
 * @param line - one line of a plan.
 * @returns the line, the same length, with every closed code span blanked.
 */
export const maskCodeInPlace = (line: string): string => {
  let out = '';
  let rest = line;
  for (let n = rest.indexOf('`'); n >= 0; n = rest.indexOf('`')) {
    out += rest.slice(0, n);
    rest = rest.slice(n);
    const tick = /^`+/.exec(rest)![0];
    const shut = rest.indexOf(tick, tick.length);
    if (shut < 0) return out + rest;
    out += ' '.repeat(shut + tick.length);
    rest = rest.slice(shut + tick.length);
  }
  return out + rest;
};

/** The matcher of {@link SLICE_SHAPE_ANNOTATION}, global, to find every annotation of a line. */
const EVERY_ANNOTATION = new RegExp(SLICE_SHAPE_ANNOTATION.source, 'gi');

/**
 * Removes every shape annotation outside inline code from a branch line, each
 * with the one space or tab before it.
 */
const withoutAnnotations = (line: string): string => {
  const cuts = [...maskCodeInPlace(line).matchAll(EVERY_ANNOTATION)].map((m) => {
    const start = /^[ \t]$/.test(line.slice(Math.max(0, m.index - 1), m.index)) ? m.index - 1 : m.index;
    return [start, m.index + m[0].length] as const;
  });
  return cuts.reduceRight((out, [start, end]) => out.slice(0, start) + out.slice(end), line);
};

/**
 * Returns a plan's text without its shape: every shape key line in `## Status`
 * and in the YAML front matter, and every `<!-- shape: … -->` annotation outside
 * inline code on a branch line of `## Slices` or `## Branches`. It uses the
 * regions of {@link planLineRegions} and the matchers {@link SHAPE_KEY_LINE},
 * {@link SLICE_SHAPE_ANNOTATION} and {@link BRANCH_LINE} that {@link planShape}
 * reads with, over the line with inline code masked.
 *
 * Every other byte stays as written, line endings and the final newline
 * included. A line in another region that starts with `shape:` stays.
 *
 * @param text - the plan's text.
 * @returns the text without its shape; `text` itself where it records no shape.
 *   Never throws.
 */
export const blindPlanText = (text: string): string => {
  const regions = planLineRegions(text);
  return text
    .split('\n')
    .flatMap((line, i): string[] => {
      const region = regions[i];
      const bare = line.replace(/\r$/, '');
      if ((region === 'status' || region === 'front-matter') && SHAPE_KEY_LINE.test(maskCode(bare))) return [];
      if (region === 'slices' && BRANCH_LINE.test(bare)) return [withoutAnnotations(line)];
      return [line];
    })
    .join('\n');
};
