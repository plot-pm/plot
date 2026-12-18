import {
  type ControllerAction,
  type FinalAction,
  type NoReceiptAction,
  type WorkAction,
  controllerEndpoint,
  controllerRefusalText,
  finalControllerRefusal as publicFinalRefusal,
  finalRefusalText,
  gateShellQuote,
  isWorkAction,
} from './controller-gate.ts';

/**
 * The lines naming the board-free command of `dispatch` and `restart`, or
 * `null` for every other action.
 *
 * @param action - the action the command runs.
 * @param scriptDir - the absolute directory holding the plot scripts.
 * @returns the two lines, or `null`.
 */
const workCommandLines = (action: ControllerAction, scriptDir: string): readonly string[] | null =>
  action === 'dispatch'
    ? [
        `      node ${gateShellQuote(`${scriptDir}/board/plot-dispatch-command.mjs`)} <slug>`,
        `    which runs with no board. With the board up, ${controllerEndpoint(action)} is its button, and /plot-dispatch asks it.`,
      ]
    : action === 'restart'
      ? [
          `      node ${gateShellQuote(`${scriptDir}/board/plot-restart-command.mjs`)} <branch>`,
          `    which runs with no board. With the board up, ${controllerEndpoint(action)} is its button.`,
        ]
      : null;

/**
 * The refusal for a controller-owned action called with no controller receipt,
 * for the public and the work actions alike.
 *
 * @param action - the action the command runs.
 * @param scriptDir - the absolute directory holding the plot scripts.
 * @param spike - whether the command line carries `--spike`.
 * @returns the text for stderr.
 */
export const controllerRefusal = (action: Exclude<ControllerAction, NoReceiptAction>, scriptDir: string, spike = false): string =>
  controllerRefusalText(action, scriptDir, spike, workCommandLines(action, scriptDir));

/** The work actions whose board-free command public plot does not ship. */
const UNSHIPPED_COMMANDS: readonly WorkAction[] = [
  'release-hold',
  'release-hold-lift',
  'route-decide',
  'ticket-plan-retry',
  'edit-hold',
  'edit-hold-lift',
];

/**
 * The refusal for a work action whose route and command this repository does
 * not ship.
 *
 * @param action - the work action.
 * @returns the text for stderr.
 */
const unservedRefusal = (action: Extract<FinalAction, WorkAction>): string =>
  [
    `plot-controller-gate: ${controllerEndpoint(action)} is a controller-owned action.`,
    '',
    `  This board does not serve this route. The tool that runs the agents provides the board-free ${action} command. No receipt bypasses this refusal.`,
  ].join('\n');

/**
 * The board-free command of a work action refused with no receipt escape.
 *
 * @param action - the work action.
 * @param scriptDir - the absolute directory holding the plot scripts.
 * @returns the command line.
 */
const workFinalBundle = (action: Extract<FinalAction, WorkAction>, scriptDir: string): string =>
  action === 'loose-delete'
      ? `node ${gateShellQuote(`${scriptDir}/board/plot-loose-delete-command.mjs`)} <branch>`
      : action === 'amend'
        ? `node ${gateShellQuote(`${scriptDir}/board/plot-amend-command.mjs`)} <branch> <instruction | ->`
        : `node ${gateShellQuote(`${scriptDir}/board/plot-restart-command.mjs`)} <branch>`;

/**
 * The refusal for an action refused with no receipt escape, for the public and
 * the work actions alike.
 *
 * @param action - the action the command runs.
 * @param scriptDir - the absolute directory holding the plot scripts.
 * @returns the text for stderr.
 */
export const finalControllerRefusal = (action: FinalAction, scriptDir: string): string =>
  isWorkAction(action)
    ? UNSHIPPED_COMMANDS.includes(action)
      ? unservedRefusal(action)
      : finalRefusalText(action, scriptDir, workFinalBundle(action, scriptDir))
    : publicFinalRefusal(action, scriptDir);
