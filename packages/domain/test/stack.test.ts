import { describe, expect, it } from 'vitest';
import {
  GERMAN_WORDS,
  STYLE_SUBJECTS,
  TICKET_OCCURRENCES,
  fromSignals,
  isProposal,
  isQuestion,
  nodeMajor,
  nodeVersion,
  proposeCi,
  proposeCiInstance,
  proposeCommitStyle,
  proposeLanguage,
  proposeNode,
  proposeStack,
  proposeTicket,
  type CommitStyleCounts,
  type Signal,
  type StackReadings,
  proposeDefaultBranch,
  BB_INSTALL,
  bbLineIsOther,
  proposeBbCli,
} from '../src/rules/stack.ts';

const counts = (over: Partial<CommitStyleCounts> = {}): CommitStyleCounts => ({
  colon: 0,
  dash: 0,
  conventional: 0,
  ...over,
});

const readings = (over: Partial<StackReadings> = {}): StackReadings => ({
  nodeVersion: 'v24.20.0',
  nodeFloor: 24,
  commitStyleCounts: counts(),
  ticketPrefix: '',
  ticketPrefixCount: 0,
  subjectsRead: 30,
  germanWordCount: 0,
  hasHubDoc: false,
  ciSignals: null,
  ciHost: '',
  instanceKeyedCi: '',
  // UNVERIFIED BY DEFAULT, because that is what a probe reporting nothing maps
  // to. Defaulting to an agreeing pair would have every unrelated case assert a
  // match nobody measured, and the three states are asserted deliberately below.
  localDefaultBranch: 'main',
  hostDefaultBranch: '',
  hostDefaultBranchAsked: false,
  ...over,
});

describe('nodeMajor', () => {
  it('reads the major from what `node --version` prints', () => {
    expect(nodeMajor('v24.20.0')).toBe(24);
    expect(nodeMajor('  v20.11.1\n')).toBe(20);
  });

  it('reads a bare major', () => {
    expect(nodeMajor('24')).toBe(24);
  });

  it('answers nothing for a string that names no version', () => {
    // The reassuring direction is a machine reported as supported that nobody
    // checked, so anything unparseable must answer `null` rather than a number.
    expect(nodeMajor('')).toBeNull();
    expect(nodeMajor('node 24')).toBeNull();
    expect(nodeMajor('v')).toBeNull();
  });
});

describe('nodeVersion', () => {
  it('reads major, minor and patch', () => {
    expect(nodeVersion('v22.18.0')).toEqual([22, 18, 0]);
    expect(nodeVersion('  v26.13.1\n')).toEqual([26, 13, 1]);
  });

  it('reads a missing minor or patch as 0', () => {
    expect(nodeVersion('22.18')).toEqual([22, 18, 0]);
    expect(nodeVersion('24')).toEqual([24, 0, 0]);
  });

  it('answers nothing for a string that names no version', () => {
    expect(nodeVersion('')).toBeNull();
    expect(nodeVersion('node 24')).toBeNull();
    expect(nodeVersion('v')).toBeNull();
    expect(nodeVersion('v22.x.1')).toBeNull();
  });
});

describe('proposeNode against the shipped floor', () => {
  const shipped = '22.18.0';

  it('refuses a pin of 20 on Node 20 and names 22.18', () => {
    const p = proposeNode({ nodeVersion: 'v20.19.5', nodeFloor: 20, nodeShippedFloor: shipped });
    expect(p.supported).toBe(false);
    expect(p.shippedFloor).toBe('22.18.0');
    expect(p.floor).toBe(20);
  });

  it('refuses Node 22.5, whose major alone clears the floor', () => {
    expect(proposeNode({ nodeVersion: 'v22.5.0', nodeFloor: 20, nodeShippedFloor: shipped }).supported)
      .toBe(false);
    expect(proposeNode({ nodeVersion: 'v22.5.0', nodeFloor: null, nodeShippedFloor: shipped }).supported)
      .toBe(false);
  });

  it('compares field by field, so 22.9 sits below 22.18', () => {
    expect(proposeNode({ nodeVersion: 'v22.9.0', nodeFloor: 20, nodeShippedFloor: shipped }).supported)
      .toBe(false);
    expect(proposeNode({ nodeVersion: 'v22.17.9', nodeFloor: 20, nodeShippedFloor: shipped }).supported)
      .toBe(false);
  });

  it('supports Node 22.18 against a pin of 20, with or without a patch', () => {
    expect(proposeNode({ nodeVersion: 'v22.18.0', nodeFloor: 20, nodeShippedFloor: shipped }).supported)
      .toBe(true);
    expect(proposeNode({ nodeVersion: '22.18', nodeFloor: 20, nodeShippedFloor: shipped }).supported)
      .toBe(true);
    expect(proposeNode({ nodeVersion: 'v22.18.0', nodeFloor: 20, nodeShippedFloor: '22.18' }).supported)
      .toBe(true);
  });

  it('supports Node 26 against a pin of 26', () => {
    expect(proposeNode({ nodeVersion: 'v26.13.1', nodeFloor: 26, nodeShippedFloor: shipped }).supported)
      .toBe(true);
  });

  it('adds the shipped floor to the pin rather than overriding it', () => {
    expect(proposeNode({ nodeVersion: 'v22.18.0', nodeFloor: 26, nodeShippedFloor: shipped }).supported)
      .toBe(false);
  });

  it('answers as before where no shipped floor is reported', () => {
    const p = proposeNode({ nodeVersion: 'v20.19.5', nodeFloor: 20 });
    expect(p.supported).toBe(true);
    expect(p.shippedFloor).toBeNull();
  });

  it('cannot verify an unreadable version or an unreadable shipped floor', () => {
    expect(proposeNode({ nodeVersion: '', nodeFloor: 20, nodeShippedFloor: shipped }).supported).toBeNull();
    expect(proposeNode({ nodeVersion: 'node 24', nodeFloor: 20, nodeShippedFloor: shipped }).supported)
      .toBeNull();
    expect(proposeNode({ nodeVersion: 'v26.0.0', nodeFloor: 26, nodeShippedFloor: 'garbage' }).supported)
      .toBeNull();
  });
});

describe('proposeNode', () => {
  it('supports a major at or above the pinned floor', () => {
    expect(proposeNode({ nodeVersion: 'v24.20.0', nodeFloor: 24 }).supported).toBe(true);
    expect(proposeNode({ nodeVersion: 'v26.0.0', nodeFloor: 24 }).supported).toBe(true);
  });

  it('refuses a major below the floor', () => {
    expect(proposeNode({ nodeVersion: 'v20.11.1', nodeFloor: 24 }).supported).toBe(false);
  });

  it('carries the major and the floor it judged against', () => {
    const p = proposeNode({ nodeVersion: 'v20.11.1', nodeFloor: 24 });
    expect(p.major).toBe(20);
    expect(p.floor).toBe(24);
  });

  it('cannot verify without a node', () => {
    // Neither of the answers it might have had. `plot-board-probe.sh` already
    // takes this shape for auth: an unreadable reading is never a green light.
    expect(proposeNode({ nodeVersion: '', nodeFloor: 24 }).supported).toBeNull();
  });

  it('cannot verify without a pinned floor', () => {
    // A repository pinning nothing is the case a literal would have hidden: the
    // old probe answered `true` against a 20 nobody wrote down.
    const p = proposeNode({ nodeVersion: 'v24.20.0', nodeFloor: null });
    expect(p.supported).toBeNull();
    expect(p.floor).toBeNull();
  });

  it('takes the floor from the reading and never from a literal', () => {
    // The whole point of the field: one answer where the estate had three.
    expect(proposeNode({ nodeVersion: 'v20.0.0', nodeFloor: 20 }).supported).toBe(true);
    expect(proposeNode({ nodeVersion: 'v20.0.0', nodeFloor: 24 }).supported).toBe(false);
  });
});

describe('proposeCommitStyle', () => {
  it('proposes a notation once it clears the threshold', () => {
    expect(proposeCommitStyle(counts({ colon: STYLE_SUBJECTS }), 30).style).toBe('arlo-colon');
    expect(proposeCommitStyle(counts({ dash: STYLE_SUBJECTS }), 30).style).toBe('arlo-dash');
    expect(proposeCommitStyle(counts({ conventional: STYLE_SUBJECTS }), 30).style)
      .toBe('conventional');
  });

  it('proposes nothing on one matching subject', () => {
    // One commit is not a pattern, and a proposal the user must notice and undo
    // is what makes people distrust the whole probe.
    expect(proposeCommitStyle(counts({ colon: 1, dash: 1, conventional: 1 }), 30).style)
      .toBeNull();
  });

  it('carries the count and the sample size as its evidence', () => {
    const p = proposeCommitStyle(counts({ conventional: 12 }), 30);
    expect(p.matched).toBe(12);
    expect(p.outOf).toBe(30);
  });

  it('reports no evidence where it proposes nothing', () => {
    const p = proposeCommitStyle(counts({ colon: 1 }), 30);
    expect(p.matched).toBe(0);
    expect(p.outOf).toBe(30);
  });

  it('prefers conventional where both it and the colon form clear the bar', () => {
    // `feat: a thing` is conventional first; a repository writing both is
    // writing conventional commits with the occasional `F:`.
    expect(proposeCommitStyle(counts({ colon: 5, conventional: 5 }), 30).style)
      .toBe('conventional');
  });

  it('prefers the colon form where it outnumbers conventional', () => {
    expect(proposeCommitStyle(counts({ colon: 9, conventional: 3 }), 30).style)
      .toBe('arlo-colon');
  });

  it('reaches the dash form only when neither other clears the bar', () => {
    expect(proposeCommitStyle(counts({ colon: 1, conventional: 1, dash: 8 }), 30).style)
      .toBe('arlo-dash');
  });
});

describe('proposeTicket', () => {
  it('proposes a prefix that recurs', () => {
    const p = proposeTicket('QUACDS', TICKET_OCCURRENCES, 80);
    expect(p.prefix).toBe('QUACDS');
    expect(p.matched).toBe(TICKET_OCCURRENCES);
    expect(p.outOf).toBe(80);
  });

  it('proposes nothing on a single occurrence', () => {
    expect(proposeTicket('ONEOFF', 1, 80).prefix).toBeNull();
  });

  it('proposes nothing where the probe found no prefix at all', () => {
    // Absence still proves nothing in the other direction: the skills ask about
    // the tracker rather than proposing none.
    expect(proposeTicket('', 0, 80).prefix).toBeNull();
  });

  it('keeps the sample size even where it proposes nothing', () => {
    expect(proposeTicket('', 0, 80).outOf).toBe(80);
  });
});

describe('proposeLanguage', () => {
  it('proposes German once the sample carries enough German words', () => {
    const p = proposeLanguage(GERMAN_WORDS, true);
    expect(p.language).toBe('de');
    expect(p.germanWords).toBe(GERMAN_WORDS);
  });

  it('proposes English below the threshold', () => {
    expect(proposeLanguage(GERMAN_WORDS - 1, true).language).toBe('en');
  });

  it('proposes nothing where there was no hub doc to read', () => {
    // Not the same answer as English: a confident `en` there would be a reading
    // nobody took.
    const p = proposeLanguage(0, false);
    expect(p.language).toBeNull();
    expect(p.germanWords).toBe(0);
  });
});

describe('fromSignals', () => {
  const signal = (
    proposes: 'a' | 'b' | 'c',
    present: boolean,
  ): Signal<'a' | 'b' | 'c'> => ({ proposes, evidence: `evidence for ${proposes}`, present });

  it('proposes what a lone present signal proposes, with its evidence', () => {
    const answer = fromSignals([signal('a', true), signal('b', false)]);
    expect(answer.answer).toBe('propose');
    expect(isProposal(answer)).toBe(true);
    if (!isProposal(answer)) throw new Error('unreachable');
    expect(answer.proposed).toBe('a');
    expect(answer.evidence).toBe('evidence for a');
  });

  it('asks rather than tie-breaking when two signals are present', () => {
    // The rule the plan exists to make assertable. The rejected design ranked
    // the signals and picked one, which is silently wrong for every repository
    // whose two signals disagree.
    const answer = fromSignals([signal('a', true), signal('b', true)]);
    expect(answer.answer).toBe('ask');
    expect(isQuestion(answer)).toBe(true);
    expect(isProposal(answer)).toBe(false);
  });

  it('names every present signal in the question', () => {
    // A question that says only *two signals disagree* leaves the person doing
    // the probe's work again. The evidence is what makes it answerable.
    const answer = fromSignals([signal('a', true), signal('b', false), signal('c', true)]);
    if (!isQuestion(answer)) throw new Error('expected a question');
    expect(answer.found).toEqual(['evidence for a', 'evidence for c']);
  });

  it('carries no proposed word on a question', () => {
    // THE POINT OF THE UNION. `jenkins` plus `uncertain: true` invites a caller
    // to read the first half; there is no first half to read here.
    const answer = fromSignals([signal('a', true), signal('b', true)]);
    expect(Object.hasOwn(answer, 'proposed')).toBe(false);
    expect(Object.hasOwn(answer, 'evidence')).toBe(false);
  });

  it('is silent where no signal is present', () => {
    // Not a proposal of the absent word, and not a question either. There is
    // nothing to ask about.
    expect(fromSignals([signal('a', false), signal('b', false)]).answer).toBe('silent');
    expect(fromSignals<'a'>([]).answer).toBe('silent');
  });

  it('carries no found list on a silence', () => {
    const answer = fromSignals([signal('a', false)]);
    expect(isQuestion(answer)).toBe(false);
    expect(isProposal(answer)).toBe(false);
  });
});

describe('proposeCi', () => {
  // THE VENDOR NAMES ARRIVE AS VALUES. The collector knows a `Jenkinsfile` when
  // it sees one; the rule counts how many signals are present. That is why the
  // third name below needs no edit to the rule — the same property
  // `adoption.ts` holds for the key it writes, one layer earlier.
  const ci = (jenkinsfile: boolean, ghWorkflows: boolean) => [
    { proposes: 'jenkins', evidence: 'a `Jenkinsfile`', present: jenkinsfile },
    { proposes: 'github-actions', evidence: '`.github/workflows/`', present: ghWorkflows },
  ];

  it('proposes the lone signal, with its evidence', () => {
    const answer = proposeCi(ci(true, false));
    if (!isProposal(answer)) throw new Error('expected a proposal');
    expect(answer.proposed).toBe('jenkins');
    expect(answer.evidence).toBe('a `Jenkinsfile`');
  });

  it('proposes whichever signal is the lone one', () => {
    const answer = proposeCi(ci(false, true));
    if (!isProposal(answer)) throw new Error('expected a proposal');
    expect(answer.proposed).toBe('github-actions');
    expect(answer.evidence).toBe('`.github/workflows/`');
  });

  it('asks, naming both, where the tree shows both', () => {
    // A team on GitHub running Jenkins is this sprint's own user, and a
    // silently wrong `CI:` sends every build-status lookup to the wrong system.
    const answer = proposeCi(ci(true, true));
    if (!isQuestion(answer)) throw new Error('expected a question');
    expect(answer.found).toEqual(['a `Jenkinsfile`', '`.github/workflows/`']);
  });

  it('is silent where the tree shows neither', () => {
    // `none` is a reading, not a key: adoption writes nothing rather than
    // recording a `CI: none` the repository never chose.
    expect(proposeCi(ci(false, false)).answer).toBe('silent');
  });

  it('knows no vendor — a system it has never heard of proposes itself', () => {
    // The rule holds no list. A collector that learns to spot a `.buildkite/`
    // directory adds one entry and this file does not change, which is what
    // `The domain names no vendor` gates and what `ciKey`'s own comment asks
    // for one layer along.
    const answer = proposeCi([
      { proposes: 'buildkite', evidence: '`.buildkite/`', present: true },
      { proposes: 'jenkins', evidence: 'a `Jenkinsfile`', present: false },
    ]);
    if (!isProposal(answer)) throw new Error('expected a proposal');
    expect(answer.proposed).toBe('buildkite');
  });
});

describe('proposeCiInstance', () => {
  it('proposes the measured slug and asks only the container path', () => {
    // The slug is measurable and the path is not: `quaweb/continuous-build` is
    // a fact about the Jenkins job tree, and reading it would need credentials
    // adoption does not have.
    const p = proposeCiInstance('jenkins.example.com', true);
    expect(p.slug).toBe('jenkins.example.com');
    expect(p.ask).toBe('path');
  });

  it('writes the slug alone when the path goes unanswered', () => {
    // `plot-host.sh:566` lists at the root scope for a bare-host instance —
    // wrong but visible, which beats a connector refusing invisibly.
    expect(proposeCiInstance('jenkins.example.dev', true).key).toBe('jenkins.example.dev');
  });

  it('asks for both where the repository names no Jenkins', () => {
    // The normal case, not the edge one: a `Jenkinsfile` says Jenkins builds
    // this without saying which Jenkins.
    const p = proposeCiInstance('', true);
    expect(p.slug).toBeNull();
    expect(p.ask).toBe('both');
  });

  it('writes no key where the slug went unanswered', () => {
    // NEVER A DEFAULT. An invented slug answers `NOT reachable`, which a reader
    // cannot tell from a Jenkins that is down.
    expect(proposeCiInstance('', true).key).toBeNull();
  });

  it('reads whitespace as no slug at all', () => {
    const p = proposeCiInstance('   ', true);
    expect(p.slug).toBeNull();
    expect(p.ask).toBe('both');
  });

  it('asks nothing where the CI is not Jenkins', () => {
    // A GitHub Actions repository is not missing this key, so it is not asked
    // — and a host named in its docs is still not its question.
    const p = proposeCiInstance('jenkins.example.dev', false);
    expect(p.slug).toBeNull();
    expect(p.ask).toBe('none');
    expect(p.key).toBeNull();
  });
});

describe('proposeDefaultBranch — the three states, and the third is the point', () => {
  it('proposes nothing where the host and the clone agree', () => {
    // EVERY HEALTHY REPOSITORY, this one included. A rule that erred toward
    // proposing would put a new key into every adoption there is.
    expect(proposeDefaultBranch('main', 'main', true)).toEqual({
      state: 'agree',
      branch: 'main',
    });
  });

  it('proposes the key naming BOTH values where they differ', () => {
    // THE REPORTED CASE: a GitHub default moved to `develop` while
    // `origin/HEAD` kept `main`. The host wins because it owns the fact, and
    // both values travel because an operator told only *use develop* cannot
    // tell a moved default from a tool that misread the repository.
    expect(proposeDefaultBranch('main', 'develop', true)).toEqual({
      state: 'differs',
      host: 'develop',
      local: 'main',
    });
  });

  it('answers unverified where the host was not asked, rather than agreement', () => {
    // NO HOST, NO ADAPTER, A NON-ZERO EXIT: the probe reports `unknown` for all
    // of them. Reading that as agreement is the failure the plan names —
    // silence reads as confirmation, and nobody investigates a green light.
    expect(proposeDefaultBranch('main', '', false)).toEqual({
      state: 'unverified',
      local: 'main',
    });
  });

  it('does NOT read an empty host answer as a disagreement', () => {
    // THE CASE A VALUE-ONLY READER GETS WRONG. `'' !== 'main'` is true, so a
    // rule comparing the strings alone answers `differs` and proposes
    // `Main branch: ` with no value. The status is tested first.
    expect(proposeDefaultBranch('main', '', true).state).toBe('unverified');
    // And a host that answered only whitespace answered nothing.
    expect(proposeDefaultBranch('main', '   ', true).state).toBe('unverified');
  });

  it('ignores surrounding whitespace on either reading', () => {
    // A shell capture can carry a trailing newline; two spellings of one branch
    // are not a disagreement.
    expect(proposeDefaultBranch(' main ', 'main\n', true).state).toBe('agree');
  });

  it('carries the host value even where the clone could name no branch', () => {
    // An empty LOCAL reading is possible — a repository with no `origin/HEAD`
    // and a detached HEAD — and it still differs from a host that answered.
    expect(proposeDefaultBranch('', 'develop', true)).toEqual({
      state: 'differs',
      host: 'develop',
      local: '',
    });
  });
});

describe('proposeStack', () => {
  it('carries the default-branch answer, read from the status and not the string', () => {
    // THE COMPOSITION, asserted where the other four already are: a reading
    // pair that disagrees reaches the caller as a proposal rather than being
    // computed twice by two skills.
    expect(proposeStack(readings({
      localDefaultBranch: 'main',
      hostDefaultBranch: 'develop',
      hostDefaultBranchAsked: true,
    })).defaultBranch).toEqual({ state: 'differs', host: 'develop', local: 'main' });
    // The base readings leave the host unasked, which must not read as a match.
    expect(proposeStack(readings()).defaultBranch.state).toBe('unverified');
  });

  it('answers all four questions from one set of readings', () => {
    const p = proposeStack(readings({
      nodeVersion: 'v24.20.0',
      nodeFloor: 24,
      commitStyleCounts: counts({ conventional: 18 }),
      ticketPrefix: 'QUACDS',
      ticketPrefixCount: 38,
      subjectsRead: 80,
      germanWordCount: 7,
      hasHubDoc: true,
    }));
    expect(p.node.supported).toBe(true);
    expect(p.commitStyle.style).toBe('conventional');
    expect(p.ticket.prefix).toBe('QUACDS');
    expect(p.language.language).toBe('de');
  });

  it('answers the CI question where the readings carried the signals', () => {
    const p = proposeStack(readings({
      ciSignals: [{ proposes: 'jenkins', evidence: 'a `Jenkinsfile`', present: true }],
    }));
    if (p.ci === null || !isProposal(p.ci)) throw new Error('expected a proposal');
    expect(p.ci.proposed).toBe('jenkins');
  });

  it('leaves the CI question unanswered where the collector did not look', () => {
    // `null` IS NOT SILENCE. A collector that never reported `ci_signals` did
    // not look; one reporting signals that are all absent looked and found
    // nothing. Only the second licenses writing no `CI:` key on the
    // repository's behalf.
    expect(proposeStack(readings({ ciSignals: null })).ci).toBeNull();
    expect(proposeStack(readings({
      ciSignals: [{ proposes: 'jenkins', evidence: 'a `Jenkinsfile`', present: false }],
    })).ci).toEqual({ answer: 'silent' });
  });

  it('asks for the instance path where one signal proposes the keyed CI', () => {
    // THE WIRE, ASSERTED. `proposeCiInstance` took a literal `false` from
    // 2026-09-08 until the CI answer arrived, so every branch of it was
    // reachable only by calling it directly. This is the composition.
    const p = proposeStack(readings({
      ciSignals: [{ proposes: 'jenkins', evidence: 'a `Jenkinsfile`', present: true }],
      ciHost: 'ci.example.dev',
      instanceKeyedCi: 'jenkins',
    }));
    expect(p.ciInstance.ask).toBe('path');
    expect(p.ciInstance.slug).toBe('ci.example.dev');
  });

  it('asks for no instance while two signals leave the CI question open', () => {
    // A QUESTION IS NOT A PROPOSAL. `SignalQuestion` carries no proposed word,
    // so there is nothing for the instance rule to match and nothing is asked
    // until a person has said which CI runs the repository — the property
    // `proposeCiInstance`'s header states, held here by the type.
    const p = proposeStack(readings({
      ciSignals: [
        { proposes: 'jenkins', evidence: 'a `Jenkinsfile`', present: true },
        { proposes: 'github-actions', evidence: '`.github/workflows`', present: true },
      ],
      ciHost: 'ci.example.dev',
      instanceKeyedCi: 'jenkins',
    }));
    expect(p.ciInstance.ask).toBe('none');
    expect(p.ciInstance.slug).toBeNull();
  });

  it('asks for no instance where the proposed CI is not the keyed one', () => {
    const p = proposeStack(readings({
      ciSignals: [{ proposes: 'github-actions', evidence: '`.github/workflows`', present: true }],
      ciHost: 'ci.example.dev',
      instanceKeyedCi: 'jenkins',
    }));
    expect(p.ciInstance.ask).toBe('none');
  });

  it('proposes nothing from a repository that shows nothing', () => {
    const p = proposeStack(readings({ nodeVersion: '', nodeFloor: null, subjectsRead: 0 }));
    expect(p.node.supported).toBeNull();
    expect(p.commitStyle.style).toBeNull();
    expect(p.ticket.prefix).toBeNull();
    expect(p.language.language).toBeNull();
  });

  it('proposes a branch-name ticket prefix under the same threshold', () => {
    const p = proposeStack(readings({
      branchTicketPrefix: 'QUACDS',
      branchTicketPrefixCount: 2,
      branchesRead: 40,
    }));
    expect(p.branchTicket).toEqual({ prefix: 'QUACDS', matched: 2, outOf: 40 });
    // The subject population is untouched by the branch one.
    expect(p.ticket.prefix).toBeNull();
    // One branch is no scheme, and readings with no branch names propose none.
    expect(proposeStack(readings({
      branchTicketPrefix: 'QUACDS',
      branchTicketPrefixCount: 1,
      branchesRead: 40,
    })).branchTicket.prefix).toBeNull();
    expect(proposeStack(readings()).branchTicket).toEqual({ prefix: null, matched: 0, outOf: 0 });
  });

  it('reads the ticket count from its own field, not the style counts', () => {
    // Two readings over one sample, and pairing the wrong count with the wrong
    // proposal is exactly the mistake a single collector-side `if` chain hid.
    const p = proposeStack(readings({
      commitStyleCounts: counts({ colon: 9 }),
      ticketPrefix: 'ABC',
      ticketPrefixCount: 4,
      subjectsRead: 30,
    }));
    expect(p.commitStyle.matched).toBe(9);
    expect(p.ticket.matched).toBe(4);
  });
});

describe('proposeBbCli — which bb answers', () => {
  const brew = '/opt/homebrew';
  const asked = (bbVersionLine: string, bbPaths: string[] = [], brewPrefix = brew) =>
    proposeBbCli({ bbVersionLine, bbPaths, brewPrefix });

  it('answers quatico for the 1.13.0+ line, which names quatico-bb in parentheses', () => {
    expect(asked('bb 1.15.1 (quatico-bb — brew install quatico-solutions/tap/quatico-bb)')).toEqual({
      state: 'quatico',
      version: '1.15.1',
    });
  });

  it('answers quatico for the 1.12.x line, which carries no quatico-bb word', () => {
    expect(asked('bb 1.12.0')).toEqual({ state: 'quatico', version: '1.12.0' });
  });

  it('answers quatico with an empty version for a line that names none', () => {
    expect(asked('bb')).toEqual({ state: 'quatico', version: '' });
  });

  it('answers other for craftamap/bb, whose line names a git sha', () => {
    expect(asked('bb version 0.6.0 (abc1234)')).toEqual({
      state: 'other',
      line: 'bb version 0.6.0 (abc1234)',
      install: BB_INSTALL,
      brew: true,
    });
  });

  it('answers absent for an empty line', () => {
    expect(asked('')).toEqual({ state: 'absent', install: BB_INSTALL, brew: true });
  });

  it('names the formula and the tap, and says no brew answered, where brew is absent', () => {
    expect(asked('', [], '')).toEqual({ state: 'absent', install: BB_INSTALL, brew: false });
    expect(BB_INSTALL).toBe('brew install quatico-solutions/tap/quatico-bb');
  });

  it('answers shadowed where a non-Homebrew bb comes before the Homebrew one', () => {
    expect(asked('bb 1.0.0', ['/Users/x/.local/bin/bb', '/opt/homebrew/bin/bb'])).toEqual({
      state: 'shadowed',
      first: '/Users/x/.local/bin/bb',
      others: ['/opt/homebrew/bin/bb'],
    });
  });

  it('answers by the line where the Homebrew bb comes first', () => {
    expect(asked('bb 1.15.1', ['/opt/homebrew/bin/bb', '/Users/x/.local/bin/bb'])?.state).toBe('quatico');
  });

  it('cannot tell shadowed without a brew prefix, and answers by the line', () => {
    expect(asked('bb 1.0.0', ['/Users/x/.local/bin/bb', '/opt/homebrew/bin/bb'], '')?.state).toBe('quatico');
  });

  it('answers null where the collector did not ask, which is not absent', () => {
    expect(proposeBbCli({ bbVersionLine: null })).toBeNull();
    expect(proposeBbCli({})).toBeNull();
  });

  it('reads no other bb in an empty line', () => {
    expect(bbLineIsOther('')).toBe(false);
  });
});
