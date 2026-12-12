import { useContext, useEffect, useRef, useState } from 'react';
import { ACTION_TIMEOUT_MS } from '../lib/bounded-fetch.js';
import { boardUrl } from '../lib/board-path.js';
import { WriteBlock } from '../lib/offline-copy.js';
import { parallelAgentsCapText, workingCounts } from '@plot-pm/domain';
import type { Fleet, RegistryInfo, Supervisor } from '../../contract/schema.js';
import type { NotWorkingEntry } from '../lib/agent-rows/working-agents.js';

/**
 * THE TWO SECTION-HEADER CONTROLS: a switch on NOT STARTED, a stepper on
 * WORKING.
 *
 * Each renders on the section it is ABOUT. NOT STARTED holds work nobody has
 * taken, so *is the queue being served?* goes there. WORKING holds the running
 * agents, so *how many may run at once?* is a statement about that section's
 * contents. Read together they are the model — serve the queue / this many at a
 * time — which is why they are two controls in two places, not one panel.
 *
 * ## Server truth, optimistically echoed
 *
 * The authoritative state lives on the server, in `.plot/state/`, and reaches
 * here on `fleet.fleetControls` every poll. A control that rendered that value
 * directly would lag up to one poll (4 s) behind a click, which a spinbutton
 * cannot afford. So each control keeps a local echo: a click updates the echo
 * and POSTs, and the POST's RESPONSE — the server's own resulting state — is
 * adopted as the new truth. Between the click and the response, incoming polls
 * are ignored for the field being written, so a 4 s-old poll cannot clobber a
 * value the operator just set. Once no write is outstanding, the poll is the
 * truth again — which is what keeps two boards agreeing.
 *
 * ## This slice dispatches nothing
 *
 * The switch records an intention slice 3 reads; turning it on here starts no
 * agent. Turning either off is a promise about the FUTURE only — it never stops
 * a running worker, whose home is the agent panel.
 */

/** The floor the stepper refuses to cross, matching the server's own clamp. */
export const MIN_PARALLEL_AGENTS = 1;

/**
 * POST a partial change and return the server's resulting controls, or null on
 * any failure. Same-origin by construction — this page is the board's own
 * origin — so the request carries no special headers; the browser sets
 * `sec-fetch-site` and `origin`, which is exactly what the endpoint checks.
 */
async function postControls(
  patch: Partial<Fleet['fleetControls']>,
): Promise<Fleet['fleetControls'] | null> {
  try {
    // The one endpoint both controls write through.
    const res = await fetch(boardUrl('/api/fleet-controls'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
      signal: AbortSignal.timeout(ACTION_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as Fleet['fleetControls'];
    if (typeof body?.autoDispatch !== 'boolean' || typeof body?.parallelAgents !== 'number') {
      return null;
    }
    return body;
  } catch {
    return null;
  }
}

/**
 * The auto-dispatch switch, for the NOT STARTED header.
 *
 * A real `checkbox` with a text label, so a screen reader announces both its
 * ROLE and its checked state — `role="switch"` was considered and rejected: the
 * board owns no switch styling and a native checkbox already announces on/off,
 * where a bare `role="switch"` on a `<span>` would need the whole keyboard and
 * `aria-checked` contract rebuilt by hand. The label text carries the meaning
 * (*Auto-dispatch*) so the control is not a naked box a reader must guess at.
 */
export function AutoDispatchSwitch({ value }: { value: boolean }) {
  // The local echo, seeded from the server and re-seeded by every poll UNLESS a
  // write is in flight — see the effect below.
  const [checked, setChecked] = useState(value);
  // The offline reason, while the page shows the service worker's copy.
  const block = useContext(WriteBlock);
  const [busy, setBusy] = useState(false);
  // Whether a write is outstanding, in a ref so the reconciling effect reads the
  // live value rather than a closed-over stale one.
  const writing = useRef(false);

  // Adopt the server's value on each poll — but only when no write is
  // outstanding. A poll that lands mid-write carries the value from BEFORE the
  // click, and adopting it would flip the switch back under the operator's hand.
  useEffect(() => {
    if (!writing.current) setChecked(value);
  }, [value]);

  const toggle = async () => {
    if (block !== null) return;
    const next = !checked;
    setChecked(next); // optimistic
    setBusy(true);
    writing.current = true;
    const result = await postControls({ autoDispatch: next });
    writing.current = false;
    setBusy(false);
    // Adopt the server's answer on success; roll the echo back on failure so the
    // control never claims a state the server did not accept.
    setChecked(result ? result.autoDispatch : value);
  };

  return (
    <label className="delivery-fleet-switch flex items-center gap-1.5" title={block ?? undefined}>
      <input
        type="checkbox"
        data-fleet-auto-dispatch
        checked={checked}
        disabled={busy || block !== null}
        onChange={() => void toggle()}
      />
      auto-dispatch
    </label>
  );
}

/** The four switches beside auto-dispatch, with the label each shows. */
const AUTO_SWITCHES = {
  autoReview: 'auto-review',
  autoVerify: 'auto-verify',
  autoDesign: 'auto-design',
  autoAdmit: 'auto-admit',
} as const;

export type AutoSwitchName = keyof typeof AUTO_SWITCHES;

/**
 * One of the four agent switches — auto-review, auto-verify, auto-design,
 * auto-admit — in
 * the Fleet header. It echoes optimistically and writes through
 * `/api/fleet-controls` like the auto-dispatch switch, and rolls back where the
 * server refuses.
 */
export function AutoSwitch({ name, value }: { name: AutoSwitchName; value: boolean }) {
  const [checked, setChecked] = useState(value);
  // The offline reason, while the page shows the service worker's copy.
  const block = useContext(WriteBlock);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);

  useEffect(() => {
    if (!writing.current) setChecked(value);
  }, [value]);

  const toggle = async () => {
    if (block !== null) return;
    const next = !checked;
    setChecked(next);
    setBusy(true);
    writing.current = true;
    const result = await postControls({ [name]: next });
    writing.current = false;
    setBusy(false);
    setChecked(typeof result?.[name] === 'boolean' ? result[name] : value);
  };

  return (
    <label className="delivery-fleet-switch flex items-center gap-1.5" title={block ?? undefined}>
      <input
        type="checkbox"
        data-fleet-auto-switch={name}
        checked={checked}
        disabled={busy || block !== null}
        onChange={() => void toggle()}
      />
      {AUTO_SWITCHES[name]}
    </label>
  );
}

/**
 * The parallel-agent cap, for the WORKING header — a real `spinbutton`.
 *
 * Not two buttons beside a label: a `spinbutton` is the ARIA role for a numeric
 * value with increment/decrement, and building it as such is what lets a screen
 * reader read the value and its bounds. The `−` and `+` are its two adjusters,
 * and the number between them is announced through `aria-valuenow`. It refuses
 * to go below {@link MIN_PARALLEL_AGENTS}: a cap of zero is a stopped fleet
 * expressed as a number, which the switch already says better.
 *
 * ArrowUp / ArrowDown adjust it from the keyboard, which is the spinbutton's
 * expected interaction — a reader who lands on it with Tab can change it without
 * reaching for the two buttons.
 */
export function ParallelAgentsStepper({ value }: { value: number }) {
  const [count, setCount] = useState(value);
  // The offline reason, while the page shows the service worker's copy.
  const block = useContext(WriteBlock);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);

  useEffect(() => {
    if (!writing.current) setCount(value);
  }, [value]);

  const commit = async (next: number) => {
    // The floor lives here as well as on the server: a control that let the
    // value reach 0 and relied on the endpoint to raise it would flash a 0 the
    // fleet never runs at.
    if (block !== null) return;
    const bounded = Math.max(MIN_PARALLEL_AGENTS, next);
    if (bounded === count && !writing.current) return;
    setCount(bounded); // optimistic
    setBusy(true);
    writing.current = true;
    const result = await postControls({ parallelAgents: bounded });
    writing.current = false;
    setBusy(false);
    setCount(result ? result.parallelAgents : value);
  };

  const atFloor = count <= MIN_PARALLEL_AGENTS;
  const words = parallelAgentsCapText(count);

  return (
    <span
      role="spinbutton"
      data-fleet-parallel-agents
      aria-label={words.label}
      aria-valuenow={count}
      aria-valuemin={MIN_PARALLEL_AGENTS}
      aria-valuetext={words.valueText}
      aria-disabled={block !== null || undefined}
      title={block ?? undefined}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          void commit(count + 1);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          void commit(count - 1);
        }
      }}
      className="delivery-fleet-stepper inline-flex items-center gap-1"
    >
      {/*
        THE LABEL LEADS AND THE WIDGET IS FLUSH RIGHT. The control sits in a
        right-aligned column, so whichever of its own children is last lands on
        the section's right edge — and that edge should hold the `+` a reader
        aims at, not the words explaining it. Reading order is unchanged:
        *parallel agents cap* then the value.
      */}
      <span aria-hidden data-fleet-parallel-label className="mr-0.5">
        {words.label}
      </span>
      <button
        type="button"
        data-fleet-parallel-decrement
        // `aria-hidden` on the two adjusters: the spinbutton itself carries the
        // value and its bounds for a screen reader, and the buttons would
        // otherwise announce as two more unlabelled controls beside it. A sighted
        // reader clicks them; a screen-reader reader uses Arrow keys on the
        // spinbutton, which is the role's own interaction.
        aria-hidden
        tabIndex={-1}
        disabled={busy || atFloor || block !== null}
        onClick={() => void commit(count - 1)}
        className="delivery-fleet-step flex items-center justify-center leading-none"
      >
        −
      </button>
      <span data-fleet-parallel-value className="min-w-[1.5ch] text-center tabular-nums">
        {count}
      </span>
      <button
        type="button"
        data-fleet-parallel-increment
        aria-hidden
        tabIndex={-1}
        disabled={busy || block !== null}
        onClick={() => void commit(count + 1)}
        className="delivery-fleet-step flex items-center justify-center leading-none"
      >
        +
      </button>
    </span>
  );
}

/**
 * WHAT A READER CAN ACT ON, beside the WORKING heading — and nothing else.
 *
 * The header carried five figures in one line: the cap's own label, a registry
 * size, a filter gap, a manifest split and a supervisor reading, all
 * `·`-separated in reading order. Their combined width is what moved the
 * stepper between renders, and the stepper is the thing an operator aims at.
 * So the counts stay on the left, where text belongs, and the control leaves
 * them.
 *
 * COLLAPSED TO WHAT DISAGREES WITH SOMETHING. Each figure earns its place by
 * stating a fact neither the tally nor the rows already carry:
 *
 * - `N not working` — registry entries the section is NOT showing, because
 *   their worker is finished, stalled or gone. A click opens the list of them
 *   inside the card: desk, branch, and why each stopped (`notWorkingEntries`).
 *   An entry whose state nobody read is not in it (`workingCounts`).
 * - the filter gap — printed only when a filter WOULD hide a live worker.
 * - the registry fact — `registryFact` in the domain, printed only where it
 *   holds: `14 of 17 agents have no registry file`, or the warning where no
 *   agent has one.
 * - the unread fact — `the board could not read the state of 13 worktrees`,
 *   amber, printed only where a state read gave no answer.
 *
 * NONE OF THE THREE IS PRINTED WHEN IT AGREES — a zero is an absence and is
 * rendered as one. A header that always prints every figure trains a reader to
 * skip the line, which is how a correct sentence sat in a chip for an hour on
 * 2026-09-09.
 */
export const WorkingCounts = ({
  notWorking = [],
  hiddenByFilter,
  registry,
}: {
  /**
   * Registry entries whose worker is not live — finished, stalled, exited,
   * gone — with why each stopped. The section shows the live ones, so this is
   * what it is not showing.
   */
  notWorking?: readonly NotWorkingEntry[];
  /** Live workers a sprint filter would hide if it were applied. */
  hiddenByFilter?: number;
  /** The registry read, for the one fact about it that holds. */
  registry?: RegistryInfo;
}) => {
  const [open, setOpen] = useState(false);
  const showHidden = typeof hiddenByFilter === 'number' && hiddenByFilter > 0;
  const { stopped, registry: fact, unread } = workingCounts(notWorking, registry);
  if (stopped.length === 0 && !showHidden && fact === null && unread === null) return null;

  return (
    <div className="delivery-fleet-counts w-full min-w-0">
      <span className="flex flex-wrap items-baseline gap-x-1.5">
        {stopped.length > 0 && (
          <button
            type="button"
            data-fleet-working
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="tabular-nums hover:underline"
          >
            · {stopped.length} not working {open ? '▾' : '▸'}
          </button>
        )}
        {showHidden && (
          <span
            data-fleet-hidden-by-filter
            className="delivery-text-warn tabular-nums"
            title={`${hiddenByFilter} live workers on plans outside the selected sprint filter`}
          >
            ({hiddenByFilter} hidden by filter)
          </span>
        )}
        {fact !== null && (
          <span data-fleet-registry-fact className={fact.warn ? 'delivery-text-warn' : undefined}>
            · {fact.text}
          </span>
        )}
        {unread !== null && (
          <span data-fleet-registry-unread className="delivery-text-warn">
            · {unread.text}
          </span>
        )}
      </span>
      {open && stopped.length > 0 && (
        <ul data-fleet-not-working className="mt-1 grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] gap-x-3 text-xs">
          {stopped.map((e) => (
            <li key={e.key} data-fleet-not-working-entry={e.why} className="col-span-3 grid grid-cols-subgrid items-baseline">
              <span className="delivery-truncate font-mono" title={e.desk}>{e.desk === '' ? '—' : e.desk}</span>
              <span className="delivery-truncate font-mono" title={e.branch}>{e.branch === '' ? '—' : e.branch}</span>
              <span data-fleet-not-working-why>{e.why}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/**
 * WHETHER ANYTHING SUPERVISES THESE AGENTS — on its own line under the WORKING
 * heading, and neither a control nor a count.
 *
 * ## Why it is not in the stepper any more
 *
 * Wave 2 shipped this inside `ParallelAgentsStepper`, which was right while
 * there was no header layout to hang it on and is wrong now, for two reasons
 * that are both about the `spinbutton` it was nested in. A screen reader
 * announces a `spinbutton`'s contents as part of the control's value, so the
 * outage sentence was read as the cap's reading. And the control is now
 * right-aligned, which would have carried the alert into the control column —
 * making an alert compete for the edge a control owns.
 *
 * So it takes its own line: *"It is not a control and it is louder than a
 * status; competing for either edge would make it one of them."*
 *
 * ## Nothing is decided here
 *
 * `shown`, `label`, `detail` and `prominence` all arrive from
 * `supervisorVerdict` in the domain, asserted in
 * `packages/domain/test/supervisor-reading.test.ts` with no browser. This maps
 * `prominence` to class strings and renders the words it was given. THE WORD IS
 * NOT CHOSEN HERE: the label says FLEET because the domain says so, since
 * `/plot-fleet` is the command a person types and no supervisor command exists.
 * A prefix concatenated here would be a second vocabulary no test of the rule
 * could see.
 *
 * `alert` — the fleet stopped while agents run — is the level a chip cannot
 * carry. Measured 2026-09-09: three agents idle 44-57 minutes with merged PRs,
 * an eligible slice untaken, and this exact sentence in a grey chip a person
 * read for an hour without acting.
 *
 * `warn` — a running fleet whose last tick is stale — is amber and prints its
 * detail, because the label alone does not say what to do.
 *
 * `note` — the `unknown` state — is deliberately NOT amber: a board that could
 * not ask must render neither an alarm nor an all-clear. Promoting it would
 * train the operator to dismiss the alert that matters.
 *
 * IT PRINTS THE REPAIR AND RUNS NOTHING. The detail carries
 * `/plot-fleet --start` as text a person types; a button here would make a page
 * load a lifecycle action, which is the boundary `DESIGN-process.md` draws
 * between the board and fleet control.
 */
export function FleetAlert({ supervisor }: { supervisor?: Supervisor }) {
  if (!supervisor?.shown) return null;
  const loud = supervisor.prominence === 'alert';
  return (
    <div
      data-fleet-supervisor
      data-fleet-supervisor-state={supervisor.state}
      data-fleet-supervisor-prominence={supervisor.prominence}
      // `role="alert"` ONLY when it is one. A `note` that announced itself
      // would interrupt a screen-reader reader to say the board could not ask a
      // question, which is the same over-promotion the colours refuse.
      {...(loud ? { role: 'alert' as const } : {})}
      className={
        loud
          ? 'mb-2 flex flex-wrap items-baseline gap-x-2 rounded border border-red-500 bg-red-50 px-3 py-1 text-xs font-semibold normal-case tracking-normal text-red-700 dark:border-red-500 dark:bg-red-950 dark:text-red-300'
          : `mb-2 flex flex-wrap items-baseline gap-x-2 px-3 text-xs font-normal normal-case tracking-normal ${
              supervisor.prominence === 'warn'
                ? 'text-amber-600 dark:text-amber-500'
                : 'text-slate-400 dark:text-slate-500'
            }`
      }
      title={supervisor.detail}
    >
      <span data-fleet-supervisor-label>
        {loud && <span aria-hidden>⚠ </span>}
        {supervisor.label}
      </span>
      {/*
        THE CONSEQUENCE AND THE REPAIR, in the domain's own words. The detail is
        the sentence that names what will not happen and what to type; the chip
        carried it in a `title` only, where a reader who never hovered never saw
        it. On its own line there is room to print it, and the outage this plan
        was written from is exactly the case where the reader needed the
        sentence rather than the word.
      */}
      {(loud || supervisor.prominence === 'warn') && (
        <span data-fleet-supervisor-detail className="font-normal">
          {supervisor.detail}
        </span>
      )}
    </div>
  );
}
