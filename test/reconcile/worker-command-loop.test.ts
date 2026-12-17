import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { commandRunsScript } from '../../packages/domain/src/rules/ci-suite.ts';

const configured = (): string =>
  execFileSync('bash', ['skills/plot/scripts/plot-config.sh', 'get', 'Worker command'], { encoding: 'utf8' }).trim();

test("this repository's Worker command runs plot-worker-loop.sh, so a free agent is not refused no-loop", () => {
  assert.equal(commandRunsScript(configured(), 'plot-worker-loop.sh'), true);
});

test('a loop path inside ${VAR:-…} ends in a brace and fails the loop check', () => {
  assert.equal(commandRunsScript('PLOT_MODEL=opus ${PLOT_WORKER_LOOP:-skills/plot/scripts/plot-worker-loop.sh}', 'plot-worker-loop.sh'), false);
});
