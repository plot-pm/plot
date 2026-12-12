import { useState } from 'react';
import type { Card, StoryCard } from '../../contract/schema.ts';
import { planIndexOf, planReference, planRoute, planRouteOfDocLink, storyDateText } from '@plot-pm/domain';
import { storyHref } from '../lib/plan.ts';
import { presentCard } from '../lib/card-presentation.ts';
import { PlanReference } from './PlanReference.tsx';
import { DocModal } from './DocModal.tsx';
import { boardUrl } from '../lib/board-path.ts';

/**
 * Whether a link target may become an `href`: an `http:` or `https:` URL, or a
 * target with no scheme (a board route or a relative path). Control characters
 * and spaces are dropped before the scheme is read, as a browser drops them.
 *
 * @param href - the link target, as written.
 * @returns `true` where the target may be linked.
 */
export const linkableHref = (href: string): boolean => {
  const bare = href.replace(/[\u0000-\u0020\u007f]/g, '');
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(bare)?.[1];
  return scheme === undefined ? !bare.startsWith('//') : /^https?$/i.test(scheme);
};

/**
 * Convert basic markdown to HTML for display.
 *
 * Handles **bold**, *italic*, `code`, and [links](url) — enough for design
 * sections without pulling in a full markdown parser. Every `&`, `<`, `>`, `"`
 * and `'` is escaped first; a link whose target {@link linkableHref} refuses
 * renders as its text.
 *
 * @param text - the markdown, as the story file holds it.
 * @returns the HTML.
 */
export const renderMarkdown = (text: string): string =>
  text
    // Escape HTML first to prevent XSS; quotes too, so no value leaves an attribute.
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    // Handle markdown links [text](url) — rewrite plan/story links to board routes
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, linkText: string, href: string) => {
      const rewrittenHref = planRouteOfDocLink(href);
      if (!linkableHref(rewrittenHref)) return linkText;
      return `<a href="${boardUrl(rewrittenHref)}" class="text-cyan-600 hover:underline dark:text-cyan-400">${linkText}</a>`;
    })
    // Then apply markdown formatting
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code class="rounded bg-slate-200 px-1 dark:bg-slate-700">$1</code>')
    // Convert line breaks
    .replace(/\n/g, '<br />');

export interface StoryModalProps {
  story: StoryCard;
  /**
   * Every card the board holds — the story's plan list is DERIVED from these.
   * Passed whole rather than pre-filtered so the filtering rule lives beside
   * the rendering that depends on it.
   */
  cards: Card[];
  /** The board's plan phases in column order — the order the story's plans read in. */
  phases: readonly string[];
  onClose: () => void;
  /** Switch to the board, filtered to this story. */
  onShowInBoard?: (story: StoryCard) => void;
  /** Navigate to a sprint in the Delivery tab. */
  onOpenSprint?: (sprintSlug: string) => void;
}

/**
 * The story's dates and author. Each date reads as `storyDateText` words it,
 * with the stated value in the element's `title`; a date it cannot read shows
 * nothing.
 */
export const StoryDates = ({ story, now }: { story: StoryCard; now: Date }) => {
  const created = storyDateText(story.created, now);
  const updated = storyDateText(story.updated, now);
  if (created === null && updated === null) return null;
  return (
    <div className="border-b border-slate-200 px-4 py-2 dark:border-slate-700">
      <div className="flex flex-wrap gap-4 text-xs text-slate-500 dark:text-slate-400">
        {created !== null && <span title={story.created}>Created: {created}</span>}
        {updated !== null && <span title={story.updated}>Updated: {updated}</span>}
        {story.author && <span>Author: {story.author}</span>}
      </div>
    </div>
  );
};

/**
 * The story's plans, in board-phase order.
 *
 * DERIVED from the board's own cards, not parsed from the STORY file's
 * hand-maintained "Current Plan" prose. Every fact needed is already on a plan
 * card — `story` and `phase` — and the hand-written section is precisely the
 * thing that drifts: four of twelve open points in one story were stale when
 * swept, because nothing marks an item resolved when its plan lands. A derived
 * list cannot drift.
 *
 * Ordered by phase rather than by title so the row reads as a pipeline: what is
 * still being found, what is in flight, what is done.
 *
 * Exported for test — the disagreement between a stale prose section and the
 * live cards is the assertion that matters, and it is made here.
 */
export function plansInStory(cards: Card[], slug: string, phases: readonly string[]): Card[] {
  const order = new Map<string, number>(phases.map((p, i) => [p, i]));
  return cards
    .filter((c) => c.story === slug)
    .slice()
    .sort((a, b) => (order.get(a.phase) ?? 0) - (order.get(b.phase) ?? 0));
}

/**
 * In-board story viewer — the plan modal's twin, with in-overlay plan navigation.
 *
 * Its HEADER is literally the plan modal's, because both render `DocModal`: a
 * reader who has learned one set of controls should not have to learn a second.
 * Its BODY is its own, and has to be — a story has no worktree, and the thing
 * its card cannot say is what it is MADE OF.
 *
 * When a plan is clicked, the overlay navigates to show that plan's content
 * with a back button to return to the story view — no new overlay is opened.
 *
 * Enhanced to show:
 * - Objective (from `## Objective` section, truncated)
 * - Design section (collapsible, from `## Design` section)
 * - Design docs list (DESIGN-*.md files)
 * - Content indicators (open points, session log)
 * - Plans with in-overlay navigation
 */
/**
 * Build href for a design doc within a story directory.
 * Uses /design/ route with format: /design/<story-slug>/<doc-name>
 */
function designDocHref(story: StoryCard, docName: string): string {
  return `/design/${encodeURIComponent(`${story.slug}/${docName}`)}`;
}

export function StoryModal({ story, cards, phases, onClose, onShowInBoard, onOpenSprint }: StoryModalProps) {
  // The state and the alerts, from the story's facts through the card's own words.
  const sections = story.facts ? presentCard(story.facts, 'stories') : null;
  const status = sections?.status.state ?? null;
  const alerts = (sections?.header.meta ?? []).flatMap((part) =>
    part.kind === 'piece' && part.piece.data.alert !== undefined ? [part.piece] : []);
  const plans = plansInStory(cards, story.slug, phases);
  const planIndex = planIndexOf({ cards });
  // An in-overlay navigation, not a route change: a card found by file always
  // opens, so there is no fall-through to the browser here.
  const openPlanInOverlay = (file: string): boolean => {
    const found = cards.find((c) => c.path === file);
    if (!found) return false;
    setViewingPlan(found);
    return true;
  };
  const [designExpanded, setDesignExpanded] = useState(false);
  // In-overlay navigation: null = story view, Card = plan view, string = design doc
  const [viewingPlan, setViewingPlan] = useState<Card | null>(null);
  const [viewingDesignDoc, setViewingDesignDoc] = useState<string | null>(null);

  // When viewing a design doc, show it in DocModal with back navigation
  if (viewingDesignDoc) {
    return (
      <DocModal
        label="Design Doc"
        ariaLabel={`Design: ${viewingDesignDoc}`}
        route={designDocHref(story, viewingDesignDoc)}
        frameTitle={`Design: ${viewingDesignDoc}`}
        onClose={onClose}
      >
        {/* Back to story button */}
        <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-2 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setViewingDesignDoc(null)}
            className="flex items-center gap-1 text-xs text-cyan-600 hover:underline dark:text-cyan-400"
          >
            ← Back to {story.title || story.slug}
          </button>
        </div>
      </DocModal>
    );
  }

  // When viewing a plan, show a different DocModal with back navigation
  if (viewingPlan) {
    return (
      <DocModal
        label="Plan"
        ariaLabel={`Plan: ${viewingPlan.title}`}
        route={planRoute(viewingPlan.path)}
        frameTitle={`Plan: ${planReference({ file: viewingPlan.path, slug: viewingPlan.slug, issues: viewingPlan.issues ?? [] }, planIndex).label}`}
        onShowInBoard={onShowInBoard && (() => onShowInBoard(story))}
        onClose={onClose}
      >
        {/* Back to story button */}
        <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-2 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setViewingPlan(null)}
            className="flex items-center gap-1 text-xs text-cyan-600 hover:underline dark:text-cyan-400"
          >
            ← Back to {story.title || story.slug}
          </button>
        </div>
      </DocModal>
    );
  }

  return (
    <DocModal
      label="Story"
      ariaLabel={`Story: ${story.title || story.slug}`}
      route={storyHref(story)}
      frameTitle={`Story: ${story.slug}`}
      onShowInBoard={onShowInBoard && (() => onShowInBoard(story))}
      onClose={onClose}
    >
      {/* Status and its alerts, worded by the card mapping */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2 dark:border-slate-700">
        <span className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Status
        </span>
        <span
          data-story-state={status?.data.state ?? ''}
          className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-700 dark:text-slate-300"
        >
          {status?.text ?? 'state unknown'}
        </span>
        {alerts.map((alert) => (
          <span
            key={alert.data.alert}
            data-alert={alert.data.alert}
            className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/50 dark:text-amber-300"
          >
            {alert.text}
            {alert.detail && <span className="font-normal"> — {alert.detail}</span>}
          </span>
        ))}
        {/* Content indicators */}
        {story.hasOpenPoints && (
          <span
            className="rounded bg-violet-100 px-1.5 py-0.5 text-xs font-medium text-violet-700 dark:bg-violet-900/50 dark:text-violet-300"
            title="Has open points to resolve"
          >
            📋 Open points
          </span>
        )}
        {story.hasSessionLog && (
          <span
            className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400"
            title="Has session log"
          >
            📝 Session log
          </span>
        )}
      </div>

      {/* Objective */}
      {story.objective && (
        <div className="border-b border-slate-200 px-4 py-2 dark:border-slate-700">
          <p className="mb-1 text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Objective
          </p>
          <div
            className="text-sm text-slate-700 dark:text-slate-200"
            dangerouslySetInnerHTML={{ __html: renderMarkdown(story.objective) }}
          />
        </div>
      )}

      {/* Design section (collapsible) */}
      {story.design && (
        <div className="border-b border-slate-200 px-4 py-2 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setDesignExpanded(!designExpanded)}
            className="flex w-full items-center justify-between text-left"
          >
            <span className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Design
            </span>
            <span className="text-xs text-slate-400 dark:text-slate-500">
              {designExpanded ? '▼' : '▶'}
            </span>
          </button>
          {designExpanded && (
            <div
              className="prose prose-sm prose-slate mt-2 max-w-none text-xs dark:prose-invert"
              dangerouslySetInnerHTML={{ __html: renderMarkdown(story.design) }}
            />
          )}
        </div>
      )}

      {/* Design docs — clickable links with in-overlay navigation */}
      {story.designDocs && story.designDocs.length > 0 && (
        <div className="border-b border-slate-200 px-4 py-2 dark:border-slate-700">
          <p className="mb-1 text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Design Documents ({story.designDocs.length})
          </p>
          <ul className="space-y-0.5">
            {story.designDocs.map((doc) => (
              <li key={doc}>
                <button
                  type="button"
                  onClick={() => setViewingDesignDoc(doc)}
                  className="text-xs text-cyan-600 hover:underline dark:text-cyan-400"
                >
                  📄 {doc}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <StoryDates story={story} now={new Date()} />

      {/* Plans in this story */}
      <div className="border-b border-slate-200 px-4 py-2 dark:border-slate-700">
        <p className="mb-1 text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Plans in this story ({plans.length})
        </p>
        {plans.length === 0 ? (
          // A real answer, not an empty section: a story that is shaped and not
          // yet planned is a state worth naming, and the same one the swimlane
          // row states as "no plans yet".
          <p className="text-xs text-slate-500 dark:text-slate-400">No plans yet.</p>
        ) : (
          <ul className="space-y-1">
            {plans.map((card) => (
              <li key={card.path} className="flex items-baseline gap-2 text-xs">
                <span className="w-24 shrink-0 text-slate-500 dark:text-slate-400">
                  {card.phase}
                </span>
                <PlanReference
                  answer={planReference({ file: card.path, slug: card.slug }, planIndex)}
                  file={card.path}
                  onOpenPlan={openPlanInOverlay}
                />
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Sprints this story appears in */}
      {story.sprints && story.sprints.length > 0 && (
        <div className="px-4 py-2">
          <p className="mb-1 text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Sprints ({story.sprints.length})
          </p>
          <ul className="space-y-0.5">
            {story.sprints.map((sprint) => (
              <li key={sprint.slug} className="flex items-baseline gap-2 text-xs">
                {onOpenSprint ? (
                  <button
                    type="button"
                    onClick={() => onOpenSprint(sprint.slug)}
                    className="text-cyan-600 hover:underline dark:text-cyan-400"
                  >
                    {sprint.slug}
                  </button>
                ) : (
                  <span className="text-slate-600 dark:text-slate-300">{sprint.slug}</span>
                )}
                <span className="text-slate-400 dark:text-slate-500">
                  ({sprint.planCount} {sprint.planCount === 1 ? 'plan' : 'plans'})
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </DocModal>
  );
}
