/**
 * Why the board lists no plan while a `Plan source` is declared: the sentence
 * the domain's `planningCloneSentence` words, which names the clone's path.
 * Renders nothing where the payload carries no sentence, an older server's
 * included.
 */
export const PlanningRepoRefusal = ({ sentence }: { sentence?: string | undefined }) =>
  typeof sentence === 'string' && sentence !== '' ? (
    <p
      role="alert"
      data-planning-repo-refusal
      className="mb-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
    >
      {sentence}. The board lists no plan until the Plan source reads.
    </p>
  ) : null;
