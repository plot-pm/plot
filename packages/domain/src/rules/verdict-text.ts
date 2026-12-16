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
export const FINDING_LINE = /^\s*(?:[-*]\s+)?F(\d+)\s+(HIGH|MEDIUM|LOW)\b(.*)$/;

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

