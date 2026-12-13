// The adoption guide and the `plot-fleet` sample point a reader at the
// installed plugin, `~/.claude/plugins/cache/<marketplace>/plot/<version>/`.
// `~/.claude/plugins/marketplaces/<marketplace>/` is the marketplace's git
// checkout and can carry unreleased commits, so a `marketplaces/` path may
// appear only in the sentence that says so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const DOCS = ['docs/adoption-guide.md', 'skills/plot-fleet/SKILL.md'];

/** The sentences of a text, split at a full stop followed by white space, and at blank lines. */
const sentencesOf = (text: string) => text.split(/(?<=\.)\s+|\n\s*\n/);

/** A sentence that explains the checkout names it as the marketplace's git checkout. */
const explainsCheckout = (sentence: string) => /marketplace's git checkout/.test(sentence);

for (const doc of DOCS) {
  test(`${doc} names no marketplaces/ path outside the sentence that explains the checkout`, () => {
    const text = fs.readFileSync(path.join(root, doc), 'utf8');
    const offending = sentencesOf(text).filter((s: string|string[]) => s.includes('marketplaces/') && !explainsCheckout(s));
    assert.deepEqual(offending, []);
  });
}

test('the adoption guide points PLOT_SCRIPTS at the installed copy under cache/', () => {
  const text = fs.readFileSync(path.join(root, 'docs/adoption-guide.md'), 'utf8');
  assert.match(text, /PLOT_SCRIPTS=~\/\.claude\/plugins\/cache\/plot-marketplace\/plot\/<version>\/skills\/plot\/scripts/);
});
