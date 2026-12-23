/**
 * Whether a shell command runs a suite the project leaves to CI.
 *
 * A project lists those suites in the `CI suites` config key. An agent at a
 * fleet desk that starts one is refused, with the local checks command to run
 * instead. The match reads only where a command runs: a `grep`, a commit
 * message or a PR body that mentions a suite passes.
 */

import { readShell } from './shell-reading.ts';

/** A refused command, naming the suite it starts. */
export interface CiSuiteRefusal {
  readonly suite: string;
}

/**
 * The files whose presence marks a tree as under a managed process: a fleet
 * desk holds the first, a pinned verification run's `pin/` tree the second.
 */
export const MANAGED_PROCESS_MARKERS: readonly string[] = ['.plot-worker.pid', '.plot-verify.pid'];

/** A leading `NAME=value` assignment. */
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=\S*$/;

/**
 * Removes quoted text, so a suite named inside quotes is not read as run.
 *
 * @param command - the command line.
 * @returns the command with every quoted span emptied.
 */
export const withoutQuotes = (command: string): string =>
  command.replace(/'[^']*'/g, "''").replace(/"(?:[^"\\]|\\.)*"/g, '""');

/** A single- or double-quoted span. */
const QUOTED = /'[^']*'|"(?:[^"\\]|\\.)*"/g;

/**
 * Removes every unquoted `#` comment: the `#` and the rest of its line. A `#`
 * starts a comment at the start of a line or after whitespace; `$#`, `${#x}`
 * and a `#` inside quotes do not.
 *
 * @param command - the command line.
 * @returns the command with each comment cut off at its `#`.
 */
export const withoutComments = (command: string): string => {
  const blanked = command.replace(QUOTED, (span) => span.replace(/[^\n]/g, ' '));
  const lines = command.split('\n');
  const scanned = blanked.split('\n');
  return lines
    .map((line, i) => {
      const hash = /(^|\s)#/.exec(scanned[i]);
      return hash === null ? line : line.slice(0, hash.index + hash[1].length);
    })
    .join('\n');
};

/** `for NAME in LIST; do` — the list ends at the first `;` or new line. */
const FOR_LOOP = /\bfor\s+([A-Za-z_]\w*)\s+in\s+([^;\n]*?)\s*(?:;|\n)\s*do\b/g;

/** A command or process substitution: `$(`, a backtick, `<(` or `>(`. */
const SUBSTITUTION = /\$\(|`|[<>]\(/;

/** Whether any word holds a command or process substitution. */
const hasSubstitution = (words: readonly string[]): boolean => words.some((w) => SUBSTITUTION.test(w));

/** Programs that read their operands and never run one. */
const READERS: ReadonlySet<string> = new Set([
  'cmp', 'diff', 'cat', 'ls', 'grep', 'head', 'tail', 'wc', 'shasum', 'sha256sum', 'stat', 'test', '[',
]);

/** The `git` subcommands that read and never run an operand. */
const GIT_READERS: ReadonlySet<string> = new Set(['diff', 'show', 'log', 'grep']);

/** The programs that read the process table and signal nothing. */
const PROCESS_READERS: ReadonlySet<string> = new Set(['pgrep', 'ps', 'lsof']);

/** A `pgrep` option that signals what it finds: `--signal`, `-<digits>`, `-KILL`, `-SIGTERM`. */
const SIGNAL_FORM = /^(--signal(=.*)?|-\d+|-[A-Z]{2,})$/;

/**
 * Whether a simple command reads the process table: after at most one leading
 * `while` or `until`, the program is `pgrep`, `ps` or `lsof`. The command must
 * be one simple command that `readShell` reads, with no heredoc, no word that
 * executes, no signal option on `pgrep`, and a program word that is plain text
 * with no `=`, so `X=pgrep` is an assignment and not a read. Whitespace-split words keep their
 * quote characters, so the line is read again with `readShell` and the
 * operands are the quote-free values.
 *
 * @param words - one simple command, split on whitespace.
 * @returns whether the command only looks at processes.
 */
const isProcessRead = (words: readonly string[]): boolean => {
  const reading = readShell(words.join(' '));
  if (reading === null || reading.commands.length !== 1 || reading.heredocs.length > 0) return false;
  const [command] = reading.commands;
  if (command.words.some((word) => word.executes)) return false;
  const values = command.words.map((word) => word.value ?? word.raw);
  const at = values[0] === 'while' || values[0] === 'until' ? 1 : 0;
  const program = command.words[at];
  if (program === undefined || program.value === null || program.value.includes('=')) return false;
  if (values[at] === undefined || !PROCESS_READERS.has(wordBasename(values[at]))) return false;
  if (wordBasename(values[at]) === 'pgrep' && values.slice(at + 1).some((w) => SIGNAL_FORM.test(w))) return false;
  return true;
};

/** The `sed` options a print-only read may carry; `-e` takes the next word as a script. */
const SED_PRINT_OPTIONS: ReadonlySet<string> = new Set(['-n', '--quiet', '--silent', '-E', '-r', '-e']);

/** A `sed` address: a line number, `$`, or `/re/` with no `/` or `\` inside. */
const SED_ADDRESS = String.raw`(?:\d+|\$|/[^/\\]*/)`;

/** One print-only `sed` command: an optional address or address range, then `p`, `d`, `=` or `q`. */
const SED_PRINT_COMMAND = new RegExp(String.raw`^\s*(?:${SED_ADDRESS}(?:\s*,\s*${SED_ADDRESS})?)?\s*[pd=q]\s*$`);

/** The `awk` program texts that run a command, read input elsewhere, load code or write a file. */
const AWK_UNSAFE = /system|getline|\||@|\bprintf?\b[^;{}]*>/;

/** A `less` option that loads a key file, alone or in a short-option group. */
const LESS_KEY_OPTION = /^(-[A-Za-z]*k|--lesskey-(file|src))/;

/** Whether every `;`- or newline-separated command of a `sed` script is print-only. */
const isSedPrintScript = (script: string): boolean => script.split(/[;\n]/).every((part) => part.trim() === '' || SED_PRINT_COMMAND.test(part));

/**
 * Whether a `sed` call only prints: every option is in `SED_PRINT_OPTIONS`,
 * and every script (each `-e` value, or else the first operand) is known text
 * of print-only commands (`isSedPrintScript`). An operand after `--` is a file.
 */
const isSedPrint = (args: readonly (string | null)[]): boolean => {
  const scripts: (string | null)[] = [];
  const operands: (string | null)[] = [];
  let options = true;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (options && arg === '--') options = false;
    else if (options && arg !== null && arg.startsWith('-') && arg !== '-') {
      if (!SED_PRINT_OPTIONS.has(arg)) return false;
      if (arg === '-e') { i += 1; if (i >= args.length) return false; scripts.push(args[i]); }
    } else operands.push(arg);
  }
  if (scripts.length === 0) {
    if (operands.length === 0) return false;
    scripts.push(operands[0]);
  }
  return scripts.every((script) => script !== null && isSedPrintScript(script));
};

/**
 * Whether an `awk` call only prints: its options are `-F <sep>`, `-F<sep>` and
 * `-v <name>=<value>` with known values, and its program, the first operand,
 * is known text that holds no `system`, `getline`, `|` or `@`, and no `>`
 * after a `print` or `printf` in the same statement. A `>` comparison outside
 * a print statement passes.
 */
const isAwkPrint = (args: readonly (string | null)[]): boolean => {
  let i = 0;
  while (i < args.length) {
    const arg = args[i];
    if (arg === '-F' || arg === '-v') {
      const value = args[i + 1];
      if (value === undefined || value === null) return false;
      if (arg === '-v' && !/^[A-Za-z_]\w*=/.test(value)) return false;
      i += 2;
    } else if (arg !== null && arg.startsWith('-F') && arg.length > 2) i += 1;
    else break;
  }
  const program = args[i];
  if (program === undefined || program === null || program.startsWith('-')) return false;
  return !AWK_UNSAFE.test(program);
};

/** Whether a `less` call only shows its files: no word starts with `+`, no key-file option, and no word of unknown value. */
const isLessPrint = (args: readonly (string | null)[]): boolean =>
  args.every((arg) => arg !== null && !arg.startsWith('+') && !LESS_KEY_OPTION.test(arg));

/** The print-only grammar of each program `isPrintRead` admits. */
const PRINT_READERS: Readonly<Record<string, (args: readonly (string | null)[]) => boolean>> = {
  sed: isSedPrint,
  awk: isAwkPrint,
  gawk: isAwkPrint,
  mawk: isAwkPrint,
  nl: () => true,
  less: isLessPrint,
};

/**
 * Whether a simple command is a print-only read: its program is `sed`, `awk`,
 * `gawk`, `mawk`, `nl` or `less`, and its words fit that program's closed
 * print-only grammar (`isSedPrint`, `isAwkPrint`, `isLessPrint`; `nl` takes
 * any word). The command must be one simple command that `readShell` reads,
 * with no heredoc, no word that executes, and a program word that is plain
 * text with no `=`. The words are read again with `readShell`, so the grammar
 * sees quote-free values; a word whose value is unknown counts as `null`.
 *
 * @param words - one simple command, split on whitespace.
 * @returns whether the command only prints its input.
 */
const isPrintRead = (words: readonly string[]): boolean => {
  const reading = readShell(commandWords(words).join(' '));
  if (reading === null || reading.commands.length !== 1 || reading.heredocs.length > 0) return false;
  const [command] = reading.commands;
  if (command.words.some((word) => word.executes)) return false;
  const [program, ...rest] = command.words;
  if (program === undefined || program.value === null || program.value.includes('=')) return false;
  const name = wordBasename(program.value);
  return Object.hasOwn(PRINT_READERS, name) && PRINT_READERS[name](rest.map((word) => word.value));
};

/**
 * The `git` subcommand of a program that starts with `git`: the first word
 * after `git` that is not a `-C <dir>` pair or `--no-pager`. Every other global
 * option, `-c` included, is returned as the subcommand.
 *
 * @param program - a simple command's words from the program on.
 * @returns the subcommand word, or `undefined` when none follows.
 */
export const gitSubcommand = (program: readonly string[]): string | undefined => {
  let i = 1;
  while (program[i] === '-C' || program[i] === '--no-pager') i += program[i] === '-C' ? 2 : 1;
  return program[i];
};

/**
 * Whether a simple command's program is a reader: one of `READERS`,
 * `git diff|show|log|grep` (after `gitSubcommand`'s `-C <dir>` and
 * `--no-pager`), a process-table read (`isProcessRead`), or a print-only
 * read (`isPrintRead`).
 */
const isReader = (words: readonly string[]): boolean => {
  const program = programWords(words);
  if (program[0] === undefined) return false;
  const name = wordBasename(program[0]);
  if (READERS.has(name)) return true;
  if (name === 'git') {
    const sub = gitSubcommand(program);
    if (sub !== undefined && GIT_READERS.has(sub)) return true;
  }
  return isProcessRead(words) || isPrintRead(words);
};

/**
 * Splits a command line at every match of `separator` that the shell treats as
 * an operator. A match inside the `[start, end)` span of a word that runs no
 * code, as `readShell` reads words, is quoted or escaped and does not split. A
 * word that holds `$( )`, a backtick, `<( )`, `${ }` or `$'…'` protects
 * nothing, so a separator inside a substitution splits; a quoted word inside
 * that substitution is a word of its own and still protects its separators.
 *
 * @param text - the command line.
 * @param separator - the operator pattern; its flags are ignored and it is matched globally.
 * @returns the slices between operators, with quotes kept. Plain
 *   `text.split(separator)` when `readShell` returns `null`, so an unreadable
 *   line over-splits and never under-splits.
 */
const unquotedSplit = (text: string, separator: RegExp): string[] => {
  const reading = readShell(text);
  if (reading === null) return text.split(separator);
  const spans = reading.commands.flatMap((command) => command.words.filter((word) => !word.executes).map((word) => [word.start, word.end] as const));
  const pattern = new RegExp(separator.source, 'g');
  const slices: string[] = [];
  let from = 0;
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
    const at = match.index;
    if (spans.some(([start, end]) => at >= start && at < end)) { pattern.lastIndex = at + 1; continue; }
    slices.push(text.slice(from, at));
    from = at + match[0].length;
  }
  slices.push(text.slice(from));
  return slices;
};

/**
 * The simple commands of a loop body: the text after `do` up to the `done`
 * that closes it, split on `&&`, `||`, `;`, `|` and new lines outside quotes
 * and escapes. An unreadable body splits on every separator. Each `do` among a
 * segment's leading keywords (`commandWords`) opens an inner loop, and the
 * next `done` closes that inner loop, not the body; the inner loop's segments
 * stay in the body.
 */
const bodySegments = (after: string): string[][] => {
  const segments: string[][] = [];
  let depth = 0;
  for (const segment of unquotedSplit(after, /&&|\|\||[;|\n]/)) {
    const words = segment.trim().split(/\s+/).filter((w) => w !== '');
    if (words[0] === 'done') {
      if (depth === 0) break;
      depth -= 1;
      continue;
    }
    const leading = words.slice(0, words.length - commandWords(words).length);
    depth += leading.filter((w) => w === 'do').length;
    if (words.length > 0) segments.push(words);
  }
  return segments;
};

/**
 * Removes the word list of a `for` loop whose body only reads: every simple
 * command in the body is a read segment (`isReadSegment`), so its program is a
 * reader (`cmp`, `diff`, `cat`, `ls`, `grep`, `head`, `tail`, `wc`, `shasum`,
 * `sha256sum`, `stat`, `test`, `[`, `git diff|show|log|grep`, `pgrep`, `ps`,
 * `lsof`, or a print-only `sed`, `awk`, `gawk`, `mawk`, `nl` or `less` as
 * `isPrintRead` reads it) with no substitution, no assignment or `env` prefix and no `git`
 * option that runs or writes. Any other body keeps the list, so a name in it
 * reads as a run.
 *
 * @param command - the command line.
 * @returns the command with such word lists emptied.
 */
const withoutDataLists = (command: string): string => {
  let out = command;
  for (const match of [...command.matchAll(FOR_LOOP)].reverse()) {
    const { index: at } = match;
    const after = command.slice(at + match[0].length);
    const body = bodySegments(after);
    if (!body.every(isReadSegment)) continue;
    const listStart = at + match[0].indexOf(match[2], match[0].indexOf(' in ') + 1);
    out = out.slice(0, listStart) + out.slice(listStart + match[2].length);
  }
  return out;
};

/**
 * The shell reserved words and grouping words that can precede a simple
 * command's program after a split on `;`: `!`, `{`, `(`, `do`, `then`,
 * `else`, `elif`, `if`, `while`, `until` and `time`.
 */
export const LEADING_KEYWORDS: ReadonlySet<string> = new Set([
  '!', '{', '(', 'do', 'then', 'else', 'elif', 'if', 'while', 'until', 'time',
]);

/** How many more `)` than `(` a word holds. */
const unmatchedClosers = (word: string): number =>
  word.split(')').length - word.split('(').length;

/**
 * Strips the leading keywords of a simple command: any run of
 * `LEADING_KEYWORDS`, a `-p` after `time`, and a `(` glued to the first word
 * after them. A `)` glued to the last word is dropped where that word holds
 * more `)` than `(`, so `(curl x)` reads as `curl x` and `$(date)` keeps its
 * `)`.
 *
 * @param words - one simple command, split on whitespace.
 * @returns the words from the first word that is not a keyword on.
 */
export const commandWords = (words: readonly string[]): string[] => {
  let i = 0;
  while (i < words.length && LEADING_KEYWORDS.has(words[i])) {
    i += words[i] === 'time' && words[i + 1] === '-p' ? 2 : 1;
  }
  const out = words.slice(i);
  if (out.length > 0 && out[0].length > 1 && out[0].startsWith('(')) out[0] = out[0].slice(1);
  const last = out.length - 1;
  if (last >= 0 && out[last].length > 1 && out[last].endsWith(')') && unmatchedClosers(out[last]) > 0) {
    out[last] = out[last].slice(0, -1);
  }
  return out;
};

/**
 * Strips what precedes the program a simple command runs: the leading
 * keywords (`commandWords`), then `NAME=value` assignments, and `env` with
 * its options and assignments.
 *
 * @param words - one simple command, split on whitespace.
 * @returns the words from the program on.
 */
export const programWords = (words: readonly string[]): string[] => {
  const command = commandWords(words);
  let i = 0;
  while (i < command.length && ASSIGNMENT.test(command[i])) i += 1;
  if (command[i] === 'env') {
    i += 1;
    while (i < command.length) {
      const word = command[i];
      if (word === '-u' || word === '--unset' || word === '-C' || word === '--chdir') i += 2;
      else if (word.startsWith('-') || ASSIGNMENT.test(word)) i += 1;
      else break;
    }
  }
  return command.slice(i);
};

/**
 * Decides whether a command runs one of the suites.
 *
 * The command is split into simple commands on `&&`, `||`, `;`, `|` and new
 * lines outside quotes and escapes; an unreadable command splits on every
 * separator. A simple command runs a suite when its
 * words, from the program on, begin with that suite's words.
 *
 * @param command - the command line an agent is about to run.
 * @param suites - the `CI suites` entries.
 * @returns the refusal, or `null` when the command runs none of them.
 */
export const ciSuiteRefusal = (command: string, suites: readonly string[]): CiSuiteRefusal | null => {
  const entries = suites.map((suite) => ({ suite, words: suite.trim().split(/\s+/) })).filter((e) => e.words[0] !== '');
  if (entries.length === 0) return null;
  const segments = unquotedSplit(command, /&&|\|\||[;|\n]/);
  for (const segment of segments) {
    const words = programWords(segment.trim().split(/\s+/).filter((word) => word !== ''));
    for (const entry of entries) {
      if (entry.words.length <= words.length && entry.words.every((word, i) => words[i] === word)) {
        return { suite: entry.suite };
      }
    }
  }
  return null;
};

/**
 * Which controller-owned action a command runs, if any.
 *
 * `plot-controller-gate.sh` refuses `plot-dispatch.sh`, `plot-approve.sh` and
 * `plot-deliver.sh` invoked with no controller receipt. Deciding which of
 * those a command RUNS — as opposed to reads or mentions — lived in a shell
 * token loop that could not be unit tested; this is that decision, moved.
 *
 * | command | answer |
 * | --- | --- |
 * | `ls skills/plot/scripts/plot-dispatch.sh` | `null` — a read |
 * | `git grep -l plot-deliver.sh -- '*.sh'` | `null` — a read |
 * | `cat plot-approve.sh` | `null` — a read |
 * | `bash skills/plot/scripts/plot-dispatch.sh x` | `'dispatch'` |
 * | `./plot-approve.sh x` | `'approve'` |
 * | `for s in a b; do plot-dispatch.sh $s; done` | `'dispatch'` — a loop body |
 * | `bash skills/plot/scripts/*dispatch.sh x` | `'dispatch'` — a glob matching one name |
 * | `ls skills/plot/scripts/*.sh` | `null` — a glob matching all three |
 * | `plot-deliver.sh --release 2.22.3 x` | `'release'`, not `'deliver'` |
 * | `plot-dispatch.sh --release <branch>` | `null` — no endpoint for this mode |
 * | `node skills/plot/scripts/board/plot-deliver.mjs x` | `'deliver'` — the launcher's own bundle |
 * | `node .../plot-deliver.mjs --release 2.22.3 x` | `'release'`, the bundle read the same as the launcher |
 * | `node .../plot-deliver.mjs --dry-run x` | `null` — no endpoint for this mode |
 * | `node skills/plot/scripts/board/plot-approve.mjs x` | `'approve'` — the launcher's own bundle |
 * | `node .../board/plot-ask.mjs release-approve 1 abc1234` | `'release-approve'` |
 * | `node .../board/plot-ask.mjs merge 1 abc1234` | `null` — a different subcommand |
 * | `curl -X POST http://localhost:4000/api/release` | `'release'` |
 * | `curl -X POST http://localhost:4000/api/release-approve` | `'release-approve'` |
 * | `curl -X POST http://localhost:4000/api/restart` | `'restart'` |
 * | `curl -X POST http://localhost:4000/api/loose-delete` | `'loose-delete'` |
 * | `curl http://localhost:4000/api/release` | `null` — GET, the default method |
 * | `curl -X POST http://localhost:4000/api/dispatch` | `null` — a different route |
 * | `grep release-approve docs/plans/*.md` | `null` — a read |
 * | `sed -n '1,5p' plot-dispatch.sh` | `null` — a print-only read |
 * | `awk 'NR>=1 && NR<=5' plot-dispatch.sh` | `null` — a print-only read |
 * | `sed -n '1p;e plot-dispatch.sh x' README.md` | `'dispatch'` — `e` is not print-only |
 * | `node .../plot-approve.mjs --dry-run x` | `null` — no endpoint for this mode |
 *
 * A script named is a RUN unless its segment's program is a reader
 * (`isReadSegment`, delegating to `isReader`'s set, which includes a
 * process-table read: `pgrep`, `ps` or `lsof`, optionally after one `while` or
 * `until`, with no signal option; such a segment is a read only when every
 * other segment of its pipeline is a read; and a print-only read: `sed` whose
 * scripts hold only `p`, `d`, `=` and `q` with line, `$` or `/re/` addresses,
 * `awk` whose program runs, reads and writes nothing, `nl`, and `less` with
 * no `+` command or key file) and the segment holds no
 * substitution, no assignment or `env` prefix, and no git option that runs or
 * writes. Everything else a script's basename appears in, including a loop
 * body or an unquoted heredoc line, is read as a run: that is deliberate, not
 * a gap left by this reading. A single-quoted heredoc body (`<<'EOF'` or
 * `<<-'EOF'`) is data and must be stripped by the caller before this is
 * asked; an unquoted body stays tokenised because it can hold a command
 * substitution.
 *
 * A glob word ending `.sh` or `.mjs` is matched as a pattern against the gated
 * basenames; it answers only where exactly one of them matches, so `*.sh` —
 * matching all three — is not a run. A trailing `]` that closes a class stays
 * part of the pattern, so `plot-dispatch.s[h]` is a run. A glob word that holds
 * an unmatched `[` or `]`, a substitution opener, or a pattern that does not
 * compile answers no action here and never throws; `unreadableWord` names it,
 * and the controller gate refuses it.
 *
 * A word's quote and substitution openers are read in sequence, so
 * `"$(plot-dispatch.sh` and `` "`plot-approve.sh `` name their scripts. A
 * substitution opener inside single quotes is data. A substitution in the
 * middle of a word (`"a$(plot-dispatch.sh s)"`) is not read.
 *
 * A quoted or escaped separator splits nothing; a separator inside `$( )`, a
 * backtick or `<( )` splits, and an unreadable command splits on every
 * separator. A gated script name behind a `;`, `&` or `|` inside one word of a
 * segment that is not a read is still a run. Where the segment's program runs
 * its argument text (`RUNS_TEXT`), a gated name anywhere inside a word is a
 * run, as in `awk 'BEGIN{system("plot-approve.sh x")}'`.
 *
 * An unquoted `#` starts a comment: it and the rest of its line are not read.
 * The word after `--who` or `--release` is that flag's value and is never read
 * as a mode. The word list of a `for` loop whose body only runs readers
 * (`for f in plot-deliver.sh; do cmp $f x; done`) is data, not a run; any
 * other body keeps the list.
 *
 * @param command - the command line an agent is about to run, with any
 *   single-quoted heredoc body already stripped.
 * @returns the action, or `null` when the command runs none of the gated actions.
 */
export const controllerInvocation = (command: string): GatedAction | null => {
  for (const words of nonReadSegments(command)) {
    const route = httpRouteAction(words);
    if (route !== null) return route;
    const runs = runsText(words);
    for (const word of words) {
      if (wordBasename(word) === ASK_MJS && words.includes('release-approve')) return 'release-approve';
      const script = scriptNamed(word) ?? gluedScript(word, runs);
      if (script === null) continue;
      return actionFor(script, words);
    }
  }
  return null;
};

/**
 * The segments of a command that are not reads, each as its words. A command
 * splits on `&&`, `||`, `;` and new lines into pipelines, and a pipeline on
 * `|` into segments, outside quotes and escapes; an unreadable command splits
 * on every separator. A segment that only `isProcessRead` admits counts as a
 * read when every other segment of its pipeline is a read, so `pgrep -f x |
 * xargs kill` keeps both segments.
 */
const nonReadSegments = (command: string): string[][] => {
  const out: string[][] = [];
  for (const pipeline of unquotedSplit(withoutDataLists(withoutComments(command)), /&&|\|\||[;\n]/)) {
    const segments = unquotedSplit(pipeline, /\|/)
      .map((segment) => segment.trim().split(/\s+/).filter((word) => word !== ''))
      .filter((words) => words.length > 0);
    const allRead = segments.every(isReadSegment);
    for (const words of segments) {
      const processOnly = isProcessRead(words);
      if (isReadSegment(words) && (!processOnly || allRead)) continue;
      out.push(words);
    }
  }
  return out;
};

/**
 * Whether a command is specifically an HTTP client call that POSTs to one of
 * the three gated board routes — as opposed to a script or bundle call that
 * {@link controllerInvocation} classifies to the same `'release'`/`'restart'`
 * action. The caller that must offer the bundle call no receipt escape for
 * the HTTP form, while leaving the bundle form's own receipt escape alone,
 * reads this rather than re-deriving it from `controllerInvocation`'s answer.
 *
 * @param command - the command line an agent is about to run, with any
 *   single-quoted heredoc body already stripped.
 * @returns the action, or `null` when no segment is a gated HTTP call.
 */
export const controllerHttpAction = (command: string): GatedAction | null => {
  for (const words of nonReadSegments(command)) {
    const route = httpRouteAction(words);
    if (route !== null) return route;
  }
  return null;
};

// Named once, so the three scripts this reading knows appear as a single
// literal each rather than once per table they are keys of — the shape
// `check-script-names.sh` counts is a quoted literal, not a dependency this
// classification has on what the scripts do.
const DISPATCH_SH = 'plot-dispatch.sh';
const APPROVE_SH = 'plot-approve.sh';
const DELIVER_SH = 'plot-deliver.sh';
// THE BUNDLE IS A SECOND NAME FOR THE SAME GATED ACTION, since
// `the-first-script-becomes-a-command` made `plot-deliver.sh` a launcher: an
// agent running `node .../board/plot-deliver.mjs` directly skips the launcher
// and would otherwise skip this gate too, walking around the controller the
// same way a direct call to the `.sh` always could have.
const DELIVER_MJS = 'plot-deliver.mjs';
// `approval-becomes-a-command` did the same to `plot-approve.sh`.
const APPROVE_MJS = 'plot-approve.mjs';
// `plot-ask.mjs` answers several questions and runs two actions
// (`merge`, `release-approve`); only its `release-approve` subcommand is
// gated here, so it is matched by name and subcommand together rather than
// joining `GATED`'s bare-script lookup.
const ASK_MJS = 'plot-ask.mjs';

/** The lifecycle actions a gated script call can be. */
export type GatedAction = 'dispatch' | 'approve' | 'deliver' | 'release' | 'release-approve' | 'release-finish' | 'restart' | 'loose-delete' | 'needs-design' | 'supersede' | 'story-status' | 'release-hold' | 'release-hold-lift' | 'pr-hold' | 'pr-hold-lift' | 'route-decide' | 'ticket-plan-retry' | 'amend' | 'edit-hold' | 'edit-hold-lift';

/** The scripts a command may run, and the action each bare call is. */
const GATED: Record<string, 'dispatch' | 'approve' | 'deliver'> = {
  [DISPATCH_SH]: 'dispatch',
  [APPROVE_SH]: 'approve',
  [APPROVE_MJS]: 'approve',
  [DELIVER_SH]: 'deliver',
  [DELIVER_MJS]: 'deliver',
};
const GATED_NAMES = Object.keys(GATED);

/**
 * The opening prefix of a word that bash removes before the word names a
 * program: any run of `"`, `'`, `$"`, `$'` and `(`, and the substitution
 * openers `$(`, a backtick, `<(` and `>(`, read in sequence. A substitution
 * opener counts only outside single quotes, so `'$(plot-dispatch.sh` keeps its
 * `$(` and stays data, and `<(` and `>(` count only outside double quotes as
 * well. A substitution opener starts a new quoting context.
 *
 * @param word - one whitespace-split word, its glued assignment removed.
 * @returns the word with that prefix removed.
 */
const withoutOpeners = (word: string): string => {
  let rest = word;
  let single = false;
  let double = false;
  for (;;) {
    const quote = /^\$?(["'])/.exec(rest);
    if (quote !== null && (quote[0].length === 1 || (!single && !double))) {
      if (quote[1] === "'" && !double) single = !single;
      if (quote[1] === '"' && !single) double = !double;
      rest = rest.slice(quote[0].length);
      continue;
    }
    if (rest.startsWith('(')) {
      rest = rest.slice(1);
      continue;
    }
    const opener = /^(\$\(|`|[<>]\()/.exec(rest);
    if (opener !== null && !single && (opener[1] === '$(' || opener[1] === '`' || !double)) {
      single = false;
      double = false;
      rest = rest.slice(opener[0].length);
      continue;
    }
    return rest;
  }
};

/**
 * A word's path basename. It drops a glued assignment (`NAME=`), then the
 * opening prefix `withoutOpeners` reads (`"$(`, `` "` ``, `$'`, `(` and the
 * like, in sequence), then trailing `)`, `]`, `;`, `,` and quotes. A word that
 * is nothing but openers is the empty string.
 *
 * @param word - one whitespace-split word.
 * @returns the last `/`-separated part of the stripped word.
 */
export const wordBasename = (word: string): string => {
  const stripped = withoutOpeners(word.replace(/^[A-Za-z_][A-Za-z0-9_]*=/, '')).replace(/[)\];,"']+$/, '');
  // `String.split` always returns at least one element, even for `''`, so the
  // last element is never `undefined` — no fallback is reachable here.
  const parts = stripped.split('/');
  return parts[parts.length - 1];
};

/**
 * The basename `wordBasename` answers, with a trailing `]` kept where it
 * closes a bracket class, so `plot-dispatch.s[h]` keeps its class.
 */
const classBasename = (word: string): string => {
  let stripped = withoutOpeners(word.replace(/^[A-Za-z_][A-Za-z0-9_]*=/, ''));
  while (/[)\];,"']$/.test(stripped)) {
    const head = stripped.slice(0, -1);
    if (stripped.endsWith(']') && bracketClassOpen(head)) break;
    stripped = head;
  }
  const parts = stripped.split('/');
  return parts[parts.length - 1];
};

/**
 * The index of the `]` that closes the bracket class opening at `at`, or `-1`.
 * A `!` or `^` right after the `[` negates, and a `]` right after the `[` or
 * the negation is a member, as in bash.
 */
const classEnd = (glob: string, at: number): number => {
  let i = at + 1;
  if (glob[i] === '!' || glob[i] === '^') i += 1;
  if (glob[i] === ']') i += 1;
  return glob.indexOf(']', i);
};

/** Whether a bracket class is still open at the end of `text`. */
const bracketClassOpen = (text: string): boolean => {
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] !== '[') continue;
    const end = classEnd(text, i);
    if (end < 0) return true;
    i = end;
  }
  return false;
};

/** Whether every `[` of a glob closes and no `]` stands outside a class. */
const bracketsBalanced = (glob: string): boolean => {
  for (let i = 0; i < glob.length; i += 1) {
    if (glob[i] === ']') return false;
    if (glob[i] !== '[') continue;
    const end = classEnd(glob, i);
    if (end < 0) return false;
    i = end;
  }
  return true;
};

/**
 * A glob word (`*`, `?`, `[...]`, `[!...]`) turned into a RegExp matching a
 * basename. Outside a class it escapes the RegExp metacharacters and reads `*`
 * and `?` as wildcards; a class keeps its members, with `!` read as negation
 * and a leading `]` as a member.
 *
 * @param glob - a glob whose brackets `bracketsBalanced` accepts.
 * @returns the RegExp, or `null` where the pattern does not compile, as for a
 *   reversed range such as `[z-a]`.
 */
const globToRegExp = (glob: string): RegExp | null => {
  let source = '';
  for (let i = 0; i < glob.length; i += 1) {
    const c = glob[i];
    if (c === '[') {
      const end = classEnd(glob, i);
      let body = glob.slice(i + 1, end);
      const negated = body.startsWith('!') || body.startsWith('^');
      if (negated) body = body.slice(1);
      source += `[${negated ? '^' : ''}${body.replace(/[\\\]\[]/g, '\\$&')}]`;
      i = end;
    } else if (c === '*') source += '.*';
    else if (c === '?') source += '.';
    else source += c.replace(/[.+^${}()|\\]/g, '\\$&');
  }
  try {
    return new RegExp(`^${source}$`);
  } catch {
    return null;
  }
};

/**
 * Whether a basename is a glob word that cannot be read: it ends `.sh` or
 * `.mjs`, holds `*`, `?`, `[` or `]`, and holds an unmatched `[` or `]`, holds
 * a substitution opener (`$(`, a backtick, `<(`, `>(`), or does not compile.
 */
const unreadableBase = (base: string): boolean =>
  /\.(sh|mjs)$/.test(base) && /[*?[\]]/.test(base)
  && (SUBSTITUTION.test(base) || !bracketsBalanced(base) || globToRegExp(base) === null);

/**
 * The first word of a command that the controller gate cannot read: a glob
 * word that names a script by pattern and holds an unmatched `[` or `]`, a
 * substitution opener, or a pattern that does not compile, as in
 * `grep x "a[$(plot-dispatch.sh s)"`. It reads the words `controllerInvocation`
 * reads — every segment that is not a read — and the pieces `gluedScript`
 * splits a word into. Such a word may run a gated script in bash, so the gate
 * refuses it rather than answer that it runs nothing.
 *
 * @param command - the command line, with any single-quoted heredoc body
 *   already stripped.
 * @returns the word as written, or `null` where every word reads.
 */
export const unreadableWord = (command: string): string | null => {
  for (const words of nonReadSegments(command)) {
    const runs = runsText(words);
    for (const word of words) {
      if ([word, ...gluedPieces(word, runs)].some((piece) => unreadableBase(wordBasename(piece)))) return word;
    }
  }
  return null;
};

/**
 * Whether a command runs the script named `name`, by basename, anywhere among
 * its whitespace-split words — the third matcher for "does this command run
 * script N", alongside `controllerInvocation`'s three names and the CI-suite
 * arm's `plot-local-checks.mjs`. `startCommand` asks this of a configured
 * `Worker command` against the worker loop's basename, so it carries no
 * read/run carve-out: a loop that merely mentions the script does not arise
 * in that caller's readings, and adding one here would be a second decision
 * for a question this one already answers.
 *
 * @param command - the command line.
 * @param name - the script's basename to look for.
 * @returns whether any word's basename equals `name`.
 */
export const commandRunsScript = (command: string, name: string): boolean =>
  command.split(/\s+/).some((word) => wordBasename(word) === name);

/**
 * The programs that run their argument text as code. A shell (`sh`, `bash`,
 * `zsh`, `dash`) counts only where a `-c` option follows it; `python3.<n>`
 * counts as `python3`.
 */
export const RUNS_TEXT: ReadonlySet<string> = new Set([
  'awk', 'gawk', 'mawk', 'python', 'python3', 'node', 'perl', 'ruby', 'eval', 'sh', 'bash', 'zsh', 'dash',
]);

/** The `RUNS_TEXT` shells, which run argument text only with `-c`. */
const TEXT_SHELLS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'dash']);

/**
 * Whether a segment's program runs its argument text: a `RUNS_TEXT` program,
 * read after `programWords`, and for a shell only with a `-c` option (alone or
 * in a short-option group such as `-lc`).
 *
 * @param words - one segment, split on whitespace.
 * @returns whether the program's operands are code.
 */
const runsText = (words: readonly string[]): boolean => {
  const program = programWords(words);
  if (program[0] === undefined) return false;
  const name = wordBasename(program[0]).replace(/^(python3)\.\d+$/, '$1');
  if (!RUNS_TEXT.has(name)) return false;
  return !TEXT_SHELLS.has(name) || program.slice(1).some((w) => /^-[A-Za-z]*c[A-Za-z]*$/.test(w));
};

/** The pieces of a word that `gluedScript` reads: after each `;`, `&` or `|`, or, where the program runs its argument text, between characters outside `[A-Za-z0-9_./*?[\]-]`. */
const gluedPieces = (word: string, runs: boolean): string[] =>
  runs ? word.split(/[^A-Za-z0-9_./*?[\]-]/) : word.split(/[;&|]/).slice(1);

/**
 * The gated script a word names after a `;`, `&` or `|` inside it, as in
 * `sh -c 'PATH=x:$PATH;plot-deliver.sh y'`, where the quote keeps the
 * separator from splitting the command. Where the program runs its argument
 * text, the word also splits on every character outside
 * `[A-Za-z0-9_./*?[\]-]`, so a name inside program text is found.
 *
 * @param word - one word of a segment that is not a read.
 * @param runs - whether the segment's program runs its argument text (`runsText`).
 * @returns the first gated basename found, or `null`.
 */
const gluedScript = (word: string, runs: boolean): string | null => {
  for (const piece of gluedPieces(word, runs)) {
    const script = scriptNamed(piece);
    if (script !== null) return script;
  }
  return null;
};

/**
 * The gated script a word names, by exact basename or by a glob matching
 * exactly one of the gated names. A trailing `]` that closes a class stays
 * part of the glob (`plot-dispatch.s[h]`). It never throws: a word
 * `unreadableWord` names answers `null` here, and the gate refuses it there.
 *
 * @param word - one word of a segment that is not a read.
 * @returns the gated basename, or `null`.
 */
const scriptNamed = (word: string): string | null => {
  const base = wordBasename(word);
  if (base in GATED) return base;
  if (unreadableBase(base)) return null;
  for (const glob of new Set([base, classBasename(word)])) {
    if (!/[*?[\]]/.test(glob) || !/(\.(sh|mjs)|\])$/.test(glob)) continue;
    if (SUBSTITUTION.test(glob) || !bracketsBalanced(glob)) continue;
    const pattern = globToRegExp(glob);
    if (pattern === null) continue;
    const hits = GATED_NAMES.filter((name) => pattern.test(name));
    if (hits.length === 1) return hits[0];
  }
  return null;
};

/** A `git` option that runs or writes a program, on `git diff|show|log|grep`. */
const GIT_RUN_OPTIONS = /^(--ext-diff|--textconv|--output(=.*)?|-O.*|--open-files-in-pager(=.*)?)$/;

/**
 * Whether a segment's program is a read: `isReader`'s set, which includes a
 * print-only `sed`, `awk`, `gawk`, `mawk`, `nl` or `less` (`isPrintRead`), with none of a
 * command or process substitution in any word, an assignment or `env` prefix,
 * or (on `git`) an option that runs or writes a program.
 */
export const isReadSegment = (words: readonly string[]): boolean => {
  if (!isReader(words)) return false;
  if (hasSubstitution(words)) return false;
  const program = programWords(words);
  if (program.length !== commandWords(words).length) return false;
  if (wordBasename(program[0]) === 'git' && words.some((w) => GIT_RUN_OPTIONS.test(w))) return false;
  return true;
};

/** Each gated script's modes with no endpoint. The approve entry has no `--status` mode, so `--status` on it is a run. */
const NO_ENDPOINT: Record<string, readonly string[]> = {
  [APPROVE_SH]: ['--dry-run', '--help', '-h'],
  [APPROVE_MJS]: ['--dry-run', '--help', '-h'],
  [DELIVER_SH]: ['--status', '--dry-run', '--help', '-h'],
  [DELIVER_MJS]: ['--status', '--dry-run', '--help', '-h'],
  [DISPATCH_SH]: [
    '--status', '--dry-run', '--stop', '--start', '--migrate', '--release', '--help', '-h',
  ],
};

/** The flags whose next word is their value. */
const VALUE_FLAGS: ReadonlySet<string> = new Set(['--who', '--release']);

/** The action a call on `script` runs, reading `--release` as a fourth action on `plot-deliver.sh`/`plot-deliver.mjs` alone and `--restart` as a fifth on `plot-dispatch.sh`. */
const actionFor = (script: string, words: readonly string[]): GatedAction | null => {
  // The word after `--who` or `--release` is that flag's value, whatever it looks like.
  const flags = words.filter((_, i) => !VALUE_FLAGS.has(words[i - 1]));
  if (flags.some((word) => NO_ENDPOINT[script]?.includes(word))) return null;
  if ((script === DELIVER_SH || script === DELIVER_MJS) && words.includes('--release')) return 'release';
  if (script === DISPATCH_SH && words.includes('--restart')) return 'restart';
  return GATED[script];
};

/** The programs that can make an HTTP request, by basename. */
const HTTP_PROGRAMS: ReadonlySet<string> = new Set(['curl', 'wget', 'http', 'https', 'httpie']);

/**
 * The board routes this gate refuses, each requiring a POST, longest
 * first so `/api/release-approve`, `/api/release-finish`, `/api/release-hold-lift`
 * and `/api/release-hold` are tried before
 * the `/api/release` prefix they would otherwise also match, and
 * `/api/pr-hold-lift` is tried before `/api/pr-hold` and
 * `/api/edit-hold-lift` before `/api/edit-hold`.
 */
const ROUTE_ACTION: ReadonlyArray<readonly [string, GatedAction]> = [
  ['/api/release-approve', 'release-approve'],
  ['/api/release-finish', 'release-finish'],
  ['/api/release-hold-lift', 'release-hold-lift'],
  ['/api/release-hold', 'release-hold'],
  ['/api/release', 'release'],
  ['/api/restart', 'restart'],
  ['/api/loose-delete', 'loose-delete'],
  ['/api/needs-design', 'needs-design'],
  ['/api/supersede', 'supersede'],
  ['/api/story-status', 'story-status'],
  ['/api/pr-hold-lift', 'pr-hold-lift'],
  ['/api/pr-hold', 'pr-hold'],
  ['/api/route-decide', 'route-decide'],
  ['/api/ticket-plan-retry', 'ticket-plan-retry'],
  ['/api/amend', 'amend'],
  ['/api/edit-hold-lift', 'edit-hold-lift'],
  ['/api/edit-hold', 'edit-hold'],
];

/** The quote characters a URL or a method may be wrapped in, dropped before either is read. */
const QUOTES = /^['"]+|['"]+$/g;

/** A word with any wrapping quote dropped, so `"http://host/api/release"` reads as the bare URL. */
const unquoted = (word: string): string => word.replace(QUOTES, '');

/** A path segment naming one of `ROUTE_ACTION`'s routes, found in a URL-shaped word. The route must end the word or be followed by `/`, `?` or `#`, so `/api/release2` names no route. A wrapping quote is dropped first, so a quoted URL reads the same as a bare one. */
const routeIn = (word: string): GatedAction | null => {
  const bare = unquoted(word);
  for (const [route, action] of ROUTE_ACTION) {
    const at = bare.indexOf(route);
    if (at === -1) continue;
    const after = bare[at + route.length];
    if (after === undefined || after === '/' || after === '?' || after === '#') return action;
  }
  return null;
};

/**
 * A `curl` long option that sends a request body, which makes `curl` POST
 * unless an explicit method overrides it: every `--data*` form
 * (`--data-raw`, `--data-binary`, `--data-urlencode`, `--data-ascii`),
 * `--json` and `--form`. A long option's value is glued with `=` or follows
 * as the next word.
 */
const CURL_BODY_LONG = /^(--data(-raw|-binary|-urlencode|-ascii)?|--json|--form)(=|$)/;

/**
 * A `curl` short option that sends a body, `-d` or `-F`, in a short-option
 * group. A short option takes its value glued with no separator (`-d@body`,
 * `-dslug=x`) or as the next word, so the value is not read here — only that
 * the group holds the flag. The group may carry other flags first (`-sd@body`).
 * The letters after the single `-` never cross a second `-`, so a long option
 * such as `--dump-header` is not read as a group — `CURL_BODY_LONG` names the
 * long forms that do send a body.
 */
const CURL_BODY_SHORT = /^-[A-Za-z]*[dF]/;

/** A `wget` option that sends a request body, which makes `wget` POST unless `--method` overrides it. */
const WGET_BODY_FLAG = /^(--post-data|--post-file|--body-data|--body-file)(=|$)/;

/** The explicit method a `curl` word names: `-X POST`, `--request POST`, `--request=POST` or a grouped `-sXPOST`. Returns the method, `'next'` when the value is the following word, or `null`. */
const curlMethodIn = (word: string): string | 'next' | null => {
  const bare = unquoted(word);
  if (bare === '-X' || bare === '--request') return 'next';
  if (bare.startsWith('--request=')) return unquoted(bare.slice('--request='.length)).toUpperCase();
  // A short-option group ends at `X`, whose value is the rest of the word
  // (`-sXPOST`) or, when it ends the group (`-sX`), the following word. The
  // letters after the single `-` never cross a second `-`, so no long option
  // reaches here — `--request` is read above and `--max-time` matches nothing.
  const group = /^-[A-Za-z]*X(.*)$/.exec(bare);
  if (group !== null) return group[1] === '' ? 'next' : unquoted(group[1]).toUpperCase();
  return null;
};

/** The explicit method a `wget` word names: `--method=POST` or `--method POST`. */
const wgetMethodIn = (word: string): string | 'next' | null => {
  const bare = unquoted(word);
  if (bare === '--method') return 'next';
  if (bare.startsWith('--method=')) return unquoted(bare.slice('--method='.length)).toUpperCase();
  return null;
};

/** The HTTP methods `httpie` takes as its first operand, so `http POST :4000/api/release` reads as a POST. */
const HTTPIE_METHODS: ReadonlySet<string> = new Set([
  'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS',
]);

/**
 * An `httpie` request item that sends a body, which makes `httpie` POST when
 * no method is named: `field=value`, `field:=json`, `field@file` and
 * `field=@file`. A header (`Name:Value`), a query parameter (`k==v`) and an
 * option (`-x`) send no body, and neither does a bare URL.
 */
const HTTPIE_BODY_ITEM = /^[A-Za-z_][\w.-]*(:?=@?|@)(?!=)/;

/**
 * The method an HTTP client call uses, read per program so each client's own
 * way of naming or implying a POST is understood.
 *
 * An explicit method always wins over one a body flag implies, because that is
 * what the clients do: `curl -d x -X GET <url>` sends a GET.
 *
 * - **`curl`** POSTs on `-d`/`--data*`/`--json`/`-F`, whether the value is
 *   glued (`-d@body`) or the next word, and takes its method from
 *   `-X`/`--request`, including a grouped `-sXPOST`.
 * - **`wget`** POSTs on `--post-data`/`--post-file`/`--body-data`/`--body-file`,
 *   and takes its method from `--method`.
 * - **`httpie`** (`http`, `https`, `httpie`) takes an optional method as its
 *   first operand, and otherwise POSTs when any request item sends a body.
 *
 * @param program - the segment's words from the program on.
 * @returns the method in upper case, `'GET'` when none is named or implied.
 */
const httpMethod = (program: readonly string[]): string => {
  const name = wordBasename(program[0]);
  const isHttpie = name === 'http' || name === 'https' || name === 'httpie';
  const explicitIn = name === 'wget' ? wgetMethodIn : curlMethodIn;
  /** Whether a word is a body flag for this program, reading a `curl` short-option group apart from a long option. */
  const sendsBody = (bare: string): boolean =>
    name === 'wget' ? WGET_BODY_FLAG.test(bare) : CURL_BODY_LONG.test(bare) || CURL_BODY_SHORT.test(bare);
  let explicit: string | null = null;
  let implied: string | null = null;
  let operands = 0;
  for (let i = 1; i < program.length; i += 1) {
    const word = program[i];
    const bare = unquoted(word);
    if (isHttpie) {
      // httpie's method, when given, is the first operand before the URL.
      if (!bare.startsWith('-')) {
        operands += 1;
        if (operands === 1 && HTTPIE_METHODS.has(bare.toUpperCase())) explicit = bare.toUpperCase();
        else if (HTTPIE_BODY_ITEM.test(bare)) implied = 'POST';
      }
      continue;
    }
    const named = explicitIn(word);
    if (named === 'next') {
      const value = program[i + 1];
      if (value !== undefined) {
        explicit = unquoted(value).toUpperCase();
        i += 1;
      }
    } else if (named !== null) explicit = named;
    else if (sendsBody(bare)) implied = 'POST';
  }
  return explicit ?? implied ?? 'GET';
};

/**
 * Whether a segment is an HTTP client call that POSTs to one of the gated
 * board routes, and which action that is. `controllerHttpAction` is the
 * public form of this reading, run once per segment the same way this
 * function's caller, `controllerInvocation`, already splits a command.
 *
 * A GET is never gated: these routes only act on a POST. That covers the
 * default method, an explicit `GET`, and the documented
 * `GET /api/release/<slug>` poll. A URL naming a different route
 * (`/api/dispatch`) is likewise not gated — this reading is for exactly the
 * three named routes. {@link httpMethod} reads the method, so a quoted URL, a
 * body-implied POST, a grouped short option and `wget`/`httpie` forms are all
 * read the same as a bare `curl -X POST`.
 *
 * @param words - one segment's words, already past the read-segment carve-out.
 * @returns the action, or `null` when the segment is not a gated HTTP call.
 */
const httpRouteAction = (words: readonly string[]): GatedAction | null => {
  const program = programWords(words);
  if (program.length === 0) return null;
  if (!HTTP_PROGRAMS.has(wordBasename(program[0]))) return null;
  const route = program.map(routeIn).find((action) => action !== null) ?? null;
  if (route === null) return null;
  return httpMethod(program) === 'POST' ? route : null;
};
