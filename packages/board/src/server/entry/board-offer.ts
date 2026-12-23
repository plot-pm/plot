import { boardControlShell, type ShellContext } from '@plot-pm/domain/adapters';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import type { BoardControl } from '@plot-pm/domain/ports/board-control';
import type { PortResult } from '@plot-pm/domain';
import {
  BOARD_OFFER_UNASKED,
  BOARD_START_ATTEMPTS,
  boardOfferAction,
  boardStartVerdict,
  heldByAnotherCheckout,
} from '@plot-pm/domain/rules/board-offer';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * The `node` entry point `/plot-init` runs once, at its end, to set up and
 * start the local board.
 *
 * ```
 * node plot-board-offer.mjs [--answer yes|no]
 * Board: http://localhost:7777 (run 1 of 2)
 * ```
 *
 * `--answer` carries the person's answer to "Set up the board and start it
 * now?"; an absent answer is yes. Under `PLOT_UNATTENDED=1` it prints the
 * `PLOT-UNASKED:` line and starts nothing (`boardOfferAction`). On yes it runs
 * `plot-board-probe.sh` and reports the artifact and the git host's sign-in,
 * then runs `plot-boardctl.sh --start`, which proves a start by fetching
 * `/api/board`. Where that start refuses because another checkout's board
 * holds the port (`heldByAnotherCheckout`), the same attempt starts again on
 * the port `BoardControl.secondPort` chooses and names that port. A failed
 * attempt is retried once (`boardStartVerdict`); after the second failure it
 * prints `plot-boardctl.sh --status` and the command to retry.
 *
 * Exits 0 where the board answers, the person declined, or nobody was present;
 * 1 where the board did not answer; 2 on an unreadable argument.
 */

/** The URL a successful `plot-boardctl.sh --start` prints. */
const BOARD_URL = /https?:\/\/localhost:\d+/;

/**
 * Reads the board URL from one start.
 *
 * @param run - the start's answer.
 * @returns the URL where the start answered and proved this repository's
 *   board, or `''` where it did not.
 */
export const startedUrl = (run: PortResult<string>): string => {
  if (!run.ok || run.value.includes('WARNING: that is not this repository')) return '';
  return BOARD_URL.exec(run.value)?.[0] ?? '';
};

/**
 * The text a port answer carries: the value, or the refusal's reason.
 *
 * @param result - the answer.
 * @returns the text, `''` where a refusal named no reason.
 */
const textOf = (result: PortResult<string>): string => (result.ok ? result.value : (result.reason ?? ''));

/**
 * Reads one field of the board probe's JSON.
 *
 * @param probe - the probe's parsed answer, or `null` where it did not read.
 * @param key - the field.
 * @returns the field as a string, or `''` where it is absent.
 */
const field = (probe: Record<string, unknown> | null, key: string): string => {
  const value = probe?.[key];
  return typeof value === 'string' ? value : '';
};

/**
 * Reads a CLI's sign-in from the board probe's JSON.
 *
 * @param probe - the probe's parsed answer, or `null`.
 * @param cli - `gh` or `bb`.
 * @returns `ok`, `failed`, or `unknown` where the probe could not tell.
 */
const authOf = (probe: Record<string, unknown> | null, cli: string): string => {
  const entry = probe?.[cli];
  if (typeof entry !== 'object' || entry === null) return 'unknown';
  const auth = (entry as Record<string, unknown>).auth;
  return auth === 'ok' || auth === 'failed' ? auth : 'unknown';
};

/**
 * The prerequisite sentence for the `/plot-board --start` line.
 *
 * @param source - the probe's `artifact_source`, or `''` where it did not read.
 * @returns the sentence after the dash.
 */
export const prerequisite = (source: string): string =>
  source === '' || source === 'none'
    ? 'needs `@plot-pm/board` — `pnpm build:board` in a checkout, or install the package'
    : `ready, from the ${source} artifact`;

/**
 * Parses the probe's stdout.
 *
 * @param run - the probe's answer.
 * @returns the JSON object, or `null` where the probe failed or printed no object.
 */
const parsedProbe = (run: PortResult<string>): Record<string, unknown> | null => {
  if (!run.ok) return null;
  try {
    const parsed: unknown = JSON.parse(run.value);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

/**
 * Indents every non-empty line of a script's output.
 *
 * @param text - the output.
 * @returns the lines, each prefixed with two spaces.
 */
const indented = (text: string): string[] =>
  text.split('\n').filter((l) => l.trim() !== '').map((l) => `  ${l}`);

/**
 * Runs one start attempt: the start on the configured port, and where another
 * checkout's board holds that port, a second start on the port the board
 * control chooses.
 *
 * @param board - starts the board.
 * @returns the last start's answer, and the port it was given where it moved.
 */
const attempt = async (board: BoardControl): Promise<{ last: PortResult<string>; moved?: number }> => {
  const first = await board.start();
  if (first.ok || !heldByAnotherCheckout(textOf(first))) return { last: first };
  const port = await board.secondPort();
  if (!port.ok) return { last: first };
  return { last: await board.start(port.value), moved: port.value };
};

/**
 * Answers the board question.
 *
 * @param argv - the arguments after the script name.
 * @param unattended - whether `PLOT_UNATTENDED=1` is set.
 * @param board - probes, starts and reports on the board.
 * @param write - where each line goes.
 * @returns the process exit code: 0 the board answers, or nothing was to start;
 *   1 the board did not answer after {@link BOARD_START_ATTEMPTS} attempts;
 *   2 an unreadable argument.
 */
export const run = async (
  argv: readonly string[],
  unattended: boolean,
  board: BoardControl,
  write: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
): Promise<number> => {
  let answer = '';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--answer' && (argv[i + 1] === 'yes' || argv[i + 1] === 'no')) answer = argv[++i]!;
    else {
      const given = argv[i] === '--answer' ? `--answer ${argv[i + 1] ?? ''}`.trim() : argv[i];
      process.stderr.write(`plot-board-offer: unreadable argument '${given}' — expected --answer yes|no\n`);
      return 2;
    }
  }

  const action = boardOfferAction(unattended, answer);
  if (action === 'unasked') {
    write(BOARD_OFFER_UNASKED);
    return 0;
  }

  const probe = parsedProbe(await board.probe());
  const source = field(probe, 'artifact_source');

  if (action === 'declined') {
    write('Next, when you have work in flight:');
    write(`  /plot-board --start   — the local board; ${prerequisite(source)}`);
    write('/plot-board-setup adopts the board properly — it verifies that it serves.');
    return 0;
  }

  if (probe === null) write('The board probe did not answer; the start resolves the artifact itself.');
  else write(`Artifact: ${source === '' ? 'unread' : source}`);
  const host = field(probe, 'git_host');
  for (const cli of ['gh', 'bb']) {
    if ((cli === 'gh' && host === 'bitbucket') || (cli === 'bb' && host !== 'bitbucket')) continue;
    const auth = authOf(probe, cli);
    if (auth === 'failed') write(`\`${cli}\` is not signed in. Run \`${cli} auth login\` before the first host call.`);
    else if (auth === 'unknown') write(`\`${cli}\`'s sign-in could not be read.`);
  }

  const proved: boolean[] = [];
  let last: PortResult<string> = { ok: false, why: 'failed' };
  let moved: number | undefined;
  for (;;) {
    const verdict = boardStartVerdict(proved);
    if (verdict.verdict === 'answers') {
      write(`Board: ${startedUrl(last)} (run ${verdict.run} of ${BOARD_START_ATTEMPTS})`);
      if (moved !== undefined) {
        write(`Another checkout's board holds the configured port, so this board runs on port ${moved}.`);
        write(`Pass --port ${moved} to /plot-board --status and --stop.`);
      }
      return 0;
    }
    if (verdict.verdict === 'broken') {
      write(`The board did not answer /api/board (run ${verdict.run} of ${BOARD_START_ATTEMPTS}):`);
      for (const line of indented(textOf(last))) write(line);
      write('/plot-board --status says:');
      for (const line of indented(textOf(await board.status()))) write(line);
      write('Retry: /plot-board --start');
      return 1;
    }
    ({ last, moved } = await attempt(board));
    proved.push(startedUrl(last) !== '');
  }
};

// Only when RUN, never when imported.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const context: ShellContext = {
    repoRoot: process.cwd(),
    scriptDir: process.env.PLOT_SCRIPTS_DIR ?? path.resolve(here, '..'),
  };
  void endEntry(await run(process.argv.slice(2), process.env.PLOT_UNATTENDED === '1', boardControlShell(context)));
}
