// THROUGH THE NARROW PATH, not the package root. `@plot-pm/domain` re-exports
// every entity and rule, and esbuild bundles what it is given: measured
// 2026-09-03, the root import produced a 334 KB artifact against
// `plot-movable.mjs`'s 1.2 KB.
import {
  commitmentLine,
  failedLabels,
  readJuror,
  readPanel,
  type Commitment,
  type JurorReading,
} from '@plot-pm/domain/rules/panel';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';

/**
 * The panel's commitment gate, reached without HTTP.
 *
 * ```
 * plot-panel.mjs check Position proceed,amend,reject contracts < verdict.md
 * committed	contracts	amend
 *
 * plot-panel.mjs check Position proceed,amend contracts Claim-1 supported,refuted < verdict.md
 * committed	contracts	proceed
 *
 * plot-panel.mjs reconcile < readings.tsv
 * divided	amend=contracts,scope	proceed=evidence
 * ```
 *
 * **AN EIGHTH ARTIFACT, for the reason the others give.** `plot-ask.mjs`
 * answers `board` and `fleet` by RUNNING `plot-fleet-scan.sh` — 18.3 s — so a
 * script asking it whether one juror committed would start a whole fleet scan
 * to read one file. This entry reads stdin, spawns nothing and opens nothing.
 *
 * **THE FILE ARRIVES ON STDIN.** The rule reaches no filesystem, and a bundle
 * that opened the juror's file would put the one I/O call this needs inside the
 * artifact rather than in the shell that owns it — the choice
 * `plot-sprint-transition.mjs` records.
 *
 * **Tab-separated out.** The caller is bash, and JSON would mean a `jq`
 * dependency on a path that has none.
 */

/** The exit codes the caller reads. */
export const EXIT = {
  /** The juror committed, or the panel reconciled. */
  ok: 0,
  /** The arguments were unusable — a broken caller, not a hedging juror. */
  usage: 2,
  /** The gate refused. */
  refused: 3,
} as const;

/**
 * Reads one juror's file against the caller's required shape.
 *
 * @param lens - the persona whose file this is.
 * @param commitment - the label and positions the caller requires, or a list of them.
 * @param text - the file's contents.
 * @returns `<read>\t<lens>\t<position-or-why>`.
 */
export const check = (
  lens: string,
  commitment: Commitment | readonly Commitment[],
  text: string,
): string => {
  const reading = readJuror(lens, text, commitment);
  return reading.read === 'committed'
    ? `committed\t${reading.lens}\t${reading.position}\n`
    : `${reading.read}\t${reading.lens}\t${reading.why}\n`;
};

/**
 * Parses the readings a caller collected, one per line.
 *
 * @param text - `<read>\t<lens>\t<detail>` per juror.
 * @returns the readings, in the order given.
 */
export const readingsFrom = (text: string): JurorReading[] =>
  text
    .split('\n')
    .filter((line) => line !== '')
    .map((line, n) => {
      const [read, lens, detail] = line.split('\t');
      if (lens === undefined || detail === undefined) {
        throw new Error(`line ${n + 1}: expected '<read>\\t<lens>\\t<detail>', got '${line}'`);
      }
      switch (read) {
        case 'committed':
          return { read, lens, position: detail };
        case 'uncommitted':
        case 'empty':
          return { read, lens, why: detail };
        default:
          throw new Error(`line ${n + 1}: '${read}' is not committed|uncommitted|empty`);
      }
    });

/**
 * Reconciles every juror's reading into the panel's answer.
 *
 * @param text - the readings, one per line.
 * @returns the panel line the moderator is handed.
 */
export const reconcile = (text: string): string => {
  const reading = readPanel(readingsFrom(text));
  switch (reading.panel) {
    case 'refused':
      return `refused\t${reading.refusals.map((r) => `${r.lens}=${r.read}`).join(',')}\n`;
    case 'unanimous':
      return `unanimous\t${reading.position}\t${reading.lenses.join(',')}\n`;
    case 'divided':
      return `divided\t${Object.entries(reading.positions)
        .map(([position, lenses]) => `${position}=${lenses.join(',')}`)
        .join('\t')}\n`;
  }
};

/**
 * Why the caller's positions argument cannot be a vocabulary, if it cannot.
 *
 * THE SEPARATOR IS THE COMMA, and it is the only one. A position is
 * caller-supplied text, so a second separator would make the parse ambiguous to
 * save one error message — and a position can never contain a comma, while a
 * `|` inside one parses today. That asymmetry is why the comma is the separator
 * that cannot collide.
 *
 * Each refusal names the repair in the comma form, because the caller's next
 * action is a one-character edit and the message is where they read it.
 *
 * @param positions - the argument as the caller typed it.
 * @returns the sentence to print, or `undefined` when the vocabulary is usable.
 */
export const vocabularyRefusal = (positions: string): string | undefined => {
  const given = positions.split(',');
  const repair = given.map((position) => position.trim()).join(',');

  // A PIPE IS THE MEASURED MISTAKE, and the tool taught it: `commitmentLine`
  // renders `<a|b|c>`, so a caller who copied the tool's own output lands here.
  //
  // THE REPAIR RE-SPLITS ON THE PIPE, and that is not accepting it as a second
  // separator — the argument is still refused. `'a|b|c'.split(',')` is ONE
  // element, so trimming it returns the caller's broken string unchanged and
  // the message would name the separator without showing the fix. The pipe is
  // read here only to recover what the caller meant.
  if (given.some((position) => position.includes('|'))) {
    const meant = positions
      .split(/[,|]/)
      .map((position) => position.trim())
      .filter((position) => position !== '')
      .join(',');
    return `positions are separated by ',', not '|' — write '${meant}'`;
  }

  // WHITESPACE IS NEVER MEANINGFUL INSIDE A POSITION, and accepting it silently
  // is worse than refusing it. `'proceed, amend, reject'` trims only its first
  // entry, so one juror commits and the next is refused: a divided panel
  // manufactured by a typo, which a moderator reconciles as a disagreement.
  if (given.some((position) => position !== position.trim())) {
    return `a position carries surrounding whitespace — write '${repair}'`;
  }

  // An empty element is the same class of broken caller — `'a,,b'` or a
  // trailing comma — and `''` must never become a position a juror could match.
  if (given.some((position) => position === '')) {
    return `a position is empty — write every position between the commas`;
  }

  // ONE OPTION IS NOT A COMMITMENT. This is also what `'proceed|amend|reject'`
  // yields once the pipe refusal above is removed, so it is the arity floor
  // rather than a restatement of it.
  if (given.length < 2) {
    return `a commitment needs at least two positions — write '<a,b,c>', given '${positions}'`;
  }

  return undefined;
};

/**
 * Prints the answer.
 *
 * @param argv - the verb and its arguments.
 * @param stdin - what arrived on standard input.
 * @param write - where the answer goes.
 * @returns the process exit code.
 */
export const run = (
  argv: readonly string[],
  stdin: string,
  write: (s: string) => void = (s) => process.stdout.write(s),
): number => {
  const [verb] = argv;
  try {
    if (verb === 'reconcile') {
      const line = reconcile(stdin);
      write(line);
      return line.startsWith('refused\t') ? EXIT.refused : EXIT.ok;
    }
    if (verb === 'check') {
      const [, label, positions, lens, ...more] = argv;
      const labels = [label, ...more.filter((_, i) => i % 2 === 0)];
      if (
        !label ||
        !positions ||
        !lens ||
        more.length % 2 !== 0 ||
        labels.some((l) => l === undefined || l.trim() === '')
      ) {
        process.stderr.write(
          'plot-panel: usage: plot-panel.mjs check <label> <a,b,c> <lens> [<label> <a,b,c>]... < juror.md\n',
        );
        return EXIT.usage;
      }
      // The first pair is the label the panel is reconciled over; each further
      // pair is gated and never reconciled.
      const given: [string, string][] = [[label, positions]];
      for (let i = 0; i < more.length; i += 2) given.push([more[i]!, more[i + 1]!]);
      for (const [, vocabulary] of given) {
        const refusal = vocabularyRefusal(vocabulary);
        if (refusal) {
          process.stderr.write(`plot-panel: ${refusal}\n`);
          return EXIT.usage;
        }
      }
      const commitments: Commitment[] = given.map(([l, p]) => ({
        label: l,
        positions: p.split(','),
      }));
      const line = check(lens, commitments, stdin);
      // THE REFUSAL GETS ITS OWN CODE. A caller reading only `$?` must not be
      // able to treat a hedge as a verdict, and `1` is what a broken pipe or a
      // missing file already means to a shell.
      if (!line.startsWith('committed\t')) {
        const lines = failedLabels(stdin, commitments)
          .map((c) => `'${commitmentLine(c)}'`)
          .join(' and ');
        process.stderr.write(`plot-panel: ${lens} must write ${lines}\n`);
        write(line);
        return EXIT.refused;
      }
      write(line);
      return EXIT.ok;
    }
    process.stderr.write('plot-panel: usage: plot-panel.mjs check|reconcile ...\n');
    return EXIT.usage;
  } catch (err) {
    process.stderr.write(`plot-panel: ${(err as Error).message}\n`);
    return EXIT.usage;
  }
};

// Only when RUN, never when imported.
//
// `pathToFileURL` RATHER THAN A TEMPLATE, for the reason `verdicts.ts` records:
// `import.meta.url` is realpath-resolved and percent-encoded and
// `process.argv[1]` is neither, so on macOS — where `/tmp` is a symlink — a
// bundle invoked from a sandbox compared two spellings of one path, the block
// never ran, and the process exited 0 having written nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  void endEntry(run(process.argv.slice(2), Buffer.concat(chunks).toString('utf8')));
}
