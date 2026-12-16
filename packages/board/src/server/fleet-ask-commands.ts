import { ticketPlanRecordStem } from '@plot-pm/domain/adapters';
import { callerOf } from '@plot-pm/domain/workflows/decision';
import { gatherReadingsAndRelease } from './release-claim.ts';
import { appendHoldLine, contextFrom, holdFlags, registerAskCommand, type AskCommand } from './entry/ask-commands.ts';
import { holdWho } from './entry/hold-who.ts';
import { releaseHoldAt, releaseHoldLiftAt, releaseHoldPortsFor } from './entry/release-hold.ts';
import { routeDecide, routeDecidePortsFor } from './entry/route-decide.ts';
import { ticketPlanRetryAt, ticketPlanRetryPortsFor } from './entry/ticket-plan-retry.ts';
import { editHoldAt, editHoldLiftAt, editHoldPortsFor } from './entry/edit-hold.ts';

/**
 * The `plot-ask.mjs` commands of the fleet and the Delivery tab.
 *
 * ```
 * node skills/plot/scripts/board/plot-ask.mjs release-claim <branch>
 * node skills/plot/scripts/board/plot-ask.mjs release-hold <sha> [--who <name>]
 * node skills/plot/scripts/board/plot-ask.mjs release-hold-lift <sha> [--who <name>]
 * node skills/plot/scripts/board/plot-ask.mjs route-decide <pr> <sha> accept|fixer [--who <name>]
 * node skills/plot/scripts/board/plot-ask.mjs ticket-plan-retry <key> [--who <name>]
 * node skills/plot/scripts/board/plot-ask.mjs edit-hold <branch> [--reason <text>] [--who <name>]
 * node skills/plot/scripts/board/plot-ask.mjs edit-hold-lift <branch> [--who <name>]
 * ```
 *
 * Importing this module registers each command with `registerAskCommand`. The
 * `plot-ask.mjs` bundle imports it ahead of `entry/main.ts` (`fleet-ask.ts`),
 * and `entry/main.ts` imports none of it.
 *
 * **`release-claim` is a WRITE, not a `Question`.** It runs
 * {@link gatherReadingsAndRelease} — the SAME function
 * `POST /api/release-claim` calls — directly, so there is exactly one
 * computation of "is this branch releasable" reached from two callers.
 *
 * **`release-hold` and `release-hold-lift`** write the person hold of the open
 * release PR into the default branch to `.plot/state/release-hold-person.json`,
 * through {@link releaseHoldAt} and {@link releaseHoldLiftAt}, and print one
 * JSON line; each exits 0 on a write and 1 on a refusal. `PLOT_UNATTENDED=1`
 * refuses before any read.
 *
 * **`route-decide` writes a person's decision on a HIGH held as
 * `route-next-sprint`** to `.plot/state/route-decision/<pr>.json`, through
 * {@link routeDecide}: `accept` takes the head's ticket as its answer, and
 * `fixer` starts the fixer on the head. It prints one JSON line and exits 0 on
 * a write, 1 on a refusal and 2 on a usage error. `PLOT_UNATTENDED=1` refuses
 * before any read.
 *
 * **`ticket-plan-retry` marks one ticket's plan-run start record** under
 * `.plot/state/ticket-plans/` with a person's `retry`, through
 * {@link ticketPlanRetryAt}, so fleetd's next ticket-plan pass starts the run
 * once more. It prints one JSON line and exits 0 on a write, 1 on a refusal and
 * 2 on a usage error. `PLOT_UNATTENDED=1` refuses before any read.
 *
 * **`edit-hold` and `edit-hold-lift`** write a person's hold of one branch for
 * a hand edit under `.plot/state/edit-hold/`, through {@link editHoldAt} and
 * {@link editHoldLiftAt}; the lift also removes the branch's amendment record.
 * Each prints one JSON line and exits 0 on a write, 1 on a refusal and 2 on a
 * usage error. `PLOT_UNATTENDED=1` refuses before any read.
 *
 * **A landed `route-decide`, `edit-hold`, `edit-hold-lift`, `release-hold` or
 * `release-hold-lift` appends one `person` run-log line**,
 * `route-decide: #<pr> <decision>`, `edit-hold: <branch>`,
 * `edit-hold-lift: <branch>`, `release-hold: <head>` or
 * `release-hold-lift: <head>`. A refusal appends none, and a failed append is
 * reported on stderr and leaves the exit code unchanged.
 */

const releaseClaim: AskCommand = async (argv, here, write) => {
  const branch = argv[1];
  if (!branch) {
    process.stderr.write('usage: plot-ask.mjs release-claim <branch>\n');
    return 2;
  }
  const { opts } = contextFrom(here);
  const { result } = await gatherReadingsAndRelease(branch, {
    repoRoot: opts.repoRoot,
    scriptDir: opts.scriptsDir,
  });
  write(`${JSON.stringify(result)}\n`);
  return 0;
};

const releaseHold: AskCommand = async (argv, here, write) => {
  const [act, sha, flag, name] = argv;
  const whoOk = argv.length === 2 || (argv.length === 4 && flag === '--who' && name !== undefined && name !== '');
  if (!sha || !/^[0-9a-f]{7,40}$/i.test(sha) || !whoOk) {
    process.stderr.write(`usage: plot-ask.mjs ${act} <sha> [--who <name>]\n`);
    return 2;
  }
  const { opts } = contextFrom(here);
  const ports = await releaseHoldPortsFor(opts, callerOf({ unattended: process.env.PLOT_UNATTENDED === '1' }), holdWho(name));
  const result = act === 'release-hold' ? await releaseHoldAt(ports, sha) : await releaseHoldLiftAt(ports, sha);
  write(`${JSON.stringify(result)}\n`);
  if (result.ok && result.act === 'hold') {
    await appendHoldLine(opts.repoRoot, act, { act: 'release-hold', detail: result.head, pr: String(result.pr), head: result.head });
  }
  if (result.ok && result.act === 'lift') {
    await appendHoldLine(opts.repoRoot, act, { act: 'release-hold-lift', detail: result.head, pr: String(result.pr), head: result.head });
  }
  return result.ok ? 0 : 1;
};

const routeDecideCommand: AskCommand = async (argv, here, write) => {
  const [, pr, sha, decision] = argv;
  const flags = holdFlags(argv.slice(4), ['--who']);
  if (!pr || !/^[1-9][0-9]*$/.test(pr) || !sha || (decision !== 'accept' && decision !== 'fixer') || flags === null) {
    process.stderr.write('usage: plot-ask.mjs route-decide <pr> <sha> accept|fixer [--who <name>]\n');
    return 2;
  }
  const { opts } = contextFrom(here);
  const ports = routeDecidePortsFor(opts, callerOf({ unattended: process.env.PLOT_UNATTENDED === '1' }), holdWho(flags['--who']));
  const result = await routeDecide(ports, Number(pr), sha, decision);
  write(`${JSON.stringify(result)}\n`);
  if (result.ok) {
    await appendHoldLine(opts.repoRoot, 'route-decide', { act: 'route-decide', detail: `#${result.pr} ${result.decision}`, pr: String(result.pr), head: result.head });
  }
  return result.ok ? 0 : 1;
};

const ticketPlanRetry: AskCommand = async (argv, here, write) => {
  const [, key] = argv;
  const flags = holdFlags(argv.slice(2), ['--who']);
  if (!key || ticketPlanRecordStem(key) === null || flags === null) {
    process.stderr.write('usage: plot-ask.mjs ticket-plan-retry <key> [--who <name>]\n');
    return 2;
  }
  const { opts } = contextFrom(here);
  const ports = ticketPlanRetryPortsFor(opts, callerOf({ unattended: process.env.PLOT_UNATTENDED === '1' }), holdWho(flags['--who']));
  const result = await ticketPlanRetryAt(ports, key);
  write(`${JSON.stringify(result)}\n`);
  return result.ok ? 0 : 1;
};

const editHold: AskCommand = async (argv, here, write) => {
  const [act, branch] = argv;
  const flags = holdFlags(argv.slice(2), act === 'edit-hold' ? ['--reason', '--who'] : ['--who']);
  if (!branch || !/^[^-\s]\S*$/.test(branch) || flags === null) {
    process.stderr.write(act === 'edit-hold'
      ? 'usage: plot-ask.mjs edit-hold <branch> [--reason <text>] [--who <name>]\n'
      : 'usage: plot-ask.mjs edit-hold-lift <branch> [--who <name>]\n');
    return 2;
  }
  const { opts } = contextFrom(here);
  const ports = editHoldPortsFor(opts, callerOf({ unattended: process.env.PLOT_UNATTENDED === '1' }), holdWho(flags['--who']));
  const result = act === 'edit-hold' ? await editHoldAt(ports, branch, flags['--reason'] ?? '') : await editHoldLiftAt(ports, branch);
  write(`${JSON.stringify(result)}\n`);
  if (result.ok && result.act === 'hold') {
    await appendHoldLine(opts.repoRoot, act, { act: 'edit-hold', detail: result.branch, branch: result.branch });
  }
  if (result.ok && result.act === 'lift') {
    await appendHoldLine(opts.repoRoot, act, { act: 'edit-hold-lift', detail: result.branch, branch: result.branch });
  }
  return result.ok ? 0 : 1;
};

registerAskCommand('release-claim', releaseClaim);
registerAskCommand('release-hold', releaseHold);
registerAskCommand('release-hold-lift', releaseHold);
registerAskCommand('route-decide', routeDecideCommand);
registerAskCommand('ticket-plan-retry', ticketPlanRetry);
registerAskCommand('edit-hold', editHold);
registerAskCommand('edit-hold-lift', editHold);
