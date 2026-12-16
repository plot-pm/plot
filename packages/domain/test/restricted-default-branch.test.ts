import { describe, expect, it } from 'vitest';
import { answered, failed, holdFromRestriction, restrictionReadNeeded, unaskable } from '../src/package-entry.ts';
import { proposeStateBranch, restrictsPushOrMerge } from '../src/rules/state-branch.ts';

describe('holdFromRestriction', () => {
  it('holds where the key is absent and the default branch restricts a push', () => {
    expect(holdFromRestriction('', 'main', answered(['push']))).toBe('restricted main');
    expect(holdFromRestriction('  ', 'main', answered(['require_pull_request_reviews']))).toBe('restricted main');
  });

  it('holds nothing for an unrestricted default branch', () => {
    expect(holdFromRestriction('', 'main', answered([]))).toBeNull();
    expect(holdFromRestriction('', 'main', answered(['delete']))).toBeNull();
  });

  it('holds nothing where the host could not be asked or did not answer', () => {
    expect(holdFromRestriction('', 'main', unaskable('403'))).toBeNull();
    expect(holdFromRestriction('', 'main', failed())).toBeNull();
    expect(holdFromRestriction('', 'main', null)).toBeNull();
  });

  it('holds nothing where State branch is declared, whatever the host says', () => {
    expect(holdFromRestriction('plot/state', 'main', answered(['protected']))).toBeNull();
    expect(restrictionReadNeeded('plot/state')).toBe(false);
    expect(restrictionReadNeeded(' ')).toBe(true);
  });

  it('counts the same words adoption counts', () => {
    for (const words of [['protected'], ['push'], ['restrict_merges'], ['enforce_merge_checks'], ['require_x'], ['delete'], ['force_push']]) {
      const adoption = proposeStateBranch('', 'main', words).state === 'restricted';
      expect(holdFromRestriction('', 'main', answered(words)) !== null).toBe(adoption);
      expect(words.some(restrictsPushOrMerge)).toBe(adoption);
    }
  });
});
