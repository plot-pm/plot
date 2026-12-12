// Contract test for the two worker prompts: both tell an agent that a new
// source or test file is TypeScript, name the two JavaScript exceptions that
// `scripts/check-js-allowlist.sh` allows, and carry the same sentence. The
// fixer reaches the sentence through `.plot/worker-prompt.sh`, which
// `.claude/agents/fixer.md` names as its prompt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, '..', '..');

const PROMPTS: readonly string[] = ['.plot/worker-prompt.md', '.plot/worker-prompt.sh'];
const SENTENCE = /write every new source or test file as [^]*?on the pull request/;

const read = (file: string): string => readFileSync(path.join(repo, file), 'utf8');

/** The `.sh` prompt is a double-quoted string, so each backtick there is written with a backslash. */
const unescaped = (file: string): string => (file.endsWith('.sh') ? read(file).replaceAll('\\`', '`') : read(file));

const sentenceOf = (file: string): string => {
  const found = SENTENCE.exec(unescaped(file));
  assert.ok(found, `${file} holds no sentence that starts "write every new source or test file as" and ends "on the pull request"`);
  return found[0];
};

for (const file of PROMPTS) {
  test(`${file} tells an agent that a new file is TypeScript and names both exceptions and the gate`, () => {
    const sentence = sentenceOf(file);
    for (const term of ['`.ts`', '`skills/plot/scripts/board/`', '`.changeset/changelog-functions.js`', '`scripts/check-js-allowlist.sh`']) {
      assert.ok(sentence.includes(term), `the sentence in ${file} does not name ${term}: ${sentence}`);
    }
  });
}

test('both worker prompts carry the same TypeScript sentence', () => {
  const [md, sh] = PROMPTS.map(sentenceOf);
  assert.equal(sh, md, `.plot/worker-prompt.sh and .plot/worker-prompt.md differ in the TypeScript sentence`);
});

test('the fixer still takes .plot/worker-prompt.sh as its prompt', () => {
  assert.match(read('.claude/agents/fixer.md'), /^prompt: \.plot\/worker-prompt\.sh$/m);
});
