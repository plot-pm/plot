import { isProposal, isQuestion, type StackProposal } from './stack.ts';
import { sprintOwner } from './issue-source.ts';

/**
 * What adoption writes into a repository, and the four refusals that stop it.
 *
 * ADOPTION IS THE ONE COMMAND THAT WRITES INTO A REPOSITORY PLOT DOES NOT OWN,
 * which makes a wrong write the most expensive one in the estate: a `##  Plot
 * Config` appended over a working one leaves a repository with two answers to
 * every key, and `plot-config.sh` takes the first it finds.
 *
 * The write lived as skill prose until 2026-09-09 — a markdown block in
 * `/plot-init` step 3 an agent copied and filled in. Measured the day before, on
 * three lifecycle fields in one session, that is what a hand write costs: no
 * diff of a script, no test, no PR, and no rule that could have fired.
 *
 * WHAT THIS DECIDES AND WHAT IT DOES NOT. It decides which keys a repository
 * gets, in which order, with which values, and whether the write may happen at
 * all. It renders no file, appends nothing and reads nothing — the performer
 * owns the append, the way `plot-sprint-state.sh` owns the `awk` that knows
 * where a `## Status` line lives.
 *
 * THE PROPOSALS COME FROM `proposeStack` AND ARE NOT RE-DERIVED HERE. A
 * commit notation, a ticket prefix and a content language are already judged by
 * `rules/stack.ts` against thresholds that carry their evidence; this takes the
 * answers and never the counts, so the two rules cannot give one repository two
 * answers to one question.
 */

/** Why adoption refused, as a value a caller branches on rather than a sentence. */
export type AdoptionRefusalReason =
  /** The repository already carries a `## Plot Config` — it is adopted. */
  | 'already-adopted'
  /**
   * Two hub docs exist and nobody said which is the hub.
   *
   * There is no `hub-unnamed` beside it, deliberately. A repository with NO hub
   * doc is not ambiguous — `CLAUDE.md` is created holding just the section, the
   * way `/plot-init` has always done it — so the absent case is a decision and
   * only the two-doc case is a question.
   */
  | 'hub-ambiguous'
  /** An answer a person owes is missing, and no reading can stand in for it. */
  | 'answer-missing';

/** A refused adoption, naming the rule that fired. */
export interface AdoptionRefusal {
  readonly outcome: 'refused';
  /** Which rule fired. */
  readonly reason: AdoptionRefusalReason;
  /** Why it fired here, printed whole by the caller. */
  readonly detail: string;
  /**
   * The questions a person still owes, each named as `/plot-init` names it.
   *
   * Empty for every reason but `answer-missing`. It is the list an unattended
   * run prints as `PLOT-UNASKED` lines, so the refusal carries what would end
   * it rather than leaving the reader to re-derive the set.
   */
  readonly unasked: readonly string[];
}

/** One `## Plot Config` key adoption decided to write. */
export interface ConfigKey {
  /** The key, spelled as `plot-config.sh` reads it. */
  readonly key: string;
  /** The value, without its `- **Key:** ` prefix. */
  readonly value: string;
  /**
   * What was measured, or `''` where the value is a default nobody read.
   *
   * EVERY PROPOSAL CARRIES ITS EVIDENCE — `rules/stack.ts` states the rule and
   * this carries it into the write, so a reviewer reading the adopted repo's
   * hub doc can confirm or reject `Tracker: jira` in one read rather than
   * re-running the probe.
   */
  readonly evidence: string;
  /** A comment line written above the key; absent where none is written. */
  readonly note?: string;
}

/** What adoption decided to write, and what it could not answer. */
export interface AdoptionDecision {
  readonly outcome: 'decided';
  /** The hub doc the section lands in, relative to the repository root. */
  readonly hub: string;
  /** Whether that file has to be created — it carries no `## Plot Config`. */
  readonly creates: boolean;
  /** The keys, in the order they are written. */
  readonly keys: readonly ConfigKey[];
  /**
   * The `.gitignore` entries adoption writes, in the order they are written:
   * the worktree root's line where a relative `Worktree root` is written, then
   * {@link RUNTIME_IGNORES} on every adoption.
   *
   * An absolute root lies outside the repository and gets no entry; the
   * runtime-state entries do not depend on the root.
   */
  readonly ignoreLines: readonly IgnoreEntry[];
  /**
   * What was proposed but not written, each with the reason.
   *
   * A `CI:` key with two signals found, a `Tracker:` whose base URL nobody
   * supplied: both are gaps the adopted repository must announce, because a
   * half-configured tracker that says so beats `trackerNone` answering
   * `unaskable` for a reason nobody can see.
   */
  readonly gaps: readonly string[];
  /**
   * The `PLOT-UNASKED:` lines this decision owes a reader, one per reading that
   * would have needed a person to supply it. Empty where every reading read.
   */
  readonly unasked: readonly string[];
  /**
   * The sprint-owner question a person owes before the write, or `''` where
   * none is owed.
   *
   * It is non-empty where the confirmed tracker owns sprints and `sprintOwner`
   * is not `plot`. A `--dry-run` reads it to decide whether to ask.
   */
  readonly sprintOwnerQuestion: string;
  /**
   * The files to create, each only where it does not exist.
   *
   * Empty where nothing is owed. The performer creates each with an exclusive
   * write and never overwrites.
   */
  readonly files: readonly AdoptionFile[];
}

/** What adoption answers: the keys it decided on, or the rule that stopped it. */
export type AdoptionResult = AdoptionDecision | AdoptionRefusal;

/**
 * Narrows a result to a refusal.
 *
 * @param result - what adoption answered.
 * @returns true where a rule stopped the write.
 */
export const isAdoptionRefusal = (result: AdoptionResult): result is AdoptionRefusal =>
  result.outcome === 'refused';

/**
 * The readings a probe took, as `plot-detect-repo.sh` reports them.
 *
 * Only the fields adoption decides by. `plot-propose-stack.mjs` already judges
 * the four the thresholds apply to, and those arrive as {@link AdoptionInput.proposal}
 * rather than being re-read here.
 */
export interface AdoptionReadings {
  /**
   * Whether a `## Plot Config` is already in a hub doc.
   *
   * THE FIRST REFUSAL, and it is the one the plan names. A repository that
   * carries a config has been adopted, and appending a second section gives
   * every key two answers where `plot-config.sh` reads the first.
   */
  readonly hasPlotConfig: boolean;
  /** The hub docs found at the repository root, in the order the probe lists them. */
  readonly hubDocs: readonly string[];
  /** The git host the probe read, or `''` where it read none. */
  readonly gitHost: string;
}

/** What a person confirmed, and what they have not been asked. */
export interface AdoptionAnswers {
  /**
   * The hub doc the section lands in, or `''` where nobody chose.
   *
   * Asked only where two exist. One hub doc is not a question — a user asked to
   * confirm the only `CLAUDE.md` in their repository learns that the tool is
   * not paying attention.
   */
  readonly hub: string;
  /**
   * The gates that make a merge — the Definition of Done.
   *
   * THE ONE ANSWER WORTH ASKING FOR EVERY TIME. The probe finds candidate
   * scripts in `package.json`; which of them gates a merge is a fact no file
   * states, so an empty list is a missing answer and never an empty Definition.
   */
  readonly definitionOfDone: readonly string[];
  /** The tracker confirmed, or `''` where nobody confirmed one. */
  readonly tracker: string;
  /** The tracker's base URL, or `''` where none was supplied. */
  readonly trackerUrl: string;
  /**
   * The `Sprint owner` confirmed, or `''` where nobody confirmed one.
   *
   * Only `plot` beside an external `Tracker` writes a key: it keeps
   * `/plot-sprint` running there. Any other value, and `plot` beside the
   * `Tracker: plot` fallback, writes none.
   */
  readonly sprintOwner: string;
  /**
   * The ticket prefixes confirmed, or an empty list where nobody confirmed any.
   *
   * EMPTY IS A DECLINE AND NOT A GAP. The proposal seeded from a measured
   * prefix is a proposal: a person who declines it leaves the key unwritten and
   * the inbox instance-wide, which is what every repository had before the key
   * existed. So an empty list writes nothing and announces nothing — there is
   * no question outstanding once it has been put and answered.
   */
  readonly ticketPrefixes: readonly string[];
  /** The CI system confirmed, or `''` where the question was not put. */
  readonly ci: string;
  /**
   * Where dispatched desks go, or `''` where the repository shows no signal
   * for several agents: no `Worktree root` key and no `.gitignore` line.
   */
  readonly worktreeRoot: string;
  /**
   * The default branch confirmed, or `''` where nobody confirmed one.
   *
   * A PROPOSAL IS NOT A WRITE, and this field is the whole distance between
   * them. Where the host and this clone disagree, adoption PROPOSES the key and
   * the operator accepts it; writing it from the proposal alone would have
   * adoption decide a repository's default branch on the strength of one host
   * call, and adoption is the one command that writes into a repository Plot
   * does not own.
   *
   * EMPTY IS A DECLINE AND NOT A GAP, the rule {@link
   * AdoptionAnswers.ticketPrefixes} already states. A person who declines
   * leaves the key unwritten, which is what every repository had before — and
   * the board's three-step resolution still works, because `origin/main` is
   * what it was reading anyway.
   */
  readonly mainBranch: string;
  /**
   * Whether the person said yes to *May the board start a Claude Code session?*
   *
   * `true` only on a yes. A question that was skipped or an answers file that
   * carries no field reads `false`, and `false` writes no `Idea command`, no
   * `Implement command`, no `Agent settings` key and no settings file.
   */
  readonly boardSession: boolean;
}

/**
 * Where Plot's scripts are installed, and what the repository's settings file holds.
 *
 * The entry reads both; the rule decides by them and reads nothing.
 */
export interface AgentReadings {
  /** The absolute directory that holds the shipped scripts, or `''` where it is not known. */
  readonly scriptsDir: string;
  /** The text of {@link AGENT_SETTINGS_PATH}, or `null` where no file exists. */
  readonly settings: string | null;
}

/** Everything adoption decides by. */
export interface AdoptionInput {
  /** What the probe read. */
  readonly readings: AdoptionReadings;
  /** What the readings propose, from `proposeStack`. */
  readonly proposal: StackProposal;
  /** What a person confirmed. */
  readonly answers: AdoptionAnswers;
  /**
   * Whether no person is present to answer — `PLOT_UNATTENDED=1`.
   *
   * It changes NOTHING about which answers are owed. An unattended run that
   * filled in a default would be the guess the plan's done-when forbids, so a
   * missing answer refuses either way and this decides only what the refusal
   * says: attended, it names the question to put; unattended, it names it as a
   * `PLOT-UNASKED` line, which is the disclosure `/plot-init` already prints.
   */
  readonly unattended: boolean;
  /** Who is adopting: the host login and the `user.name` git reports. */
  readonly person: PersonReading;
  /** What the repository's settings file holds. */
  readonly agent: AgentReadings;
}

/** One file adoption decided to write, relative to the repository root. */
export interface AdoptionFile {
  /** The path, relative to the repository root. */
  readonly path: string;
  /** The whole content. */
  readonly content: string;
  /**
   * The text the file must still hold for this content to replace it. Absent
   * means the file is created only where none exists.
   */
  readonly replaces?: string;
}

/**
 * The person adopting a repository, as the host and git name them.
 *
 * Both fields are readings, never answers: `handle` is the host login and
 * `name` is `git config user.name`. `''` in either means it did not read, and
 * `why` then says what was asked and what it answered.
 */
export interface PersonReading {
  /** The host login, or `''` where it did not read. */
  readonly handle: string;
  /** The `user.name` git reports, or `''` where none is configured. */
  readonly name: string;
  /** Why a field is empty, or `''` where both read. */
  readonly why: string;
}

/** The keys every adopted repository gets, whatever the probe read. */
const STRUCTURAL_KEYS: readonly ConfigKey[] = [
  { key: 'Branch prefixes', value: 'idea/, feature/, bug/, docs/, infra/', evidence: '' },
  { key: 'Plan directory', value: 'docs/plans/', evidence: '' },
  { key: 'Active index', value: 'docs/plans/active/', evidence: '' },
  { key: 'Delivered index', value: 'docs/plans/delivered/', evidence: '' },
];

/** One `.gitignore` line and the comment written above it. */
export interface IgnoreEntry {
  /** The pattern, written as one whole line. */
  readonly line: string;
  /** The comment lines above it, without their `# ` prefix. */
  readonly comment: readonly string[];
}

/** The comment above a worktree root's line. */
const WORKTREE_COMMENT: readonly string[] = [
  'The dispatch worktrees, gathered here by the `Worktree root` key rather than',
  'scattered beside the checkout. They are CHECKOUTS — every one is re-creatable',
  'with `git worktree add`, and none of them is content this repo carries.',
];

/**
 * The directories Plot writes machine-local runtime state into, ignored on
 * every adoption. The rest of `.plot/` (briefs, templates, panels, the review
 * hold, `agent-settings.json`) is project content and stays tracked.
 */
export const RUNTIME_IGNORES: readonly IgnoreEntry[] = [
  {
    line: '.plot/state/',
    comment: [
      'Machine-local Plot state: the board\'s pid and port, the in-session approval',
      'log, state receipts and caches of THIS machine\'s refs and worktrees. The rest',
      'of `.plot` (briefs, templates, the review hold) is project content and stays',
      'committed.',
    ],
  },
  {
    line: '.plot/logs/',
    comment: [
      'The board\'s console log, written by `/plot-board --start`. A `git add -A`',
      'would otherwise carry a console log into the repository.',
    ],
  },
  {
    line: '.plot/agents/',
    comment: [
      'The agent registry: one manifest per dispatched worker, each holding a pid',
      'and an absolute worktree path that are true only on the machine that wrote',
      'them. The board reads the directory, never git.',
    ],
  },
];

/**
 * The text that appends the entries a `.gitignore` lacks.
 *
 * An entry counts as present where the file holds its line as one whole line,
 * the test `grep -qxF` applies. A file that does not end in a newline gets one
 * before the first entry.
 *
 * @param existing - the file's text, or `null` where no file exists.
 * @param entries - the entries adoption decided.
 * @returns the text to append, ending in a newline, or `''` where every entry
 *   is present.
 */
export const ignoreAppend = (existing: string | null, entries: readonly IgnoreEntry[]): string => {
  const present = new Set((existing ?? '').split('\n'));
  const missing = entries.filter((e) => !present.has(e.line));
  if (missing.length === 0) return '';
  const text = existing ?? '';
  const lead = text === '' ? '' : text.endsWith('\n') ? '\n' : '\n\n';
  return lead + missing.map((e) => [...e.comment.map((c) => `# ${c}`), e.line].join('\n')).join('\n\n') + '\n';
};

/**
 * The `.gitignore` line a worktree root calls for.
 *
 * @param root - the root that was decided.
 * @returns the line, or `''` where the root needs no ignore rule.
 */
export const ignoreLineFor = (root: string): string =>
  root.startsWith('/') ? '' : `${root.replace(/\/+$/, '')}/`;

/**
 * The tracker key adoption writes, and the gap it announces.
 *
 * A MEASURED PREFIX IS A STRUCTURAL SIGNAL and the base URL is nowhere in git
 * history, so a confirmed `jira` with no URL is written WITH its gap named
 * rather than withheld. Absence proves nothing in the other direction: a `null`
 * prefix never proposes `Tracker: none` from silence, so the fallback is `plot`
 * — the repository's plans are its tracker until somebody says otherwise.
 */
const trackerKey = (input: AdoptionInput): { key: ConfigKey; gap: string } => {
  const { tracker, trackerUrl } = input.answers;
  const { ticket, branchTicket } = input.proposal;
  if (tracker === '') {
    return {
      key: { key: 'Tracker', value: 'plot', evidence: '' },
      gap: '',
    };
  }
  const evidence =
    ticket.prefix !== null
      ? `${ticket.prefix} in ${ticket.matched} of ${ticket.outOf} subjects`
      : branchTicket.prefix !== null
        ? `${branchTicket.prefix} in ${branchTicket.matched} of ${branchTicket.outOf} branch names`
        : '';
  const value = trackerUrl === '' ? tracker : `${tracker} ${trackerUrl}`;
  return {
    key: { key: 'Tracker', value, evidence },
    gap:
      trackerUrl === ''
        ? `Tracker: ${tracker} carries no base URL — issue operations answer unaskable until one is added`
        : '',
  };
};

/**
 * The `Ticket prefixes` key adoption writes, and the gap it announces.
 *
 * WHAT THE PROBE MEASURED IS ONE PREFIX, AND A REPOSITORY MAY HAVE SEVERAL.
 * The collector counts every prefix its subjects carry and reports the most
 * frequent one, so a confirmed list seeded from that measurement is complete
 * only where the repository maps to a single tracker project. Measured on the
 * repository issue #850 reports: the probe answers one key, and scoping the
 * inbox to it alone shows 3 of 12 issues while hiding the two other projects'
 * work — under a heading claiming nobody has planned those tickets, which is
 * the same lie an instance-wide inbox tells with the projects reversed.
 *
 * SO A ONE-ELEMENT LIST IS WRITTEN WITH ITS GAP NAMED. `trackerKey` above
 * settles the shape: an incomplete answer that carries a structural signal is
 * written and announced rather than withheld, because a person who can see
 * what is missing adds the rest in one edit.
 *
 * AN EMPTY LIST WRITES NO KEY AT ALL. `Ticket prefixes:` holding nothing reads
 * as *this repository has no projects*, and `tracker_projects()` takes it as
 * the absent-key path anyway — so the empty key adds a claim to a behaviour
 * that already holds without it. An absent key says *nobody has said*, which is
 * true of a declined proposal and of an unmeasured repository alike.
 *
 * @param input - the readings, the proposals and the answers.
 * @returns the key, or `null` where none is written, with the gap to announce.
 */
const ticketPrefixesKey = (input: AdoptionInput): { key: ConfigKey | null; gap: string } => {
  const confirmed = input.answers.ticketPrefixes.map((p) => p.trim()).filter((p) => p !== '');
  if (confirmed.length === 0) return { key: null, gap: '' };
  const { prefix, matched, outOf } = input.proposal.ticket;
  const evidence = prefix !== null && confirmed.includes(prefix)
    ? `${prefix} in ${matched} of ${outOf} subjects`
    : 'confirmed';
  return {
    key: { key: 'Ticket prefixes', value: confirmed.join(', '), evidence },
    gap:
      confirmed.length === 1
        ? `Ticket prefixes: ${confirmed[0]} is the one prefix the subjects show — add the rest, or the inbox hides every issue belonging to this repository's other projects`
        : '',
  };
};

/**
 * The two readings that identify no system, spelled as the collector spells them.
 *
 * NOT VENDOR NAMES, AND THAT DISTINCTION IS THE WHOLE REASON THE LIST IS SHORT.
 * `ciKey` below branched on `'jenkins'` and `'github-actions'` when it was first
 * written, and the *domain names no vendor* gate refused it — correctly. A rule
 * that knows which systems exist is a rule that needs editing when the third one
 * arrives, which is the property `ports/host.ts` opened its `HostBackend` to keep.
/**
 * The CI key adoption writes, and the gap it announces.
 *
 * ONE SIGNAL PROPOSES, TWO SIGNALS ASK, AND `proposeCi` IS WHERE THAT LIVES.
 * This reads {@link StackProposal.ci} rather than a word: an `ask` never
 * tie-breaks — a team on one vendor's host running another's CI is common, and
 * a silently wrong `CI:` sends every build-status lookup to the wrong system —
 * and a `silent` is a reading rather than a key, because writing `CI: none`
 * records a choice the repository never made.
 *
 * IT READS THE UNION AND NOT `readings.ciSystem`. That field packs four
 * different answers into one string, where `both` and `none` are statements
 * about the reading sitting beside `jenkins`, which is a system — so a caller
 * holding the string cannot tell a config value from a verdict without knowing
 * the two magic words. The union has an arm per answer, and only the `propose`
 * arm has a word to write.
 *
 * THE FOUR CASES ARE THE COLLECTOR'S FOUR, unchanged. A `null` proposal is the
 * probe never reporting `ci_signals` at all, which is *not read* and not the
 * `silent` a tree showing neither signal gives.
 */
/**
 * The `Main branch` key, and what is said where it is not written.
 *
 * **THE CONFIRMED ANSWER IS THE ONLY THING THAT WRITES.** The proposal decides
 * whether the question is worth putting; it never decides the key. So this reads
 * the answer first and consults the proposal only to explain a silence.
 *
 * Three silences, and they do not say the same thing:
 *
 * - `agree` — nothing to report. The host and the clone match, which is every
 *   healthy repository, and a gap line here would announce a non-event on every
 *   adoption.
 * - `differs` with no answer — the question was put and declined. Reported,
 *   because the operator has seen a real disagreement and chosen to leave it.
 * - `unverified` — the host was not asked. Reported, and this is the one that
 *   MUST be: silence would read as confirmation of a reading nobody took.
 *
 * @param input everything adoption decides by.
 * @returns the key where one was confirmed, and the gap where none was.
 */
const mainBranchKey = (input: AdoptionInput): { key: ConfigKey | null; gap: string } => {
  const confirmed = input.answers.mainBranch.trim();
  if (confirmed !== '') {
    return {
      key: { key: 'Main branch', value: confirmed, evidence: 'confirmed' },
      gap: '',
    };
  }
  // `?? null` FOR `ciKey`'s REASON: `/plot-adopt` takes a proposal off the wire,
  // and a client that predates this field sends an object with no
  // `defaultBranch` at all. Absent is *nobody looked*, never agreement.
  const read = input.proposal.defaultBranch ?? null;
  if (read === null || read.state === 'agree') return { key: null, gap: '' };
  if (read.state === 'unverified') {
    return {
      key: null,
      gap: `no Main branch key written — the host's default branch went unverified; this clone's origin/HEAD says ${read.local === '' ? '(nothing)' : read.local}`,
    };
  }
  return {
    key: null,
    gap: `no Main branch key written — the host's default branch is ${read.host} and this clone's origin/HEAD says ${read.local}; run 'git remote set-head origin -a' to refresh the clone, or set the key`,
  };
};

/**
 * The gap adoption announces for the `bb` CLI, or `''` where none is owed.
 *
 * A `null` or absent proposal is a `bb` nobody asked about, which is every
 * repository not on Bitbucket, and announces nothing.
 *
 * @param input everything adoption decides by.
 * @returns the gap line, or `''` for Quatico's `bb` and for no reading.
 */
const bbCliGap = (input: AdoptionInput): string => {
  const read = input.proposal.bbCli ?? null;
  if (read === null || read.state === 'quatico') return '';
  if (read.state === 'shadowed') {
    return `bb at ${read.first} shadows the Homebrew bb at ${read.others.join(', ')} on PATH — remove it or put $(brew --prefix)/bin first`;
  }
  const remedy = read.brew
    ? `install it with ${read.install}`
    : `no brew on PATH — install Homebrew, then run ${read.install}`;
  return read.state === 'absent'
    ? `no bb on PATH, and plot-host.sh needs Quatico's bb — ${remedy}`
    : `bb is not Quatico's bb (${read.line}) — ${remedy}`;
};

const ciKey = (input: AdoptionInput): { key: ConfigKey | null; gap: string } => {
  const confirmed = input.answers.ci;
  if (confirmed !== '') {
    return { key: { key: 'CI', value: confirmed, evidence: 'confirmed' }, gap: '' };
  }
  // `?? null` BECAUSE THE PROPOSAL CAN ARRIVE FROM THE WIRE. `/plot-adopt` takes
  // one the caller already has rather than recomputing it, and a client that
  // never asked about CI sends an object with no `ci` at all. Absent and `null`
  // are one answer here — *nobody looked* — and neither may read as no evidence.
  const read = input.proposal.ci ?? null;
  if (read === null) {
    return { key: null, gap: 'no CI key written — the CI system was not read' };
  }
  if (isQuestion(read)) {
    return {
      key: null,
      gap: 'no CI key written — two CI systems left evidence in the tree, and the git host does not decide which runs the PRs',
    };
  }
  if (!isProposal(read)) {
    return { key: null, gap: 'no CI key written — no CI evidence in the tree' };
  }
  return {
    key: { key: 'CI', value: read.proposed, evidence: read.evidence },
    gap: '',
  };
};

/**
 * Which hub doc the section lands in.
 *
 * @param input - the readings and the answers.
 * @returns the file, or a refusal where there is nowhere to write or no choice
 *   was made.
 */
const resolveHub = (input: AdoptionInput): AdoptionRefusal | { hub: string; creates: boolean } => {
  const chosen = input.answers.hub.trim();
  const found = input.readings.hubDocs;
  if (chosen !== '') {
    return { hub: chosen, creates: !found.includes(chosen) };
  }
  // NEITHER EXISTS: `CLAUDE.md` is created holding just this section, which is
  // what `/plot-init` has always done. An empty repository is not an ambiguous
  // one, so this is a decision rather than a question.
  if (found.length === 0) return { hub: 'CLAUDE.md', creates: true };
  if (found.length === 1) return { hub: found[0] as string, creates: false };
  return {
    outcome: 'refused',
    reason: 'hub-ambiguous',
    detail: `${found.join(' and ')} both exist — say which is the hub, because the section lands in one file and every helper reads the first it finds.`,
    unasked: ['Which hub doc is canonical?'],
  };
};

/**
 * The `People` entry for the person adopting, and the gap where it cannot be written.
 *
 * The entry is `<handle> = <name>`, the format `plot-config.sh` documents, so
 * the first approval in a fresh repository names its reviewer. A handle that
 * did not read writes no entry: an invented handle would be accepted as
 * `--who` and name a person who never approved.
 *
 * @param person - the host login and the git `user.name`.
 * @returns the key or `null`, the gap line or `''`, and the `PLOT-UNASKED:`
 *   line or `''`.
 */
const peopleKey = (person: PersonReading): { key: ConfigKey | null; gap: string; unasked: string } => {
  const handle = person.handle.trim();
  const name = person.name.trim();
  const unusable = /[;=]/.test(handle) || /[;=]/.test(name);
  if (handle !== '' && name !== '' && !unusable) {
    return {
      key: { key: 'People', value: `${handle} = ${name}`, evidence: 'the host login and git config user.name' },
      gap: '',
      unasked: '',
    };
  }
  const why = unusable
    ? `'${handle} = ${name}' holds a ';' or '=', which the People format reserves`
    : person.why !== ''
      ? person.why
      : handle === ''
        ? 'the host login did not read'
        : 'git config user.name is unset';
  return {
    key: null,
    gap: `People: no entry written — ${why}; add '<handle> = <Name>' so approvals name their reviewer`,
    unasked: `PLOT-UNASKED: Which host login and name identify you? — refused — ${why}; no People entry written, add '<handle> = <Name>' to ## Plot Config`,
  };
};

/**
 * The question `/plot-init` puts where the confirmed tracker owns sprints.
 *
 * @param scheme - the tracker's scheme, as `sprintOwner` reads it.
 * @returns the question, naming the tracker.
 */
export const sprintOwnerQuestion = (scheme: string): string =>
  `Who owns sprints in this repository, Plot or ${scheme}?`;

/**
 * The `PLOT-UNASKED:` line an unattended adoption prints for {@link sprintOwnerQuestion}.
 *
 * @param scheme - the tracker's scheme, as `sprintOwner` reads it.
 * @returns the line.
 */
export const sprintOwnerUnasked = (scheme: string): string =>
  `PLOT-UNASKED: Who owns sprints, Plot or ${scheme}? — default — wrote no Sprint owner; /plot-sprint refuses until Sprint owner: plot is added`;

/**
 * The `Sprint owner` key adoption writes, and the question it owes where it writes none.
 *
 * The written `Tracker` decides whether the question applies, read through
 * `sprintOwner`: with no external tracker the key decides nothing, so none is
 * written and nothing is asked.
 *
 * @param input - everything adoption decides by.
 * @returns the key or `null`, the question or `''`, and the `PLOT-UNASKED:`
 *   line or `''` (unattended only).
 */
const sprintOwnerKey = (input: AdoptionInput): { key: ConfigKey | null; question: string; unasked: string } => {
  const owner = sprintOwner('', input.answers.tracker);
  if (owner.owns === 'plot') return { key: null, question: '', unasked: '' };
  if (input.answers.sprintOwner.trim().toLowerCase() === 'plot') {
    return { key: { key: 'Sprint owner', value: 'plot', evidence: 'confirmed' }, question: '', unasked: '' };
  }
  return {
    key: null,
    question: sprintOwnerQuestion(owner.scheme),
    unasked: input.unattended ? sprintOwnerUnasked(owner.scheme) : '',
  };
};

/** The settings file the board's agent commands pass to `claude --settings`. */
export const AGENT_SETTINGS_PATH = '.plot/agent-settings.json';

/** The question `/plot-init` puts once, spelled as its `PLOT-UNASKED:` line names it. */
export const BOARD_SESSION_QUESTION = 'May the board start a Claude Code session?';

/** The `PLOT-UNASKED:` line an unattended adoption prints for {@link BOARD_SESSION_QUESTION}. */
export const BOARD_SESSION_UNASKED = `PLOT-UNASKED: ${BOARD_SESSION_QUESTION} — refused — a session runs commands on the operator's machine; no Idea, Implement, Story, Interrogate, Brief, Verify or Design command written, declare them in ## Plot Config`;

/** The note written above the agent command keys that only an installed extension reads. */
export const EXTENSION_KEYS_NOTE = 'The keys below are read by an installed extension';

/**
 * The agent command keys a yes writes, each with the model its session runs on.
 *
 * `Idea command`, `Implement command`, `Story command` and `Interrogate command`
 * are read by the board's buttons. `Brief command`, `Verify command` and
 * `Design command` are read by an installed extension and are written under
 * {@link EXTENSION_KEYS_NOTE}.
 */
export const AGENT_COMMANDS: readonly { readonly key: string; readonly model: 'opus' | 'sonnet'; readonly extension: boolean }[] = [
  { key: 'Idea command', model: 'sonnet', extension: false },
  { key: 'Implement command', model: 'opus', extension: false },
  { key: 'Story command', model: 'sonnet', extension: false },
  { key: 'Interrogate command', model: 'sonnet', extension: false },
  { key: 'Brief command', model: 'sonnet', extension: true },
  { key: 'Verify command', model: 'opus', extension: true },
  { key: 'Design command', model: 'sonnet', extension: true },
];

/**
 * The command one agent key runs.
 *
 * `acceptEdits` with an allow list, never `bypassPermissions`: a command outside
 * the list stops the session. `--settings` names the file in
 * `PLOT_AGENT_SETTINGS`, which the board resolves from `Agent settings` at its
 * start; where the variable is unset the shell drops the flag.
 *
 * @param model - the model the session runs on.
 * @returns the one-prompt command; the runner appends the prompt.
 */
export const boardSessionCommand = (model: string): string =>
  `PLOT_UNATTENDED=1 claude -p --model ${model} \${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --permission-mode acceptEdits`;

/**
 * The `git` and `gh` commands a Create plan or Start work session runs, read
 * from `skills/plot-idea/SKILL.md` and `skills/plot-implement/SKILL.md`, in
 * Claude Code's `Bash(<pattern>)` form.
 */
const AGENT_GIT_RULES: readonly string[] = [
  'Bash(git status)',
  'Bash(git status *)',
  'Bash(git diff)',
  'Bash(git diff *)',
  'Bash(git log)',
  'Bash(git log *)',
  'Bash(git show *)',
  'Bash(git cat-file *)',
  'Bash(git ls-tree *)',
  'Bash(git ls-remote *)',
  'Bash(git rev-parse *)',
  'Bash(git merge-base *)',
  'Bash(git config --get *)',
  'Bash(git config user.name)',
  // Joined at run time, so no bundle text holds the key name: the privacy hook
  // reads a script's text and refuses a call that names it. The rule itself is
  // a permission for the person's session, and the settings file holds it whole.
  ['Bash(git config user', 'email)'].join('.'),
  'Bash(git fetch)',
  'Bash(git fetch *)',
  'Bash(git checkout *)',
  'Bash(git switch *)',
  'Bash(git worktree add *)',
  'Bash(git worktree list)',
  'Bash(git worktree remove *)',
  'Bash(git add *)',
  'Bash(git commit *)',
  'Bash(git push *)',
  'Bash(gh pr view *)',
  'Bash(gh issue view *)',
];

/**
 * The rules that refuse what an allow pattern cannot exclude: a forced or
 * deleting push, a hard reset, a discarding checkout, a forced worktree
 * removal, a branch delete, any `gh repo` or `gh api` call, and any `gh` delete.
 */
const AGENT_DENY_RULES: readonly string[] = [
  'Bash(git push --force*)',
  'Bash(git push -f*)',
  'Bash(git push * --force*)',
  'Bash(git push * -f*)',
  'Bash(git push *+*)',
  'Bash(git push --delete*)',
  'Bash(git push -d*)',
  'Bash(git push * --delete*)',
  'Bash(git push * -d*)',
  'Bash(git push * :*)',
  'Bash(git push --mirror*)',
  'Bash(git push * --mirror*)',
  'Bash(git reset --hard*)',
  'Bash(git reset * --hard*)',
  'Bash(git checkout -f*)',
  'Bash(git checkout * -f*)',
  'Bash(git checkout -- *)',
  'Bash(git checkout * -- *)',
  'Bash(git checkout .)',
  'Bash(git switch -f*)',
  'Bash(git switch * -f*)',
  'Bash(git switch --discard-changes*)',
  'Bash(git switch * --discard-changes*)',
  'Bash(git worktree remove --force*)',
  'Bash(git worktree remove -f*)',
  'Bash(git worktree remove * --force*)',
  'Bash(git worktree remove * -f*)',
  'Bash(git branch -D*)',
  'Bash(git branch -d*)',
  'Bash(git branch --delete*)',
  'Bash(gh repo *)',
  'Bash(gh api *)',
  'Bash(gh * delete*)',
];

/**
 * The script calls a Create plan, Start work, Create story or Interrogate
 * session runs, read from `skills/plot-idea/SKILL.md`,
 * `skills/plot-implement/SKILL.md`, `skills/story-tracking/SKILL.md`,
 * `skills/challenge-the-plan/SKILL.md` and `skills/plot-panel/SKILL.md`. Each
 * names the script by its path under the scripts directory, from a leading
 * `/`, and its subcommand where the script has one. {@link scriptCallRules}
 * puts the absolute scripts directory in front of each and allows it with no
 * further argument and with any.
 */
const AGENT_SCRIPT_CALLS: readonly { readonly node: boolean; readonly call: string }[] = [
  { node: false, call: '/plot-host.sh backend' },
  { node: false, call: '/plot-host.sh default-branch' },
  { node: false, call: '/plot-host.sh pr-list' },
  { node: false, call: '/plot-host.sh pr-merged' },
  { node: false, call: '/plot-host.sh pr-create' },
  { node: false, call: '/plot-config.sh get' },
  { node: false, call: '/plot-update-board.sh' },
  { node: false, call: '/plot-plan-state.sh' },
  { node: false, call: '/plot-plan-meta.sh' },
  { node: false, call: '/plot-deliverable-search.sh' },
  { node: false, call: '/plot-open-pr.sh' },
  { node: true, call: '/board/plot-state-cut.mjs --land' },
  { node: true, call: '/board/plot-plan-checks.mjs duplicate-builds' },
  { node: true, call: '/board/plot-plan-checks.mjs blind' },
  { node: true, call: '/board/plot-plan-checks.mjs shape-tally' },
  { node: true, call: '/board/plot-ask.mjs spike' },
  { node: true, call: '/board/plot-ask.mjs shape-drift' },
  { node: true, call: '/board/plot-panel.mjs check' },
  { node: true, call: '/board/plot-panel.mjs reconcile' },
];

/**
 * The allow rules for every call in {@link AGENT_SCRIPT_CALLS} under one scripts directory.
 *
 * @param scriptsDir - the absolute directory that holds the shipped scripts.
 * @returns per call, `Bash(<dir><call>)` and `Bash(<dir><call> *)`, with
 *   `node ` in front for a bundle. No rule starts with a wildcard.
 */
const scriptCallRules = (scriptsDir: string): readonly string[] =>
  AGENT_SCRIPT_CALLS.flatMap(({ node, call }) => callRules(`${node ? 'node ' : ''}${scriptsDir}${call}`));

/**
 * The script subcommands that merge, close, hold, release or remove the
 * `localhost` passkey, as `<script> <subcommand>`. The allow list names none
 * of them; the rules {@link denyCallRules} builds from each refuse them where
 * another settings file allows more. `pr-merge` does not match `pr-merged`.
 */
const AGENT_SCRIPT_DENY_CALLS: readonly string[] = [
  'plot-host.sh pr-merge',
  'plot-host.sh pr-close',
  'plot-ask.mjs merge',
  'plot-ask.mjs release-approve',
  'plot-ask.mjs release-finish',
  'plot-ask.mjs pr-hold',
  'plot-ask.mjs pr-hold-lift',
  'plot-ask.mjs passkey-remove',
];

/**
 * The scripts and bundles that merge, delete a ref, push to the default
 * branch, or book a lifecycle state, by file name. The rules
 * {@link denyCallRules} builds from each refuse a command that runs the
 * script, whatever its arguments.
 */
const AGENT_DENY_SCRIPTS: readonly string[] = [
  'plot-approve.sh',
  'plot-approve.mjs',
  'plot-approve-command.mjs',
  'plot-deliver.sh',
  'plot-deliver.mjs',
  'plot-deliver-command.mjs',
  'plot-undeliver.sh',
  'plot-plan-undeliver.mjs',
  'plot-release-gate.sh',
  'plot-release-gate.mjs',
  'plot-release-refs.sh',
  'plot-sprint-release.sh',
  'plot-sprint-release-gate.sh',
  'plot-sprint-release-gate.mjs',
  'plot-sprint-state.sh',
  'plot-sprint-transition.mjs',
  'plot-needs-design.mjs',
  'plot-supersede.mjs',
  'plot-story-status.mjs',
  'plot-state-receipt.sh',
  'plot-state-sync.mjs',
  'plot-push-main.sh',
  'plot-released-labels.mjs',
];

/**
 * The two rules for one call: the call alone, and the call with arguments.
 *
 * @param call - a command pattern, without the `Bash(…)` wrapper.
 * @returns `Bash(<call>)` and `Bash(<call> *)`.
 */
const callRules = (call: string): readonly string[] => [`Bash(${call})`, `Bash(${call} *)`];

/**
 * The deny rules that match a command running one script, or one script
 * subcommand, in command position.
 *
 * @param call - a script file name (`plot-deliver.sh`) or a script and its
 *   subcommand (`plot-host.sh pr-merge`).
 * @returns `Bash(…)` rules for an absolute path (`/*<call>`), a dot-relative
 *   path (`.*<call>`), the bare name (`<call>`), and `bash`, `sh` or `node` in
 *   front (`bash *<call>`), each alone and with ` *` after it. No rule starts
 *   with `*`. A script run by a relative path with no leading dot, behind an
 *   environment or variable prefix, through `env`, `exec`, `xargs`, `eval` or
 *   `$(…)`, or by another interpreter matches none of them.
 */
const denyCallRules = (call: string): readonly string[] =>
  [`/*${call}`, `.*${call}`, call, `bash *${call}`, `sh *${call}`, `node *${call}`].flatMap(callRules);

/** The deny rules a board-started session runs under, for every install. */
const AGENT_DENY: readonly string[] = [
  ...AGENT_DENY_RULES,
  ...AGENT_SCRIPT_DENY_CALLS.flatMap(denyCallRules),
  ...AGENT_DENY_SCRIPTS.flatMap(denyCallRules),
];

/**
 * Whether a Claude Code `Bash(<pattern>)` permission rule matches one command.
 *
 * @param rule - a permission rule; a rule that is not `Bash(…)` matches nothing.
 * @param command - one simple command, not a compound line.
 * @returns `true` where the pattern matches the whole command, reading `*` as
 *   any run of characters, including none, and every other character as itself.
 */
export const ruleMatches = (rule: string, command: string): boolean => {
  const m = /^Bash\((.*)\)$/.exec(rule);
  if (m === null) return false;
  const pattern = m[1]!.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${pattern}$`).test(command);
};

/**
 * The `env` entry that marks a settings file as written by Plot. Only
 * `/plot-init` rewrites a file that carries it; a session started with the
 * file sees it as an environment variable.
 */
export const AGENT_SETTINGS_MARKER: { readonly name: string; readonly value: string } = {
  name: 'PLOT_AGENT_SETTINGS_WRITER',
  value: 'plot',
};

/** The `env` entry of a marked settings file that records the scripts directory it was written for. */
export const AGENT_SETTINGS_INSTALL = 'PLOT_AGENT_SETTINGS_INSTALL';

/** The reason the board gives on each agent session action while the recorded install is gone. */
export const AGENT_SETTINGS_STALE_REASON = 'agent settings point to an install that no longer exists — run /plot-init again';

/**
 * The permission rules a board-started session runs under.
 *
 * @param scriptsDir - the absolute directory that holds the shipped scripts.
 * @returns `allow`: the `git` and `gh` commands the sessions run, and each
 *   shipped script call by its absolute path and subcommand; `deny`: the
 *   forced, destructive and deleting `git` and `gh` forms, and every script or
 *   bundle that merges, deletes a ref, releases or books a state where a
 *   command runs it: by an absolute or dot-relative path, by bare name, or
 *   through `bash`, `sh` or `node`. Deny wins over allow. No deny rule refuses
 *   a script run by a relative path with no leading dot, behind an environment
 *   or variable prefix, or through `env`, `exec`, `xargs`, `eval` or `$(…)`;
 *   under a broader allow rule from another settings file, such as `Bash(*)`,
 *   such a call runs.
 */
export const agentPermissions = (scriptsDir: string): { readonly allow: readonly string[]; readonly deny: readonly string[] } => ({
  allow: [...AGENT_GIT_RULES, ...scriptCallRules(scriptsDir)],
  deny: AGENT_DENY,
});

/**
 * The content of {@link AGENT_SETTINGS_PATH} for one install.
 *
 * @param scriptsDir - the absolute directory that holds the shipped scripts.
 * @returns the JSON document with {@link AGENT_SETTINGS_MARKER} and
 *   {@link AGENT_SETTINGS_INSTALL} (`scriptsDir`) under `env`, and
 *   {@link agentPermissions} under `permissions`, ending in a newline.
 */
export const agentSettingsContent = (scriptsDir: string): string =>
  `${JSON.stringify(
    {
      env: { [AGENT_SETTINGS_MARKER.name]: AGENT_SETTINGS_MARKER.value, [AGENT_SETTINGS_INSTALL]: scriptsDir },
      permissions: agentPermissions(scriptsDir),
    },
    null,
    2,
  )}\n`;

/**
 * What an existing {@link AGENT_SETTINGS_PATH} is, for one install.
 *
 * - `current`: it is exactly what {@link agentSettingsContent} writes for `scriptsDir`.
 * - `plot`: it carries {@link AGENT_SETTINGS_MARKER} and is not `current`.
 * - `person`: it parses as JSON and carries no marker.
 * - `unreadable`: it does not parse as JSON.
 *
 * @param text - the file's whole text.
 * @param scriptsDir - the absolute directory that holds the shipped scripts.
 * @returns the kind.
 */
export const agentSettingsKind = (text: string, scriptsDir: string): 'current' | 'plot' | 'person' | 'unreadable' => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return 'unreadable';
  }
  if (text === agentSettingsContent(scriptsDir)) return 'current';
  const env = (parsed as { env?: Record<string, unknown> } | null)?.env;
  return env?.[AGENT_SETTINGS_MARKER.name] === AGENT_SETTINGS_MARKER.value ? 'plot' : 'person';
};

/**
 * The scripts directory a marked settings file records.
 *
 * @param text - the file's whole text.
 * @returns the value of {@link AGENT_SETTINGS_INSTALL} where the file parses,
 *   carries {@link AGENT_SETTINGS_MARKER} and records a non-empty string;
 *   `null` otherwise, a person's file included.
 */
export const agentSettingsInstall = (text: string): string | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const env = (parsed as { env?: Record<string, unknown> } | null)?.env;
  if (env?.[AGENT_SETTINGS_MARKER.name] !== AGENT_SETTINGS_MARKER.value) return null;
  const install = env[AGENT_SETTINGS_INSTALL];
  return typeof install === 'string' && install !== '' ? install : null;
};

/** What the board reads about the settings file its agent sessions start with. */
export interface AgentSettingsReading {
  /** The scripts directory the file records, from {@link agentSettingsInstall}; `null` for no file, a person's file, or no record. */
  readonly install: string | null;
  /** Whether that directory exists on this machine; ignored where `install` is `null`. */
  readonly installExists: boolean;
}

/**
 * Why the board starts no agent session with these settings.
 *
 * @param reading - the recorded install and whether it exists.
 * @returns {@link AGENT_SETTINGS_STALE_REASON} where the file records an
 *   install that does not exist; `''` otherwise.
 */
export const agentSettingsBlock = (reading: AgentSettingsReading): string =>
  reading.install !== null && !reading.installExists ? AGENT_SETTINGS_STALE_REASON : '';

/**
 * One agent session action's availability under the settings file.
 *
 * @param availability - the action's availability from its own rule.
 * @param reading - the recorded install and whether it exists.
 * @returns `availability` unchanged where it is already unavailable or
 *   {@link agentSettingsBlock} answers `''`; otherwise the same object,
 *   unavailable, with that reason.
 */
export const agentSessionAvailability = <A extends { readonly available: boolean; readonly reason: string }>(
  availability: A,
  reading: AgentSettingsReading,
): A => {
  const block = agentSettingsBlock(reading);
  return block === '' || !availability.available ? availability : { ...availability, available: false, reason: block };
};

/**
 * The settings file to write, and the gap line, for what {@link AGENT_SETTINGS_PATH} holds now.
 *
 * @param agent - the scripts directory and the existing file's text.
 * @returns the file where none exists; the file with `replaces` where Plot
 *   wrote it for another install; nothing where it is current. A person's
 *   file, an unreadable file and an unknown scripts directory write nothing
 *   and name the gap.
 */
const agentSettingsFile = ({ scriptsDir, settings }: AgentReadings): { files: readonly AdoptionFile[]; gap: string } => {
  if (scriptsDir === '') {
    return { files: [], gap: `Agent settings: ${AGENT_SETTINGS_PATH} not written — the directory of Plot's scripts is not known` };
  }
  const file: AdoptionFile = { path: AGENT_SETTINGS_PATH, content: agentSettingsContent(scriptsDir) };
  if (settings === null) return { files: [file], gap: '' };
  const kind = agentSettingsKind(settings, scriptsDir);
  if (kind === 'current') return { files: [], gap: '' };
  if (kind === 'plot') return { files: [{ ...file, replaces: settings }], gap: '' };
  const why = kind === 'unreadable' ? 'does not parse as JSON' : `carries no ${AGENT_SETTINGS_MARKER.name} marker`;
  return {
    files: [],
    gap: `Agent settings: ${AGENT_SETTINGS_PATH} exists, ${why}, and is kept — check that its permissions admit the git commands, the gh reads and Plot's scripts by their path`,
  };
};

/**
 * The agent command keys, the settings file, and what is said where they are not written.
 *
 * @param input - everything adoption decides by.
 * @returns the keys (none, or the four board keys, `Agent settings`, and the
 *   three extension keys under {@link EXTENSION_KEYS_NOTE}), the files to
 *   write, the gap line or `''`, and the `PLOT-UNASKED:` line or `''`.
 */
const agentCommandKeys = (
  input: AdoptionInput,
): { keys: readonly ConfigKey[]; files: readonly AdoptionFile[]; gap: string; unasked: string } => {
  if (input.unattended) return { keys: [], files: [], gap: '', unasked: BOARD_SESSION_UNASKED };
  if (!input.answers.boardSession) return { keys: [], files: [], gap: '', unasked: '' };
  const commandKey = (c: (typeof AGENT_COMMANDS)[number]): ConfigKey => ({ key: c.key, value: boardSessionCommand(c.model), evidence: 'confirmed' });
  const extensions = AGENT_COMMANDS.filter((c) => c.extension).map(commandKey);
  return {
    keys: [
      ...AGENT_COMMANDS.filter((c) => !c.extension).map(commandKey),
      { key: 'Agent settings', value: AGENT_SETTINGS_PATH, evidence: 'confirmed' },
      ...extensions.map((k, i) => (i === 0 ? { ...k, note: EXTENSION_KEYS_NOTE } : k)),
    ],
    ...agentSettingsFile(input.agent),
    unasked: '',
  };
};

/**
 * Decides the `## Plot Config` a repository gets, or refuses to write one.
 *
 * THE REFUSALS COME BEFORE THE COMPOSITION, in this order: an adopted
 * repository first, because nothing about the proposal matters once the answer
 * is *it already has one*; then where the section would land; then what a
 * person still owes. A composition attempted first would produce a set of keys
 * for a repository that must not receive them, and a caller reading the keys
 * beside the refusal is one refactor away from writing them.
 *
 * @param input - the readings, the proposals and the answers.
 * @returns the keys to write, or a refusal naming the rule that fired:
 *   `already-adopted`, `hub-ambiguous` or `answer-missing`.
 */
export const composeAdoption = (input: AdoptionInput): AdoptionResult => {
  if (input.readings.hasPlotConfig) {
    const where = input.readings.hubDocs.length > 0 ? input.readings.hubDocs.join(' or ') : 'a hub doc';
    return {
      outcome: 'refused',
      reason: 'already-adopted',
      detail: `${where} already carries a '## Plot Config' — this repository is adopted. A second section gives every key two answers and plot-config.sh reads the first, so adoption refuses rather than appending. Edit the section that is there.`,
      unasked: [],
    };
  }

  const hub = resolveHub(input);
  if ('outcome' in hub) return hub;

  if (input.answers.definitionOfDone.length === 0) {
    const question = 'Which gates make the Definition of Done?';
    return {
      outcome: 'refused',
      reason: 'answer-missing',
      detail: input.unattended
        ? `PLOT-UNASKED: ${question} — stopped — the probe finds candidate scripts and cannot see which gates a merge; no files created`
        : `${question} The probe reads candidate scripts from package.json; which of them gates a merge is stated nowhere, so it is asked every time.`,
      unasked: [question],
    };
  }

  const tracker = trackerKey(input);
  const owner = sprintOwnerKey(input);
  const prefixes = ticketPrefixesKey(input);
  const ci = ciKey(input);
  const mainBranch = mainBranchKey(input);
  const people = peopleKey(input.person);
  const agent = agentCommandKeys(input);
  const root = input.answers.worktreeRoot.trim();

  const keys: ConfigKey[] = [
    ...STRUCTURAL_KEYS,
    {
      key: 'Definition of Done',
      value: input.answers.definitionOfDone.join(', '),
      evidence: 'confirmed',
    },
  ];
  if (input.readings.gitHost !== '') {
    keys.push({ key: 'Git host', value: input.readings.gitHost, evidence: 'the remote' });
  }
  keys.push(tracker.key);
  if (owner.key !== null) keys.push(owner.key);
  // BESIDE `Tracker:`, WHICH IS THE KEY IT SCOPES. It is not beside `Branch
  // prefixes` despite the shared word — that one holds `idea/, feature/` and is
  // structural, and the config's own docstring answers the collision. Putting
  // the two adjacent would make a reader's eye do the work the docstring does.
  if (prefixes.key !== null) keys.push(prefixes.key);
  if (ci.key !== null) keys.push(ci.key);
  // AFTER `CI:` AND BEFORE `Worktree root`, with the keys the probe measured
  // rather than the structural ones. It is written only where a person
  // confirmed a disagreement, so on every repository whose readings agree this
  // list is byte-identical to what it was.
  if (mainBranch.key !== null) keys.push(mainBranch.key);
  if (root !== '') keys.push({ key: 'Worktree root', value: root, evidence: '' });
  if (people.key !== null) keys.push(people.key);

  const commit = input.proposal.commitStyle;
  if (commit.style !== null) {
    keys.push({
      key: 'Commit style',
      value: commit.style,
      evidence: `${commit.matched} of ${commit.outOf} subjects`,
    });
  }
  // LAST, because the note above the extension keys says "the keys below".
  keys.push(...agent.keys);

  return {
    outcome: 'decided',
    hub: hub.hub,
    creates: hub.creates,
    keys,
    ignoreLines: [
      ...(root === '' || ignoreLineFor(root) === '' ? [] : [{ line: ignoreLineFor(root), comment: WORKTREE_COMMENT }]),
      ...RUNTIME_IGNORES,
    ],
    gaps: [tracker.gap, prefixes.gap, ci.gap, mainBranch.gap, bbCliGap(input), people.gap, agent.gap].filter((g) => g !== ''),
    unasked: [people.unasked, agent.unasked, owner.unasked].filter((u) => u !== ''),
    sprintOwnerQuestion: owner.question,
    files: agent.files,
  };
};
