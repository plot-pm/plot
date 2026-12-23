import type { AssembledBranch, AssembledPlan, Assembly, PlanWalkHeader } from './plan-walk-assembly.ts';

/**
 * The prose report `plot-fleet-scan.sh --log-pulse` prints: a banner, one block
 * per plan, the notes that qualify the reading, the delta, and the footer.
 */

/** The summary key the shell's `summary:` line spells for the slice count. */
const SLICE_COUNT_KEY = 'waves';

/** What the banner and the notes need beyond the {@link PlanWalkHeader}. */
export interface ReportContext {
  /** How many commits `origin/<main>` holds that the checkout lacks; `null` where git could not count. */
  behind: number | null;
  /** Whether the scan was asked for `--loose`. */
  loose: boolean;
  /** Whether `--loose` could verify PR readiness (a host was asked). */
  looseVerifiable: boolean;
  /** Whether the fetch was skipped (`--offline`). */
  offline: boolean;
  /** Where the estate read its plans. */
  planSource: 'ref' | 'worktree';
  /** The `subject_predates_plan` count the footer carries. */
  subjectPredatesPlan: number;
  /** The merge walk cap, stated where the walk saturated it. */
  mergeScanLimit?: number;
}

/**
 * The first line of the report, with the blank line after it.
 *
 * @param header - the checkout's facts.
 * @param context - the behind count and the `--loose` words.
 * @returns the banner and a blank line.
 */
export const reportBanner = (header: PlanWalkHeader, context: ReportContext): string => {
  let banner = `plot-fleet pulse — ${header.readRef} on origin/${header.main}`;
  if (header.readRef !== 'unknown' && header.localHead !== header.readRef) {
    banner +=
      context.behind !== null && context.behind !== 0
        ? ` (not your checkout ${header.localHead}, ${context.behind} behind)`
        : ` (not your checkout ${header.localHead})`;
  }
  if (context.loose) {
    banner += context.looseVerifiable
      ? ' (loose eligibility)'
      : ' (--loose cannot verify PR readiness without a git host — using strict)';
  }
  return `${banner}\n\n`;
};

/**
 * The note after a branch's name.
 *
 * @param branch - the assembled branch.
 * @param hostWord - the summary's host word.
 * @returns the sentence.
 */
const branchNote = (branch: AssembledBranch, hostWord: string): string => {
  const waits = branch.waitsOn
    .map((name) => (branch.waitsForeign[name] === undefined ? name : `${name} (in ${branch.waitsForeign[name]})`))
    .join(', ');
  switch (branch.state) {
    case 'waiting':
      return `waiting on ${waits}`;
    case 'foreign':
      return `foreign — lives in ${branch.foreignRepo}, not claimed here`;
    case 'blocked':
      return `blocked — no PR found for ${waits}`;
    case 'deferred':
      return `deferred${branch.deferredReason === '' ? '' : ` — ${branch.deferredReason}`}`;
    case 'claimed':
      return `claimed${branch.claimed === '' ? '' : ` (${branch.claimed})`}`;
    case 'merged':
      return 'merged';
    case 'wip':
      return 'in progress';
    case 'unknown':
      return branch.foreignRepo === ''
        ? `unknown — PR could not be read (${hostWord} host)`
        : `unknown — its PR in ${branch.foreignRepo} could not be read`;
    default:
      return 'open';
  }
};

/**
 * One plan's block: its heading, each slice's verdict line and branch lines, and a blank line.
 *
 * @param plan - the assembled plan.
 * @param header - the checkout's facts; `planDir` and `host` are read.
 * @param loose - whether the scan was asked for `--loose`, which prints the degraded note.
 * @returns the block, ending in a blank line.
 */
export const planReport = (plan: AssembledPlan, header: PlanWalkHeader, loose: boolean): string => {
  const file = plan.file.startsWith(header.planDir) ? plan.file.slice(header.planDir.length) : plan.file;
  if (plan.slices.every((slice) => slice.branches.length === 0)) return `== ${file} ==\n  (no branches)\n\n`;
  const blocks = plan.slices.map((slice) => {
    if (slice.branches.length === 0) return '';
    const someoneOnIt = slice.verdict === 'eligible' && slice.free === 0 && slice.taken > 0;
    const head = `  ${slice.name === '' ? '(unnamed)' : slice.name} — ${slice.verdict}${someoneOnIt ? ' — someone-is-on-it' : ''}\n`;
    const degraded =
      loose && slice.looseDegraded.length > 0
        ? `      (--loose degraded to strict: checks unavailable for ${slice.looseDegraded.join(' ')})\n`
        : '';
    const lines = slice.branches.map((b) => `      ${b.branch} — ${branchNote(b, header.host)}\n`).join('');
    return `${head}${degraded}${lines}`;
  });
  return `== ${file} ==\n${blocks.join('')}\n`;
};

/**
 * The note for a host that did not answer in full, by the summary's host word.
 * A spent quota, a burst refusal and an outage each read no PR and need a
 * different response; a partial answer read some PRs, so its note says the
 * list is short rather than absent.
 */
const HOST_NOTES: Readonly<Record<string, string>> = {
  throttled:
    "  note: the git host's rate limit was spent, so no PR could be read. Every\n" +
    "        branch below reads from local evidence alone — a merged branch whose\n" +
    "        ref was deleted reads 'unknown', never 'open', and none was offered\n" +
    '        to --next. The budget refills on a clock; re-run in a few minutes.\n',
  secondary:
    '  note: the git host refused a burst, not a spent budget, so no PR could be\n' +
    '        read. Every branch below reads from local evidence alone and none\n' +
    '        was offered to --next. This clears in seconds — re-run shortly, and\n' +
    '        run fewer scans at once rather than waiting for a reset.\n',
  failed:
    '  note: the git host could not be reached, so no PR could be read. Every\n' +
    '        branch below reads from local evidence alone, and a branch whose\n' +
    "        PR is unknown reads 'unknown' rather than 'open'. This is not a\n" +
    '        rate limit — waiting will not clear it; check the host and auth.\n',
  partial:
    '  note: the git host answered for some states and not others, so the PR\n' +
    '        list below is INCOMPLETE. A branch shown without a PR may have one\n' +
    '        in the state that failed — do not read this as evidence that a\n' +
    '        branch is unreviewed. Re-run to get the whole list.\n',
};

/**
 * The notes that qualify the reading, after the last plan.
 *
 * @param header - the checkout's facts.
 * @param context - the offline and plan-source words.
 * @returns the notes, `''` where none applies.
 */
export const reportNotes = (header: PlanWalkHeader, context: ReportContext): string => {
  let out = '';
  if (header.fetchFailed) {
    out +=
      '  note: git fetch failed — these refs are as current as your last\n' +
      `        successful fetch, not as current as origin/${header.main}.\n` +
      `        ${header.fetchError}\n` +
      '        Stale remote-tracking refs were not pruned either, so a branch\n' +
      '        merged and deleted upstream may still read wip.\n';
  }
  if (context.offline) {
    out +=
      '  note: --offline skipped the fetch, so stale remote-tracking refs were\n' +
      '        not pruned; a branch merged and deleted upstream may read wip\n' +
      '        and hold its wave blocked. Re-run without --offline to settle it.\n';
  }
  if (header.mergeDetect === 'truncated' && context.mergeScanLimit !== undefined) {
    out +=
      `  note: merge scan hit its limit of ${context.mergeScanLimit} — an older merge was not\n` +
      '        read, so a branch merged before it may still read open.\n';
  }
  out += HOST_NOTES[header.host] ?? '';
  if ((header.host === 'failed' || header.host === 'unasked') && header.hostSaid !== undefined && header.hostSaid !== '') {
    out += `        ${header.hostSaid}\n`;
  }
  if (context.planSource !== 'ref') {
    out +=
      `  note: origin/${header.main} could not be read — plans were listed from this\n` +
      '        checkout instead, so the list is only as current as your last pull.\n';
  }
  return out;
};

/**
 * The last two lines of the report.
 *
 * @param assembly - the assembly.
 * @param header - the checkout's facts.
 * @param context - the `subject_predates_plan` count.
 * @returns `Pulse complete.` and the `summary:` line.
 */
export const reportFooter = (assembly: Assembly, header: PlanWalkHeader, context: ReportContext): string => {
  const s = assembly.summary;
  const done = 'Pulse complete. This report is derived — nothing was changed.\n';
  if (s.plans === 0) {
    return `${done}summary: plans=0 ${SLICE_COUNT_KEY}=0 branches=0 claimed=0 claimable=0 eligible=0 blocked=0 deferred=0 waiting=0 prereq_missing=0 main=${header.main}\n`;
  }
  return `${done}summary: plans=${s.plans} ${SLICE_COUNT_KEY}=${s.sliceCount} branches=${s.branches} claimed=${s.claimed} claimable=${s.eligible} eligible=${s.eligible} blocked=${s.blocked} deferred=${s.deferred} waiting=${s.waiting} prereq_missing=${s.prereqMissing} merge_detect=${header.mergeDetect} subject_predates_plan=${context.subjectPredatesPlan} host=${header.host} main=${header.main}\n`;
};
