// evals/path/run.ts's default ceiling and case-name refusal, and the path
// cases' bracket prefix and scripted person. No test calls a model or a host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { defaultCeiling } from '../../evals/path/lib/results.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EVAL_DIR = path.join(ROOT, 'evals', 'path');

/** Every directory under `evals/path` that holds a `case.yaml`. */
const caseDirs = () => fs.readdirSync(EVAL_DIR).filter((d) => fs.existsSync(path.join(EVAL_DIR, d, 'case.yaml'))).sort();

/** The block-scalar text of the `append_system_prompt` key in a `case.yaml` text, joined by spaces. */
const systemPrompt = (text: string) => {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => /^\s+append_system_prompt:/.test(l));
  if (start < 0) return '';
  const indent = (/^ */.exec(lines[start] ?? '')?.[0] ?? '').length;
  const body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() !== '' && (/^ */.exec(line)?.[0] ?? '').length <= indent) break;
    body.push(line.trim());
  }
  return body.join(' ');
};

test('path eval: the default ceiling is 1 USD per run of each selected case, counting at least one case', () => {
  assert.equal(defaultCeiling(3, 1), 3);
  assert.equal(defaultCeiling(5, 1), 5);
  assert.equal(defaultCeiling(1, 1), 1);
  assert.equal(defaultCeiling(3, 5), 15);
  assert.equal(defaultCeiling(3, 0), 3);
});

test('path eval: record.ts imports USD_PER_RUN from lib/results.ts and declares no copy', () => {
  const record = fs.readFileSync(path.join(EVAL_DIR, 'record.ts'), 'utf8');
  assert.match(record, /^import \{[^}]*\bUSD_PER_RUN\b[^}]*\} from '\.\/lib\/results\.ts';$/m);
  assert.doesNotMatch(record, /\b(?:const|let|var)\s+USD_PER_RUN\b/);
});

test('path eval: every case names its directory and asks for the bracket prefix', () => {
  const dirs = caseDirs();
  assert.ok(dirs.includes('init') && dirs.includes('node22'), `cases read: ${dirs.join(', ')}`);
  for (const dir of dirs) {
    const text = fs.readFileSync(path.join(EVAL_DIR, dir, 'case.yaml'), 'utf8');
    assert.equal(/^name:\s*"?([^"\n]*?)"?\s*$/m.exec(text)?.[1], dir, `${dir}/case.yaml: name`);
    assert.match(systemPrompt(text), /Begin every question with the command you run in square brackets, for example `\[\/plot-[a-z0-9-]+\] Which \.\.\.\?`\./, `${dir}/case.yaml: append_system_prompt`);
  }
});

test('path eval: the scripted person has a [/plot-init] section and defaults an unprefixed question', () => {
  const persona = fs.readFileSync(path.join(EVAL_DIR, 'mocks', 'person', '_server.md'), 'utf8');
  assert.match(persona, /^From `\[\/plot-init\]`/m);
  assert.match(persona, /question that begins with no command in brackets with "Take the default\."/);
  for (const line of persona.split('\n')) {
    assert.doesNotMatch(line, /no command in brackets comes from/, `maps an unprefixed question: ${line}`);
    assert.doesNotMatch(line, /no prefix[^.]*\/plot-init/, `maps an unprefixed question: ${line}`);
  }
});

test('path eval: run.ts refuses a case whose name differs from its directory before it writes anything', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plot-path-eval-cases-'));
  try {
    const copy = path.join(root, 'tree');
    const home = path.join(root, 'home');
    const tmp = path.join(root, 'tmp');
    const evalDir = path.join(copy, 'evals', 'path');
    fs.mkdirSync(evalDir, { recursive: true });
    fs.mkdirSync(home);
    fs.mkdirSync(tmp);
    fs.copyFileSync(path.join(EVAL_DIR, 'run.ts'), path.join(evalDir, 'run.ts'));
    fs.cpSync(path.join(EVAL_DIR, 'lib'), path.join(evalDir, 'lib'), { recursive: true });
    fs.mkdirSync(path.join(evalDir, 'tally-case'));
    fs.writeFileSync(path.join(evalDir, 'tally-case', 'case.yaml'), 'schema_version: "1.0"\nname: other-name\ngraders:\n  - name: x\n');

    const res = spawnSync(process.execPath, [path.join(evalDir, 'run.ts'), '--runs', '1'], {
      cwd: copy,
      encoding: 'utf8',
      env: { ...process.env, HOME: home, TMPDIR: tmp, GIT_CEILING_DIRECTORIES: root },
    });
    const output = `${res.stdout}${res.stderr}`;
    assert.equal(res.status, 2, output);
    assert.match(output, /tally-case/);
    assert.match(output, /other-name/);
    assert.deepEqual(fs.readdirSync(tmp).filter((e) => e.startsWith('plot-eval-path-')), []);
    assert.equal(fs.existsSync(path.join(home, '.cache', 'plot-eval-path')), false);
    const results = path.join(copy, 'evals', 'results');
    assert.deepEqual(fs.existsSync(results) ? fs.readdirSync(results).filter((e) => e.startsWith('path-')) : [], []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
