import { describe, expect, it } from 'vitest';

import {
  activeParts,
  builtinPartFor,
  NO_ISSUES_CLOSED_READER,
  readIssuesClosed,
  registerBuiltinExtension,
  registerIssuesClosedReader,
  type BuiltinPart,
  type IssuesClosedAnswer,
} from '../../src/server/builtin-extensions.ts';
import { extensionListing } from '../../src/server/extensions.ts';

/**
 * The board activates the server half of a built-in extension only where the
 * loader loaded an extension with the same id. This file registers a fixture
 * part, because the board itself ships none.
 */

const part: BuiltinPart = {
  writeRoutes: [{ path: '/api/fixture-write', verb: 'fixture', handle: async () => undefined }],
  start: () => ({ read: async () => false }),
};
registerBuiltinExtension('fixture-part', part);

describe('activeParts', () => {
  it('activates a registered part whose id the loader loaded', () => {
    expect(activeParts(['fixture-part'])).toEqual([part]);
  });

  it('activates nothing where no extension is loaded', () => {
    expect(activeParts([])).toEqual([]);
  });

  it('activates nothing for a loaded id with no registered part', () => {
    expect(activeParts(['no-such-part'])).toEqual([]);
  });

  it('serves a part\'s write routes only where its extension is loaded', () => {
    expect(activeParts(['fixture-part']).flatMap((p) => p.writeRoutes.map((r) => r.path))).toEqual(['/api/fixture-write']);
    expect(activeParts([]).flatMap((p) => p.writeRoutes)).toEqual([]);
    expect(extensionListing([])).toEqual([]);
  });
});

describe('builtinPartFor', () => {
  it('answers the registered part, and undefined for an id with none', () => {
    expect(builtinPartFor('fixture-part')).toBe(part);
    expect(builtinPartFor('delivery')).toBeUndefined();
  });

  it('replaces a part on a second registration for the same id', () => {
    const second: BuiltinPart = { writeRoutes: [], start: () => ({ read: async () => false }) };
    registerBuiltinExtension('replaced-part', part);
    registerBuiltinExtension('replaced-part', second);
    expect(builtinPartFor('replaced-part')).toBe(second);
  });
});

describe('readIssuesClosed', () => {
  it('answers the no-reader answer where no module registered a reader', async () => {
    expect(await readIssuesClosed({ repoRoot: '/nonexistent', scriptsDir: '/nonexistent' })).toEqual(NO_ISSUES_CLOSED_READER);
    expect(NO_ISSUES_CLOSED_READER.asked).toBe(false);
  });

  it('answers through the registered reader', async () => {
    const answer: IssuesClosedAnswer = { rows: [{ number: 7 }], asked: true, absence: null };
    registerIssuesClosedReader(async () => answer);
    expect(await readIssuesClosed({ repoRoot: '/nonexistent', scriptsDir: '/nonexistent' })).toBe(answer);
  });
});
