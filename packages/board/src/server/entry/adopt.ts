import {
  composeAdoption,
  ignoreAppend,
  isAdoptionRefusal,
  type AdoptionAnswers,
  type AdoptionInput,
  type AdoptionReadings,
  type AdoptionResult,
  type AgentReadings,
  type AdoptionFile,
  type PersonReading,
  AGENT_SETTINGS_PATH,
} from '@plot-pm/domain/rules/adoption';
import { proposeStack, type StackProposal } from '@plot-pm/domain/rules/stack';
import { readingsFrom } from './probe-readings.ts';
import { composeRoleFiles, roleFilePaths } from '@plot-pm/domain/rules/adoption-roles';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { endEntry } from '@plot-pm/domain/adapters/entry-exit';
import { hostShell, treesGit, type ShellContext } from '@plot-pm/domain/adapters';
import type { Host } from '@plot-pm/domain/ports/host';
import type { Trees } from '@plot-pm/domain/ports/trees';

/**
 * The `node` entry point `plot-write-config.sh` runs, once per adoption.
 *
 * ```
 * node plot-adopt.mjs < request.json
 * {"outcome":"decided","hub":"CLAUDE.md","keys":[…],"ignoreLines":[{"line":".plot/state/","comment":[…]},…],"ignoreAppend":"…","created":[]}
 * ```
 *
 * **THE CONTROLLER FOR THE ONE COMMAND THAT WRITES INTO A REPOSITORY PLOT DOES
 * NOT OWN.** Adoption runs in a repository that has no board, no plans and no
 * `.plot/` — so the controller is reached the way every other skill reaches one
 * without HTTP, through a bundle. `plot-ask.mjs` is the seam
 * `a-shell-script-asks-the-domain` built and this is a sibling of it, for the
 * reason `propose-stack.ts` states: a caller asking what a repository's config
 * should be must not load the fleet controller to get an answer.
 *
 * **IT ASKS `composeAdoption` AND STOPS ON ITS ANSWER.** An endpoint that only
 * spawned would be a shell — the plan measures three of those on the board
 * today, `{"available":true}` in front of a script with zero rule calls. This
 * one writes nothing: it reads the person adopting through the host and trees
 * ports (`plot-host.sh account`, `git config user.name`), decides, and
 * `plot-write-config.sh` applies what it decided.
 *
 * **THE PROPOSALS ARE `proposeStack`'S.** The probe's report arrives whole and
 * `readingsFrom` — the module `plot-propose-stack.mjs` reads it from too — turns
 * it into the readings the rule judges, so a repository cannot get one answer
 * from the proposal bundle and a different one from this. A caller that already has the
 * proposal may hand it back instead; both paths reach the same values.
 *
 * **JSON IN, JSON OUT**, where the transition entries take tab-separated words.
 * The request nests a probe report inside it and the answer nests a key list, so
 * a flat wire would mean the skill re-assembling a shape it just took apart.
 */

/** What a caller asks: the probe's report, what a person answered, and whether one is there. */
export interface Request {
  /** The merged probe report, as `plot-detect-repo.sh` prints it. */
  readonly report: Record<string, unknown>;
  /** The proposals, where the caller already has them; recomputed from the report otherwise. */
  readonly proposal: StackProposal | null;
  /** What a person confirmed. */
  readonly answers: AdoptionAnswers;
  /** Whether `PLOT_UNATTENDED=1` is set — it changes what a refusal says, never which fire. */
  readonly unattended: boolean;
  /** Who is adopting, where the caller already read it; read through the ports otherwise. */
  readonly person: PersonReading | null;
  /** What the repository's settings file holds, where the caller already read it; read from disk otherwise. */
  readonly agent: AgentReadings | null;
  /** Whether `--dry-run` is set: the decision is printed and no file is created. */
  readonly dryRun: boolean;
}

/**
 * Read one file's text.
 *
 * @param target the file's absolute path
 * @returns the text, `null` where no file exists, or `''` where it exists and does not read
 */
const textOf = (target: string): string | null => {
  if (!existsSync(target)) return null;
  try {
    return readFileSync(target, 'utf8');
  } catch {
    return '';
  }
};

/**
 * The directory that holds the shipped scripts: `PLOT_SCRIPTS_DIR` where it is
 * set, otherwise the parent of the bundle's own directory.
 *
 * @returns the directory, as given or resolved from the bundle's path.
 */
export const shippedScriptsDir = (): string => process.env.PLOT_SCRIPTS_DIR ?? resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Read where the scripts are installed and what the repository's settings file holds.
 *
 * @param repoRoot the repository's root
 * @param scriptsDir the directory that holds the shipped scripts
 * @returns `scriptsDir` made absolute, and the settings file's text: `null`
 *   where no file exists, or `''` where it exists and does not read — which
 *   the rule keeps as a file that does not parse
 */
export const readAgent = (repoRoot: string, scriptsDir: string = shippedScriptsDir()): AgentReadings => ({
  scriptsDir: resolve(scriptsDir),
  settings: textOf(join(repoRoot, AGENT_SETTINGS_PATH)),
});

/**
 * Read agent readings from a request.
 *
 * @param value the request's `agent` object, or anything else
 * @returns the readings, or `null` where the request carries none
 */
const agentFrom = (value: unknown): AgentReadings | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const given = value as Record<string, unknown>;
  return {
    scriptsDir: typeof given.scriptsDir === 'string' ? given.scriptsDir : '',
    settings: typeof given.settings === 'string' ? given.settings : null,
  };
};

/** The reading a request carries where nobody read the person. */
export const UNREAD_PERSON: PersonReading = { handle: '', name: '', why: 'the host login was not read' };

/**
 * Read a person from a request.
 *
 * @param value the request's `person` object, or anything else
 * @returns the reading, or `null` where the request carries none
 */
export const personFrom = (value: unknown): PersonReading | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const given = value as Record<string, unknown>;
  return { handle: stringOr(given.handle), name: stringOr(given.name), why: stringOr(given.why) };
};

/**
 * Read the person adopting: the host login and the `user.name` git reports.
 *
 * @param host the host to ask for its signed-in login
 * @param trees the checkout reader to ask for `user.name`
 * @param repoRoot the repository's root, absolute
 * @returns the reading; an empty field carries its reason in `why`
 */
export const readPerson = async (host: Host, trees: Trees, repoRoot: string): Promise<PersonReading> => {
  const [login, name] = await Promise.all([host.account(), trees.userName(repoRoot)]);
  const why: string[] = [];
  if (!login.ok) why.push(`the host login did not read (${login.why}${login.reason ? `: ${login.reason.trim()}` : ''})`);
  if (!name.ok) why.push('git config user.name is unset');
  return {
    handle: login.ok ? login.value.trim() : '',
    name: name.ok ? name.value.trim() : '',
    why: why.join('; '),
  };
};

/**
 * Read one string from a request.
 *
 * @param value what the field held
 * @returns the string, or `''` where the field was absent or not a string
 */
const stringOr = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * Read a list of strings from a request.
 *
 * AN ABSENT LIST IS EMPTY, and what that means is the rule's to say: for the
 * Definition of Done it is a REFUSAL rather than an empty Definition, and for
 * the ticket prefixes it is a declined proposal that writes no key. Nothing is
 * invented here to make the request look answered.
 *
 * @param value what the field held
 * @returns the strings, dropping anything that is not one
 */
const stringsOr = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

/**
 * Turn a probe report into the readings adoption decides by.
 *
 * `hub_docs` arrives as the probe's own space- or comma-separated list, because
 * that is what `plot-detect-repo.sh` prints. It is split here rather than in the
 * rule: the rule takes values, and which punctuation a collector chose is the
 * adapter's problem.
 *
 * @param report the merged probe report
 * @returns the readings, with every absent field read as *nothing was found*
 */
export const adoptionReadingsFrom = (report: Record<string, unknown>): AdoptionReadings => ({
  hasPlotConfig: report.has_plot_config === true || report.has_plot_config === 'true',
  hubDocs: Array.isArray(report.hub_docs)
    ? report.hub_docs.filter((v): v is string => typeof v === 'string')
    : stringOr(report.hub_docs).split(/[,\s]+/).filter((s) => s !== ''),
  gitHost: stringOr(report.git_host),
});

/**
 * Read the answers a person gave.
 *
 * @param value the request's `answers` object, or anything else
 * @returns the answers, every absent field read as *not answered*
 */
export const answersFrom = (value: unknown): AdoptionAnswers => {
  const given = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  return {
    hub: stringOr(given.hub),
    definitionOfDone: stringsOr(given.definitionOfDone),
    tracker: stringOr(given.tracker),
    trackerUrl: stringOr(given.trackerUrl),
    sprintOwner: stringOr(given.sprintOwner),
    ticketPrefixes: stringsOr(given.ticketPrefixes),
    ci: stringOr(given.ci),
    worktreeRoot: stringOr(given.worktreeRoot),
    // ABSENT IS A DECLINE, the rule every field here follows. A client that
    // never put the question sends nothing, which writes no key — never the
    // proposal's own value, because that would make a proposal a write.
    mainBranch: stringOr(given.mainBranch),
    // ONLY `true` IS A YES. A skipped question sends nothing, and nothing writes
    // no agent command.
    boardSession: given.boardSession === true,
  };
};

/**
 * Parse one request.
 *
 * @param text the whole of stdin, one JSON object
 * @returns the request
 * @throws when stdin is not one JSON object carrying a `report` object
 */
export const requestFrom = (text: string): Request => {
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('expected one JSON object on stdin');
  }
  const body = parsed as Record<string, unknown>;
  const report = body.report;
  if (typeof report !== 'object' || report === null || Array.isArray(report)) {
    throw new Error("expected a 'report' object — the probe's own JSON, unmodified");
  }
  const proposal = body.proposal;
  return {
    report: report as Record<string, unknown>,
    proposal:
      typeof proposal === 'object' && proposal !== null && !Array.isArray(proposal)
        ? (proposal as StackProposal)
        : null,
    answers: answersFrom(body.answers),
    unattended: body.unattended === true,
    person: personFrom(body.person),
    agent: agentFrom(body.agent),
    dryRun: body.dryRun === true,
  };
};

/**
 * Decide one adoption.
 *
 * @param request what the caller asked
 * @returns the domain's result — the keys to write, or the rule that refused
 */
export const decide = (request: Request): AdoptionResult => {
  const input: AdoptionInput = {
    readings: adoptionReadingsFrom(request.report),
    proposal: request.proposal ?? proposeStack(readingsFrom(request.report)),
    answers: request.answers,
    unattended: request.unattended,
    person: request.person ?? UNREAD_PERSON,
    agent: request.agent ?? { scriptsDir: '', settings: null },
  };
  return composeAdoption(input);
};

/**
 * Read stdin, print the decision.
 *
 * Three exit codes, because the caller repairs them differently. A refusal is
 * the repository's own state and the operator reads the sentence; unreadable
 * input is the caller's bug and no operator can act on it.
 *
 * A REFUSAL IS PRINTED WHOLE, as JSON on stdout, and not only as a message on
 * stderr: the `unasked` list is what an unattended run turns into its
 * `PLOT-UNASKED` lines, and a caller that had to scrape it out of a sentence
 * would be re-deriving what the rule already answered.
 *
 * A DECIDED ADOPTION CREATES ITS FILES HERE, before it prints, unless the
 * request is a dry run. A file is created with an exclusive write, so a file
 * that appeared after the reading is kept rather than overwritten. A file that
 * names the text it replaces is written only where the file still holds that
 * text. The answer's `created` lists the paths this run wrote.
 *
 * THE `.gitignore` IS READ HERE AND WRITTEN BY THE CALLER. The answer's
 * `ignoreAppend` is the text that appends the `ignoreLines` the repository's
 * `.gitignore` lacks, `''` where it lacks none; `plot-write-config.sh` appends
 * it after it writes the section.
 *
 * @param text the whole of stdin
 * @param write where the answer goes
 * @param person the person read through the ports, used where the request carries none
 * @param repoRoot the repository the files are created in
 * @returns the process exit code — 0 decided, 1 refused, 2 unreadable input
 */
export const run = (
  text: string,
  write: (s: string) => void = (s) => process.stdout.write(s),
  person: PersonReading | null = null,
  repoRoot: string = process.cwd(),
): number => {
  let request: Request;
  try {
    request = requestFrom(text);
  } catch (err) {
    process.stderr.write(`plot-adopt: ${(err as Error).message}\n`);
    return 2;
  }
  const result = decide({
    ...request,
    person: request.person ?? person,
    agent: request.agent ?? readAgent(repoRoot),
  });
  if (isAdoptionRefusal(result)) {
    write(`${JSON.stringify(result)}\n`);
    process.stderr.write(`${result.reason}\t${result.detail}\n`);
    return 1;
  }
  const created = request.dryRun ? [] : createFiles(repoRoot, result.files);
  const append = ignoreAppend(textOf(join(repoRoot, '.gitignore')), result.ignoreLines);
  write(`${JSON.stringify({ ...result, ignoreAppend: append, created })}\n`);
  return 0;
};

/**
 * Create each file that does not exist, and replace each file that still holds the text it replaces.
 *
 * @param repoRoot the repository root
 * @param files the files the rule decided
 * @returns the paths written; a path that exists is skipped unless the file
 *   names the text it replaces and the file still holds exactly that text
 * @throws on a write failure other than the file existing
 */
const createFiles = (repoRoot: string, files: readonly AdoptionFile[]): string[] =>
  files.flatMap((f) => {
    const target = join(repoRoot, f.path);
    if (f.replaces !== undefined) {
      if (textOf(target) !== f.replaces) return [];
      writeFileSync(target, f.content);
      return [f.path];
    }
    mkdirSync(dirname(target), { recursive: true });
    try {
      writeFileSync(target, f.content, { flag: 'wx' });
      return [f.path];
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') return [];
      throw err;
    }
  });

/**
 * Provide the role definitions to a repository.
 *
 * ```
 * node plot-adopt.mjs roles [--repo <dir>] [--shipped <dir>] [--dry-run]
 * ```
 *
 * Independent of the config write: a repository that already carries a
 * `## Plot Config` still receives role files it lacks. `composeRoleFiles`
 * decides which files are written, left alone or reported stale; this reads the
 * two sides and writes the absent files. It overwrites nothing, commits nothing.
 *
 * @param argv the arguments after `roles`
 * @param write where the answer goes
 * @returns the process exit code — 0 done, 2 unreadable arguments
 */
export const runRoles = (
  argv: readonly string[],
  write: (s: string) => void = (s) => process.stdout.write(s),
): number => {
  let repo = process.cwd();
  // The plugin root: this bundle sits at <plugin>/skills/plot/scripts/board/.
  let shipped = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--repo' && argv[i + 1] !== undefined) repo = resolve(argv[++i]!);
    else if (argv[i] === '--shipped' && argv[i + 1] !== undefined) shipped = resolve(argv[++i]!);
    else if (argv[i] === '--dry-run') dryRun = true;
    else {
      process.stderr.write(`plot-adopt: unknown argument '${argv[i]}'\n`);
      return 2;
    }
  }
  const read = (root: string, p: string): string | null =>
    existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : null;
  const shippedFiles: Record<string, string> = {};
  const present: Record<string, string | null> = {};
  for (const p of roleFilePaths()) {
    const content = read(shipped, p);
    if (content !== null) shippedFiles[p] = content;
    present[p] = read(repo, p);
  }
  const decision = composeRoleFiles(shippedFiles, present);
  if (!dryRun) {
    for (const w of decision.write) {
      mkdirSync(dirname(join(repo, w.path)), { recursive: true });
      writeFileSync(join(repo, w.path), w.content, { flag: 'wx' });
    }
  }
  write(
    `${JSON.stringify({
      written: decision.write.map((w) => w.path),
      stale: decision.stale,
      unchanged: decision.unchanged,
      gaps: decision.gaps,
      dryRun,
    })}\n`,
  );
  return 0;
};

// Only when RUN, never when imported.
//
// `pathToFileURL` RATHER THAN A TEMPLATE, for the reason `verdicts.ts` records:
// `import.meta.url` is realpath-resolved and percent-encoded and
// `process.argv[1]` is neither, so on macOS — where `/tmp` is a symlink — a
// bundle invoked from a sandbox compared two spellings of one path, the block
// never ran, and the process exited 0 having written nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  if (process.argv[2] === 'roles') {
    void endEntry(runRoles(process.argv.slice(3)));
  } else {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    const context: ShellContext = {
      repoRoot: process.cwd(),
      scriptDir: process.env.PLOT_SCRIPTS_DIR ?? resolve(dirname(fileURLToPath(import.meta.url)), '..'),
    };
    const person = await readPerson(hostShell(context), treesGit(context), context.repoRoot);
    void endEntry(run(Buffer.concat(chunks).toString('utf8'), undefined, person));
  }
}
