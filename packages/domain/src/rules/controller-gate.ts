/**
 * What the controller gate reads of a command, and what it says when it
 * refuses. `controllerInvocation` (`ci-suite.ts`) decides which action a
 * command runs; this file holds the other pure parts of the gate: the
 * heredoc strip, the message-sink strip, the prefilter, the unpinned-merge
 * reading and the refusal texts.
 */
import { isReadSegment, programWords, withoutComments, withoutQuotes, wordBasename } from './ci-suite.ts';
import { blankSpans, readShell, type ShellCommand, type ShellWord } from './shell-reading.ts';
import type { PrPersonHold } from './pr-hold-person.ts';

/** The actions a controller owns. */
export type ControllerAction = 'dispatch' | 'approve' | 'deliver' | 'release' | 'release-approve' | 'release-finish' | 'restart' | 'loose-delete' | 'needs-design' | 'supersede' | 'story-status' | 'release-hold' | 'release-hold-lift' | 'pr-hold' | 'pr-hold-lift' | 'route-decide' | 'ticket-plan-retry' | 'amend' | 'edit-hold' | 'edit-hold-lift';

/**
 * The hook entry that answers a controller action: `public` is `board/plot-gate.mjs`,
 * `work` is `board/plot-work-gate.mjs`.
 */
export type ControllerEntry = 'public' | 'work';

/** The actions the work entry answers: the fleet routes and the edit and release holds. */
const WORK_ACTIONS: ReadonlySet<ControllerAction> = new Set<ControllerAction>([
  'dispatch', 'restart', 'loose-delete', 'amend', 'route-decide', 'ticket-plan-retry',
  'release-hold', 'release-hold-lift', 'edit-hold', 'edit-hold-lift',
]);

/**
 * The entry that answers `action`. Each action has exactly one entry, so a
 * command that names an action is refused or cleared by one hook only.
 *
 * @param action - the action a command runs.
 * @returns `work` for the fleet routes and the edit and release holds, else `public`.
 */
export const actionEntry = (action: ControllerAction): ControllerEntry => (WORK_ACTIONS.has(action) ? 'work' : 'public');

/** The actions {@link actionEntry} gives to the work entry. */
export type WorkAction = 'dispatch' | 'restart' | 'loose-delete' | 'amend' | 'route-decide' | 'ticket-plan-retry' | 'release-hold' | 'release-hold-lift' | 'edit-hold' | 'edit-hold-lift';

/**
 * Whether the work entry answers `action`.
 *
 * @param action - the action a command runs.
 * @returns true where {@link actionEntry} answers `work`.
 */
export const isWorkAction = (action: ControllerAction): action is WorkAction => WORK_ACTIONS.has(action);

/** The actions refused with no receipt escape when a script or bundle names them. */
export type NoReceiptAction = 'loose-delete' | 'needs-design' | 'supersede' | 'story-status' | 'release-finish' | 'release-hold' | 'release-hold-lift' | 'pr-hold' | 'pr-hold-lift' | 'route-decide' | 'ticket-plan-retry' | 'amend' | 'edit-hold' | 'edit-hold-lift';

const NO_RECEIPT_ACTIONS: ReadonlySet<ControllerAction> = new Set<NoReceiptAction>([
  'loose-delete', 'needs-design', 'supersede', 'story-status', 'release-finish', 'release-hold', 'release-hold-lift',
  'pr-hold', 'pr-hold-lift', 'route-decide', 'ticket-plan-retry', 'amend', 'edit-hold', 'edit-hold-lift',
]);

/**
 * Whether `action` has no receipt escape when a script or bundle names it.
 *
 * @param action - the action a command runs.
 * @returns `true` for a {@link NoReceiptAction}; such an action takes {@link finalControllerRefusal}.
 */
export const hasNoReceipt = (action: ControllerAction): action is NoReceiptAction => NO_RECEIPT_ACTIONS.has(action);

const HTTP_FINAL_ACTIONS: ReadonlySet<ControllerAction> = new Set<ControllerAction>([
  'release', 'restart', 'loose-delete', 'needs-design', 'supersede', 'story-status', 'release-finish', 'release-hold',
  'release-hold-lift', 'pr-hold', 'pr-hold-lift', 'route-decide', 'ticket-plan-retry', 'amend', 'edit-hold', 'edit-hold-lift',
]);

/**
 * Whether an HTTP POST to the board route of `action` is refused with no
 * receipt escape.
 *
 * @param action - the action the route runs.
 * @returns `true` for every gated route but `dispatch`, `approve`, `deliver` and `release-approve`.
 */
export const isFinalHttpAction = (action: ControllerAction): action is FinalAction => HTTP_FINAL_ACTIONS.has(action);

/**
 * Blanks the body of every single-quoted heredoc (`<<'EOF'` or `<<-'EOF'`),
 * which is data. The line that opens the heredoc and the terminator line stay,
 * and every body character except a new line becomes a space, so line numbers
 * are unchanged. An unquoted or double-quoted heredoc keeps its body, because
 * it can hold a command substitution. A here-string (`<<<`) and a `<<` inside
 * quotes open no heredoc. A command line that `readShell` cannot read, which
 * includes one whose heredoc has no terminator, comes back unchanged.
 *
 * @param command - the command line.
 * @returns the command with those bodies blanked.
 */
export const withoutQuotedHeredocs = (command: string): string => {
  const reading = readShell(command);
  if (reading === null) return command;
  return blankSpans(
    command,
    reading.heredocs.filter((doc) => doc.singleQuoted).map((doc) => [doc.bodyStart, doc.bodyEnd] as const),
  );
};

/**
 * Text that an unquoted heredoc body expands by running something, or that
 * can join into such text: `$( )`, `$[ ]`, `${ }`, a backtick, `<( )`/`>( )`,
 * or a backslash-newline.
 */
const EXPANDS = /`|\$[({[]|[<>]\(|\\\n/;

/** The `git` options before the subcommand that take the next word as their value. */
const GIT_VALUE_OPTIONS: ReadonlySet<string> = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace']);

/** The `git` options before the subcommand that take no value. */
const GIT_FLAG_OPTIONS: ReadonlySet<string> = new Set([
  '--no-pager', '-P', '--no-optional-locks', '--literal-pathspecs', '--no-replace-objects',
]);

/** The `git commit` short options that take no value and may share a cluster with `-m`, as in `-am`. */
const COMMIT_SHORT_FLAGS = 'asnvqeiopz';

/** The `git commit` short options that take the next word as their value when the cluster ends with them. */
const COMMIT_SHORT_VALUES = 'Cct';

// Named once, the same reason ci-suite.ts names DISPATCH_SH/APPROVE_SH/
// DELIVER_SH: `check-script-names.sh` counts a quoted literal as a
// dependency, and this reading classifies a command string — it never
// spawns, sources or shells to the script it names.
const STATE_RECEIPT_SH = 'plot-state-receipt.sh';

/** A `[start, end)` range of the command line. */
type Span = readonly [number, number];

/** The last path segment of a word's value, or `null` when the word is absent or its value is unknown. */
const basename = (word: ShellWord | undefined): string | null =>
  word === undefined || word.value === null ? null : word.value.slice(word.value.lastIndexOf('/') + 1);

/** The span of a whole word, or none when the word is absent or can run something. */
const wholeWord = (word: ShellWord | undefined): Span[] => (word === undefined || word.executes ? [] : [[word.start, word.end]]);

/** The span of a word after `prefix`, or of the whole word when it does not start with `prefix` as written; none when it can run something. */
const afterPrefix = (word: ShellWord, prefix: string): Span[] => {
  if (word.executes) return [];
  return word.raw.startsWith(prefix) ? [[word.start + prefix.length, word.end]] : [[word.start, word.end]];
};

/** The index of the word a simple command runs as its program, past `NAME=value` assignments and `env`. */
const programIndex = (words: readonly ShellWord[]): number =>
  words.length - programWords(words.map((word) => word.raw)).length;

/**
 * The index of `commit` in `git [options] commit`, or `null` when the program
 * is not `git`, a word before `commit` has an unknown value, or an option
 * before it is not in `GIT_VALUE_OPTIONS` or `GIT_FLAG_OPTIONS`.
 */
const commitIndex = (words: readonly ShellWord[], at: number): number | null => {
  if (basename(words[at]) !== 'git') return null;
  let i = at + 1;
  while (i < words.length) {
    const value = words[i].value;
    if (value === null) return null;
    if (value === 'commit') return i;
    if (GIT_VALUE_OPTIONS.has(value)) i += 2;
    else if (GIT_FLAG_OPTIONS.has(value) || /^--(git-dir|work-tree|namespace)=/.test(value)) i += 1;
    else return null;
  }
  return null;
};

/**
 * The message spans of one `git commit` simple command: each `-m`/`--message`
 * value, including `-m` at the end of a cluster such as `-am`, and the body of
 * each heredoc this command's own redirections open when it reads its message
 * from stdin (`-F -`, `--file -`). A value that can run something is no span,
 * and neither is an unquoted body that {@link EXPANDS} matches.
 */
const commitMessageSpans = (command: string, simple: ShellCommand, at: number): Span[] => {
  const { words } = simple;
  const commit = commitIndex(words, at);
  if (commit === null) return [];
  const spans: Span[] = [];
  let stdin = false;
  for (let j = commit + 1; j < words.length; j += 1) {
    const word = words[j];
    const value = word.value;
    if (value === null) continue;
    if (value === '--') break;
    if (value === '-m' || value === '--message') {
      spans.push(...wholeWord(words[j + 1]));
      j += 1;
    } else if (value.startsWith('--message=')) {
      spans.push(...afterPrefix(word, '--message='));
    } else if (value === '-F' || value === '--file') {
      if (words[j + 1]?.value === '-') stdin = true;
      j += 1;
    } else if (value === '--file=-') {
      stdin = true;
    } else if (/^-[A-Za-z]/.test(value)) {
      let k = 1;
      while (k < value.length && COMMIT_SHORT_FLAGS.includes(value[k])) k += 1;
      const flag = value[k];
      const rest = value.slice(k + 1);
      if (flag === 'm' && rest === '') {
        spans.push(...wholeWord(words[j + 1]));
        j += 1;
      } else if (flag === 'm') {
        spans.push(...afterPrefix(word, value.slice(0, k + 1)));
      } else if (flag === 'F' && rest === '') {
        if (words[j + 1]?.value === '-') stdin = true;
        j += 1;
      } else if (flag === 'F' && rest === '-') {
        stdin = true;
      } else if (flag !== undefined && COMMIT_SHORT_VALUES.includes(flag) && rest === '') {
        j += 1;
      }
    }
  }
  if (!stdin) return spans;
  const bodies = simple.heredocs.filter((doc) => doc.quoted || !EXPANDS.test(command.slice(doc.bodyStart, doc.bodyEnd)));
  return [...spans, ...bodies.map((doc) => [doc.bodyStart, doc.bodyEnd] as const)];
};

/**
 * The reason spans of `plot-state-receipt.sh --unowned-action <action> <slug>
 * <reason...>`, run as the program itself or as `bash|sh <script>`: every word
 * after the slug that runs nothing. Any other position of the script name is
 * no span.
 */
const receiptReasonSpans = (words: readonly ShellWord[], at: number): Span[] => {
  const shell = basename(words[at]);
  const script = shell === 'bash' || shell === 'sh' ? at + 1 : at;
  if (basename(words[script]) !== STATE_RECEIPT_SH || words[script + 1]?.value !== '--unowned-action') return [];
  return words.slice(script + 4).flatMap(wholeWord);
};

/**
 * Blanks the message-carrying DATA a controller-owned script's name can sit
 * in with no process ever running it. There are three kinds:
 *
 * - the value of `git commit -m`/`--message`, including `-m` closing a
 *   cluster such as `-am`, and with `git -C <dir>` or another known global
 *   option before `commit`;
 * - the reason words of `plot-state-receipt.sh --unowned-action <action>
 *   <slug>`, when the program is that script or `bash`/`sh` running it;
 * - the body of a heredoc opened by the `git commit -F -` simple command
 *   itself — never one opened by another command on the same line.
 *
 * The strip is sink-aware: it names the programs whose argument is text they
 * never run, the same way `READERS` names programs that never run their
 * operand. A program that runs its text (`sh -c`, `bash <script>`, `xargs`)
 * is untouched.
 *
 * It blanks only text the shell never runs. A value or reason word that holds
 * `$( )`, a backtick, `${ }`, `$'…'` or a backslash-newline stays, and so
 * does an unquoted heredoc body that holds any of `$( )`, `$[ ]`, `${ }`, a
 * backtick, `<( )`/`>( )` or a backslash-newline. A command line that
 * `readShell` cannot read — an unterminated quote or heredoc, `case`, a
 * function definition — comes back unchanged.
 *
 * @param command - the command line, with any single-quoted heredoc body
 *   already blanked by {@link withoutQuotedHeredocs}.
 * @returns the command with those spans blanked to spaces, new lines kept, so
 *   word boundaries and line numbers are unchanged.
 */
export const withoutMessageSinks = (command: string): string => {
  const reading = readShell(command);
  if (reading === null) return command;
  const spans = reading.commands.flatMap((simple) => {
    const at = programIndex(simple.words);
    return [...commitMessageSpans(command, simple, at), ...receiptReasonSpans(simple.words, at)];
  });
  return blankSpans(command, spans);
};

/** The board routes `mayRunController` watches for, so a bare `curl .../api/restart` is not filtered out before `controllerInvocation` can read its method. */
const API_ROUTES = ['/api/release', '/api/release-approve', '/api/release-finish', '/api/restart', '/api/loose-delete', '/api/needs-design', '/api/supersede', '/api/story-status', '/api/release-hold', '/api/release-hold-lift', '/api/pr-hold', '/api/pr-hold-lift', '/api/route-decide', '/api/ticket-plan-retry', '/api/amend', '/api/edit-hold', '/api/edit-hold-lift'];

/**
 * Whether a command could name a controller-owned script, call `plot-ask`, hit
 * a gated board route, or merge a pull request. A word passes when it
 * contains `plot-dispatch`, `plot-approve`, `plot-deliver` or `plot-ask`,
 * when it ends `.sh` or `.mjs` and holds a glob character, when it contains
 * one of `API_ROUTES`, or when it is `merge` or `pr-merge`. The test may
 * over-pass and never under-passes: it only decides whether the full reading
 * is worth its cost.
 *
 * @param command - the command line.
 * @returns whether the full reading should run.
 */
export const mayRunController = (command: string): boolean =>
  command.split(/\s+/).some(
    (word) =>
      /plot-(dispatch|approve|deliver|ask)/.test(word) ||
      /\.(sh|mjs)$/.test(word) && /[*?[\]]/.test(word) ||
      API_ROUTES.some((route) => word.includes(route)) ||
      word === 'merge' ||
      word === 'pr-merge',
  );

/** A program that merges a pull request: `gh pr merge`, or the host helper's `pr-merge`. */
export type MergeProgram = 'gh' | 'plot-host';

/** The flag each merge program takes to pin the head it merges. */
export const PIN_FLAG: Record<MergeProgram, string> = {
  gh: '--match-head-commit',
  'plot-host': '--match-head',
};

/** Shell builtins that run the next word as the program. */
const PREFIXES: ReadonlySet<string> = new Set(['command', 'builtin', 'exec']);

/** Whether a word is `flag` or `flag=<value>`. */
const isFlag = (word: string, flag: string): boolean => word === flag || word.startsWith(`${flag}=`);

/** The merge program a simple command runs, pinned or not, with the words from that program on; `null` where it runs none. */
const mergeCall = (words: readonly string[]): { readonly program: MergeProgram; readonly words: readonly string[] } | null => {
  if (isReadSegment(words)) return null;
  const all = programWords(words);
  let start = 0;
  while (PREFIXES.has(all[start])) start += 1;
  const program = all.slice(start);
  const merges: MergeProgram | null =
    program.length > 0 && wordBasename(program[0]) === 'gh' && program.some((w, i) => w === 'pr' && program[i + 1] === 'merge')
      ? 'gh'
      : program.some((w) => /^plot-host\.sh$/.test(wordBasename(w))) && program.includes('pr-merge')
        ? 'plot-host'
        : null;
  return merges === null ? null : { program: merges, words: program };
};

/** The merge program a simple command runs with no pin, or `null`. */
const unpinnedProgram = (words: readonly string[]): MergeProgram | null => {
  const call = mergeCall(words);
  return call !== null && !call.words.some((w) => isFlag(w, PIN_FLAG[call.program])) ? call.program : null;
};

/** The merge program a simple command runs, pinned or not, or `null`. */
const anyProgram = (words: readonly string[]): MergeProgram | null => mergeCall(words)?.program ?? null;

/** Each answer `pick` reads in a command: segment by segment, then through `readShell` where no segment answers. */
const mergesBy = <T>(command: string, pick: (words: readonly string[]) => T | null): T[] => {
  const segments = withoutQuotes(withoutComments(command))
    .split(/&&|\|\||[;|\n]/)
    .map((segment) => segment.trim().split(/\s+/).filter((word) => word !== ''))
    .filter((words) => words.length > 0)
    .flatMap((words) => {
      const answer = pick(words);
      return answer === null ? [] : [answer];
    });
  if (segments.length > 0) return segments;
  return (readShell(command)?.commands ?? []).flatMap((simple) => {
    const answer = pick(simple.words.map((word) => word.value ?? word.raw));
    return answer === null ? [] : [answer];
  });
};

/**
 * The merges a command runs without pinning the head it reviewed: `gh pr
 * merge` with no `--match-head-commit`, and the host helper's `pr-merge` with
 * no `--match-head`. Quoted text and unquoted `#` comments are not read; a
 * `command`, `builtin` or `exec` prefix is skipped; a segment that
 * `isReadSegment` reads as a read is not read as a merge.
 *
 * When that segment reading finds none, the simple commands `readShell`
 * finds are read the same way, which includes a command inside `$( )` or
 * `<( )` within quotes: `git commit -m "$(gh pr merge 12)"` runs the merge.
 *
 * @param command - the command line, with any single-quoted heredoc body blanked.
 * @returns each merge program a command runs with no pin, in order; empty when none.
 */
export const unpinnedMerges = (command: string): MergeProgram[] => mergesBy(command, unpinnedProgram);

/**
 * The merges a command runs, pinned or not: `gh pr merge` and the host
 * helper's `pr-merge`, read exactly as {@link unpinnedMerges} reads them,
 * with no pin test.
 *
 * @param command - the command line.
 * @returns each merge program a command runs, in order; empty when none.
 */
export const mergeCalls = (command: string): MergeProgram[] => mergesBy(command, anyProgram);

/** The flags of each merge program whose next word is their value. */
const MERGE_VALUE_FLAGS: Record<MergeProgram, ReadonlySet<string>> = {
  gh: new Set(['--match-head-commit', '-b', '--body', '-F', '--body-file', '-t', '--subject', '-A', '--author-email', '-R', '--repo']),
  'plot-host': new Set(['--match-head']),
};

/** One merge a command runs, and the PR number it names; `pr` is `null` where its target is not a number or a `/pull/<n>` URL. */
export interface MergeTarget {
  readonly program: MergeProgram;
  readonly pr: number | null;
}

/** The PR number a positional merge target names: a plain number, or the number of a `/pull/<n>` URL. */
const targetNumber = (word: string): number | null => {
  if (/^[1-9]\d{0,9}$/.test(word)) return Number(word);
  const url = /\/pull\/([1-9]\d{0,9})(?:[/?#]|$)/.exec(word);
  return url === null ? null : Number(url[1]);
};

/** The merge a simple command runs and the PR it names, or `null` where it runs no merge. */
const mergeTarget = (words: readonly string[]): MergeTarget | null => {
  const call = mergeCall(words);
  if (call === null) return null;
  const { program } = call;
  const verb = program === 'gh' ? call.words.findIndex((w, i) => w === 'pr' && call.words[i + 1] === 'merge') + 1 : call.words.indexOf('pr-merge');
  const rest = call.words.slice(verb + 1);
  const positional = rest.find((word, i) => !word.startsWith('-') && !(i > 0 && MERGE_VALUE_FLAGS[program].has(rest[i - 1])));
  return { program, pr: positional === undefined ? null : targetNumber(positional) };
};

/**
 * The merges a command runs, pinned or not, each with the PR number it names.
 * Commands are read exactly as {@link mergeCalls} reads them. The number is
 * the first word after `gh pr merge` or `plot-host.sh pr-merge` that is not a
 * flag and not the value of a flag that takes one; `--flag=value` is one
 * word. A plain number and a URL ending `/pull/<n>` name a PR.
 *
 * @param command - the command line.
 * @returns each merge in order; `pr` is `null` for a merge that names no
 *   number (no argument, a branch name, a quoted or substituted word).
 */
export const mergeTargets = (command: string): MergeTarget[] => mergesBy(command, mergeTarget);

/** Quotes a path for a shell, leaving a plain one bare. */
/**
 * One word quoted for a POSIX shell, bare where it holds only safe characters.
 *
 * @param value - the word.
 * @returns the word as a shell reads it back.
 */
export const gateShellQuote = (value: string): string => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`);

/** The request or command each action's button sends; `release-approve` has no route and names its bundle. */
const ENDPOINT: Record<ControllerAction, string> = {
  dispatch: 'POST /api/dispatch {"slug":"<slug>"}',
  approve: 'POST /api/approve {"slug":"<slug>"}',
  deliver: 'POST /api/deliver {"slug":"<slug>"}',
  release: 'POST /api/release {"slug":"<slug>","version":"<version>"}',
  'release-approve': 'plot-ask.mjs release-approve <pr> <sha>',
  'release-finish': 'POST /api/release-finish {"version":"<version>"}',
  restart: 'POST /api/restart {"branch":"<branch>"}',
  'loose-delete': 'POST /api/loose-delete {"branch":"<branch>"}',
  'needs-design': 'POST /api/needs-design {"slug":"<slug>"}',
  supersede: 'POST /api/supersede {"slug":"<slug>","by":"<successor>"}',
  'story-status': 'POST /api/story-status {"slug":"<slug>","status":"<status>"}',
  'release-hold': 'POST /api/release-hold {"sha":"<release head>"}',
  'release-hold-lift': 'POST /api/release-hold-lift {"sha":"<held head>"}',
  'pr-hold': 'POST /api/pr-hold {"pr":<pr>,"reason":"<reason>"}',
  'pr-hold-lift': 'POST /api/pr-hold-lift {"pr":<pr>}',
  'route-decide': 'POST /api/route-decide {"pr":<pr>,"sha":"<sha>","decision":"accept|fixer"}',
  'ticket-plan-retry': 'POST /api/ticket-plan-retry {"key":"<key>"}',
  amend: 'POST /api/amend {"branch":"<branch>","instruction":"<instruction>"}',
  'edit-hold': 'POST /api/edit-hold {"branch":"<branch>","reason":"<reason>"}',
  'edit-hold-lift': 'POST /api/edit-hold-lift {"branch":"<branch>"}',
};

/**
 * The request or command the board's button for `action` sends.
 *
 * @param action - the controller action.
 * @returns the request line, or the bundle call for `release-approve`.
 */
export const controllerEndpoint = (action: ControllerAction): string => ENDPOINT[action];

/** The release bundle with its arguments in the order `plot-deliver.mjs` parses them. */
const RELEASE_BUNDLE = (scriptDir: string): string => `${gateShellQuote(`${scriptDir}/board/plot-deliver.mjs`)} --release <version> <slug>`;

/** The request body of the spike mode of `approve`. */
const SPIKE_ENDPOINT = 'POST /api/approve {"slug":"<slug>","spike":true}';

/**
 * Whether a command line asks for the spike mode of `approve`.
 *
 * @param command - the command line, with quoted heredoc bodies removed.
 * @returns true when a word of the command is exactly `--spike`.
 */
export const carriesSpikeFlag = (command: string): boolean =>
  command.split(/\s+/).includes('--spike');

/**
 * The refusal for a controller-owned action called with no controller receipt.
 * It names the board-free command first where the action has one (`dispatch`,
 * `approve`, `deliver`, `restart`, `release-approve`), the board's route as the
 * button, and the receipt escape last. For `release`, which has no board-free
 * command, the receipt and `plot-deliver.mjs --release <version> <slug>` are
 * the shell route, and the text names both.
 *
 * @param action - the action the command runs; `loose-delete`, `needs-design`,
 *   `supersede`, `story-status`, `release-finish`, `release-hold`, `release-hold-lift`, `pr-hold`, `pr-hold-lift`, `route-decide`, `ticket-plan-retry`, `amend`, `edit-hold` and `edit-hold-lift` have no receipt escape and take {@link finalControllerRefusal} instead.
 * @param scriptDir - the absolute directory holding the plot scripts.
 * @param spike - whether the command line carries `--spike`; an `approve`
 *   refusal then names the request body that carries `"spike":true`.
 * @param command - the lines naming a work action's board-free command, or
 *   `null` for a public action.
 * @returns the text for stderr.
 */
export const controllerRefusalText = (
  action: Exclude<ControllerAction, NoReceiptAction>,
  scriptDir: string,
  spike: boolean,
  command: readonly string[] | null,
): string => {
  const owner = action === 'release' ? 'deliver' : action === 'restart' ? 'dispatch' : action;
  const named = action === 'release-approve' ? 'plot-ask.mjs release-approve' : `plot-${owner}.sh`;
  const lines = [`plot-controller-gate: ${named} is a controller-owned action.`, '', action === 'release' ? "  The board's Release button sends:" : '  Call the controller instead:'];
  if (command !== null) {
    lines.push(...command);
  } else if (action === 'release-approve') {
    lines.push(`      node ${gateShellQuote(`${scriptDir}/board/plot-ask.mjs`)} release-approve <pr> <sha>`);
    lines.push('    which runs with no board and has no HTTP route.');
  } else if (action === 'approve' || action === 'deliver') {
    const args = action === 'approve' ? `${spike ? '--spike ' : ''}[--who <handle>] <slug>` : '<slug>';
    lines.push(`      node ${gateShellQuote(`${scriptDir}/board/plot-${action}-command.mjs`)} ${args}`);
    lines.push('    which runs with no board and refuses PLOT_UNATTENDED=1.');
    lines.push(`    With the board up, ${spike && action === 'approve' ? SPIKE_ENDPOINT : ENDPOINT[action]} is its button, and /plot-${action} asks it.`);
  } else {
    lines.push(`      ${ENDPOINT[action]}`);
    lines.push(`    once a person clicks it, and /plot-${owner} asks it. The gate refuses that request from a shell.`);
  }
  lines.push(
    '',
    action === 'release'
      ? '  From a shell, run these as TWO calls, in this order:'
      : '  Or, if you accept the bypass, run these as TWO calls, in this order:',
    `      1. bash ${gateShellQuote(`${scriptDir}/plot-state-receipt.sh`)} --unowned-action ${action} ${action === 'restart' ? '<branch>' : '<slug>'} "<reason>"`,
    action === 'release'
      ? `      2. node ${RELEASE_BUNDLE(scriptDir)}`
      : `      2. the ${action} command you meant`,
    '    A chained `receipt && command` is checked before either runs, and is refused. The receipt stays until the',
    '    action exits 0.',
    '',
    '  The reason is required and it is counted to .plot/state/unowned-action-writes.tsv, because a gate with no',
    '  exit is one people route around and an uncounted exit is an off switch.',
    '',
  );
  return lines.join('\n');
};

/**
 * The refusal for a public controller-owned action called with no controller
 * receipt: {@link controllerRefusalText} with no work command.
 *
 * @param action - the public action the command runs.
 * @param scriptDir - the absolute directory holding the plot scripts.
 * @param spike - whether the command line carries `--spike`.
 * @returns the text for stderr.
 */
export const controllerRefusal = (
  action: Exclude<ControllerAction, NoReceiptAction | WorkAction>,
  scriptDir: string,
  spike = false,
): string => controllerRefusalText(action, scriptDir, spike, null);

/** Actions refused with no receipt escape: a release approval, and the HTTP routes whose board-free bundle is the master agent's route. */
export type FinalAction = 'release-approve' | 'release' | 'release-finish' | 'restart' | 'loose-delete' | 'needs-design' | 'supersede' | 'story-status' | 'release-hold' | 'release-hold-lift' | 'pr-hold' | 'pr-hold-lift' | 'route-decide' | 'ticket-plan-retry' | 'amend' | 'edit-hold' | 'edit-hold-lift';

/**
 * The refusal for `plot-ask.mjs release-approve`, or an HTTP POST to
 * `/api/release`, `/api/release-approve`, `/api/restart`, `/api/loose-delete`,
 * `/api/needs-design`, `/api/supersede`, `/api/story-status`,
 * `/api/release-finish`, `/api/release-hold`, `/api/release-hold-lift`,
 * `/api/pr-hold`, `/api/pr-hold-lift`, `/api/route-decide`, `/api/ticket-plan-retry`, `/api/amend`, `/api/edit-hold` or
 * `/api/edit-hold-lift`. Unlike
 * {@link controllerRefusal}, this names only the person's route — the
 * board's button for `release`/`restart`, `plot-ask.mjs release-approve`'s
 * own bundle for `release-approve` — and offers no receipt bypass: a receipt
 * written by the very call this refuses (`plot-ask.mjs`'s `main.ts:220`)
 * would otherwise clear the gate guarding it. For `release` it also names the
 * shell route {@link controllerRefusal} admits: the receipt, then the bundle.
 *
 * @param action - the action the command runs.
 * @param scriptDir - the absolute directory holding the plot scripts.
 * @returns the text for stderr.
 */
export const finalControllerRefusal = (action: Exclude<FinalAction, WorkAction>, scriptDir: string): string => {
  if (action === 'release-approve') {
    return [
      'plot-controller-gate: plot-ask.mjs release-approve is a controller-owned action.',
      '',
      "  A release approval is a person decision. Use the board's Approve release button, which asks",
      `      node ${gateShellQuote(`${scriptDir}/board/plot-ask.mjs`)} release-approve <pr> <sha>`,
      '    itself, once a person has clicked it. No receipt bypasses this refusal.',
    ].join('\n');
  }
  const bundle =
    action === 'release'
      ? `node ${RELEASE_BUNDLE(scriptDir)}`
      : action === 'needs-design'
        ? `node ${gateShellQuote(`${scriptDir}/board/plot-needs-design.mjs`)} <slug>`
        : action === 'supersede'
          ? `node ${gateShellQuote(`${scriptDir}/board/plot-supersede.mjs`)} --by <successor> <slug>`
          : action === 'story-status'
            ? `node ${gateShellQuote(`${scriptDir}/board/plot-story-status.mjs`)} <slug> <status>`
            : action === 'release-finish'
              ? `node ${gateShellQuote(`${scriptDir}/board/plot-ask.mjs`)} release-finish <version>`
              : `node ${gateShellQuote(`${scriptDir}/board/plot-ask.mjs`)} ${action} <pr>`;
  return finalRefusalText(action, scriptDir, bundle);
};

/**
 * The text of a final refusal once its bundle is named: for `release` the
 * receipt and the bundle as two calls, for every other action the bundle as
 * the master agent's own route.
 *
 * @param action - the action the command runs.
 * @param scriptDir - the absolute directory holding the plot scripts.
 * @param bundle - the board-free command that runs the action.
 * @returns the text for stderr.
 */
export const finalRefusalText = (action: Exclude<FinalAction, 'release-approve'>, scriptDir: string, bundle: string): string => {
  if (action === 'release') {
    return [
      `plot-controller-gate: ${ENDPOINT[action]} is a controller-owned action.`,
      '',
      "  Use the board's button, which asks that route once a person has clicked it. No receipt bypasses",
      '  this refusal. From a shell, run these as TWO calls, in this order:',
      `      1. bash ${gateShellQuote(`${scriptDir}/plot-state-receipt.sh`)} --unowned-action release <slug> "<reason>"`,
      `      2. ${bundle}`,
      '    A chained `receipt && command` is refused.',
    ].join('\n');
  }
  return [
    `plot-controller-gate: ${ENDPOINT[action]} is a controller-owned action.`,
    '',
    "  Use the board's button, which asks that route once a person has clicked it. With no board, the",
    `  master agent's own route is ${bundle}. No receipt bypasses this refusal.`,
  ].join('\n');
};

/**
 * The refusal for a merge with no head pin. It names the controller command
 * first and then the pin flag of the program refused.
 *
 * For `gh`, it also names the reach of that command: `gh` speaks to one git
 * host, so a repository on a different host has no `--match-head-commit` to
 * add — there, the merge runs through `plot-host.sh pr-merge` instead, which
 * pins where its host can and runs unpinned where it cannot.
 *
 * @param scriptDir - the absolute directory holding the plot scripts.
 * @param program - the merge program the command runs.
 * @returns the text for stderr.
 */
export const unpinnedMergeRefusal = (scriptDir: string, program: MergeProgram): string =>
  [
    'plot-controller-gate: a merge must be pinned to the head that was reviewed.',
    '',
    '  Merge through the controller, which re-asks the host and merges pinned to <sha> or refuses by name:',
    `      node ${gateShellQuote(`${scriptDir}/board/plot-ask.mjs`)} merge <pr> <sha>`,
    `  Or add ${PIN_FLAG[program]} <sha> to the merge you meant.`,
    ...(program === 'gh'
      ? ['  gh speaks to one git host: a repository on another host has no --match-head-commit to add —', '    there, the merge runs through plot-host.sh pr-merge instead, pinned where its host allows it.']
      : []),
    '',
  ].join('\n');


/**
 * The refusal for a merge of a PR that a person's hold holds.
 *
 * @param hold - the hold {@link prPersonHold} answered for the PR.
 * @param scriptDir - the absolute directory holding the plot scripts.
 * @returns the text for stderr, naming the PR, `by`, `since` and the reason.
 */
export const prHoldMergeRefusal = (hold: Extract<PrPersonHold, { holds: true }>, scriptDir: string): string =>
  [
    hold.word === 'person-hold'
      ? `plot-controller-gate: refused person-hold — PR #${hold.pr} is held by ${hold.by} since ${hold.since}: ${hold.reason === '' ? '(no reason given)' : hold.reason}`
      : `plot-controller-gate: refused pr-hold-unreadable — the hold file of PR #${hold.pr} exists and does not read.`,
    '',
    "  Only a person's lift ends the hold: the board's Lift button, or",
    `      node ${gateShellQuote(`${scriptDir}/board/plot-ask.mjs`)} pr-hold-lift ${hold.pr}`,
    '',
  ].join('\n');

/**
 * The refusal for a merge whose PR hold could not be read.
 *
 * @param pr - the PR the merge names.
 * @returns the text for stderr.
 */
export const prHoldUnreadRefusal = (pr: number): string =>
  `plot-controller-gate: refused — the hold of PR #${pr} could not be read, so the gate cannot tell whether a person holds it. A merge cannot be undone.`;


/** What the controller gate's entry has read of git so far. */
export type ControllerGateWhere =
  | null
  | 'threw'
  | {
      /** Whether the repository root was read. */
      readonly rootOk: boolean;
      /** Whether the working directory is a linked worktree. */
      readonly linked: boolean;
      /** Whether the repository root holds a managed-process marker. */
      readonly rootHoldsMarker: boolean;
    };

/** The facts {@link controllerGateArm} chooses from. */
export interface ControllerGateReadings {
  /** Whether the command passes the prefilter, {@link mayRunController}. */
  readonly named: boolean;
  /** Whether the command runs a controller-owned action or an unpinned merge. */
  readonly guarded: boolean;
  /** Whether `PLOT_UNATTENDED` is `1`. */
  readonly unattended: boolean;
  /** Whether the working directory or a directory above it holds a managed-process marker. */
  readonly underDesk: boolean;
  /** `null` before git is read, `'threw'` where the read threw, else the reading. */
  readonly where: ControllerGateWhere;
  /** `'declined'` once the CI-suite check ran and did not refuse. */
  readonly suite: 'unasked' | 'declined';
}

/**
 * The next step of the controller gate's entry after its HTTP-final refusals.
 *
 * - `allow`: allow the call.
 * - `read-git`: read the repository root and whether it is linked, then ask again.
 * - `refuse-unread`: the git read threw for a guarded call; refuse.
 * - `unverified-unread`: the git read threw for any other call; allow and say so.
 * - `ci-suite`: run the CI-suite refusal; where it does not refuse, ask again with `suite: 'declined'`.
 * - `unverified-no-git`: no repository root for a named call; allow and say so.
 * - `worker-own-call`: a named call in a linked worktree; allow.
 * - `controller-check`: a named call in the main checkout; check the receipt and the merge pin.
 */
export type ControllerGateArm =
  | 'allow'
  | 'read-git'
  | 'refuse-unread'
  | 'unverified-unread'
  | 'ci-suite'
  | 'unverified-no-git'
  | 'worker-own-call'
  | 'controller-check';

/**
 * Chooses the controller gate's next arm from what its entry has read.
 *
 * An unattended call under a desk, in a linked worktree whose root holds a
 * marker, answers `ci-suite` while `suite` is `'unasked'`, and the later arms
 * once it is `'declined'`.
 *
 * @param readings - the facts read so far.
 * @returns the arm to run next.
 */
export const controllerGateArm = (readings: ControllerGateReadings): ControllerGateArm => {
  const atDesk = readings.unattended && readings.underDesk;
  const { where } = readings;
  if (where === null) return !readings.named && !atDesk ? 'allow' : 'read-git';
  if (where === 'threw') return readings.named && readings.guarded ? 'refuse-unread' : 'unverified-unread';
  if (readings.suite === 'unasked' && atDesk && where.rootOk && where.linked && where.rootHoldsMarker) return 'ci-suite';
  if (!readings.named) return 'allow';
  if (!where.rootOk) return 'unverified-no-git';
  return where.linked ? 'worker-own-call' : 'controller-check';
};
