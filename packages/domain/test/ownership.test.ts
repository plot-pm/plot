import { describe, it, expect } from 'vitest';
import {
  ownership, isMineStrict, mineOwnership, parsePersonDirectory, readerIsKnown, ticketSourceOf, ticketSourceOfIndex,
  type MineMode, type OwnedRow, type Ownership, type Reader, type TicketSource,
} from '../src/index.js';
import { TICKET_SOURCES } from '../src/adapters/tracker/tracker-listers.js';

/**
 * Whose a row is, and whether a filter to the reader's work keeps it.
 *
 * The fixture is #967's estate: four contributors, eleven open PRs, two of them
 * the reader's. A one-person estate cannot tell a filter that works from one
 * that hides nothing.
 */

const reader: Reader = { hostUser: 'jwloka', gitEmail: 'jan.wloka@quatico.com' };

const pr = (author?: string): OwnedRow => ({ kind: 'pr', author });

const estate: readonly OwnedRow[] = [
  pr('jwloka'), pr('jwloka'),
  pr('eins78'), pr('eins78'), pr('eins78'), pr('eins78'),
  pr('maemisegger'), pr('maemisegger'), pr('maemisegger'),
  pr('lklingler'), pr('lklingler'),
];

describe('ownership on #967\'s four-contributor estate', () => {
  it('keeps exactly the reader\'s two of eleven open PRs', () => {
    const kept = estate.filter((row) => ownership(row, reader) !== 'theirs');
    expect(estate).toHaveLength(11);
    expect(kept).toHaveLength(2);
    expect(kept.every((row) => row.kind === 'pr' && row.author === 'jwloka')).toBe(true);
  });

  it('names the other nine as somebody else\'s, not as unknown', () => {
    const answers = estate.map((row) => ownership(row, reader));
    expect(answers.filter((a) => a === 'mine')).toHaveLength(2);
    expect(answers.filter((a) => a === 'theirs')).toHaveLength(9);
    expect(answers.filter((a) => a === 'unknown')).toHaveLength(0);
  });
});

describe('a row with no determinable owner is shown', () => {
  it('shows a PR when the payload carries no identity', () => {
    expect(ownership(pr('eins78'), {})).toBe('unknown');
  });

  it('shows a PR when the reader\'s login is empty, as on Bitbucket', () => {
    const bitbucket: Reader = { hostUser: '', gitEmail: 'jan.wloka@quatico.com' };
    expect(ownership(pr('Michael Aemisegger'), bitbucket)).toBe('unknown');
  });

  it('does not read an empty identity against an empty author as a match', () => {
    expect(ownership(pr(''), { hostUser: '' })).toBe('unknown');
    expect(ownership(pr('  '), { hostUser: ' ' })).toBe('unknown');
  });

  it('shows a PR whose author the host did not answer', () => {
    expect(ownership(pr(''), reader)).toBe('unknown');
    expect(ownership(pr(undefined), reader)).toBe('unknown');
  });

  it('shows an agent in state elsewhere, whose desk is not on this machine', () => {
    const row: OwnedRow = { kind: 'agent', identity: 'manifest', state: 'elsewhere' };
    expect(ownership(row, reader)).toBe('unknown');
  });

  it('shows a plan card, an issue row and a bare branch row', () => {
    expect(ownership({ kind: 'other' }, reader)).toBe('unknown');
  });
});

describe('readerIsKnown names whether the board can place this reader at all', () => {
  it('is true where the host login is set', () => {
    expect(readerIsKnown({ hostUser: 'jwloka' })).toBe(true);
  });

  it('is true where only the git email is set', () => {
    expect(readerIsKnown({ gitEmail: 'jan.wloka@quatico.com' })).toBe(true);
  });

  it('is false where both are absent', () => {
    expect(readerIsKnown({})).toBe(false);
  });

  it('is false where both are empty, as on an unreadable host CLI', () => {
    expect(readerIsKnown({ hostUser: '', gitEmail: '' })).toBe(false);
  });
});

describe('the agent row reports the machine\'s own record', () => {
  it('is the reader\'s where this machine declared it and its desk is here', () => {
    for (const state of ['running', 'finished', 'stalled', 'waiting', 'failed', 'ended', 'none']) {
      expect(ownership({ kind: 'agent', identity: 'manifest', state }, reader)).toBe('mine');
    }
  });

  it('is the reader\'s whatever the payload says about the host login', () => {
    expect(ownership({ kind: 'agent', identity: 'manifest', state: 'running' }, {})).toBe('mine');
  });

  it('is the reader\'s for a desk no manifest declared, as long as it is here', () => {
    // CHANGED DELIBERATELY: the board's machine is the reader's machine
    // whether a manifest declared the agent or the registry synthesized it.
    expect(ownership({ kind: 'agent', identity: 'synthesized', state: 'running' }, reader)).toBe('mine');
  });

  it('is unknown for an agent whose state says no desk is here', () => {
    for (const state of ['elsewhere', 'unknown']) {
      expect(ownership({ kind: 'agent', identity: 'manifest', state }, reader)).toBe('unknown');
      expect(ownership({ kind: 'agent', identity: 'synthesized', state }, reader)).toBe('unknown');
    }
  });

  it('is unknown where an older server sent no state, whatever identity it sent', () => {
    expect(ownership({ kind: 'agent', state: undefined }, reader)).toBe('unknown');
    expect(ownership({ kind: 'agent', identity: 'manifest' }, reader)).toBe('unknown');
    expect(ownership({ kind: 'agent', identity: 'synthesized' }, reader)).toBe('unknown');
    expect(ownership({ kind: 'agent', identity: 'manifest', state: '' }, reader)).toBe('unknown');
  });
});

describe('one person, compared through Person', () => {
  it('reads case and surrounding whitespace as one person', () => {
    expect(ownership(pr('JWloka '), { hostUser: 'jwloka' })).toBe('mine');
    expect(ownership(pr('jwloka'), { hostUser: ' JWLOKA' })).toBe('mine');
  });

  it('never matches an email identity against a login author', () => {
    expect(ownership(pr('jan.wloka'), { hostUser: '', gitEmail: 'jan.wloka@quatico.com' })).toBe('unknown');
    expect(ownership(pr('jan.wloka'), { hostUser: 'jan.wloka@quatico.com' })).toBe('unknown');
    expect(ownership(pr('jwloka'), { gitEmail: 'jwloka@quatico.com' })).not.toBe('mine');
  });
});

/**
 * The directory this repository declares in `## Plot Config`. The three
 * spellings are the estate's measured `Assignee:` values: `jwloka` 62,
 * `Jan Wloka` 51, `eins78` 4. The four `eins78` plans were each added by Max
 * Albrecht, so `eins78` is a second person rather than a third spelling.
 */
const directory = parsePersonDirectory('jwloka = Jan Wloka; eins78 = Max Albrecht');
const declared: Reader = { ...reader, directory };
const plan = (assignee?: string): OwnedRow => ({ kind: 'plan', assignee });

describe('a plan is owned by its assignee, resolved through the directory', () => {
  it('reads both of the reader\'s spellings as the reader\'s', () => {
    expect(ownership(plan('jwloka'), declared)).toBe('mine');
    expect(ownership(plan('Jan Wloka'), declared)).toBe('mine');
  });

  it('reads a spelling the directory declares for another person as theirs', () => {
    expect(ownership(plan('eins78'), declared)).toBe('theirs');
    expect(ownership(plan('Max Albrecht'), declared)).toBe('theirs');
  });

  it('keeps the reader\'s 113 plans on the measured estate, and hides the other 4', () => {
    const estatePlans = [
      ...Array.from({ length: 62 }, () => plan('jwloka')),
      ...Array.from({ length: 51 }, () => plan('Jan Wloka')),
      ...Array.from({ length: 4 }, () => plan('eins78')),
    ];
    expect(estatePlans.filter((row) => ownership(row, declared) !== 'theirs')).toHaveLength(113);
  });

  it('hides none of the reader\'s plans without a directory', () => {
    // WITHOUT A DIRECTORY `Jan Wloka` is undeclared rather than somebody else.
    // An exact-match rule hid 51 of the reader's 113 plans here.
    expect(ownership(plan('Jan Wloka'), reader)).toBe('unknown');
    expect(ownership(plan('jwloka'), reader)).toBe('mine');
  });

  it('keeps a plan whose assignee spelling the directory does not declare', () => {
    expect(ownership(plan('Someone New'), declared)).toBe('unknown');
  });

  it('keeps a plan that names nobody', () => {
    expect(ownership(plan(''), declared)).toBe('unknown');
    expect(ownership(plan(undefined), declared)).toBe('unknown');
  });

  it('keeps every plan when the reader has no comparable login', () => {
    expect(ownership(plan('eins78'), { directory })).toBe('unknown');
    expect(ownership(plan('eins78'), { hostUser: 'jan.wloka@quatico.com', directory })).toBe('unknown');
  });
});

describe('a PR author resolves through the same directory', () => {
  it('reads a declared second spelling of the reader as the reader\'s', () => {
    const aliased: Reader = { hostUser: 'jwloka', directory: parsePersonDirectory('jwloka = jwloka-work') };
    expect(ownership(pr('jwloka-work'), aliased)).toBe('mine');
  });

  it('still reads an undeclared author handle as somebody else\'s', () => {
    // A PR author and a login are both host handles, so the PR arm needs no
    // declaration to answer theirs — unlike the plan arm.
    expect(ownership(pr('maemisegger'), declared)).toBe('theirs');
  });
});

describe('ownership answers unknown for what it cannot classify, the lenient filter\'s permissive default', () => {
  it('answers unknown rather than theirs', () => {
    // A LATER CHANGE THAT MAKES UNKNOWN HIDE fails here. Every population the
    // board has no owner for — issues, builds, bare branches — is `other`.
    expect(ownership({ kind: 'other' }, declared)).toBe('unknown');
    expect(ownership(plan(''), declared)).toBe('unknown');
    expect(ownership(pr(''), declared)).toBe('unknown');
  });
});

describe('ticketSourceOf maps an IssueSource and a resolved backend to a TicketSource', () => {
  it('reads a tracker asking jira as jira', () => {
    expect(ticketSourceOf({ ask: 'tracker', scheme: 'jira' }, 'github', TICKET_SOURCES))
      .toEqual({ service: 'jira', match: 'tracker-account', prefix: 'jira:' });
  });

  it('reads a tracker asking github-issues as github', () => {
    expect(ticketSourceOf({ ask: 'tracker', scheme: 'github-issues' }, 'github', TICKET_SOURCES))
      .toEqual({ service: 'github', match: 'host-login' });
  });

  it('reads a git-host source with a github backend as github', () => {
    expect(ticketSourceOf({ ask: 'git-host' }, 'github', TICKET_SOURCES))
      .toEqual({ service: 'github', match: 'host-login' });
  });

  it('answers null for a git-host source with a backend that keeps no issues', () => {
    expect(ticketSourceOf({ ask: 'git-host' }, 'bitbucket', TICKET_SOURCES)).toBeNull();
  });

  it('answers null for a git-host source with an unresolved backend', () => {
    expect(ticketSourceOf({ ask: 'git-host' }, 'gitlab', TICKET_SOURCES)).toBeNull();
    expect(ticketSourceOf({ ask: 'git-host' }, '', TICKET_SOURCES)).toBeNull();
  });

  it('answers null for a tracker scheme no lister describes', () => {
    expect(ticketSourceOf({ ask: 'tracker', scheme: 'youtrack' }, 'github', TICKET_SOURCES)).toBeNull();
    expect(ticketSourceOf({ ask: 'tracker', scheme: 'mute' }, 'github', { listers: [{ scheme: 'mute' }], hosts: [] }))
      .toBeNull();
  });

  it('answers null for a source nobody answers', () => {
    expect(ticketSourceOf({ ask: 'nobody', reason: 'no connector', absence: 'not-listed' }, 'github', TICKET_SOURCES)).toBeNull();
  });
});

describe('a ticket is owned by its assignees, resolved by source', () => {
  const github: TicketSource = { service: 'github', match: 'host-login' };
  const jira: TicketSource = { service: 'jira', match: 'tracker-account', prefix: 'jira:' };
  const ticket = (assignees: string[], source: TicketSource | null = github): OwnedRow => ({
    kind: 'ticket',
    assignees,
    source,
  });

  it('reads a GitHub assignee equal to an undeclared reader login as mine', () => {
    expect(ownership(ticket(['jwloka']), reader)).toBe('mine');
  });

  it('reads a second of two assignees equal to the reader as mine', () => {
    expect(ownership(ticket(['maemisegger', 'jwloka']), reader)).toBe('mine');
  });

  it('reads another declared person as theirs', () => {
    expect(ownership(ticket(['eins78']), declared)).toBe('theirs');
  });

  it('reads [] as unknown', () => {
    expect(ownership(ticket([]), reader)).toBe('unknown');
  });

  it('reads a Jira assignee named by a jira: spelling of the reader\'s handle as mine', () => {
    const jiraDirectory = parsePersonDirectory('jwloka = jira:jan.wloka@quatico.com');
    const jiraReader: Reader = { hostUser: 'jwloka', directory: jiraDirectory };
    expect(ownership(ticket(['jan.wloka@quatico.com'], jira), jiraReader)).toBe('mine');
  });

  it('reads a Jira assignee named by a jira: spelling of another handle as theirs', () => {
    const jiraDirectory = parsePersonDirectory(
      'jwloka = jira:jan.wloka@quatico.com; eins78 = jira:max.albrecht@quatico.com',
    );
    const jiraReader: Reader = { hostUser: 'jwloka', directory: jiraDirectory };
    expect(ownership(ticket(['max.albrecht@quatico.com'], jira), jiraReader)).toBe('theirs');
  });

  it('reads a ticket whose source is unresolved as unknown', () => {
    expect(ownership(ticket(['jwloka'], null), reader)).toBe('unknown');
    expect(ownership({ kind: 'ticket', assignees: ['jwloka'] }, reader)).toBe('unknown');
    expect(ownership({ kind: 'ticket', source: github }, reader)).toBe('unknown');
  });

  it('reads a ticket as unknown where the reader has no comparable login', () => {
    expect(ownership(ticket(['jwloka']), { hostUser: '' })).toBe('unknown');
    expect(ownership(ticket(['jan.wloka@quatico.com'], jira), { hostUser: 'jan.wloka@quatico.com' })).toBe('unknown');
  });

  it('skips a blank assignee, and reads only blanks as unknown', () => {
    expect(ownership(ticket(['  ', 'jwloka']), reader)).toBe('mine');
    expect(ownership(ticket(['  ']), reader)).toBe('unknown');
  });

  it('reads an undeclared Jira assignee as theirs where the reader\'s jira: spelling is declared', () => {
    const jiraDirectory = parsePersonDirectory('jwloka = jira:jan.wloka@quatico.com');
    const jiraReader: Reader = { hostUser: 'jwloka', directory: jiraDirectory };
    expect(ownership(ticket(['nadia.lang@quatico.com'], jira), jiraReader)).toBe('theirs');
    expect(ownership(ticket(['jan.wloka@quatico.com'], jira), { hostUser: 'jwloka' })).toBe('unknown');
  });

  it('reads an accountId assignee as unknown where the reader declares only an email jira: spelling', () => {
    // Jira writes the reader's accountId where their profile hides the email.
    const jiraReader: Reader = { hostUser: 'jwloka', directory: parsePersonDirectory('jwloka = jira:jan.wloka@quatico.com') };
    expect(ownership(ticket(['5b10ac8d82e05b22cc7d4ef5'], jira), jiraReader)).toBe('unknown');
  });

  it('reads an undeclared accountId assignee as theirs where the reader declares an accountId jira: spelling', () => {
    const jiraReader: Reader = { hostUser: 'jwloka', directory: parsePersonDirectory('jwloka = jira:5b10ac8d82e05b22cc7d4ef5') };
    expect(ownership(ticket(['5b10ac8d82e05b22cc7d4ef5'], jira), jiraReader)).toBe('mine');
    expect(ownership(ticket(['712020:0f1e2d3c-4b5a-6978-8a9b-0c1d2e3f4a5b'], jira), jiraReader)).toBe('theirs');
    expect(ownership(ticket(['nadia.lang@quatico.com'], jira), jiraReader)).toBe('unknown');
  });

  it('reads a Jira assignee declared for another person as theirs where the reader declares no jira: spelling', () => {
    const jiraReader: Reader = { hostUser: 'jwloka', directory: parsePersonDirectory('eins78 = jira:max.albrecht@quatico.com') };
    expect(ownership(ticket(['max.albrecht@quatico.com'], jira), jiraReader)).toBe('theirs');
    expect(ownership(ticket(['5b10ac8d82e05b22cc7d4ef5'], jira), jiraReader)).toBe('unknown');
  });

  it('reads only blank Jira assignees as unknown where the reader\'s jira: spelling is declared', () => {
    const jiraReader: Reader = { hostUser: 'jwloka', directory: parsePersonDirectory('jwloka = jira:jan.wloka@quatico.com') };
    expect(ownership(ticket(['  '], jira), jiraReader)).toBe('unknown');
    expect(ownership(ticket(['  ', 'somebody.undeclared@quatico.com'], jira), jiraReader)).toBe('theirs');
  });

  it('reads an undeclared Jira assignee as unknown where the reader declares only another tracker\'s spelling', () => {
    const jiraReader: Reader = { hostUser: 'jwloka', directory: parsePersonDirectory('jwloka = linear:jan.wloka@quatico.com') };
    expect(ownership(ticket(['5b10ac8d82e05b22cc7d4ef5'], jira), jiraReader)).toBe('unknown');
  });

  it('reads a Jira ticket as mine where a declared other person is listed ahead of the reader', () => {
    const jiraDirectory = parsePersonDirectory(
      'mruepp = jira:margit.ruepp@quatico.com; jwloka = jira:jan.wloka@quatico.com',
    );
    const jiraReader: Reader = { hostUser: 'jwloka', directory: jiraDirectory };
    expect(ownership(ticket(['margit.ruepp@quatico.com', 'jan.wloka@quatico.com'], jira), jiraReader)).toBe('mine');
  });

  it('reads a Jira ticket as theirs where a declared other person is followed by an undeclared assignee', () => {
    const jiraDirectory = parsePersonDirectory('mruepp = jira:margit.ruepp@quatico.com; jwloka = jira:jan.wloka@quatico.com');
    const jiraReader: Reader = { hostUser: 'jwloka', directory: jiraDirectory };
    expect(ownership(ticket(['margit.ruepp@quatico.com', 'somebody-undeclared'], jira), jiraReader)).toBe('theirs');
  });
});

const story = (author?: string): OwnedRow => ({ kind: 'story', author });
const planOf = (fields: { assignee?: string; author?: string; approver?: string }): OwnedRow => ({
  kind: 'plan', ...fields,
});

describe('a story is owned by its author, resolved through the directory', () => {
  it('reads both of the reader\'s spellings as mine', () => {
    expect(ownership(story('jwloka'), declared)).toBe('mine');
    expect(ownership(story('Jan Wloka'), declared)).toBe('mine');
  });

  it('reads a spelling the directory declares for another person as theirs', () => {
    expect(ownership(story('Max Albrecht'), declared)).toBe('theirs');
    expect(ownership(story('eins78'), declared)).toBe('theirs');
  });

  it('reads an absent or empty author as unknown, not theirs', () => {
    expect(ownership(story(undefined), declared)).toBe('unknown');
    expect(ownership(story(''), declared)).toBe('unknown');
    expect(ownership(story('  '), declared)).toBe('unknown');
  });

  it('reads an undeclared spelling that differs from the login as unknown', () => {
    expect(ownership(story('Someone Else'), declared)).toBe('unknown');
    expect(ownership(story('eins78'), { hostUser: 'jwloka' })).toBe('unknown');
  });

  it('reads every author as unknown where the login is an email', () => {
    expect(ownership(story('jwloka'), { hostUser: 'jan.wloka@quatico.com', directory })).toBe('unknown');
  });
});

describe('a plan is owned by any of its assignee, author and approver', () => {
  it('reads a plan as mine where only the approver names the reader', () => {
    expect(ownership(planOf({ approver: 'Jan Wloka' }), declared)).toBe('mine');
  });

  it('reads a plan as mine where only the author names the reader', () => {
    expect(ownership(planOf({ author: 'jwloka' }), declared)).toBe('mine');
  });

  it('gives mine priority over another person\'s declared spelling', () => {
    expect(ownership(planOf({ assignee: 'eins78', author: 'jwloka' }), declared)).toBe('mine');
    expect(ownership(planOf({ assignee: 'jwloka', approver: 'Max Albrecht' }), declared)).toBe('mine');
  });

  it('reads a plan as theirs where a field names another person and none names the reader', () => {
    expect(ownership(planOf({ author: 'eins78' }), declared)).toBe('theirs');
    expect(ownership(planOf({ assignee: 'Someone Else', approver: 'Max Albrecht' }), declared)).toBe('theirs');
  });

  it('reads a plan whose three fields are empty or absent as unknown', () => {
    expect(ownership(planOf({}), declared)).toBe('unknown');
    expect(ownership(planOf({ assignee: '', author: ' ', approver: undefined }), declared)).toBe('unknown');
  });

  it('reads undeclared spellings alone as unknown', () => {
    expect(ownership(planOf({ author: 'Someone Else', approver: 'Another' }), declared)).toBe('unknown');
  });
});

describe('isMineStrict keeps only what it can classify as the reader\'s', () => {
  it('agrees with the lenient ownership !== theirs test where ownership is mine', () => {
    expect(isMineStrict(pr('jwloka'), reader)).toBe(true);
    expect(ownership(pr('jwloka'), reader)).toBe('mine');
  });

  it('agrees with the lenient ownership !== theirs test where ownership is theirs', () => {
    expect(isMineStrict(plan('eins78'), declared)).toBe(false);
    expect(ownership(plan('eins78'), declared)).toBe('theirs');
  });

  it('disagrees with the lenient ownership !== theirs test where ownership is unknown: strict hides, lenient shows', () => {
    expect(isMineStrict({ kind: 'other' }, declared)).toBe(false);
    expect(ownership({ kind: 'other' }, declared)).toBe('unknown');
    expect(isMineStrict(plan(''), declared)).toBe(false);
    expect(ownership(plan(''), declared)).toBe('unknown');
    expect(isMineStrict(pr(undefined), reader)).toBe(false);
    expect(ownership(pr(undefined), reader)).toBe('unknown');
  });

  it('hides an elsewhere agent, the same row the lenient test shows', () => {
    const row: OwnedRow = { kind: 'agent', identity: 'manifest', state: 'elsewhere' };
    expect(isMineStrict(row, reader)).toBe(false);
    expect(ownership(row, reader)).toBe('unknown');
  });

  it('keeps a synthesized desk whose state shows it is on this machine', () => {
    const row: OwnedRow = { kind: 'agent', identity: 'synthesized', state: 'running' };
    expect(isMineStrict(row, reader)).toBe(true);
  });
});

describe('ticketSourceOfIndex reads the issue index source and connector', () => {
  it('reads a tracker index from jira as jira', () => {
    expect(ticketSourceOfIndex({ source: 'tracker', connector: 'jira' }, TICKET_SOURCES))
      .toEqual({ service: 'jira', match: 'tracker-account', prefix: 'jira:' });
  });

  it('reads a tracker index from github as github', () => {
    expect(ticketSourceOfIndex({ source: 'tracker', connector: 'github' }, TICKET_SOURCES))
      .toEqual({ service: 'github', match: 'host-login' });
  });

  it('answers null for a git-host index from a backend that keeps no issues', () => {
    expect(ticketSourceOfIndex({ source: 'git-host', connector: 'bitbucket' }, TICKET_SOURCES)).toBeNull();
  });

  it('answers what ticketSourceOf answers for the same reading', () => {
    expect(ticketSourceOfIndex({ source: 'tracker', connector: 'jira' }, TICKET_SOURCES))
      .toEqual(ticketSourceOf({ ask: 'tracker', scheme: 'jira' }, 'github', TICKET_SOURCES));
    expect(ticketSourceOfIndex({ source: 'git-host', connector: 'github' }, TICKET_SOURCES))
      .toEqual(ticketSourceOf({ ask: 'git-host' }, 'github', TICKET_SOURCES));
  });

  it('answers null for a connector no lister names', () => {
    expect(ticketSourceOfIndex({ source: 'tracker', connector: 'fixture' }, TICKET_SOURCES)).toBeNull();
    expect(ticketSourceOfIndex({ source: 'git-host', connector: '' }, TICKET_SOURCES)).toBeNull();
    expect(ticketSourceOfIndex({ source: 'tracker', connector: 'mute' }, { listers: [{ scheme: 'mute' }], hosts: [] })).toBeNull();
  });
});

describe('mineOwnership combines the arms read for one row', () => {
  const answers: readonly Ownership[] = ['mine', 'theirs', 'unknown'];
  const expected: Record<Ownership, Record<Ownership, Ownership>> = {
    mine: { mine: 'mine', theirs: 'mine', unknown: 'mine' },
    theirs: { mine: 'mine', theirs: 'theirs', unknown: 'theirs' },
    unknown: { mine: 'mine', theirs: 'theirs', unknown: 'unknown' },
  };
  for (const a of answers) {
    for (const b of answers) {
      it(`answers ${expected[a][b]} for the arms ${a} and ${b}`, () => {
        expect(mineOwnership([a, b])).toBe(expected[a][b]);
      });
    }
  }

  it('answers unknown for no arm at all', () => {
    expect(mineOwnership([])).toBe('unknown');
  });
});

describe('the Mine modes over a row\'s own arm and its plan\'s arm', () => {
  // The lenient mode keeps a row unless the combined answer is theirs; the
  // strict mode reads the row's own arm alone, as before.
  const keeps = (mode: MineMode, own: OwnedRow, plan: OwnedRow): boolean => {
    if (mode === 'all') return true;
    if (mode === 'mine') return isMineStrict(own, declared);
    return mineOwnership([ownership(own, declared), ownership(plan, declared)]) !== 'theirs';
  };
  const cases: ReadonlyArray<{ name: string; own: OwnedRow; plan: OwnedRow; keep: Record<MineMode, boolean> }> = [
    {
      name: 'a PR of another person on a plan of the reader',
      own: { kind: 'pr', author: 'eins78' },
      plan: planOf({ assignee: 'jwloka' }),
      keep: { all: true, 'mine-and-unknown': true, mine: false },
    },
    {
      name: 'a PR of the reader on a plan of another person',
      own: { kind: 'pr', author: 'jwloka' },
      plan: planOf({ assignee: 'eins78' }),
      keep: { all: true, 'mine-and-unknown': true, mine: true },
    },
    {
      name: 'a PR of unknown owner on a plan of unknown owner',
      own: { kind: 'pr', author: '' },
      plan: planOf({}),
      keep: { all: true, 'mine-and-unknown': true, mine: false },
    },
    {
      name: 'a PR of another person on a plan that names nobody',
      own: { kind: 'pr', author: 'eins78' },
      plan: planOf({ assignee: '', author: undefined }),
      keep: { all: true, 'mine-and-unknown': false, mine: false },
    },
  ];
  for (const c of cases) {
    for (const mode of ['all', 'mine-and-unknown', 'mine'] as const) {
      it(`${c.keep[mode] ? 'keeps' : 'hides'} ${c.name} in the mode ${mode}`, () => {
        expect(keeps(mode, c.own, c.plan)).toBe(c.keep[mode]);
      });
    }
  }

  it('reads a plan that names nobody as unknown, not theirs', () => {
    expect(mineOwnership([ownership({ kind: 'pr', author: '' }, declared), ownership(planOf({}), declared)])).toBe('unknown');
    expect(mineOwnership([ownership({ kind: 'pr', author: 'eins78' }, declared), ownership(planOf({}), declared)])).toBe('theirs');
  });
});
