/**
 * The tally of the author's and the blind juror's shape letters, which the
 * prospective shape test reads.
 *
 * @concept plan-shape
 */
import { maskCode, planLineRegions, planShape, type ShapeLetter } from './plan-shape.js';
import { readJuror, type Commitment } from './panel.js';

/** One plan's text, named by its basename without `.md`. */
export interface PlanText {
  readonly slug: string;
  readonly text: string;
}

/** One panel directory's files, named by the directory's name under `.plot/panels/`. */
export interface PanelFiles {
  readonly subject: string;
  readonly files: readonly { readonly name: string; readonly text: string }[];
}

/** Whether the two letters agree; `one-side` where either letter is missing. */
export type ShapeAgreement = 'same' | 'differ' | 'one-side';

/** The state of a plan's `### Kept behaviour` list. */
export type KeptList = 'items' | 'None:' | 'Not derived:' | 'absent';

/** One plan's line of the tally. */
export interface ShapeTallyRow {
  /** The plan's basename without `.md`. */
  readonly slug: string;
  /** The newest shape round N; absent where the panel directory holds no shape round. */
  readonly round: number | undefined;
  /** The author's letter from {@link planShape}; `''` where the plan names no letter. */
  readonly author: ShapeLetter | '';
  /** The juror's letter of the newest round; `''` where that round holds no verdict the gate accepts. */
  readonly juror: ShapeLetter | '';
  readonly agreement: ShapeAgreement;
  /** The value of the newest round's `Cited original:` line, as written; `''` where no line exists. */
  readonly cited: string;
  /** The value of the newest round's `Cost:` line, as written; `''` where no line exists. */
  readonly cost: string;
  /** A plan of Type `docs`, or a plan with one slice and `Impl: same branch`. */
  readonly light: boolean;
  readonly kept: KeptList;
}

/** The tally over every plan. */
export interface ShapeTally {
  /** One row per plan, in the order of the plans given. */
  readonly rows: readonly ShapeTallyRow[];
  readonly summary: {
    /** The plans with both letters and no `Cited original: yes`. */
    readonly pairs: number;
    /** The count per `author/juror` letter pair over those plans. */
    readonly counts: Readonly<Record<string, number>>;
    /** Cohen's kappa over those plans; absent for zero pairs or an expected agreement of 1. */
    readonly kappa: number | undefined;
    /** The plans with both letters left out for `Cited original: yes`. */
    readonly excluded: number;
  };
}

/** The lens whose file holds the juror's letter. */
export const SHAPE_LENS = 'shape-and-slices';

/** The commitment the shape panel's gate reads the juror's letter with. */
export const SHAPE_COMMITMENT: Commitment = { label: 'Shape', positions: ['V', 'A', 'H', 'I', 'O'] };

const ROUND_FILE = /^shape-r(\d+)-.+\.md$/;

/** The value of the first line whose key is `key`, with an optional list marker and bold markers; `''` where none. */
const lineValue = (text: string, key: string): string => {
  const pattern = new RegExp(`^[ \\t]*(?:[-*][ \\t]+)?\\**${key}:\\**[ \\t]*(.*)$`, 'i');
  for (const line of text.split('\n')) {
    const hit = pattern.exec(line.replace(/\r$/, ''));
    if (hit) return hit[1]!.trim();
  }
  return '';
};

/** One file of a panel directory. */
export type PanelFile = PanelFiles['files'][number];

/** The newest shape round of one panel directory, split into its juror files and its moderation. */
export interface ShapeRound {
  /** The round number N. */
  readonly round: number;
  /** Every `shape-r<N>-*.md` file of the round except the moderation, in the order given. */
  readonly jurors: readonly PanelFile[];
  /** The round's `shape-r<N>-panel.md`; absent where the round holds none. */
  readonly moderation: PanelFile | undefined;
}

/**
 * Selects the newest shape round of one panel directory.
 *
 * The round is the highest N among the `shape-r<N>-*.md` names, in numeric
 * order, the moderation counted. A file belongs to the round where its name
 * starts with `shape-r<N>-`. `shape-r<N>-panel.md` is the moderation and never a
 * juror file. A name that does not match `shape-r<N>-*.md` is not read.
 *
 * @param files - the directory's file names and texts.
 * @returns the round, or `undefined` where no file names a shape round. Never throws.
 */
export const newestShapeRound = (files: readonly PanelFile[]): ShapeRound | undefined => {
  const rounds = files.flatMap((f) => {
    const hit = ROUND_FILE.exec(f.name);
    return hit ? [Number(hit[1])] : [];
  });
  if (rounds.length === 0) return undefined;
  const round = Math.max(...rounds);
  const moderationName = `shape-r${round}-panel.md`;
  const members = files.filter((f) => f.name.startsWith(`shape-r${round}-`) && ROUND_FILE.test(f.name));
  return {
    round,
    jurors: members.filter((f) => f.name !== moderationName),
    moderation: members.find((f) => f.name === moderationName),
  };
};

/** The juror columns of one panel directory, read from its newest shape round. */
const jurorColumns = (files: PanelFiles['files']): Pick<ShapeTallyRow, 'round' | 'juror' | 'cited' | 'cost'> => {
  const selected = newestShapeRound(files);
  if (selected === undefined) return { round: undefined, juror: '', cited: '', cost: '' };
  const { round } = selected;
  const verdict = selected.jurors.find((f) => f.name === `shape-r${round}-${SHAPE_LENS}.md`)?.text;
  const reading = verdict === undefined ? undefined : readJuror(SHAPE_LENS, verdict, SHAPE_COMMITMENT);
  const moderation = selected.moderation?.text ?? '';
  return {
    round,
    juror: reading?.read === 'committed' ? (reading.position as ShapeLetter) : '',
    cited: lineValue(moderation, 'cited original'),
    cost: lineValue(moderation, 'cost'),
  };
};

/** The first word of a `## Status` line's value for `key`, read outside inline code; `''` where none. */
const statusValue = (lines: readonly string[], regions: readonly string[], key: string): string => {
  const at = lines.findIndex((line, i) => regions[i] === 'status' && lineValue(maskCode(line), key) !== '');
  return at < 0 ? '' : lineValue(maskCode(lines[at]!), key).toLowerCase();
};

/** The state of the `### Kept behaviour` subsection of `## Design`, read outside inline code. */
const keptList = (lines: readonly string[]): KeptList => {
  const masked = lines.map(maskCode);
  let section = '';
  const start = masked.findIndex((line) => {
    const h2 = /^##[ \t]+(.*?)[ \t]*$/.exec(line);
    if (h2) section = h2[1]!.toLowerCase();
    return section === 'design' && /^###[ \t]+kept behaviour[ \t]*$/i.test(line);
  });
  if (start < 0) return 'absent';
  const rest = masked.slice(start + 1);
  const end = rest.findIndex((line) => /^#{1,3}[ \t]/.test(line));
  const body = end < 0 ? rest : rest.slice(0, end);
  const first = body.find((line) => line.trim() !== '')?.trimStart();
  if (first === undefined) return 'absent';
  if (first.startsWith('None:')) return 'None:';
  if (first.startsWith('Not derived:')) return 'Not derived:';
  return body.some((line) => /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+\S/.test(line)) ? 'items' : 'absent';
};

/** The plan columns of one plan's text. */
const planColumns = (text: string): Pick<ShapeTallyRow, 'author' | 'light' | 'kept'> => {
  const lines = text.split('\n').map((l) => l.replace(/\r$/, ''));
  const regions = planLineRegions(text);
  const read = planShape(text);
  const type = statusValue(lines, regions, 'type').split(/\s/)[0];
  const impl = statusValue(lines, regions, 'impl');
  const light = type === 'docs' || (read.slices.length === 1 && /^same branch\b/.test(impl));
  const author = read.shape === 'NONE' || read.shape === 'UNKNOWN' ? '' : read.shape;
  return { author, light, kept: keptList(lines) };
};

/**
 * Cohen's kappa over letter pairs.
 *
 * @param pairs - `[author, juror]` per plan.
 * @returns the kappa; `undefined` for zero pairs or where the expected agreement is 1.
 */
const cohenKappa = (pairs: readonly (readonly [string, string])[]): number | undefined => {
  const n = pairs.length;
  if (n === 0) return undefined;
  const observed = pairs.filter(([a, j]) => a === j).length / n;
  const letters = new Set(pairs.flat());
  let expected = 0;
  for (const letter of letters) {
    const a = pairs.filter(([x]) => x === letter).length;
    const j = pairs.filter(([, y]) => y === letter).length;
    expected += (a * j) / (n * n);
  }
  return expected === 1 ? undefined : (observed - expected) / (1 - expected);
};

/**
 * Tallies the author's and the blind juror's shape letters per plan.
 *
 * A panel directory's newest shape round is the highest N among its
 * `shape-r<N>-*.md` names, in numeric order. The juror's letter is read from
 * `shape-r<N>-shape-and-slices.md` through `readJuror` with
 * {@link SHAPE_COMMITMENT}; `shape-r<N>-panel.md` is never read as a juror file,
 * and supplies `Cited original:` and `Cost:` only. A newest round with no juror
 * file, or with one the gate refuses, gives no juror letter; an earlier round is
 * not read.
 *
 * @param plans - each plan's slug and text.
 * @param panels - each panel directory's subject and files; a subject that names
 *   no plan is ignored, and a plan with no directory has empty juror columns.
 * @returns one row per plan, and over the plans with both letters and a
 *   `Cited original:` value other than `yes`, the pair counts and Cohen's kappa.
 *   Never throws.
 */
export const shapeTally = (plans: readonly PlanText[], panels: readonly PanelFiles[]): ShapeTally => {
  const bySubject = new Map(panels.map((p) => [p.subject, p.files]));
  const rows = plans.map((plan): ShapeTallyRow => {
    const juror = jurorColumns(bySubject.get(plan.slug) ?? []);
    const own = planColumns(plan.text);
    const agreement: ShapeAgreement =
      own.author === '' || juror.juror === '' ? 'one-side' : own.author === juror.juror ? 'same' : 'differ';
    return { slug: plan.slug, round: juror.round, author: own.author, juror: juror.juror, agreement, cited: juror.cited, cost: juror.cost, light: own.light, kept: own.kept };
  });
  const both = rows.filter((r) => r.agreement !== 'one-side');
  const isCited = (r: ShapeTallyRow) => r.cited.split(/\s/)[0]!.toLowerCase() === 'yes';
  const counted = both.filter((r) => !isCited(r));
  const counts: Record<string, number> = {};
  for (const r of counted) counts[`${r.author}/${r.juror}`] = (counts[`${r.author}/${r.juror}`] ?? 0) + 1;
  return {
    rows,
    summary: {
      pairs: counted.length,
      counts,
      kappa: cohenKappa(counted.map((r) => [r.author, r.juror] as const)),
      excluded: both.length - counted.length,
    },
  };
};

/**
 * Prints a kappa for a reader.
 *
 * @param kappa - the kappa, or `undefined` where none exists.
 * @returns three decimals, or `''` for `undefined`.
 */
export const formatKappa = (kappa: number | undefined): string => (kappa === undefined ? '' : kappa.toFixed(3));
