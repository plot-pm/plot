import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AGENT_SETTINGS_MARKER,
  AGENT_SETTINGS_PATH,
  BOARD_SESSION_UNASKED,
  EXTENSION_KEYS_NOTE,
  agentPermissions,
  agentSettingsContent,
  agentSettingsKind,
  agentSettingsBlock,
  agentSettingsInstall,
  agentSessionAvailability,
  AGENT_SETTINGS_STALE_REASON,
  composeAdoption,
  ignoreLineFor,
  ignoreAppend,
  RUNTIME_IGNORES,
  isAdoptionRefusal,
  ruleMatches,
  sprintOwnerQuestion,
  sprintOwnerUnasked,
  type AdoptionAnswers,
  type AdoptionInput,
  type AdoptionReadings,
} from '../src/rules/adoption.ts';
import { sprintOwner } from '../src/rules/issue-source.ts';
import {
  BB_INSTALL,
  proposeBbCli,
  proposeCi,
  proposeStack,
  proposeTicket,
  type StackProposal,
} from '../src/rules/stack.ts';

const readings = (over: Partial<AdoptionReadings> = {}): AdoptionReadings => ({
  hasPlotConfig: false,
  hubDocs: ['CLAUDE.md'],
  gitHost: 'github',
  ...over,
});

const answers = (over: Partial<AdoptionAnswers> = {}): AdoptionAnswers => ({
  hub: '',
  definitionOfDone: ['test', 'lint'],
  tracker: '',
  trackerUrl: '',
  sprintOwner: '',
  ticketPrefixes: [],
  ci: '',
  worktreeRoot: '',
  // NOBODY CONFIRMED ONE, which is the decline. Every fixture below therefore
  // writes no `Main branch` key, and the two that are about this question say so
  // explicitly rather than relying on the default.
  mainBranch: '',
  boardSession: false,
  ...over,
});

/** The proposals a repository with no signals at all produces. */
const bare = (): StackProposal =>
  proposeStack({
    nodeVersion: 'v24.20.0',
    nodeFloor: 24,
    commitStyleCounts: { colon: 0, dash: 0, conventional: 0 },
    ticketPrefix: '',
    ticketPrefixCount: 0,
    subjectsRead: 80,
    germanWordCount: 0,
    hasHubDoc: true,
    ciSignals: CI_SIGNALS.map((signal) => ({ ...signal, present: false })),
    ciHost: '',
    instanceKeyedCi: '',
    // AGREEING, which is every healthy repository and what these fixtures
    // model. It writes no `Main branch` key and no gap line, so the key lists
    // below are byte-identical to what they were before the question existed.
    localDefaultBranch: 'main',
    hostDefaultBranch: 'main',
    hostDefaultBranchAsked: true,
  });

/**
 * The CI signals a collector looks for, as it would report them.
 *
 * THE VENDOR NAMES ARE THE COLLECTOR'S. `proposeCi` holds no list, so a test
 * that wants a CI answer supplies the signals — which is also what lets the
 * `buildkite` case below need no production edit.
 */
const CI_SIGNALS = [
  { proposes: 'jenkins', evidence: 'a `Jenkinsfile`' },
  { proposes: 'github-actions', evidence: '`.github/workflows/`' },
];

/** The proposal a repository showing exactly these systems produces. */
const showing = (...present: string[]): StackProposal => ({
  ...bare(),
  ci: proposeCi(
    (present.length === 0 ? CI_SIGNALS : present.map((proposes) => ({
      proposes,
      evidence: `evidence for ${proposes}`,
    }))).map((signal) => ({ ...signal, present: present.includes(signal.proposes) })),
  ),
});

/** The proposal a collector that never looked for CI at all produces. */
const unread = (): StackProposal => ({ ...bare(), ci: null });

/** The proposal a repository whose subjects carry one recurring prefix produces. */
const measuring = (prefix: string, count = 38): StackProposal =>
  proposeStack({
    nodeVersion: 'v24.20.0',
    nodeFloor: 24,
    commitStyleCounts: { colon: 0, dash: 0, conventional: 0 },
    ticketPrefix: prefix,
    ticketPrefixCount: count,
    subjectsRead: 80,
    germanWordCount: 0,
    hasHubDoc: true,
    ciSignals: [{ proposes: 'jenkins', evidence: 'a `Jenkinsfile`', present: true }],
    ciHost: '',
    instanceKeyedCi: '',
    // AGREEING, which is every healthy repository and what these fixtures
    // model. It writes no `Main branch` key and no gap line, so the key lists
    // below are byte-identical to what they were before the question existed.
    localDefaultBranch: 'main',
    hostDefaultBranch: 'main',
    hostDefaultBranchAsked: true,
  });

/** The scripts directory of the install these tests adopt from. */
const DIR = '/opt/plot/3.1.0/skills/plot/scripts';

const input = (over: Partial<AdoptionInput> = {}): AdoptionInput => ({
  readings: readings(),
  proposal: bare(),
  answers: answers(),
  unattended: false,
  person: { handle: 'ada', name: 'Ada Lovelace', why: '' },
  agent: { scriptsDir: DIR, settings: null },
  ...over,
});

const valueOf = (result: ReturnType<typeof composeAdoption>, key: string): string | undefined => {
  if (isAdoptionRefusal(result)) throw new Error(`refused: ${result.detail}`);
  return result.keys.find((k) => k.key === key)?.value;
};

describe('composeAdoption — the refusals', () => {
  it('refuses a repository that already carries a `## Plot Config`, by name', () => {
    const result = composeAdoption(
      input({ readings: readings({ hasPlotConfig: true, hubDocs: ['AGENTS.md'] }) }),
    );
    expect(isAdoptionRefusal(result)).toBe(true);
    if (!isAdoptionRefusal(result)) return;
    expect(result.reason).toBe('already-adopted');
    expect(result.detail).toContain('AGENTS.md');
    expect(result.unasked).toEqual([]);
  });

  it('names a hub doc even where the probe listed none', () => {
    const result = composeAdoption(
      input({ readings: readings({ hasPlotConfig: true, hubDocs: [] }) }),
    );
    if (!isAdoptionRefusal(result)) throw new Error('expected a refusal');
    expect(result.detail).toContain('a hub doc');
  });

  it('refuses two hub docs rather than choosing one', () => {
    const result = composeAdoption(
      input({ readings: readings({ hubDocs: ['CLAUDE.md', 'AGENTS.md'] }) }),
    );
    if (!isAdoptionRefusal(result)) throw new Error('expected a refusal');
    expect(result.reason).toBe('hub-ambiguous');
    expect(result.detail).toContain('CLAUDE.md and AGENTS.md');
    expect(result.unasked).toEqual(['Which hub doc is canonical?']);
  });

  it('refuses a missing Definition of Done, and names the question', () => {
    const result = composeAdoption(input({ answers: answers({ definitionOfDone: [] }) }));
    if (!isAdoptionRefusal(result)) throw new Error('expected a refusal');
    expect(result.reason).toBe('answer-missing');
    expect(result.unasked).toEqual(['Which gates make the Definition of Done?']);
    expect(result.detail).not.toContain('PLOT-UNASKED');
  });

  it('reports the same gap as PLOT-UNASKED where no person is present', () => {
    const result = composeAdoption(
      input({ answers: answers({ definitionOfDone: [] }), unattended: true }),
    );
    if (!isAdoptionRefusal(result)) throw new Error('expected a refusal');
    expect(result.reason).toBe('answer-missing');
    expect(result.detail).toMatch(/^PLOT-UNASKED: Which gates make the Definition of Done\?/);
    expect(result.detail).toContain('no files created');
  });

  it('refuses an adopted repository before it looks at anything else', () => {
    // BOTH would refuse — an adopted repo AND a missing Definition of Done. The
    // order matters: nothing about the proposal is worth saying once the answer
    // is that the repository is already adopted.
    const result = composeAdoption(
      input({
        readings: readings({ hasPlotConfig: true }),
        answers: answers({ definitionOfDone: [] }),
      }),
    );
    if (!isAdoptionRefusal(result)) throw new Error('expected a refusal');
    expect(result.reason).toBe('already-adopted');
  });
});

describe('composeAdoption — the Main branch key is a proposal, never a write', () => {
  /** A proposal whose two readings disagree, as the reported clone's did. */
  const stale = (): StackProposal => ({
    ...bare(),
    defaultBranch: { state: 'differs', host: 'develop', local: 'main' },
  });

  it('writes NO key from a disagreement nobody confirmed', () => {
    // THE CASE THAT CATCHES A PROPOSAL THAT BECAME A WRITE. Adoption is the one
    // command that writes into a repository Plot does not own, and one host call
    // is not a mandate to name its default branch.
    const result = composeAdoption(input({ proposal: stale() }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(result.keys.map((k) => k.key)).not.toContain('Main branch');
  });

  it('reports the disagreement as a gap, naming both branches and the repair', () => {
    const result = composeAdoption(input({ proposal: stale() }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    const gap = result.gaps.find((g) => g.includes('Main branch'));
    expect(gap).toBeDefined();
    // BOTH VALUES, so the operator sees what disagreed rather than a verdict.
    expect(gap).toContain('develop');
    expect(gap).toContain('main');
    // The repair for their own clone, named and not run.
    expect(gap).toContain('git remote set-head origin -a');
  });

  it('writes the key from a confirmed answer', () => {
    const result = composeAdoption(
      input({ proposal: stale(), answers: answers({ mainBranch: 'develop' }) }),
    );
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(valueOf(result, 'Main branch')).toBe('develop');
    // Confirmed, so nothing is left outstanding to report.
    expect(result.gaps.some((g) => g.includes('Main branch'))).toBe(false);
  });

  it('says nothing at all where the two readings agree', () => {
    // A GAP LINE HERE WOULD ANNOUNCE A NON-EVENT ON EVERY ADOPTION. The base
    // fixtures agree, so this asserts the silence the whole estate depends on.
    const result = composeAdoption(input());
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(result.keys.map((k) => k.key)).not.toContain('Main branch');
    expect(result.gaps.some((g) => g.includes('Main branch'))).toBe(false);
  });

  it('reports an unverified host rather than passing it off as agreement', () => {
    const result = composeAdoption(input({
      proposal: { ...bare(), defaultBranch: { state: 'unverified', local: 'main' } },
    }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(result.keys.map((k) => k.key)).not.toContain('Main branch');
    const gap = result.gaps.find((g) => g.includes('Main branch'));
    expect(gap).toContain('unverified');
    // It names the local reading, so the operator knows what the board will use.
    expect(gap).toContain('main');
  });

  it('names the missing local reading rather than trailing off', () => {
    // A repository with no `origin/HEAD` and a detached HEAD reads as `''`, and
    // the gap line still has to say something: *origin/HEAD says* followed by
    // nothing is a sentence that stops mid-claim. Reachable in practice —
    // `plot-detect-repo.sh` falls back to the current branch, which a detached
    // HEAD does not supply.
    const result = composeAdoption(input({
      proposal: { ...bare(), defaultBranch: { state: 'unverified', local: '' } },
    }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    const gap = result.gaps.find((g) => g.includes('Main branch'));
    expect(gap).toContain('(nothing)');
    expect(gap).not.toMatch(/says\s*$/);
  });

  it('writes a confirmed answer even where the host could not be asked', () => {
    // An operator who knows their default branch may say so regardless of
    // whether the host answered. The answer is the authority, not the probe.
    const result = composeAdoption(input({
      proposal: { ...bare(), defaultBranch: { state: 'unverified', local: 'main' } },
      answers: answers({ mainBranch: 'trunk' }),
    }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(valueOf(result, 'Main branch')).toBe('trunk');
  });

  it('treats a proposal with no defaultBranch field as nobody having looked', () => {
    // `/plot-adopt` takes a proposal off the wire, and a client that predates
    // this field sends an object without it. Absent must not read as agreement
    // and must not crash the composition.
    const { defaultBranch: _omitted, ...withoutField } = bare();
    const result = composeAdoption(
      input({ proposal: withoutField as unknown as StackProposal }),
    );
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(result.keys.map((k) => k.key)).not.toContain('Main branch');
    expect(result.gaps.some((g) => g.includes('Main branch'))).toBe(false);
  });
});

describe('composeAdoption — the keys', () => {
  it('writes the structural keys, the confirmed gates and the host', () => {
    const result = composeAdoption(input());
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(result.hub).toBe('CLAUDE.md');
    expect(result.creates).toBe(false);
    expect(result.keys.map((k) => k.key)).toEqual([
      'Branch prefixes',
      'Plan directory',
      'Active index',
      'Delivered index',
      'Definition of Done',
      'Git host',
      'Tracker',
      'People',
    ]);
    expect(valueOf(result, 'Definition of Done')).toBe('test, lint');
    expect(valueOf(result, 'Git host')).toBe('github');
  });

  it('writes no Worker command: the one-person path runs no worker loop', () => {
    const result = composeAdoption(input());
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(result.keys.some((k) => k.key === 'Worker command')).toBe(false);
  });

  it('writes the person as People, the host login beside the git user.name', () => {
    const result = composeAdoption(input());
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(valueOf(result, 'People')).toBe('ada = Ada Lovelace');
    expect(result.gaps.some((g) => g.startsWith('People'))).toBe(false);
    expect(result.unasked).toEqual([]);
  });

  it('writes no People entry where the login did not read, and names the gap twice', () => {
    const result = composeAdoption(
      input({ person: { handle: '', name: 'Ada Lovelace', why: 'the host login did not read (exit 4)' } }),
    );
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(valueOf(result, 'People')).toBeUndefined();
    expect(result.gaps).toContain(
      "People: no entry written — the host login did not read (exit 4); add '<handle> = <Name>' so approvals name their reviewer",
    );
    expect(result.unasked).toHaveLength(1);
    expect(result.unasked[0]).toMatch(/^PLOT-UNASKED: .* — refused — the host login did not read \(exit 4\)/);
  });

  it('writes no People entry where git names nobody', () => {
    const result = composeAdoption(input({ person: { handle: 'ada', name: ' ', why: '' } }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(valueOf(result, 'People')).toBeUndefined();
    expect(result.gaps.at(-1)).toContain('git config user.name is unset');
  });

  it('writes no People entry where a reading holds a character the format reserves', () => {
    const result = composeAdoption(input({ person: { handle: 'ada', name: 'A; B', why: '' } }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(valueOf(result, 'People')).toBeUndefined();
    expect(result.gaps.at(-1)).toContain("holds a ';' or '='");
  });

  it('names the login gap generically where no reason was given', () => {
    const result = composeAdoption(input({ person: { handle: '', name: '', why: '' } }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(result.gaps.at(-1)).toContain('the host login did not read');
  });

  it('creates CLAUDE.md where no hub doc exists', () => {
    const result = composeAdoption(input({ readings: readings({ hubDocs: [] }) }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(result.hub).toBe('CLAUDE.md');
    expect(result.creates).toBe(true);
  });

  it('takes a chosen hub, and says whether it has to be created', () => {
    const chosen = composeAdoption(
      input({
        readings: readings({ hubDocs: ['CLAUDE.md', 'AGENTS.md'] }),
        answers: answers({ hub: 'AGENTS.md' }),
      }),
    );
    if (isAdoptionRefusal(chosen)) throw new Error(chosen.detail);
    expect(chosen.hub).toBe('AGENTS.md');
    expect(chosen.creates).toBe(false);

    const invented = composeAdoption(input({ answers: answers({ hub: 'docs/HUB.md' }) }));
    if (isAdoptionRefusal(invented)) throw new Error(invented.detail);
    expect(invented.creates).toBe(true);
  });

  it('writes no `Git host` key where the probe read none', () => {
    const result = composeAdoption(input({ readings: readings({ gitHost: '' }) }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(result.keys.map((k) => k.key)).not.toContain('Git host');
  });

  it('falls back to `Tracker: plot` and never proposes `none` from silence', () => {
    const result = composeAdoption(input());
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(valueOf(result, 'Tracker')).toBe('plot');
    // No tracker gap — a fallback announces nothing. The one gap here is the
    // fixture's CI signals, all absent, which the CI tests own.
    expect(result.gaps.filter((g) => g.startsWith('Tracker'))).toEqual([]);
  });

  it('writes a confirmed tracker with its base URL and its evidence', () => {
    const result = composeAdoption(
      input({
        proposal: proposeStack({
          nodeVersion: 'v24.20.0',
          nodeFloor: 24,
          commitStyleCounts: { colon: 0, dash: 0, conventional: 0 },
          ticketPrefix: 'QUACDS',
          ticketPrefixCount: 38,
          subjectsRead: 80,
          germanWordCount: 0,
          hasHubDoc: true,
          ciSignals: [{ proposes: 'jenkins', evidence: 'a `Jenkinsfile`', present: true }],
          ciHost: '',
          instanceKeyedCi: '',
          // AGREEING, which is every healthy repository and what these fixtures
          // model. It writes no `Main branch` key and no gap line, so the key lists
          // below are byte-identical to what they were before the question existed.
          localDefaultBranch: 'main',
          hostDefaultBranch: 'main',
          hostDefaultBranchAsked: true,
        }),
        answers: answers({ tracker: 'jira', trackerUrl: 'https://acme.atlassian.net' }),
      }),
    );
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(valueOf(result, 'Tracker')).toBe('jira https://acme.atlassian.net');
    expect(result.keys.find((k) => k.key === 'Tracker')?.evidence)
      .toBe('QUACDS in 38 of 80 subjects');
    // A fully answered tracker AND a single CI signal — nothing is owed.
    expect(result.gaps).toEqual([]);
  });

  it('writes a confirmed tracker with no URL, and announces the gap', () => {
    const result = composeAdoption(
      input({
        proposal: showing('jenkins'),
        answers: answers({ tracker: 'jira' }),
      }),
    );
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(valueOf(result, 'Tracker')).toBe('jira');
    expect(result.keys.find((k) => k.key === 'Tracker')?.evidence).toBe('');
    expect(result.gaps).toEqual([
      'Tracker: jira carries no base URL — issue operations answer unaskable until one is added',
    ]);
  });
});

describe('composeAdoption — a Jira key in branch names only', () => {
  const branchOnly = (): StackProposal => ({
    ...showing('jenkins'),
    branchTicket: proposeTicket('QUACDS', 5, 40),
  });

  it('writes the tracker with the branch-name evidence and no URL', () => {
    const result = composeAdoption(
      input({ proposal: branchOnly(), answers: answers({ tracker: 'jira', sprintOwner: 'plot' }) }),
    );
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    // NO PLACEHOLDER IN THE VALUE. The parsers take the second word as the base
    // URL, so `jira <base URL>` would read `<base` as one.
    expect(valueOf(result, 'Tracker')).toBe('jira');
    expect(result.keys.find((k) => k.key === 'Tracker')?.evidence)
      .toBe('QUACDS in 5 of 40 branch names');
    expect(valueOf(result, 'Sprint owner')).toBe('plot');
    expect(result.gaps).toEqual([
      'Tracker: jira carries no base URL — issue operations answer unaskable until one is added',
    ]);
  });

  it('writes no Sprint owner key where nobody confirmed one', () => {
    const result = composeAdoption(input({ proposal: branchOnly(), answers: answers({ tracker: 'jira' }) }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(result.keys.find((k) => k.key === 'Sprint owner')).toBeUndefined();
  });

  it('prefers the commit-subject evidence where both populations recur', () => {
    const result = composeAdoption(
      input({
        proposal: { ...measuring('QUACDS'), branchTicket: proposeTicket('QUACDS', 5, 40) },
        answers: answers({ tracker: 'jira' }),
      }),
    );
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(result.keys.find((k) => k.key === 'Tracker')?.evidence)
      .toBe('QUACDS in 38 of 80 subjects');
  });
});

describe('composeAdoption — the Sprint owner question', () => {
  const decided = (over: Partial<AdoptionInput>) => {
    const result = composeAdoption(input(over));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    return result;
  };

  it('writes Sprint owner: plot beside an external tracker on a yes, and the gate reads Plot', () => {
    const result = decided({ answers: answers({ tracker: 'github-issues', sprintOwner: 'plot' }) });
    expect(valueOf(result, 'Sprint owner')).toBe('plot');
    expect(result.sprintOwnerQuestion).toBe('');
    expect(sprintOwner(valueOf(result, 'Sprint owner') ?? '', valueOf(result, 'Tracker') ?? '')).toEqual({ owns: 'plot' });
  });

  it('writes no key where nobody answered, names the question, and the gate reads the tracker', () => {
    const result = decided({ answers: answers({ tracker: 'github-issues' }) });
    expect(valueOf(result, 'Sprint owner')).toBeUndefined();
    expect(result.sprintOwnerQuestion).toBe('Who owns sprints in this repository, Plot or github-issues?');
    expect(result.unasked).toEqual([]);
    expect(sprintOwner(valueOf(result, 'Sprint owner') ?? '', valueOf(result, 'Tracker') ?? '')).toEqual({
      owns: 'external',
      scheme: 'github-issues',
    });
  });

  it('writes no key for an answer other than plot', () => {
    const result = decided({ answers: answers({ tracker: 'linear', sprintOwner: 'linear' }) });
    expect(valueOf(result, 'Sprint owner')).toBeUndefined();
  });

  it('names the tracker by its scheme, not its URL', () => {
    const result = decided({ answers: answers({ tracker: 'jira', trackerUrl: 'https://acme.atlassian.net' }) });
    expect(result.sprintOwnerQuestion).toBe(sprintOwnerQuestion('jira'));
  });

  it('writes no key and asks nothing with no external tracker, whatever the answer says', () => {
    for (const tracker of ['', 'plot']) {
      const result = decided({ answers: answers({ tracker, sprintOwner: 'plot' }) });
      expect(valueOf(result, 'Sprint owner')).toBeUndefined();
      expect(result.sprintOwnerQuestion).toBe('');
    }
  });

  it('unattended writes no key and prints the PLOT-UNASKED line', () => {
    const result = decided({ unattended: true, answers: answers({ tracker: 'github-issues' }) });
    expect(valueOf(result, 'Sprint owner')).toBeUndefined();
    expect(result.unasked).toContain(sprintOwnerUnasked('github-issues'));
    expect(sprintOwnerUnasked('github-issues')).toBe(
      'PLOT-UNASKED: Who owns sprints, Plot or github-issues? — default — wrote no Sprint owner; /plot-sprint refuses until Sprint owner: plot is added',
    );
  });

  it('asks nothing a second time on the branch-name route, which answered plot', () => {
    const result = decided({
      proposal: { ...showing('jenkins'), branchTicket: proposeTicket('QUACDS', 5, 40) },
      answers: answers({ tracker: 'jira', sprintOwner: 'plot' }),
    });
    expect(result.sprintOwnerQuestion).toBe('');
    expect(result.keys.filter((k) => k.key === 'Sprint owner')).toHaveLength(1);
  });
});

describe('composeAdoption — the `Ticket prefixes` key', () => {
  it('writes a confirmed one-element list WITH its gap named', () => {
    // THE GAP IS THE ASSERTION. A rule that wrote `PROJ-B` as though it were the
    // complete answer passes every other check here: the key is present, the
    // value is the measured prefix, and the evidence is real. On the repository
    // issue #850 reports, that scopes the inbox to 3 of 12 issues and hides the
    // rest under a heading claiming nobody planned them.
    const result = composeAdoption(
      input({ proposal: measuring('PROJ-B'), answers: answers({ ticketPrefixes: ['PROJ-B'] }) }),
    );
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(valueOf(result, 'Ticket prefixes')).toBe('PROJ-B');
    expect(result.keys.find((k) => k.key === 'Ticket prefixes')?.evidence)
      .toBe('PROJ-B in 38 of 80 subjects');
    expect(result.gaps).toEqual([
      "Ticket prefixes: PROJ-B is the one prefix the subjects show — add the rest, or the inbox hides every issue belonging to this repository's other projects",
    ]);
  });

  it('writes the list a person completed, and announces nothing', () => {
    const result = composeAdoption(
      input({
        proposal: measuring('PROJ-B'),
        answers: answers({ ticketPrefixes: ['PROJ-A', 'PROJ-B', 'PROJ-C'] }),
      }),
    );
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(valueOf(result, 'Ticket prefixes')).toBe('PROJ-A, PROJ-B, PROJ-C');
    // The measurement still stands behind it — one of the three is what the
    // subjects show, and a reviewer confirming the key reads that rather than
    // re-running the probe.
    expect(result.keys.find((k) => k.key === 'Ticket prefixes')?.evidence)
      .toBe('PROJ-B in 38 of 80 subjects');
    expect(result.gaps).toEqual([]);
  });

  it('OMITS the key where nothing was confirmed — never writes it empty', () => {
    // `Ticket prefixes:` holding nothing reads as *this repository has no
    // projects*, and `tracker_projects()` takes it as the absent-key path
    // anyway — so an empty key adds a claim to a behaviour it does not change.
    const result = composeAdoption(input({ proposal: measuring('PROJ-B') }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(result.keys.map((k) => k.key)).not.toContain('Ticket prefixes');
    expect(result.gaps.filter((g) => g.startsWith('Ticket prefixes'))).toEqual([]);
  });

  it('writes no key where a person declined a measured proposal, and no gap', () => {
    // A DECLINE IS AN ANSWER. The inbox stays instance-wide, which is what every
    // repository had before the key existed, so nothing is outstanding — a gap
    // here would report a question that was put and answered.
    const declined = composeAdoption(
      input({ proposal: measuring('PROJ-B'), answers: answers({ ticketPrefixes: [] }) }),
    );
    if (isAdoptionRefusal(declined)) throw new Error(declined.detail);
    expect(declined.keys.map((k) => k.key)).not.toContain('Ticket prefixes');
    expect(declined.gaps).toEqual([]);
  });

  it('drops blanks a caller sent, and writes no key where only blanks arrived', () => {
    const padded = composeAdoption(
      input({
        proposal: measuring('PROJ-B'),
        answers: answers({ ticketPrefixes: [' PROJ-A ', '', 'PROJ-B'] }),
      }),
    );
    if (isAdoptionRefusal(padded)) throw new Error(padded.detail);
    expect(valueOf(padded, 'Ticket prefixes')).toBe('PROJ-A, PROJ-B');

    const blank = composeAdoption(input({ answers: answers({ ticketPrefixes: ['', '  '] }) }));
    if (isAdoptionRefusal(blank)) throw new Error(blank.detail);
    expect(blank.keys.map((k) => k.key)).not.toContain('Ticket prefixes');
  });

  it('writes a list a person supplied where the probe measured nothing', () => {
    // The proposal seeds the question and does not gate the answer: a repository
    // whose subjects reference no ticket at all still has Jira projects, and a
    // person who names them is the authority the measurement stands in for.
    const result = composeAdoption(input({ answers: answers({ ticketPrefixes: ['PROJ-A'] }) }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(valueOf(result, 'Ticket prefixes')).toBe('PROJ-A');
    expect(result.keys.find((k) => k.key === 'Ticket prefixes')?.evidence).toBe('confirmed');
    expect(result.gaps.filter((g) => g.startsWith('Ticket prefixes'))).toHaveLength(1);
  });

  it('sits beside `Tracker`, which is the key it scopes', () => {
    const result = composeAdoption(
      input({
        proposal: measuring('PROJ-B'),
        answers: answers({ tracker: 'jira', trackerUrl: 'https://acme.atlassian.net', ticketPrefixes: ['PROJ-A', 'PROJ-B'] }),
      }),
    );
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    const names = result.keys.map((k) => k.key);
    expect(names.indexOf('Ticket prefixes')).toBe(names.indexOf('Tracker') + 1);
  });
});

describe('composeAdoption — the CI key', () => {
  it('writes the system the collector named, whatever it is', () => {
    // THE RULE KNOWS NO VENDOR, and the third name below is what proves it: no
    // list here admits it, and it still becomes a key. `ciKey` branched on two
    // vendor names when it was first written and the *domain names no vendor*
    // gate refused it — a rule that knows which systems exist needs editing when
    // the next one arrives.
    for (const named of ['jenkins', 'github-actions', 'buildkite'] as const) {
      const result = composeAdoption(input({ proposal: showing(named) }));
      if (isAdoptionRefusal(result)) throw new Error(result.detail);
      expect(valueOf(result, 'CI')).toBe(named);
      expect(result.keys.find((k) => k.key === 'CI')?.evidence).toBe(`evidence for ${named}`);
      expect(result.gaps).toEqual([]);
    }
  });

  it('writes no key on two signals, and never tie-breaks on the host', () => {
    const result = composeAdoption(input({ proposal: showing('jenkins', 'github-actions') }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(result.keys.map((k) => k.key)).not.toContain('CI');
    expect(result.gaps.at(-1)).toContain('two CI systems left evidence');
    expect(result.gaps.at(-1)).toContain('the git host does not decide');
  });

  it('separates `none` from a reading nobody took', () => {
    const none = composeAdoption(input({ proposal: showing() }));
    if (isAdoptionRefusal(none)) throw new Error(none.detail);
    expect(none.gaps).toEqual(['no CI key written — no CI evidence in the tree']);

    const notRead = composeAdoption(input({ proposal: unread() }));
    if (isAdoptionRefusal(notRead)) throw new Error(notRead.detail);
    expect(notRead.gaps).toEqual(['no CI key written — the CI system was not read']);
  });

  it('reads a proposal that carries no `ci` at all as not read', () => {
    // NOT DEAD CODE. `/plot-adopt` takes a proposal the caller already has, so
    // a client that never asked about CI sends an object with no `ci` field —
    // measured by `adopt.test.ts`'s own wire fixture. Absent and `null` are one
    // answer, and neither may read as *no CI evidence in the tree*.
    const { ci: _dropped, ...withoutCi } = bare();
    const result = composeAdoption(input({ proposal: withoutCi as StackProposal }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(result.gaps).toEqual(['no CI key written — the CI system was not read']);
  });

  it('takes a confirmed answer over every reading', () => {
    const result = composeAdoption(
      input({
        proposal: showing('jenkins', 'github-actions'),
        answers: answers({ ci: 'jenkins' }),
      }),
    );
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(valueOf(result, 'CI')).toBe('jenkins');
    expect(result.gaps).toEqual([]);
  });
});

const lines = (result: { ignoreLines: readonly { line: string }[] }): string[] => result.ignoreLines.map((e) => e.line);
const RUNTIME = ['.plot/state/', '.plot/logs/', '.plot/agents/'];

describe('composeAdoption — the worktree root and its ignore line', () => {
  it('writes no key and no root line where no root was answered, and still the runtime-state lines', () => {
    const result = composeAdoption(input());
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(result.keys.map((k) => k.key)).not.toContain('Worktree root');
    expect(lines(result)).toEqual(RUNTIME);
  });

  it('reads a blank answer as no answer', () => {
    const result = composeAdoption(input({ answers: answers({ worktreeRoot: '  ' }) }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(result.keys.map((k) => k.key)).not.toContain('Worktree root');
    expect(lines(result)).toEqual(RUNTIME);
  });

  it('writes `.worktrees` with the matching ignore line where that root was answered', () => {
    const result = composeAdoption(input({ answers: answers({ worktreeRoot: '.worktrees' }) }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(valueOf(result, 'Worktree root')).toBe('.worktrees');
    expect(lines(result)).toEqual(['.worktrees/', ...RUNTIME]);
    const keys = result.keys.map((k) => k.key);
    expect(keys.indexOf('Worktree root')).toBe(keys.indexOf('People') - 1);
  });

  it('keeps a repository’s own convention and ignores that instead', () => {
    const result = composeAdoption(input({ answers: answers({ worktreeRoot: 'trees/' }) }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(valueOf(result, 'Worktree root')).toBe('trees/');
    expect(lines(result)).toEqual(['trees/', ...RUNTIME]);
  });

  it('writes no root line for a root outside the repository, and still the runtime-state lines', () => {
    const result = composeAdoption(input({ answers: answers({ worktreeRoot: '/srv/desks' }) }));
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(lines(result)).toEqual(RUNTIME);
  });

  it('ignores the runtime directories and none of the project content under `.plot/`', () => {
    expect(RUNTIME_IGNORES.map((e) => e.line)).toEqual(RUNTIME);
    for (const e of RUNTIME_IGNORES) expect(e.comment.length).toBeGreaterThan(0);
  });
});

describe('ignoreAppend', () => {
  const entries = [
    { line: 'a/', comment: ['first'] },
    { line: 'b/', comment: ['second', 'more'] },
  ];

  it('creates the whole block for an absent file, with no leading blank line', () => {
    expect(ignoreAppend(null, entries)).toBe('# first\na/\n\n# second\n# more\nb/\n');
  });

  it('separates the block from a file that ends in a newline by one blank line', () => {
    expect(ignoreAppend('x\n', entries)).toBe('\n# first\na/\n\n# second\n# more\nb/\n');
  });

  it('ends a file that lacks a final newline before the block', () => {
    expect(ignoreAppend('x', [entries[0]!])).toBe('\n\n# first\na/\n');
  });

  it('skips an entry whose line the file already holds as a whole line', () => {
    expect(ignoreAppend('a/\n', entries)).toBe('\n# second\n# more\nb/\n');
    expect(ignoreAppend('# a/\nxa/\n', [entries[0]!])).toBe('\n# first\na/\n');
  });

  it('answers `’’` where every line is present, so a second run appends nothing', () => {
    const once = 'x\n' + ignoreAppend('x\n', entries);
    expect(ignoreAppend(once, entries)).toBe('');
  });

  it('reads an empty file as a file with no lines', () => {
    expect(ignoreAppend('', [entries[0]!])).toBe('# first\na/\n');
  });
});

describe('composeAdoption — the commit style', () => {
  it('records a proposed notation with its count', () => {
    const result = composeAdoption(
      input({
        proposal: proposeStack({
          nodeVersion: 'v24.20.0',
          nodeFloor: 24,
          commitStyleCounts: { colon: 0, dash: 0, conventional: 44 },
          ticketPrefix: '',
          ticketPrefixCount: 0,
          subjectsRead: 80,
          germanWordCount: 0,
          hasHubDoc: true,
                  ciSignals: null,
                  ciHost: '',
                  instanceKeyedCi: '',
                  // AGREEING, which is every healthy repository and what these fixtures
                  // model. It writes no `Main branch` key and no gap line, so the key lists
                  // below are byte-identical to what they were before the question existed.
                  localDefaultBranch: 'main',
                  hostDefaultBranch: 'main',
                  hostDefaultBranchAsked: true,
        }),
      }),
    );
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(valueOf(result, 'Commit style')).toBe('conventional');
    expect(result.keys.find((k) => k.key === 'Commit style')?.evidence).toBe('44 of 80 subjects');
  });

  it('writes no key where no count cleared the rule’s threshold', () => {
    const result = composeAdoption(input());
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    expect(result.keys.map((k) => k.key)).not.toContain('Commit style');
  });
});

describe('ignoreLineFor', () => {
  it('normalises a trailing slash so the line is written once', () => {
    expect(ignoreLineFor('.worktrees')).toBe('.worktrees/');
    expect(ignoreLineFor('.worktrees//')).toBe('.worktrees/');
  });

  it('answers `’’` for an absolute root, which needs no rule', () => {
    expect(ignoreLineFor('/var/plot/desks')).toBe('');
  });
});

describe('composeAdoption — the bb CLI gap', () => {
  const decidedWith = (bbCli: StackProposal['bbCli']) => {
    const result = composeAdoption(
      input({ readings: readings({ gitHost: 'bitbucket' }), proposal: { ...bare(), bbCli } }),
    );
    if (isAdoptionRefusal(result)) throw new Error(result.detail);
    return result;
  };
  const bbGaps = (gaps: readonly string[]) => gaps.filter((g) => /\bbb\b/.test(g));

  it('names the brew install where no bb answers', () => {
    const gaps = bbGaps(decidedWith(proposeBbCli({ bbVersionLine: '', brewPrefix: '/opt/homebrew' })).gaps);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toContain(BB_INSTALL);
  });

  it('names the brew install where another bb answers, with its line', () => {
    const gaps = bbGaps(decidedWith(proposeBbCli({ bbVersionLine: 'bb version 0.6.0 (abc1234)' })).gaps);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toContain('bb version 0.6.0 (abc1234)');
    expect(gaps[0]).toContain(BB_INSTALL);
    expect(gaps[0]).toContain('no brew on PATH');
  });

  it('names the shadowing path and the Homebrew one', () => {
    const gaps = bbGaps(
      decidedWith(
        proposeBbCli({
          bbVersionLine: 'bb 1.0.0',
          bbPaths: ['/Users/x/.local/bin/bb', '/opt/homebrew/bin/bb'],
          brewPrefix: '/opt/homebrew',
        }),
      ).gaps,
    );
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toContain('/Users/x/.local/bin/bb');
    expect(gaps[0]).toContain('/opt/homebrew/bin/bb');
  });

  it('announces nothing for Quatico\'s bb', () => {
    expect(bbGaps(decidedWith(proposeBbCli({ bbVersionLine: 'bb 1.15.1' })).gaps)).toEqual([]);
  });

  it('announces nothing where nobody asked, so a GitHub adoption is unchanged', () => {
    const asked = composeAdoption(input({ proposal: { ...bare(), bbCli: null } }));
    const fromWire = composeAdoption(
      input({ proposal: (({ bbCli: _bbCli, ...rest }) => rest)(bare()) as StackProposal }),
    );
    expect(fromWire).toEqual(asked);
    if (isAdoptionRefusal(asked)) throw new Error(asked.detail);
    expect(bbGaps(asked.gaps)).toEqual([]);
  });
});

describe('the agent commands the board runs', () => {
  const decided = (over: Partial<AdoptionInput>) => {
    const result = composeAdoption(input(over));
    if (isAdoptionRefusal(result)) throw new Error(`refused: ${result.detail}`);
    return result;
  };
  const COMMANDS = ['Idea command', 'Implement command', 'Story command', 'Interrogate command', 'Brief command', 'Verify command', 'Design command'];
  const KEYS = [...COMMANDS, 'Agent settings'];
  const settings = (content: string) => (JSON.parse(content) as { permissions: { allow: string[]; deny: string[] } }).permissions;

  it('writes none of the eight keys and no file where nobody said yes', () => {
    const result = decided({});
    expect(result.keys.filter((k) => KEYS.includes(k.key))).toEqual([]);
    expect(result.files).toEqual([]);
    expect(result.unasked).toEqual([]);
  });

  it('writes all seven commands with their model, --settings from PLOT_AGENT_SETTINGS and acceptEdits, never bypassPermissions', () => {
    const result = decided({ answers: answers({ boardSession: true }) });
    const command = (model: string) =>
      `PLOT_UNATTENDED=1 claude -p --model ${model} \${PLOT_AGENT_SETTINGS:+--settings "$PLOT_AGENT_SETTINGS"} --permission-mode acceptEdits`;
    expect(Object.fromEntries(COMMANDS.map((key) => [key, valueOf(result, key)]))).toEqual({
      'Idea command': command('sonnet'),
      'Implement command': command('opus'),
      'Story command': command('sonnet'),
      'Interrogate command': command('sonnet'),
      'Brief command': command('sonnet'),
      'Verify command': command('opus'),
      'Design command': command('sonnet'),
    });
    expect(valueOf(result, 'Agent settings')).toBe(AGENT_SETTINGS_PATH);
    expect(result.keys.some((k) => k.value.includes('bypassPermissions'))).toBe(false);
  });

  it('writes the three extension keys last, under the note that names no extension', () => {
    const result = decided({ answers: answers({ boardSession: true }) });
    expect(result.keys.slice(-4).map((k) => [k.key, k.note])).toEqual([
      ['Agent settings', undefined],
      ['Brief command', EXTENSION_KEYS_NOTE],
      ['Verify command', undefined],
      ['Design command', undefined],
    ]);
    expect(EXTENSION_KEYS_NOTE).toBe('The keys below are read by an installed extension');
  });

  it('creates the settings file with the marker, the git rules, each script by its path and subcommand, and the deny list', () => {
    const result = decided({ answers: answers({ boardSession: true }) });
    expect(result.files).toEqual([{ path: AGENT_SETTINGS_PATH, content: agentSettingsContent(DIR) }]);
    expect((JSON.parse(result.files[0]!.content) as { env: Record<string, string> }).env).toEqual({ [AGENT_SETTINGS_MARKER.name]: 'plot', PLOT_AGENT_SETTINGS_INSTALL: DIR });
    const { allow, deny } = settings(result.files[0]!.content);
    expect(allow).not.toContain('Bash(git *)');
    expect(allow).not.toContain('Bash(gh *)');
    expect(allow).toContain('Bash(git push *)');
    expect(allow).toEqual(
      expect.arrayContaining([
        `Bash(${DIR}/plot-host.sh pr-merged *)`,
        `Bash(${DIR}/plot-config.sh get *)`,
        `Bash(node ${DIR}/board/plot-ask.mjs spike *)`,
        `Bash(node ${DIR}/board/plot-panel.mjs check *)`,
        `Bash(node ${DIR}/board/plot-panel.mjs reconcile)`,
      ]),
    );
    expect(allow.some((rule) => /plot-host\.sh( \*)?\)$/.test(rule))).toBe(false);
    expect(deny).toEqual(
      expect.arrayContaining([
        'Bash(git push --force*)',
        'Bash(gh api *)',
        'Bash(/*plot-host.sh pr-merge)',
        'Bash(/*plot-host.sh pr-merge *)',
        'Bash(node *plot-ask.mjs merge *)',
        'Bash(node *plot-ask.mjs passkey-remove)',
        'Bash(/*plot-ask.mjs passkey-remove *)',
        'Bash(/*plot-deliver.sh)',
        'Bash(.*plot-release-refs.sh *)',
        'Bash(plot-sprint-release.sh)',
        'Bash(bash *plot-sprint-release.sh *)',
      ]),
    );
  });

  describe('the deny rules refuse a script where a command runs it, and permit a git command that names it', () => {
    const { allow, deny } = agentPermissions(DIR);
    /** Splits a line on `&&`, `||`, `;` and `|`, as Claude Code splits a compound command before it matches each part. */
    const parts = (line: string): string[] => line.split(/&&|\|\||;|\|/).map((part) => part.trim()).filter((part) => part !== '');
    const refused = (line: string): boolean => parts(line).some((part) => deny.some((rule) => ruleMatches(rule, part)));
    const permitted = (line: string): boolean =>
      parts(line).every((part) => allow.some((rule) => ruleMatches(rule, part)) && !deny.some((rule) => ruleMatches(rule, part)));
    const SCRIPTS = [
      'plot-approve.sh', 'plot-approve.mjs', 'plot-approve-command.mjs', 'plot-deliver.sh', 'plot-deliver.mjs',
      'plot-deliver-command.mjs', 'plot-undeliver.sh', 'plot-plan-undeliver.mjs', 'plot-release-gate.sh',
      'plot-release-gate.mjs', 'plot-release-refs.sh', 'plot-sprint-release.sh', 'plot-sprint-release-gate.sh',
      'plot-sprint-release-gate.mjs', 'plot-sprint-state.sh', 'plot-sprint-transition.mjs', 'plot-needs-design.mjs',
      'plot-supersede.mjs', 'plot-story-status.mjs', 'plot-state-receipt.sh', 'plot-state-sync.mjs',
      'plot-push-main.sh', 'plot-released-labels.mjs',
    ];
    const CALLS = [
      'plot-host.sh pr-merge', 'plot-host.sh pr-close', 'plot-ask.mjs merge', 'plot-ask.mjs release-approve',
      'plot-ask.mjs release-finish', 'plot-ask.mjs pr-hold', 'plot-ask.mjs pr-hold-lift',
    ];
    const repoPath = (script: string) => `skills/plot/scripts/${script.endsWith('.mjs') ? 'board/' : ''}${script}`;
    const forms = (call: string): string[] => {
      const [script, ...rest] = call.split(' ');
      const tail = rest.length > 0 ? ` ${rest.join(' ')}` : '';
      const path = `/opt/x/${script!.endsWith('.mjs') ? 'board/' : ''}${script}`;
      return [`${path}${tail}`, `./${script}${tail}`, `../plot/scripts/${script}${tail}`, `${script}${tail}`, `bash ${path}${tail}`, `sh ${path}${tail}`, `node ${path}${tail}`];
    };

    it.each([...SCRIPTS, ...CALLS].flatMap((call) => forms(call).flatMap((form) => [form, `${form} --release 1.0.0 s`])))('refuses %s', (command) => {
      expect(refused(command)).toBe(true);
      expect(refused(`cd /x && ${command}`)).toBe(true);
      expect(permitted(`cd /x && ${command}`)).toBe(false);
    });

    it.each([
      '/opt/x/plot-deliver.sh',
      '../plot/scripts/plot-deliver.sh --release 1.0.0 s',
      'bash /opt/x/plot-push-main.sh',
      'node /opt/x/board/plot-deliver.mjs s',
      'plot-sprint-state.sh',
      '/opt/x/plot-host.sh pr-merge 12',
      'node /opt/x/board/plot-ask.mjs merge 12 abc',
      'cd /x && /opt/x/plot-deliver.sh s',
      'cd /x; node /opt/x/board/plot-ask.mjs merge 12 abc',
      'true || plot-sprint-state.sh',
      'echo y | bash /opt/x/plot-push-main.sh',
    ])('refuses the named call %s', (command) => {
      expect(refused(command)).toBe(true);
    });

    it.each(
      SCRIPTS.flatMap((script) => [
        `git add ${repoPath(script)}`,
        `git diff -- ${repoPath(script)}`,
        `git log -- ${repoPath(script)}`,
        `git show HEAD:${repoPath(script)}`,
        `git commit -m "fix ${script}"`,
      ]),
    )('permits %s', (command) => {
      expect(permitted(command)).toBe(true);
    });

    it.each([
      'git add skills/plot/scripts/plot-deliver.sh',
      'git diff -- skills/plot/scripts/plot-approve.sh',
      'git commit -m "fix plot-host.sh pr-merge quoting"',
      'git commit -m "plot-ask.mjs merge refuses a held PR"',
    ])('permits the named command %s', (command) => {
      expect(permitted(command)).toBe(true);
    });

    it('refuses pr-merge and not pr-merged', () => {
      expect(refused('/opt/x/plot-host.sh pr-merge 12')).toBe(true);
      expect(refused('/opt/x/plot-host.sh pr-merged 12')).toBe(false);
      expect(refused(`${DIR}/plot-host.sh pr-merged 12`)).toBe(false);
      expect(permitted(`${DIR}/plot-host.sh pr-merged 12`)).toBe(true);
    });

    it('matches a whole command, reads `*` as any run of characters, and matches nothing for a rule that is not Bash(…)', () => {
      expect(ruleMatches('Bash(git add *)', 'git add a.ts')).toBe(true);
      expect(ruleMatches('Bash(git add *)', 'sudo git add a.ts')).toBe(false);
      expect(ruleMatches('Bash(a.b)', 'axb')).toBe(false);
      expect(ruleMatches('Read(*)', 'git add a.ts')).toBe(false);
    });

    it('starts no deny rule with a wildcard', () => {
      for (const rule of deny) expect(rule).not.toMatch(/^Bash\(\*/);
    });
  });

  it('starts no allow rule with a wildcard: each script rule names the install path', () => {
    const { allow } = settings(agentSettingsContent(DIR));
    for (const rule of allow) expect(rule).not.toMatch(/^Bash\((node )?\*/);
    for (const rule of allow.filter((r) => r.includes('plot-'))) expect(rule.startsWith(`Bash(${DIR}/`) || rule.startsWith(`Bash(node ${DIR}/`)).toBe(true);
  });

  it('writes no file and names the gap where the scripts directory is not known', () => {
    const result = decided({ answers: answers({ boardSession: true }), agent: { scriptsDir: '', settings: null } });
    expect(result.files).toEqual([]);
    expect(result.gaps).toContain(`Agent settings: ${AGENT_SETTINGS_PATH} not written — the directory of Plot's scripts is not known`);
  });

  /** The file #4333's `/plot-init` wrote, which carries no marker. */
  const unmarked = readFileSync(new URL('./fixtures/agent-settings-4333.json', import.meta.url), 'utf8');

  it('reads a settings file by what it holds', () => {
    const other = '/opt/plot/3.2.0/skills/plot/scripts';
    expect(agentSettingsKind(agentSettingsContent(DIR), DIR)).toBe('current');
    expect(agentSettingsKind(agentSettingsContent(other), DIR)).toBe('plot');
    expect(agentSettingsKind(JSON.stringify(JSON.parse(agentSettingsContent(DIR))), DIR)).toBe('plot');
    const edited = JSON.parse(agentSettingsContent(DIR)) as { permissions: { allow: string[] } };
    edited.permissions.allow.push('Bash(make test)');
    expect(agentSettingsKind(JSON.stringify(edited), DIR)).toBe('plot');
    expect(agentSettingsKind(unmarked, DIR)).toBe('person');
    expect(agentSettingsKind(`{"env":{"${AGENT_SETTINGS_MARKER.name}":"mine"}}`, DIR)).toBe('person');
    expect(agentSettingsKind('{"marker":"mine"}', DIR)).toBe('person');
    expect(agentSettingsKind('null', DIR)).toBe('person');
    expect(agentSettingsKind('{ not json', DIR)).toBe('unreadable');
    expect(agentSettingsKind('', DIR)).toBe('unreadable');
  });

  it('reads the install a file Plot wrote records, and none from any other file', () => {
    expect(agentSettingsInstall(agentSettingsContent(DIR))).toBe(DIR);
    expect(agentSettingsInstall(unmarked)).toBeNull();
    expect(agentSettingsInstall('{ not json')).toBeNull();
    expect(agentSettingsInstall(`{"env":{"${AGENT_SETTINGS_MARKER.name}":"plot"}}`)).toBeNull();
    expect(agentSettingsInstall(`{"env":{"${AGENT_SETTINGS_MARKER.name}":"plot","PLOT_AGENT_SETTINGS_INSTALL":7}}`)).toBeNull();
  });

  it('blocks a session only where the recorded install no longer exists', () => {
    expect(agentSettingsBlock({ install: DIR, installExists: false })).toBe(AGENT_SETTINGS_STALE_REASON);
    expect(agentSettingsBlock({ install: DIR, installExists: true })).toBe('');
    expect(agentSettingsBlock({ install: null, installExists: false })).toBe('');
  });

  it('disables an available action with the reason, and leaves every other one as it is', () => {
    const gone = { install: DIR, installExists: false };
    expect(agentSessionAvailability({ available: true, reason: '' }, gone)).toEqual({ available: false, reason: AGENT_SETTINGS_STALE_REASON });
    expect(agentSessionAvailability({ available: false, reason: 'bound to a public interface' }, gone)).toEqual({ available: false, reason: 'bound to a public interface' });
    expect(agentSessionAvailability({ available: true, reason: '' }, { install: DIR, installExists: true })).toEqual({ available: true, reason: '' });
    expect(agentSessionAvailability({ available: true, reason: '', extra: 1 }, gone)).toEqual({ available: false, reason: AGENT_SETTINGS_STALE_REASON, extra: 1 });
  });

  it('rewrites a file Plot wrote for another install, naming the text it replaces', () => {
    const old = agentSettingsContent('/opt/plot/3.0.0/skills/plot/scripts');
    const result = decided({ answers: answers({ boardSession: true }), agent: { scriptsDir: DIR, settings: old } });
    expect(result.files).toEqual([{ path: AGENT_SETTINGS_PATH, content: agentSettingsContent(DIR), replaces: old }]);
    expect(result.gaps.some((g) => g.startsWith('Agent settings:'))).toBe(false);
  });

  it('writes nothing and says nothing where the file holds the current rules', () => {
    const result = decided({ answers: answers({ boardSession: true }), agent: { scriptsDir: DIR, settings: agentSettingsContent(DIR) } });
    expect(result.files).toEqual([]);
    expect(result.gaps.some((g) => g.startsWith('Agent settings:'))).toBe(false);
  });

  it("keeps a person's settings file, the unmarked #4333 file included, and names it in the gaps", () => {
    for (const text of ['{"marker":"mine"}\n', unmarked]) {
      const result = decided({ answers: answers({ boardSession: true }), agent: { scriptsDir: DIR, settings: text } });
      expect(result.files).toEqual([]);
      expect(valueOf(result, 'Idea command')).toBeDefined();
      expect(result.gaps).toContain(
        `Agent settings: ${AGENT_SETTINGS_PATH} exists, carries no ${AGENT_SETTINGS_MARKER.name} marker, and is kept — check that its permissions admit the git commands, the gh reads and Plot's scripts by their path`,
      );
    }
  });

  it('keeps a settings file that does not parse and names it in the gaps', () => {
    const result = decided({ answers: answers({ boardSession: true }), agent: { scriptsDir: DIR, settings: '{ not json' } });
    expect(result.files).toEqual([]);
    expect(result.gaps.some((g) => g.startsWith(`Agent settings: ${AGENT_SETTINGS_PATH} exists, does not parse as JSON, and is kept`))).toBe(true);
  });

  it('asks nothing unattended: no key, no file, and the PLOT-UNASKED line, even beside a yes', () => {
    const result = decided({ unattended: true, answers: answers({ boardSession: true }) });
    expect(result.keys.filter((k) => KEYS.includes(k.key))).toEqual([]);
    expect(result.files).toEqual([]);
    expect(result.unasked).toContain(BOARD_SESSION_UNASKED);
    expect(BOARD_SESSION_UNASKED).toBe(
      "PLOT-UNASKED: May the board start a Claude Code session? — refused — a session runs commands on the operator's machine; no Idea, Implement, Story, Interrogate, Brief, Verify or Design command written, declare them in ## Plot Config",
    );
  });
});
