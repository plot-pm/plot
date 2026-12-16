import type { FixerAttemptsRecord } from '../entities/fixer-attempts.ts';
import type { RouteDecisionRecord } from '../entities/route-decision.ts';
import type { TicketRecord } from '../entities/ticket-record.ts';
import type { PortResult } from '../port-result.ts';
import type { RunLogLine } from '../entities/run-log-line.ts';
import type { ClosedIssues } from '../ports/tracker.ts';
import { personOutcome } from './person-outcome.ts';
import { reviewRoutes, reviewVerdict, type FindingRoute } from './review-verdict.ts';
import { routeOutcome, type Route, type RouteSeverity } from './route-outcome.ts';
import { shapeRouteWord } from './shape-route.ts';
import { slugOf } from './state-transition.ts';

/** One review verdict file of a sprint PR, with the plan its PR belongs to. */
export interface SprintVerdictReading {
  /** The PR's number. */
  pr: number;
  /** The head SHA the verdict reviewed. */
  head: string;
  /** The plan the PR's branch belongs to, as a slug or a plan file name without `.md`; `''` where none is known. */
  plan: string;
  /** When the verdict was written, ISO-8601. */
  at: string;
  /** The verdict file's contents. */
  text: string;
}

/** The readings {@link sprintFindings} builds the sections from. */
export interface SprintFindingsInput {
  /** The sprint's `Start:` date, `YYYY-MM-DD`. */
  start: string;
  /** The sprint's `End:` date, `YYYY-MM-DD`, inclusive. */
  end: string;
  /** The plan slugs the sprint names. */
  plans: readonly string[];
  /** The name of the machine whose records were read. */
  machine: string;
  /** Every run-log line on this machine, or null where this machine holds no run log. */
  runLog: readonly RunLogLine[] | null;
  /** The verdict files of the sprint's PRs. */
  verdicts: readonly SprintVerdictReading[];
  /** The fixer attempts records of the sprint's PRs. */
  attempts: readonly FixerAttemptsRecord[];
  /** The ticket records of the sprint's PRs. */
  tickets: readonly TicketRecord[];
  /** The route decision records of the sprint's PRs. */
  decisions: readonly RouteDecisionRecord[];
  /** The tracker's `issueListClosed` answer from the sprint's Start. */
  closed: PortResult<ClosedIssues>;
  /**
   * When each plan reached Approved, ISO-8601, keyed by the plan's file name
   * without `.md` or by its slug; a plan with no entry reads not approved.
   */
  approvedAt?: Readonly<Record<string, string>>;
}

/** The result of one finding, by the action taken. */
export type FindingResult = 'fixed' | 'deferred' | 'ticketed' | 'dropped' | 'open' | 'recorded' | 'unrouted';

/** One HIGH or MEDIUM finding key of one PR. */
export interface FindingKeyRow {
  pr: number;
  key: string;
  /** The key's last head inside the sprint. */
  head: string;
  severity: 'HIGH' | 'MEDIUM';
  /** The reviewer's route, or the fixer's where a `by fixer` line names the key on its last head. */
  route: Route;
  reason: string;
  result: FindingResult;
}

/** The LOW findings of one PR. */
export interface LowFindingsRow {
  pr: number;
  count: number;
  byRoute: Partial<Record<Route, number>>;
  byResult: Partial<Record<FindingResult, number>>;
}

/** One reviewed head whose verdict carries no `Routes:` line, or a refused one. */
export interface UnroutedHeadRow {
  pr: number;
  head: string;
  high: number;
  medium: number;
  low: number;
  /** `no-routes-line` or `routes-refused`, or the reason of the run-log line where no verdict was read. */
  reason: string;
}

/** The results of one severity, counted. */
export interface SeverityShare {
  severity: RouteSeverity;
  findings: number;
  /** `fixed`, `ticketed`, `deferred` and `dropped`. */
  routed: number;
  /** `open` and `unrouted`. */
  withoutRoute: number;
  recorded: number;
}

/** One Draft ticket plan that a `next-sprint` shape route line names as waiting for a person. */
export interface WaitingPlanRow {
  /** The plan as the line names it. */
  plan: string;
  /** The plan PR of the newest line. */
  pr: number;
  /** The plan PR head of the newest line. */
  head: string;
  /** The causes the lines name, in first-seen order. */
  causes: string[];
  /** Whether the plan reached Approved inside the sprint's dates. */
  approvedByPerson: boolean;
}

/** One `person` run-log line inside the sprint's dates. */
export interface PersonTouchRow {
  at: string;
  act: string;
  detail: string;
  pr: string;
}

/** What {@link sprintFindings} answers. */
export interface SprintFindings {
  keys: FindingKeyRow[];
  low: LowFindingsRow[];
  unrouted: UnroutedHeadRow[];
  /** The ticket plans waiting for a person, in first-seen order; never counted as findings. */
  waiting: WaitingPlanRow[];
  shares: SeverityShare[];
  /** The verdicts with no `Routes:` line and the verdicts read; null where every verdict read carries one. */
  cutOver: { without: number; of: number } | null;
  touches: PersonTouchRow[];
  /** The number of run-log lines read, and of those inside the dates; null where no run log exists. */
  lines: { read: number; inside: number } | null;
  /** The closed listing's answer, as the section names it. */
  closedAnswer: string;
  /** The `## Findings` section, with `### Person touches` as its last part. */
  markdown: string;
}

const DAY_MS = 86_400_000;
const ROUTED: readonly FindingResult[] = ['fixed', 'ticketed', 'deferred', 'dropped'];
const WITHOUT_ROUTE: readonly FindingResult[] = ['open', 'unrouted'];

/** The verdict's route word in the run log's vocabulary: the reviewer's `ticket` is written `same-sprint`. */
const logRoute = (route: FindingRoute): Route => (route === 'ticket' ? 'same-sprint' : route);

/** One keyed finding seen on one head, from a reviewer line or a verdict file. */
interface KeyedSighting {
  head: string;
  severity: RouteSeverity;
  route: Route;
  reason: string;
}

/** The facts read for one PR of the sprint. */
interface PrFacts {
  /** Each reviewed head and the earliest time it was seen. */
  heads: Map<string, number>;
  /** head → key → the reviewer's sighting. */
  keyed: Map<string, Map<string, KeyedSighting>>;
  /** head → key → the last `by fixer` sighting. */
  byFixer: Map<string, Map<string, KeyedSighting>>;
  /** Heads with a `moved` fixer-start line inside the dates. */
  fixerStarted: Set<string>;
  /** head → the unrouted row. */
  unrouted: Map<string, UnroutedHeadRow>;
}

const prFacts = (): PrFacts => ({ heads: new Map(), keyed: new Map(), byFixer: new Map(), fixerStarted: new Set(), unrouted: new Map() });

const seeHead = (facts: PrFacts, head: string, at: number): void => {
  const seen = facts.heads.get(head);
  if (seen === undefined || at < seen) facts.heads.set(head, at);
};

const put = (into: Map<string, Map<string, KeyedSighting>>, head: string, key: string, sighting: KeyedSighting): void => {
  const keys = into.get(head) ?? new Map<string, KeyedSighting>();
  keys.set(key, sighting);
  into.set(head, keys);
};

const escapeCell = (text: string): string => text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

const percent = (n: number, of: number): string => (of === 0 ? `${n}` : `${n} (${Math.round((n / of) * 100)}%)`);

const counts = <K extends string>(record: Partial<Record<K, number>>): string =>
  Object.entries(record).map(([k, n]) => `${k} ${String(n)}`).join(', ');

const closedAnswerOf = (closed: PortResult<ClosedIssues>): string => {
  if (closed.ok) return `answered, ${closed.value.issues.length} closed${closed.value.complete ? '' : ', incomplete'}`;
  return closed.reason === undefined ? closed.why : `${closed.why}: ${closed.reason}`;
};

/**
 * Builds the `## Findings` and `### Person touches` sections of a closed sprint
 * from readings as values.
 *
 * Only lines and verdicts inside the sprint's dates count, by UTC day, and
 * only PRs whose plan the sprint names (a plan file name matches by its slug).
 * `person` lines count by date alone. Each HIGH and MEDIUM finding key of a
 * PR gives one row, read on the key's last head: the reviewer's `route` line
 * for that head and key, else the verdict file's route, with a `by fixer`
 * line on that head replacing the route and the reason. The result is the
 * first that applies:
 *
 * 1. `fixed` — a `moved` fixer-start line names the last head, the head's
 *    HIGH findings and its MEDIUM findings routed `fixer` are the keys the
 *    fixer prompt lists, and an attempt on that head recorded a `pushedSha`.
 * 2. `deferred` (HIGH) — an `accept` decision names the head, or a ticket
 *    covers it with the route `next-sprint`.
 * 3. `ticketed` (HIGH) — a ticket covers the head with the route
 *    `same-sprint`, and the closed listing names it closed inside the dates.
 * 4. `dropped` — the route is `drop`.
 * 5. `open` (HIGH) — none of the above.
 * 6. `recorded` (MEDIUM, LOW) — none of the above.
 *
 * LOW findings give one row per PR. A head whose verdict carries no
 * `Routes:` line, or a refused one, gives one `unrouted` row with its
 * counts; a key-free `unrouted` route line with no verdict counts one
 * finding at its severity. A closed listing that does not answer gives no
 * `ticketed` result, and the section names its answer.
 *
 * A `route` line whose reason starts `shape-` names a Draft ticket plan
 * waiting for a person, never a finding: it gives no result, counts in no
 * share, and needs no plan the sprint names, because a Draft ticket plan is no
 * sprint member. Its lines give one row per plan, with the newest line's PR
 * and head and every cause, marked approved by a person where `approvedAt`
 * dates the plan inside the sprint.
 *
 * @param input - the sprint's dates and plans, the machine, and the readings.
 * @returns the rows, the shares per severity, the cut-over count and the Markdown.
 */
export const sprintFindings = (input: SprintFindingsInput): SprintFindings => {
  const from = Date.parse(`${input.start}T00:00:00Z`);
  const to = Date.parse(`${input.end}T00:00:00Z`) + DAY_MS;
  const inside = (at: string): number | null => {
    const t = Date.parse(at);
    return Number.isNaN(t) || Number.isNaN(from) || Number.isNaN(to) || t < from || t >= to ? null : t;
  };
  const plans = new Set(input.plans);
  const named = (plan: string): boolean => plan !== '' && (plans.has(plan) || plans.has(slugOf('plan', plan)));

  const prs = new Map<number, PrFacts>();
  const factsOf = (pr: number): PrFacts => {
    const known = prs.get(pr);
    if (known !== undefined) return known;
    const fresh = prFacts();
    prs.set(pr, fresh);
    return fresh;
  };

  const waitingOf = new Map<string, WaitingPlanRow & { at: number }>();
  const seeWaiting = (plan: string, pr: number, head: string, cause: string, at: number): void => {
    const row = waitingOf.get(plan) ?? { plan, pr, head, causes: [], approvedByPerson: false, at };
    if (at >= row.at) Object.assign(row, { pr, head, at });
    if (!row.causes.includes(cause)) row.causes.push(cause);
    waitingOf.set(plan, row);
  };

  const lines = input.runLog ?? [];
  const touches: PersonTouchRow[] = [];
  let insideCount = 0;
  for (const line of lines) {
    const t = inside(line.at);
    if (t === null) continue;
    insideCount += 1;
    if (line.step === 'person') {
      const person = personOutcome(line.outcome);
      if (person.kind === 'person') touches.push({ at: line.at, act: person.act, detail: person.detail, pr: line.pr });
      continue;
    }
    const pr = Number(line.pr);
    if (line.step === 'route' && line.plan !== '') {
      const decoded = routeOutcome(line.outcome);
      const word = decoded.kind === 'route' && decoded.route === 'next-sprint' ? shapeRouteWord(decoded.reason) : null;
      if (word !== null) {
        if (Number.isSafeInteger(pr) && pr > 0 && line.head !== '') seeWaiting(line.plan, pr, line.head, word, t);
        continue;
      }
    }
    if (!named(line.plan) || !Number.isSafeInteger(pr) || pr <= 0 || line.head === '') continue;
    if (line.step === 'fixer-start') {
      if (line.outcome === 'moved') factsOf(pr).fixerStarted.add(line.head);
      continue;
    }
    if (line.step !== 'route') continue;
    const route = routeOutcome(line.outcome);
    if (route.kind !== 'route') continue;
    const facts = factsOf(pr);
    seeHead(facts, line.head, t);
    if (route.route === 'unrouted') {
      if (!facts.unrouted.has(line.head)) {
        facts.unrouted.set(line.head, {
          pr,
          head: line.head,
          high: route.severity === 'HIGH' ? 1 : 0,
          medium: route.severity === 'MEDIUM' ? 1 : 0,
          low: route.severity === 'LOW' ? 1 : 0,
          reason: route.reason,
        });
      }
      continue;
    }
    if (route.key === undefined) continue;
    const sighting = { head: line.head, severity: route.severity, route: route.route, reason: route.reason };
    if (route.source === 'fixer') put(facts.byFixer, line.head, route.key, sighting);
    else if (!facts.keyed.get(line.head)?.has(route.key)) put(facts.keyed, line.head, route.key, sighting);
  }

  let verdictsRead = 0;
  let verdictsWithout = 0;
  for (const verdict of input.verdicts) {
    const t = inside(verdict.at);
    if (t === null || !named(verdict.plan)) continue;
    verdictsRead += 1;
    const facts = factsOf(verdict.pr);
    seeHead(facts, verdict.head, t);
    const routes = reviewRoutes(verdict.text);
    if (routes.read === 'routed') {
      for (const finding of routes.findings) {
        if (facts.keyed.get(verdict.head)?.has(finding.key)) continue;
        put(facts.keyed, verdict.head, finding.key, {
          head: verdict.head,
          severity: finding.severity,
          route: logRoute(finding.route),
          reason: finding.reason,
        });
      }
      continue;
    }
    if (routes.read === 'unrouted') verdictsWithout += 1;
    const counted = reviewVerdict(verdict.text);
    if (counted.read !== 'counted') continue;
    const { high, medium, low } = counted.counts;
    if (high + medium + low === 0) {
      facts.unrouted.delete(verdict.head);
      continue;
    }
    facts.unrouted.set(verdict.head, {
      pr: verdict.pr,
      head: verdict.head,
      high,
      medium,
      low,
      reason: routes.read === 'unrouted' ? 'no-routes-line' : 'routes-refused',
    });
  }

  const closedIds = new Set<string>();
  if (input.closed.ok) {
    for (const issue of input.closed.value.issues) {
      const closedAt = issue.closedAt === null ? null : inside(issue.closedAt);
      if (closedAt !== null) closedIds.add(issue.id);
    }
  }

  const keys: FindingKeyRow[] = [];
  const low: LowFindingsRow[] = [];
  const unrouted: UnroutedHeadRow[] = [];
  for (const [pr, facts] of [...prs.entries()].sort(([a], [b]) => a - b)) {
    const ticket = input.tickets.find((t) => t.pr === pr);
    const attempts = input.attempts.find((a) => a.pr === pr)?.attempts ?? [];
    const lastHeadOf = new Map<string, string>();
    const ordered = [...facts.heads.entries()].sort(([, a], [, b]) => a - b).map(([head]) => head);
    for (const head of ordered) {
      for (const key of facts.keyed.get(head)?.keys() ?? []) lastHeadOf.set(key, head);
    }
    const lowRow: LowFindingsRow = { pr, count: 0, byRoute: {}, byResult: {} };
    const byKeyNumber = [...lastHeadOf.entries()].sort(([a], [b]) => Number(a.slice(1)) - Number(b.slice(1)));
    for (const [key, head] of byKeyNumber) {
      const reviewer = facts.keyed.get(head)!.get(key)!;
      const fixer = facts.byFixer.get(head)?.get(key);
      const route = fixer?.route ?? reviewer.route;
      const reason = fixer?.reason ?? reviewer.reason;
      const severity = reviewer.severity;
      const prompted = severity === 'HIGH' || (severity === 'MEDIUM' && reviewer.route === 'fixer');
      const pushed = attempts.some((a) => a.headSha === head && a.start !== 'failed' && a.finding.kind === 'high' && a.pushedSha !== undefined);
      const ticketRoute = ticket?.ticket === 'opened' && ticket.heads.includes(head) ? ticket.routes?.[head] : undefined;
      const accepted = input.decisions.some((d) => d.pr === pr && d.head === head && d.decision === 'accept');
      const result: FindingResult =
        prompted && facts.fixerStarted.has(head) && pushed
          ? 'fixed'
          : severity === 'HIGH' && (accepted || ticketRoute === 'next-sprint')
            ? 'deferred'
            : severity === 'HIGH' && ticketRoute === 'same-sprint' && ticket?.ticket === 'opened' && closedIds.has(ticket.id)
              ? 'ticketed'
              : route === 'drop'
                ? 'dropped'
                : severity === 'HIGH'
                  ? 'open'
                  : 'recorded';
      if (severity === 'LOW') {
        lowRow.count += 1;
        lowRow.byRoute[route] = (lowRow.byRoute[route] ?? 0) + 1;
        lowRow.byResult[result] = (lowRow.byResult[result] ?? 0) + 1;
      } else {
        keys.push({ pr, key, head, severity, route, reason, result });
      }
    }
    if (lowRow.count > 0) low.push(lowRow);
    for (const head of ordered) {
      const row = facts.unrouted.get(head);
      if (row !== undefined) unrouted.push(row);
    }
  }

  const shares: SeverityShare[] = (['HIGH', 'MEDIUM', 'LOW'] as const).map((severity) => {
    const results: FindingResult[] = [];
    for (const row of keys) if (row.severity === severity) results.push(row.result);
    if (severity === 'LOW') {
      for (const row of low) {
        for (const [result, n] of Object.entries(row.byResult) as [FindingResult, number][]) results.push(...Array<FindingResult>(n).fill(result));
      }
    }
    const unroutedCount = unrouted.reduce((sum, row) => sum + (severity === 'HIGH' ? row.high : severity === 'MEDIUM' ? row.medium : row.low), 0);
    const routed = results.filter((r) => ROUTED.includes(r)).length;
    const without = results.filter((r) => WITHOUT_ROUTE.includes(r)).length + unroutedCount;
    const recorded = results.filter((r) => r === 'recorded').length;
    return { severity, findings: results.length + unroutedCount, routed, withoutRoute: without, recorded };
  });

  const approvedAt = input.approvedAt ?? {};
  const waiting: WaitingPlanRow[] = [...waitingOf.values()].map(({ at: _at, ...row }) => {
    const approved = approvedAt[row.plan] ?? approvedAt[slugOf('plan', row.plan)];
    return { ...row, approvedByPerson: approved !== undefined && inside(approved) !== null };
  });

  const cutOver = verdictsWithout > 0 ? { without: verdictsWithout, of: verdictsRead } : null;
  const closedAnswer = closedAnswerOf(input.closed);
  const lineCounts = input.runLog === null ? null : { read: input.runLog.length, inside: insideCount };
  const readLine =
    lineCounts === null
      ? `Read on ${input.machine}: no run log on this machine.`
      : `Read on ${input.machine}: ${lineCounts.read} run-log lines, ${lineCounts.inside} from ${input.start} to ${input.end}.`;

  const md: string[] = ['## Findings', '', readLine, '', `Closed tickets: ${closedAnswer}.`, ''];
  md.push('**Shares per severity**', '');
  if (cutOver !== null) md.push(`before cut-over: ${cutOver.without} of ${cutOver.of} verdicts carry no Routes: line`, '');
  md.push('| Severity | Findings | Routed | Without a route | Recorded |', '|---|---|---|---|---|');
  for (const s of shares) {
    md.push(`| ${s.severity} | ${s.findings} | ${percent(s.routed, s.findings)} | ${percent(s.withoutRoute, s.findings)} | ${percent(s.recorded, s.findings)} |`);
  }
  md.push('');
  md.push('**HIGH and MEDIUM findings**', '');
  if (keys.length === 0) md.push('none', '');
  else {
    md.push('| PR | Key | Head | Severity | Route | Reason | Result |', '|---|---|---|---|---|---|---|');
    for (const r of keys) {
      md.push(`| #${r.pr} | ${r.key} | ${r.head.slice(0, 12)} | ${r.severity} | ${r.route} | ${escapeCell(r.reason)} | ${r.result} |`);
    }
    md.push('');
  }
  md.push('**LOW findings per PR**', '');
  if (low.length === 0) md.push('none', '');
  else {
    md.push('| PR | LOW | By route | By result |', '|---|---|---|---|');
    for (const r of low) md.push(`| #${r.pr} | ${r.count} | ${counts(r.byRoute)} | ${counts(r.byResult)} |`);
    md.push('');
  }
  md.push('**Unrouted heads**', '');
  if (unrouted.length === 0) md.push('none', '');
  else {
    md.push('| PR | Head | HIGH | MEDIUM | LOW | Reason |', '|---|---|---|---|---|---|');
    for (const r of unrouted) md.push(`| #${r.pr} | ${r.head.slice(0, 12)} | ${r.high} | ${r.medium} | ${r.low} | ${escapeCell(r.reason)} |`);
    md.push('');
  }
  md.push('**Ticket plans waiting for a person**', '');
  if (waiting.length === 0) md.push('none', '');
  else {
    md.push('| Plan | PR | Head | Causes | Approved |', '|---|---|---|---|---|');
    for (const r of waiting) {
      md.push(`| ${escapeCell(r.plan)} | #${r.pr} | ${r.head.slice(0, 12)} | ${r.causes.join(', ')} | ${r.approvedByPerson ? 'approved by a person' : ''} |`);
    }
    md.push('');
  }
  md.push('### Person touches', '');
  if (lineCounts === null) {
    md.push(`acts a controller sees, read on ${input.machine}: no run log on this machine`);
  } else {
    md.push(`acts a controller sees, read on ${input.machine} from ${lineCounts.read} run-log lines; the plan lifecycle moves, \`release-approve\`, \`release-finish\`, \`repair-pr\` and a manual \`dispatch\` write no line.`, '');
    if (touches.length === 0) md.push('none');
    else {
      md.push('| When | Act | Detail | PR |', '|---|---|---|---|');
      for (const r of touches) md.push(`| ${r.at} | ${r.act} | ${escapeCell(r.detail)} | ${r.pr === '' ? '' : `#${r.pr}`} |`);
    }
  }
  md.push('');

  return { keys, low, unrouted, waiting, shares, cutOver, touches, lines: lineCounts, closedAnswer, markdown: md.join('\n') };
};
