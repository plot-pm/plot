import type { Card as PlanCardData, DispatchInfo, StoryCard } from '../../contract/schema.ts';
import { planRoute } from '@plot-pm/domain/rules/plan-reference';
import { planStatusWord } from '@plot-pm/domain/rules/plan-status-word';
import { linkTargetOf, type BoardLinks } from '../lib/plan.ts';
import { presentCard, UNREADABLE_CARD, type CardBoard, type CardSections, type PresentedAction } from '../lib/card-presentation.ts';
import { Card, type LinkFor } from './Card.tsx';
import { ApproveButton } from './ApproveButton.tsx';
import { InterrogateButton } from './InterrogateButton.tsx';
import { DeliverButton } from './DeliverButton.tsx';
import { SupersedeButton } from './SupersedeButton.tsx';
import { boardUrl } from '../lib/board-path.ts';

type Card = PlanCardData;

// Colour only ever REPEATS what the column header already says in symbol and
// word — it must not be the sole carrier of the human/agent distinction.
const PHASE_ACCENT: Record<string, string> = {
  neutral: 'border-l-slate-300',
  Discovery: 'border-l-sky-400',
  Design: 'border-l-slate-400',
  Development: 'border-l-green-500',
  Testing: 'border-l-violet-500',
  Released: 'border-l-orange-500',
};

/** The PR fields that {@link checksDetail} reads. */
type ChecksReadings = Pick<PlanCardData['prs'][number], 'checks' | 'mergeable' | 'checksSha' | 'checksLookup'>;

/** The commit the checks ran against, or the sentence for a reading with no commit. */
const checksShaSuffix = (checksSha: string | undefined): string =>
  checksSha === undefined || checksSha === ''
    ? ' No commit is recorded for these checks.'
    : ` @${checksSha.slice(0, 7)}`;

/**
 * The sentence a PR link's title carries for its checks.
 *
 * @param readings - the PR's checks, mergeability, check commit and lookup word.
 * @returns one sentence per checks state; `unknown` says the board could not ask, never that the PR has no checks.
 */
const checksDetail = (readings: ChecksReadings): string => {
  if (readings.checks === 'green') return 'Every check on this pull request concluded successfully.';
  if (readings.checks === 'failing') {
    return 'A check on this pull request failed, or one is waiting for a person to approve the run.' + checksShaSuffix(readings.checksSha);
  }
  if (readings.checks === 'pending') {
    return 'A check on this pull request is queued or running. A machine is the blocker.' + checksShaSuffix(readings.checksSha);
  }
  if (readings.checks === 'unknown') {
    return readings.checksLookup === 'skipped'
      ? 'This pass did not look up this pull request’s checks — it will be asked on a later pass. This is not the same fact as the host having no opinion.'
      : 'The board could not find out what this pull request’s checks say, so no build state was ever established. This is not the same fact as the pull request having no checks.';
  }
  return readings.mergeable === 'conflicting'
    ? 'This pull request has no checks because the branch does not merge cleanly, so the host started no run. Rebase it and the checks will follow.'
    : 'This pull request has no checks. No workflow ran against it, and the host was able to say so.';
};

/**
 * Approved, started or not. `plot-dispatch.sh` hard-gates on phase `approved`
 * and refuses every other one — Draft exits 1 with "Review it, then:
 * /plot-approve" — so a control keyed on anything narrower would sit on plans
 * where it could only fail, or hide from approved-but-unstarted plans, which is
 * the first-dispatch case the button is most for.
 *
 * Reads `controls.dispatch`, which the server decides from the plan's status
 * (`approved` or `in-progress`). Kept as a named predicate: the dispatch gate it
 * mirrors lives in a shell script that cannot import it.
 */
export function isApproved(card: Card): boolean {
  return card.controls.dispatch;
}

/**
 * A plan still under review — the one state `/plot-approve` acts on.
 *
 * Reads `controls.approve`, which the server decides from the plan's state:
 * `draft` and `design` both qualify. The card makes no column-name judgment.
 *
 * Note what this deliberately does NOT check: whether the plan PR is ready,
 * whether one exists, what review channel the plan declared. Every one of those
 * is a precondition of `/plot-approve`, and copying any of them here would put
 * the same rule in two places — the failure mode the skill-shaped indirection
 * exists to prevent. The command refuses in its own words; the card shows them.
 *
 * Exported for test: "only Draft cards, and every Draft card" is the assertion
 * the plan names twice, and both halves are this one expression.
 */
export function isDraft(card: Card): boolean {
  return card.controls.approve;
}

/**
 * The interrogation badge's text, or "" when there is nothing to say.
 *
 * **Draft and Design.** Past Design the count is history: approval settled
 * the question it measures. Reads `controls.roundsBadge`, which the server decides
 * from the plan's state: `draft` and `design` qualify.
 *
 * **Absent and 0 are two statements, and both render.** `undefined` means no
 * interrogation is recorded, and the badge says `not interrogated`; a recorded
 * 0 says `0 rounds` — the plan went through the skill and it found nothing. The
 * check is on `undefined` itself: `?? 0` would erase the distinction the
 * contract keeps the field optional to carry (`schema.ts`, `rounds`).
 * {@link roundsRecorded} tells the two apart for styling.
 */
export function roundsBadgeText(card: Card): string {
  if (!card.controls.roundsBadge) return '';
  if (card.rounds === undefined) return 'not interrogated';
  return card.rounds === 1 ? '1 round' : `${card.rounds} rounds`;
}

/** Whether the plan records a `Rounds:` value at all, 0 included. */
export const roundsRecorded = (card: Card): boolean => card.rounds !== undefined;

/**
 * The badge's classes: a recorded count takes the filled neutral badge, and an
 * absent one an outlined, italic badge, so the two never read alike.
 */
export const roundsBadgeClass = (card: Card): string =>
  roundsRecorded(card)
    ? ''
    : 'border border-dashed border-slate-400 bg-transparent italic text-slate-600 dark:border-slate-500 dark:bg-transparent dark:text-slate-300';

/**
 * The card's sections with its status word first among the signals, from
 * `planStatusWord`; the sections unchanged where the status has no word.
 */
export const withStatusWord = (sections: CardSections, card: Card): CardSections => {
  const status = planStatusWord(card.status);
  if (status === null) return sections;
  const word = {
    text: status.word, tone: status.tone, pr: null, icon: null, dot: null, ref: null,
    detail: 'Every slice of this tracer plan merged',
    data: { 'status-word': status.word },
  };
  return { ...sections, status: { ...sections.status, signals: [{ kind: 'piece', piece: word }, ...sections.status.signals] } };
};

export interface PlanCardProps {
  card: Card;
  /** The column's `accent`: a default phase's name, or `'neutral'`. */
  accent?: string;
  /** Show the sprint badge (suppressed when a sprint filter is active). */
  showSprint: boolean;
  /** Show the story badge (suppressed when a story filter is active). */
  showStory: boolean;
  /**
   * Whether this server will act on Start work, and why not. Absent where the
   * board has not said — the button then does not render at all, rather than
   * offering a control whose outcome is unknown.
   */
  dispatch?: DispatchInfo;
  /**
   * Whether this server will act on Approve, and why not. Its own field rather
   * than a reading of `dispatch`: a board on localhost in a project that has
   * declared no `Approve command` can start work and cannot approve, and one
   * flag could not say that. Absent where the board has not said — the button
   * then does not render at all.
   */
  approve?: DispatchInfo;
  /**
   * Whether this server will act on Interrogate, and why not. Absent where the
   * board has not said — the button then does not render.
   */
  interrogate?: DispatchInfo;
  /** Whether this server will act on Deliver, and why not. Absent leaves Deliver off. */
  deliver?: DispatchInfo;
  /** The board the card renders on; it decides only which row is emphasised. */
  board?: CardBoard;
  /** Bumps once per board refresh; the Start work button counts these. */
  pulse?: number;
  /** A Start work click became outstanding (true) or settled (false). */
  onStarting?: (active: boolean) => void;
  /** Open the plan in the in-board modal (plain left-click only). */
  onOpen: (card: Card) => void;
  /**
   * The story card for `card.story`, when the board collected one. Absent for a
   * plan with no story and for one naming a story nobody has written — the
   * story then stays plain text, never a link that 404s.
   */
  story?: StoryCard;
  /** Open the story in the in-board overlay (plain left-click only). */
  onOpenStory?: (story: StoryCard) => void;
  /** Open a sprint in the in-board sprint view. Absent leaves the sprint as text. */
  onOpenSprint?: (sprintSlug: string) => void;
  /** The board's lookups for the items the card names; absent leaves every related item as text. */
  links?: BoardLinks;
  /**
   * Mark this card as the one just arrived at — a ring, and the anchor the
   * board scrolls to. Transient: it says *here you are*, not *this is selected*,
   * so it clears on the next interaction rather than persisting as a filter.
   */
  highlighted?: boolean;
}

/**
 * A plan's card on the planning board and in swimlanes: its `facts`, worded by
 * `presentCard` and rendered by the shared `<Card>`. This component only wires
 * each enabled action to the control that runs it, and each named item to its
 * link.
 */
export function PlanCard({
  card,
  accent = 'neutral',
  showSprint,
  showStory,
  dispatch,
  approve,
  interrogate,
  deliver,
  board = 'plans',
  pulse = 0,
  onStarting,
  onOpen,
  story,
  onOpenStory,
  onOpenSprint,
  links,
  highlighted = false,
}: PlanCardProps) {
  // A card the payload carries no facts for cannot be worded; it shows its
  // title and says so, rather than taking the whole board down with it.
  if ((card as Partial<Card>).facts === undefined) {
    return (
      <article
        id={`plan-${card.slug}`}
        data-card
        data-card-unreadable
        className={`flex flex-col gap-1.5 rounded-xl border border-l-4 border-(--card-border) bg-(--card-surface) p-4 shadow-(--card-shadow) ${PHASE_ACCENT[accent] ?? PHASE_ACCENT.neutral}`}
      >
        <a
          href={boardUrl(planRoute(card.path))}
          data-card-title
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            onOpen(card);
          }}
          className="text-sm font-medium text-slate-900 hover:underline dark:text-slate-100"
        >
          {card.title}
        </a>
        <span data-alert="unreadable-card" className="text-xs text-amber-700 dark:text-amber-400">{UNREADABLE_CARD}</span>
      </article>
    );
  }
  const hide = [...(showStory ? [] : ['stories' as const]), ...(showSprint ? [] : ['sprints' as const])];
  const unavailable = {
    'start-work': dispatch?.reason,
    approve: approve?.reason,
    'approve-spike': approve?.reason,
    'confirm-slices': approve?.reason,
    interrogate: interrogate?.reason,
    deliver: deliver?.reason,
    supersede: approve?.reason,
  };
  // The Testing column emphasises the status panel; every other planning column the footer.
  const where = board === 'plans' && accent === 'Testing' ? 'testing' : board;
  const sections = withStatusWord(presentCard(card.facts, where, { hide, unavailable, now: Date.now() }), card);

  // The board's lookups, with this card's own story first: the card was handed it directly.
  const lookups: BoardLinks = {
    ticketHref: (key) => links?.ticketHref(key),
    branchHref: (branch) => links?.branchHref(branch),
    storyOf: (slug) => (story && slug === story.slug ? story : links?.storyOf(slug)),
    planOf: (slug) => links?.planOf(slug),
  };

  /** Each item the card names, linked by `linkTargetOf`; a board view opens only where its handler exists. */
  const linkFor: LinkFor = (ref, aspect = 'item') => {
    const target = linkTargetOf(ref, aspect, card.prs, lookups);
    if (target === null) return null;
    const { opens } = target;
    if (opens === null) {
      if (ref.kind !== 'slice' || aspect === 'build') return { href: target.href, external: true };
      const pr = card.prs.find((one) => one.number === ref.pr && one.url === target.href);
      // The hover keeps the build's whole sentence (the commit it ran against,
      // a skipped lookup).
      const title = pr
        ? checksDetail({ checks: pr.checks, mergeable: pr.mergeable, checksSha: pr.checksSha, checksLookup: pr.checksLookup })
        : undefined;
      return { href: target.href, external: true, title };
    }
    if (opens.kind === 'story') return onOpenStory ? { href: target.href, onOpen: () => onOpenStory(opens.story) } : null;
    if (opens.kind === 'plan') return { href: target.href, onOpen: () => onOpen(opens.card) };
    return onOpenSprint ? { href: target.href, onOpen: () => onOpenSprint(opens.slug) } : null;
  };

  const renderAction = (action: PresentedAction) => {
    switch (action.action) {
      case 'approve':
      case 'confirm-slices':
        return approve
          ? <ApproveButton card={card} approve={approve} onApproving={onStarting} confirm={action.action === 'confirm-slices'} />
          : null;
      case 'approve-spike':
        return approve ? <ApproveButton card={card} approve={approve} onApproving={onStarting} spike /> : null;
      case 'interrogate':
        return interrogate
          ? <InterrogateButton card={card} interrogate={interrogate} pulse={pulse} onActing={onStarting} />
          : null;
      case 'deliver':
        return deliver ? <DeliverButton slug={card.slug} deliver={deliver} onActing={onStarting} /> : null;
      case 'supersede':
        return approve ? <SupersedeButton card={card} planSlugs={links?.planSlugs} onActing={onStarting} /> : null;
      default:
        return null;
    }
  };

  return (
    <Card
      // What `?plan=<slug>` scrolls to.
      id={`plan-${card.slug}`}
      sections={sections}
      titleHref={planRoute(card.path)}
      onOpenTitle={() => onOpen(card)}
      linkFor={linkFor}
      renderAction={renderAction}
      highlighted={highlighted}
    />
  );
}
