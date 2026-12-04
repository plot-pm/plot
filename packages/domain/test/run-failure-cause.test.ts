import { describe, it, expect } from 'vitest';
import type { ShaRun } from '../src/entities/build.js';
import { runFailureCause, type RunFailureReadings } from '../src/rules/run-failure-cause.js';
import {
  RUN_46899555051,
  RUN_47236711883,
  RUN_47238382825_ATTEMPT_1,
  RUN_47238382825_ATTEMPT_2,
} from './fixtures/runner-failure-runs.js';

const PLAYWRIGHT = 'Install Playwright system packages';
const AGGREGATE = 'Require the selected jobs';

const readings: RunFailureReadings = { runnerSteps: [PLAYWRIGHT], aggregateSteps: [AGGREGATE] };

type Job = NonNullable<ShaRun['jobs']>[number];

const step = (name: string, conclusion: string | null) => ({ name, conclusion });

const job = (name: string, conclusion: string | null, steps: { name: string; conclusion: string | null }[]): Job => ({
  name,
  conclusion,
  steps: steps.map((s) => s.conclusion),
  stepNames: steps.map((s) => s.name),
});

const run = (conclusion: string | null, jobs: ShaRun['jobs']): ShaRun => ({
  sha: 'c11e74e2b7a1f0d9e8c7b6a5f4e3d2c1b0a9f8e7',
  status: 'completed',
  conclusion,
  url: '',
  startedAt: '',
  jobs,
});

const validate = job('validate', 'failure', [
  step('Set up job', 'success'),
  step('Guard the dispatched run', 'skipped'),
  step(AGGREGATE, 'failure'),
  step('Complete job', 'success'),
]);

const testFails = job('unit', 'failure', [
  step('Set up job', 'success'),
  step('Run pnpm install --frozen-lockfile', 'success'),
  step('Unit tests', 'failure'),
  step('Post Run actions/checkout', 'success'),
  step('Complete job', 'success'),
]);

const playwrightFails = job('board-integration', 'failure', [
  step('Set up job', 'success'),
  step(PLAYWRIGHT, 'failure'),
  step('Board integration tests', 'skipped'),
  step('Complete job', 'success'),
]);

describe('runFailureCause', () => {
  describe('the four recorded runs', () => {
    it.each([
      ['47238382825 attempt 1', RUN_47238382825_ATTEMPT_1],
      ['47238382825 attempt 2', RUN_47238382825_ATTEMPT_2],
      ['46899555051', RUN_46899555051],
      ['47236711883', RUN_47236711883],
    ])('run %s answers runner', (_label, recorded) => {
      expect(runFailureCause([recorded], readings)).toBe('runner');
    });

    it('a timed-out gates job whose time limit was not read answers unknown', () => {
      const unread = {
        ...RUN_47238382825_ATTEMPT_1,
        jobs: RUN_47238382825_ATTEMPT_1.jobs?.map(({ exceededTimeLimit: _, ...j }) => j),
      };
      expect(runFailureCause([unread], readings)).toBe('unknown');
    });

    it('the Playwright step unlisted in Runner steps answers change', () => {
      expect(runFailureCause([RUN_47238382825_ATTEMPT_2], { runnerSteps: [], aggregateSteps: [AGGREGATE] })).toBe(
        'change',
      );
    });

    it('the aggregate step unlisted in Aggregate steps answers change', () => {
      expect(runFailureCause([RUN_47238382825_ATTEMPT_1], { runnerSteps: [PLAYWRIGHT], aggregateSteps: [] })).toBe(
        'change',
      );
    });
  });

  describe('a failure in the change', () => {
    it('a failed test step answers change', () => {
      expect(runFailureCause([run('failure', [testFails, validate])], readings)).toBe('change');
    });

    it('a failed test step beside a runner-step failure answers change', () => {
      expect(runFailureCause([run('failure', [playwrightFails, testFails, validate])], readings)).toBe('change');
    });

    it('a failed test step in another run of the head answers change', () => {
      const runner = run('failure', [playwrightFails]);
      const change = run('failure', [testFails]);
      expect(runFailureCause([runner, change], readings)).toBe('change');
    });

    it('a runner step that fails after another step failed answers change', () => {
      const late = job('unit', 'failure', [
        step('Set up job', 'success'),
        step('Unit tests', 'failure'),
        step(PLAYWRIGHT, 'failure'),
        step('Post Run actions/checkout', 'failure'),
      ]);
      expect(runFailureCause([run('failure', [late])], readings)).toBe('change');
    });

    it('a time-limited job with a failed test step answers change', () => {
      const timed = { ...testFails, conclusion: 'cancelled', exceededTimeLimit: true };
      expect(runFailureCause([run('cancelled', [timed])], readings)).toBe('change');
    });

    it('an aggregate failure with no other failed job answers change', () => {
      expect(runFailureCause([run('failure', [validate])], readings)).toBe('change');
    });
  });

  describe('runner steps', () => {
    it('a step named Post … reads as a runner step', () => {
      const post = job('unit', 'failure', [
        step('Set up job', 'success'),
        step('Unit tests', 'success'),
        step('Post Run actions/setup-node', 'failure'),
      ]);
      expect(runFailureCause([run('failure', [post])], readings)).toBe('runner');
    });

    it('Set up job and Complete job read as runner steps', () => {
      const setup = job('unit', 'failure', [step('Set up job', 'failure'), step('Unit tests', 'skipped')]);
      const complete = job('lint', 'failure', [step('Lint', 'success'), step('Complete job', 'failure')]);
      expect(runFailureCause([run('failure', [setup, complete])], readings)).toBe('runner');
    });

    it('a step listed in Runner steps reads as a runner step, and the same name unlisted as change', () => {
      const listed = run('failure', [playwrightFails]);
      expect(runFailureCause([listed], readings)).toBe('runner');
      expect(runFailureCause([listed], { runnerSteps: [], aggregateSteps: [] })).toBe('change');
    });

    it('a cancelled runner step reads as runner', () => {
      const cancelled = job('board-integration', 'cancelled', [step('Set up job', 'success'), step(PLAYWRIGHT, 'cancelled')]);
      expect(runFailureCause([run('cancelled', [cancelled])], readings)).toBe('runner');
    });

    it('a run whose every failed job ran 0 steps reads as runner', () => {
      const never = { name: 'unit', conclusion: 'cancelled', steps: [] };
      expect(runFailureCause([run('cancelled', [never, { ...never, name: 'lint' }])], readings)).toBe('runner');
    });

    it('a job that ran 0 steps reads as runner', () => {
      const never = { name: 'unit', conclusion: 'failure', steps: [] };
      expect(runFailureCause([run('failure', [never, playwrightFails])], readings)).toBe('runner');
    });

    it('a job concluded timed_out with no failed step reads as runner', () => {
      const timed = job('gates', 'timed_out', [step('Set up job', 'success'), step('Gate', 'cancelled')]);
      expect(runFailureCause([run('failure', [timed])], readings)).toBe('runner');
    });
  });

  describe('a missing reading', () => {
    it('jobs undefined answers unknown', () => {
      expect(runFailureCause([run('failure', undefined)], readings)).toBe('unknown');
    });

    it('jobs [] answers unknown', () => {
      expect(runFailureCause([run('failure', [])], readings)).toBe('unknown');
    });

    it('a job with no step names answers unknown', () => {
      const { stepNames: _, ...nameless } = playwrightFails;
      expect(runFailureCause([run('failure', [nameless])], readings)).toBe('unknown');
    });

    it('step names that do not match the steps answer unknown', () => {
      const short = { ...playwrightFails, stepNames: ['Set up job'] };
      expect(runFailureCause([run('failure', [short])], readings)).toBe('unknown');
    });

    it('a cancelled job with no failed step and no time limit answers unknown', () => {
      const superseded = job('gates', 'cancelled', [step('Set up job', 'success'), step('Gate', 'success')]);
      expect(runFailureCause([run('cancelled', [superseded])], readings)).toBe('unknown');
    });

    it('an unknown run beside a runner run answers unknown', () => {
      expect(runFailureCause([run('failure', [playwrightFails]), run('failure', undefined)], readings)).toBe(
        'unknown',
      );
    });

    it('a failed run with no failed job answers unknown', () => {
      const passed = job('unit', 'success', [step('Set up job', 'success'), step('Unit tests', 'success')]);
      expect(runFailureCause([run('failure', [passed])], readings)).toBe('unknown');
    });

    it('no failed run answers unknown', () => {
      expect(runFailureCause([], readings)).toBe('unknown');
      expect(runFailureCause([run('success', [])], readings)).toBe('unknown');
    });
  });
});
