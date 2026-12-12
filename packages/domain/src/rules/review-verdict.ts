import { isBlockedMarker } from './claim-only-slice.ts';

/** The severity counts a reviewer's verdict file states. */
export interface ReviewCounts {
  high: number;
  medium: number;
  low: number;
}

/** What `reviewVerdict` answers: the counts, or the reason the file is refused. */
export type ReviewVerdict =
  | { read: 'counted'; counts: ReviewCounts }
  | { read: 'refused'; why: string };

const COUNT_LINE = /^Findings:/;
const COUNT_SHAPE = /^Findings: HIGH (\d+), MEDIUM (\d+), LOW (\d+)\s*$/;

/**
 * Reads the severity counts from a reviewer's verdict file.
 *
 * The file must hold exactly one line starting `Findings:`, and that line must
 * read `Findings: HIGH <n>, MEDIUM <n>, LOW <n>` with each `<n>` a
 * non-negative integer. Nothing else in the file is interpreted.
 *
 * @param text - the verdict file's contents.
 * @returns the counts, or a refusal naming what is wrong: no such line, more
 *   than one, or a line whose counts are not integers in that order.
 */
export const reviewVerdict = (text: string): ReviewVerdict => {
  const lines = text.split(/\r?\n/).filter((line) => COUNT_LINE.test(line));
  if (lines.length === 0) return { read: 'refused', why: 'no "Findings:" line' };
  if (lines.length > 1) return { read: 'refused', why: `${lines.length} "Findings:" lines, expected one` };

  const match = COUNT_SHAPE.exec(lines[0]!);
  if (match === null) {
    return { read: 'refused', why: `"Findings:" line is not "Findings: HIGH <n>, MEDIUM <n>, LOW <n>": ${lines[0]}` };
  }
  const [high, medium, low] = [match[1]!, match[2]!, match[3]!].map(Number) as [number, number, number];
  if (![high, medium, low].every(Number.isSafeInteger)) {
    return { read: 'refused', why: `"Findings:" count out of range: ${lines[0]}` };
  }
  return { read: 'counted', counts: { high, medium, low } };
};

/** The largest argument, in bytes, that Linux passes to `exec` (`MAX_ARG_STRLEN`). The review prompt is one argument. */
export const REVIEW_ARGUMENT_LIMIT = 131_072;

/**
 * The bytes of the review prompt reserved for everything but the diff: the
 * charter's prompt, the fixed request block, the slice and previous-verdict
 * lines, and the changed-file list. The largest charter prompt file in this
 * repository is 13,563 bytes, the fixed block is under 2,400, the `Done when`
 * text and the previous verdict's finding lines are each cut at
 * {@link REVIEW_CONTEXT_LIMIT} bytes, and the remaining 12,600 bytes hold
 * about 200 paths.
 */
export const REVIEW_PROMPT_RESERVE = 36_864;

/** The most UTF-8 bytes of the plan's `Done when` text, and of the previous verdict's finding lines, that a review request carries. */
export const REVIEW_CONTEXT_LIMIT = 4_096;

/** The largest diff, in UTF-8 bytes, that a review request carries inline. */
export const REVIEW_INLINE_DIFF_LIMIT = REVIEW_ARGUMENT_LIMIT - REVIEW_PROMPT_RESERVE;

/** The heading under which a reviewer may name content outside the change. */
export const OUTSIDE_THE_CHANGE_HEADING = 'Outside this change';

/** What a review request names about one pull request. */
export interface ReviewRequest {
  pr: number;
  headSha: string;
  base: string;
  /** The merge base of the base branch and the head commit. */
  mergeBase: string;
  /** The paths the change touches, from `git diff --name-only <mergeBase>..<headSha>`. */
  files: readonly string[];
  /** The absolute path of a file holding the full diff, `git diff <mergeBase>..<headSha>`. */
  diffPath: string;
  /** The full diff text. */
  diff: string;
  /** The slice that names the PR's head branch; absent or null where no plan names it. */
  slice?: ReviewSlice | null;
  /** The keyed finding lines of the PR's previous verdict ({@link keyedFindingLines}); absent or empty where there is none. */
  previousFindings?: readonly string[];
}

/** The slice a review request names: its branch, its `builds:` value and its plan's `Done when` text. */
export interface ReviewSlice {
  branch: string;
  /** The slice's `<!-- builds: ... -->` value; `''` where the slice names none. */
  builds: string;
  /** The plan's `Done when` text; `''` where the plan has none. */
  doneWhen: string;
}

const BUILDS_MARK = /<!--\s*builds:\s*([\s\S]*?)\s*-->/;
const DONE_WHEN_HEADING = /^(#{2,4})\s+Done when\s*:?\s*$/;
const DONE_WHEN_BOLD = /^\s*(?:[-*]\s+)?\*\*Done when:?\*\*/;
const HEADING = /^(#{1,6})\s/;

/**
 * The slice a review request names, read from the text of the plan that
 * names `branch`.
 *
 * `builds` is the `<!-- builds: ... -->` value on the first line that names
 * `branch` in backticks and carries one. `doneWhen` is the body of the plan's
 * first `## Done when` heading (levels 2 to 4), up to the next heading of the
 * same or a higher level; where the plan has no such heading, it is the first
 * paragraph starting `**Done when**` between the line naming `branch` and the
 * next heading.
 *
 * @param planText - the plan file's text.
 * @param branch - the PR's head branch, which the plan's slices name.
 * @returns the slice; `builds` and `doneWhen` are `''` where the plan holds none.
 */
export const reviewSliceOf = (planText: string, branch: string): ReviewSlice => {
  const lines = planText.split(/\r?\n/);
  const named = (line: string): boolean => line.includes(`\`${branch}\``);
  const builds = lines.filter(named).map((line) => BUILDS_MARK.exec(line)?.[1]?.trim() ?? '').find((v) => v !== '') ?? '';

  const at = lines.findIndex((line) => DONE_WHEN_HEADING.test(line));
  if (at !== -1) {
    const level = DONE_WHEN_HEADING.exec(lines[at]!)![1]!.length;
    const end = lines.findIndex((line, i) => i > at && (HEADING.exec(line)?.[1]?.length ?? 7) <= level);
    return { branch, builds, doneWhen: lines.slice(at + 1, end === -1 ? undefined : end).join('\n').trim() };
  }
  const from = lines.findIndex(named);
  let doneWhen = '';
  if (from !== -1) {
    for (let i = from; i < lines.length; i += 1) {
      if (i > from && HEADING.test(lines[i]!)) break;
      if (!DONE_WHEN_BOLD.test(lines[i]!)) continue;
      const stop = lines.findIndex((line, j) => j > i && (line.trim() === '' || HEADING.test(line)));
      doneWhen = lines.slice(i, stop === -1 ? undefined : stop).join('\n').trim();
      break;
    }
  }
  return { branch, builds, doneWhen };
};

/**
 * Whether a change holds no work to review.
 *
 * @param files - the paths the change touches.
 * @returns true where the list is empty or every path is a `PLOT-BLOCKED*`
 *   marker ({@link isBlockedMarker}); false where any path is another file.
 */
export const emptyChange = (files: readonly string[]): boolean => files.every(isBlockedMarker);

/**
 * The fixed review-request block appended to the reviewer charter's prompt.
 *
 * The block names the change exactly: the merge base, the changed files and
 * the path of the full diff. The diff itself is inline when it holds at most
 * {@link REVIEW_INLINE_DIFF_LIMIT} UTF-8 bytes, and is left out otherwise.
 *
 * Where `request.slice` is set, the block names the slice's branch, its
 * `builds:` value and the plan's `Done when` text, each line left out where
 * its value is empty. Where it is absent, the block instead tells the
 * reviewer that no plan names the branch and that every HIGH is routed
 * `ticket` or `next-sprint`. Where `request.previousFindings` holds lines,
 * the block quotes them under the previous verdict's heading.
 *
 * @param request - the pull request, its head, its base branch, its change,
 *   and optionally its slice and its previous verdict's keyed finding lines.
 * @returns the block: the PR facts, the slice, the change, the scope rule, the
 *   severity rubric, the read-only rule, the key and route instructions, and
 *   the instruction to end the final answer with the one `Findings:` line and
 *   the one `Routes:` line.
 */
export const reviewRequestBlock = (request: ReviewRequest): string => {
  const range = `${request.mergeBase}..${request.headSha}`;
  const diffBytes = Buffer.byteLength(request.diff, 'utf8');
  const inline = diffBytes <= REVIEW_INLINE_DIFF_LIMIT;
  return [
    'Review request',
    `Pull request: #${request.pr}`,
    `Head commit: ${request.headSha}`,
    `Base branch: ${request.base}`,
    `Merge base: ${request.mergeBase}`,
    ...sliceLines(request.slice ?? null),
    '',
    `The change is \`git diff ${range}\`. The working tree is checked out at the head commit.`,
    '',
    `Changed files (${request.files.length}):`,
    ...(request.files.length === 0 ? ['- (none)'] : request.files.map((file) => `- ${file}`)),
    '',
    `Full diff: ${request.diffPath}`,
    ...(inline
      ? ['', '```diff', request.diff.replace(/\n$/, ''), '```']
      : [`The diff holds ${diffBytes} bytes, more than ${REVIEW_INLINE_DIFF_LIMIT} bytes, so it is not inline. Read it from the file above.`]),
    '',
    'Scope: judge only this change. Content the change does not add, remove or modify is not a finding of this pull request, even where it is wrong.',
    `You may name such content only under a separate heading "${OUTSIDE_THE_CHANGE_HEADING}". It never counts in the Findings: line.`,
    '',
    'Severity:',
    '- HIGH: a security leak, a wrong result users hit, or a break of main or of merges.',
    '- MEDIUM: a defect that does not meet the HIGH bar.',
    '- LOW: a style or maintainability point.',
    '',
    'Read-only: your tools read and search files and do nothing else. Write no file.',
    '',
    ...keyInstruction(request.previousFindings ?? []),
    '',
    ...routeInstruction(request.slice ?? null),
    '',
    'Give your verdict as your final answer. List each finding on one line, then end with exactly these two lines:',
    'Findings: HIGH <n>, MEDIUM <n>, LOW <n>',
    'Routes: HIGH fixer <n> ticket <n> next-sprint <n>; MEDIUM fixer <n> ticket <n> next-sprint <n> drop <n>; LOW fixer <n> ticket <n> next-sprint <n> drop <n>',
  ].join('\n');
};

/** The slice lines of a review request: none where no plan names the branch. */
const sliceLines = (slice: ReviewSlice | null): string[] => {
  if (slice === null) return [];
  const builds = slice.builds.trim();
  const doneWhen = slice.doneWhen.trim();
  return [
    '',
    `Slice branch: ${slice.branch}`,
    ...(builds === '' ? [] : [`Slice builds: ${builds}`]),
    ...(doneWhen === '' ? [] : ['Plan "Done when":', ...cutText(doneWhen)]),
  ];
};

/** `text` whole where it holds at most {@link REVIEW_CONTEXT_LIMIT} bytes, else its first whole lines under the limit and a line naming the cut. */
const cutText = (text: string): string[] => cutLines(text.split('\n'), '');

/** The leading `lines` whose bytes, each with its newline and `prefix`, stay within {@link REVIEW_CONTEXT_LIMIT}, and a line naming how many were cut. */
const cutLines = (lines: readonly string[], prefix: string): string[] => {
  const kept: string[] = [];
  let bytes = 0;
  for (const line of lines) {
    bytes += Buffer.byteLength(`${prefix}${line}\n`, 'utf8');
    if (bytes > REVIEW_CONTEXT_LIMIT) break;
    kept.push(`${prefix}${line}`);
  }
  const cut = lines.length - kept.length;
  return cut === 0 ? kept : [...kept, `(${cut} more lines cut at ${REVIEW_CONTEXT_LIMIT} bytes)`];
};

/** The key instruction, with the previous verdict's keyed finding lines where there are any. */
const keyInstruction = (previous: readonly string[]): string[] => {
  const highest = previous.reduce((max, line) => Math.max(max, Number(FINDING_LINE.exec(line)?.[1] ?? 0)), 0);
  return [
    'Keys: start each finding line with its key and its severity, as "F1 HIGH", "F2 MEDIUM" or "F3 LOW". A key appears once in your verdict.',
    ...(previous.length === 0
      ? ['This pull request has no previous verdict: number your findings from F1.']
      : [
        'The previous verdict of this pull request raised:',
        ...cutLines(previous, '> '),
        `Reuse the key of a finding above that you raise again. Number each new finding from F${highest + 1}.`,
      ]),
    `Content under "${OUTSIDE_THE_CHANGE_HEADING}" carries no key.`,
  ];
};

/** The route instruction; where no plan names the branch, every HIGH is routed `ticket` or `next-sprint`. */
const routeInstruction = (slice: ReviewSlice | null): string[] => [
  'Routes: end each finding line with "Route: <route> — <reason>", where <route> is one of:',
  '- fixer: the fix stays inside the slice\'s builds: elements and the behaviour its "Done when" names.',
  '- ticket: an agent can plan the fix, but the fix reaches beyond the slice. The fixer still runs first on a HIGH routed ticket.',
  '- next-sprint: the intended behaviour is open, or two behaviours conflict, so a person decides.',
  '- drop: MEDIUM or LOW only, with a reason. Never route a HIGH drop.',
  ...(slice === null ? ['No plan names this branch, so no slice bounds the fix: route every HIGH ticket or next-sprint.'] : []),
  'The Routes: line counts each severity\'s findings per route, and its counts sum to the Findings: line.',
];

/** A finding's severity. */
export type FindingSeverity = 'HIGH' | 'MEDIUM' | 'LOW';

/** Where a finding goes: the fixer, a ticket, the next sprint, or nowhere (MEDIUM and LOW only). */
export type FindingRoute = 'fixer' | 'ticket' | 'next-sprint' | 'drop';

/** One keyed finding and its route, as a verdict's finding line states it. */
export interface RoutedFinding {
  /** `F<n>`. */
  key: string;
  severity: FindingSeverity;
  route: FindingRoute;
  /** The text after the route's dash, trimmed; never empty for `drop`. */
  reason: string;
}

/** What `reviewRoutes` answers: the routed findings, a refusal naming its reason, or no `Routes:` line. */
export type ReviewRoutes =
  | { read: 'routed'; findings: RoutedFinding[] }
  | { read: 'refused'; why: string }
  | { read: 'unrouted' };

/** A keyed finding line: an optional list marker, `F<n>`, its severity, and the rest. */
const FINDING_LINE = /^\s*(?:[-*]\s+)?F(\d+)\s+(HIGH|MEDIUM|LOW)\b(.*)$/;
/** A finding line's route, at its end. */
const ROUTE_TAIL = /\bRoute:\s*([A-Za-z]+(?:-[A-Za-z]+)*)\s*(?:(?:—|–|-)\s*(.*))?$/;
const ROUTES_LINE = /^Routes:/;
const ROUTES_SHAPE =
  /^Routes: HIGH fixer (\d+) ticket (\d+) next-sprint (\d+); MEDIUM fixer (\d+) ticket (\d+) next-sprint (\d+) drop (\d+); LOW fixer (\d+) ticket (\d+) next-sprint (\d+) drop (\d+)\s*$/;
const ROUTES: readonly FindingRoute[] = ['fixer', 'ticket', 'next-sprint', 'drop'];

/**
 * The keyed finding lines of a verdict, trimmed, in file order: each line that
 * starts, after an optional `-` or `*` list marker, with `F<n>` and a severity.
 *
 * @param text - the verdict file's contents.
 * @returns the lines; an empty list where the verdict keys no finding.
 */
export const keyedFindingLines = (text: string): string[] =>
  text.split(/\r?\n/).filter((line) => FINDING_LINE.test(line)).map((line) => line.trim());

/**
 * Reads the keys, the per-finding routes and the `Routes:` line of a verdict.
 *
 * A verdict with no line starting `Routes:` answers `unrouted`. Otherwise the
 * verdict is refused where its `Routes:` line is repeated or not in the shape
 * `Routes: HIGH fixer <n> ticket <n> next-sprint <n>; MEDIUM fixer <n> ticket
 * <n> next-sprint <n> drop <n>; LOW fixer <n> ticket <n> next-sprint <n> drop
 * <n>`, where {@link reviewVerdict} refuses its `Findings:` line, where a key
 * repeats, where a finding line carries no `Route:` or an unknown route, where
 * a HIGH is routed `drop`, where a `drop` has an empty reason, or where the
 * per-finding routes do not sum to the `Routes:` line or to the `Findings:`
 * counts.
 *
 * @param text - the verdict file's contents.
 * @returns `routed` with every keyed finding, `refused` with the reason, or `unrouted`.
 */
export const reviewRoutes = (text: string): ReviewRoutes => {
  const lines = text.split(/\r?\n/);
  const routesLines = lines.filter((line) => ROUTES_LINE.test(line));
  if (routesLines.length === 0) return { read: 'unrouted' };
  const refused = (why: string): ReviewRoutes => ({ read: 'refused', why });
  if (routesLines.length > 1) return refused(`${routesLines.length} "Routes:" lines, expected one`);
  const shape = ROUTES_SHAPE.exec(routesLines[0]!);
  if (shape === null) return refused(`"Routes:" line is not in the stated shape: ${routesLines[0]}`);
  const n = shape.slice(1).map(Number);
  const stated: Record<FindingSeverity, Record<FindingRoute, number>> = {
    HIGH: { fixer: n[0]!, ticket: n[1]!, 'next-sprint': n[2]!, drop: 0 },
    MEDIUM: { fixer: n[3]!, ticket: n[4]!, 'next-sprint': n[5]!, drop: n[6]! },
    LOW: { fixer: n[7]!, ticket: n[8]!, 'next-sprint': n[9]!, drop: n[10]! },
  };
  const verdict = reviewVerdict(text);
  if (verdict.read === 'refused') return refused(verdict.why);

  const findings: RoutedFinding[] = [];
  const keys = new Set<string>();
  for (const line of lines) {
    const finding = FINDING_LINE.exec(line);
    if (finding === null) continue;
    const key = `F${finding[1]!}`;
    const severity = finding[2] as FindingSeverity;
    if (keys.has(key)) return refused(`key ${key} repeats`);
    keys.add(key);
    const tail = ROUTE_TAIL.exec(finding[3]!);
    if (tail === null) return refused(`${key} names no route`);
    const route = tail[1] as FindingRoute;
    if (!ROUTES.includes(route)) return refused(`${key} names an unknown route: ${tail[1]}`);
    const reason = (tail[2] ?? '').trim();
    if (route === 'drop' && severity === 'HIGH') return refused(`${key} is a HIGH routed drop`);
    if (route === 'drop' && reason === '') return refused(`${key} is routed drop with no reason`);
    findings.push({ key, severity, route, reason });
  }

  const counted: Record<FindingSeverity, number> = { HIGH: verdict.counts.high, MEDIUM: verdict.counts.medium, LOW: verdict.counts.low };
  for (const severity of ['HIGH', 'MEDIUM', 'LOW'] as const) {
    const mine = findings.filter((f) => f.severity === severity);
    if (mine.length !== counted[severity]) {
      return refused(`${mine.length} ${severity} finding lines, but the "Findings:" line counts ${counted[severity]}`);
    }
    for (const route of ROUTES) {
      const routed = mine.filter((f) => f.route === route).length;
      if (routed !== stated[severity][route]) {
        return refused(`${routed} ${severity} findings routed ${route}, but the "Routes:" line counts ${stated[severity][route]}`);
      }
    }
  }
  return { read: 'routed', findings };
};

/** The only tools the reviewer's harness offers it: read and search. */
export const REVIEWER_TOOLS: readonly string[] = ['Read', 'Grep', 'Glob'];

/** The tools the reviewer's harness removes by name as well, in case a harness build ignores the tool list. */
export const REVIEWER_DENY: readonly string[] = [
  'Write', 'Edit', 'NotebookEdit', 'Bash', 'Agent', 'Task', 'WebFetch', 'WebSearch',
];

/** A model or effort word the reviewer command accepts; it is single-quoted into the command. */
const COMMAND_WORD = /^[A-Za-z0-9._:[\]-]+$/;

/** `value` single-quoted for a POSIX shell, with each `'` written as `'\''`. */
const singleQuote = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`;

/** The reviewer's definition, as `reviewer.md` declares it and the floor admits it. */
export interface ReviewerRole {
  model: string;
  effort: string;
  maxTurns: number;
  /** The `--agents` JSON file `roleFilesAt` wrote, absolute. */
  agentsFile: string;
}

/** What `reviewerRoleFloor` answers: the declared words, or the key that widens the floor. */
export type ReviewerRoleRead =
  | { read: 'floor'; model: string; effort: string }
  | { read: 'refused'; why: string };

/**
 * Checks the reviewer's definition text against the code's floor.
 *
 * Reads the frontmatter's own keys, not the `--agents` JSON, which drops
 * `mcpServers` without a word. A definition widens the floor when `tools`
 * names a tool outside {@link REVIEWER_TOOLS}, `permissionMode` is set,
 * `mcpServers` is set, or `disallowedTools` is set and omits a name of
 * {@link REVIEWER_DENY}.
 *
 * @param text - the text of `.claude/agents/reviewer.md`.
 * @returns the declared `model` and `effort` (`''` where absent), or
 *   `reviewer-role-widens` naming the key, or a refusal for a file with no
 *   frontmatter or a model or effort outside `[A-Za-z0-9._:[\]-]`.
 */
export const reviewerRoleFloor = (text: string): ReviewerRoleRead => {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (match === null) return { read: 'refused', why: 'reviewer.md has no frontmatter' };
  const keys = new Map<string, string[]>();
  let list: string | null = null;
  for (const line of match[1]!.split(/\r?\n/)) {
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item !== null && list !== null) {
      keys.get(list)!.push(item[1]!.trim());
      continue;
    }
    const pair = /^([A-Za-z]+):\s*(.*)$/.exec(line);
    if (pair === null) continue;
    const value = pair[2]!.trim();
    list = value === '' ? pair[1]! : null;
    keys.set(pair[1]!, value === '' ? [] : [value]);
  }
  const unquote = (v: string): string => v.replace(/^(['"])(.*)\1$/, '$2');
  const words = (key: string): string[] =>
    (keys.get(key) ?? []).flatMap((v) => unquote(v).replace(/^\[|\]$/g, '').split(',')).map((v) => unquote(v.trim())).filter((v) => v !== '');
  const widens = (key: string): ReviewerRoleRead => ({ read: 'refused', why: `reviewer-role-widens: ${key}` });
  if (keys.has('mcpServers')) return widens('mcpServers');
  if (keys.has('permissionMode')) return widens('permissionMode');
  if (words('tools').some((tool) => !REVIEWER_TOOLS.includes(tool))) return widens('tools');
  if (keys.has('disallowedTools') && REVIEWER_DENY.some((tool) => !words('disallowedTools').includes(tool))) {
    return widens('disallowedTools');
  }
  const model = unquote((keys.get('model') ?? [''])[0]!);
  const effort = unquote((keys.get('effort') ?? [''])[0]!);
  for (const [key, value] of [['model', model], ['effort', effort]] as const) {
    if (value !== '' && !COMMAND_WORD.test(value)) return { read: 'refused', why: `the reviewer's ${key} '${value}' is not a single word` };
  }
  return { read: 'floor', model, effort };
};

/** What `reviewerCommand` answers: the shell fragment, or the reason none is built. */
export type ReviewerCommand = { read: 'command'; command: string } | { read: 'refused'; why: string };

/**
 * The shell fragment that runs the reviewer read-only, for the `command`
 * agent runner. The prompt follows it as an argument.
 *
 * The fragment runs `claude -p` with only {@link REVIEWER_TOOLS}, removes
 * {@link REVIEWER_DENY} by name, loads user settings only (`--setting-sources
 * user`, so no hook or permission rule from the reviewed tree applies),
 * denies every permission the settings do not grant (`--permission-mode
 * dontAsk`), and loads no MCP server (`--strict-mcp-config`). It never names
 * `bypassPermissions`. It selects the definition with `--agent reviewer
 * --agents "$(cat -- <agentsFile>)"` and needs a bash runner. Each of
 * `readDirs` is passed as `--add-dir`, single-quoted.
 *
 * @param role - the reviewer's model, effort, turn limit and agents file.
 * @param readDirs - absolute directories outside the working tree the reviewer reads.
 * @returns the fragment, or a refusal for a model or effort word outside
 *   `[A-Za-z0-9._:[\]-]` or a turn limit that is not a whole number.
 */
export const reviewerCommand = (role: ReviewerRole, readDirs: readonly string[]): ReviewerCommand => {
  for (const [key, value] of [['model', role.model], ['effort', role.effort]] as const) {
    if (value !== '' && !COMMAND_WORD.test(value)) {
      return { read: 'refused', why: `the reviewer's ${key} '${value}' is not a single word` };
    }
  }
  if (!Number.isInteger(role.maxTurns) || role.maxTurns < 0) {
    return { read: 'refused', why: `the turn limit '${role.maxTurns}' is not a whole number` };
  }
  const command = [
    'claude',
    '-p',
    ...(role.model === '' ? [] : ['--model', `'${role.model}'`]),
    ...(role.effort === '' ? [] : ['--effort', `'${role.effort}'`]),
    ...(role.maxTurns > 0 ? ['--max-turns', String(role.maxTurns)] : []),
    ...readDirs.flatMap((dir) => ['--add-dir', singleQuote(dir)]),
    '--tools',
    REVIEWER_TOOLS.join(','),
    '--disallowedTools',
    REVIEWER_DENY.join(','),
    '--setting-sources',
    'user',
    '--permission-mode',
    'dontAsk',
    '--strict-mcp-config',
    '--agent',
    'reviewer',
    '--agents',
    `"$(cat -- ${singleQuote(role.agentsFile)})"`,
  ].join(' ');
  return { read: 'command', command };
};
