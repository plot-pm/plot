import { describe, expect, it } from 'vitest';

import { MERGE_SUBJECT_FORMS } from '../src/adapters/host/merge-subjects.js';
import { releasePrOfSubject } from '../src/rules/release-pr-of-subject.js';

const forms = Object.values(MERGE_SUBJECT_FORMS).flat();

describe('releasePrOfSubject', () => {
  it('reads the release PR number from either host\'s merge subject', () => {
    expect(releasePrOfSubject('Merge pull request #3825 from plot-pm/changeset-release/main', forms)).toBe(3825);
    expect(releasePrOfSubject('Merged in changeset-release/main (pull request #42)', forms)).toBe(42);
  });

  it('names no PR for a merge of another branch, a squash subject, or text around the form', () => {
    expect(releasePrOfSubject('Merge pull request #3826 from plot-pm/bug/x', forms)).toBeNull();
    expect(releasePrOfSubject('release: 2.40.0 (#3825)', forms)).toBeNull();
    expect(releasePrOfSubject('Revert "Merge pull request #3825 from plot-pm/changeset-release/main"', forms)).toBeNull();
    expect(releasePrOfSubject('Merge pull request #3825 from plot-pm/changeset-release/main extra', forms)).toBeNull();
  });

  it('names no PR where no form is given', () => {
    expect(releasePrOfSubject('Merge pull request #3825 from plot-pm/changeset-release/main', [])).toBeNull();
  });

  it('skips a form that names no branch or no number', () => {
    const subject = 'Merge pull request #3825 from plot-pm/changeset-release/main';
    expect(releasePrOfSubject(subject, ['Merge pull request #<number> from plot-pm/changeset-release/main'])).toBeNull();
    expect(releasePrOfSubject(subject, ['Merge pull request #3825 from <owner>/<branch>'])).toBeNull();
    expect(releasePrOfSubject(subject, ['Merge pull request #<number>', ...forms])).toBe(3825);
  });
});
