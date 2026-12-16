import { describe, it, expect } from 'vitest';

import { promptEnvOf, workerCommandPromptEnv } from '../src/rules/prompt-env.ts';

const GATE = {
  CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
  PLOT_BACKGROUND_DENY: 'Monitor,ScheduleWakeup,CronCreate,TaskStop,ListAgents',
  PLOT_SPAWN_CONTRACT: '10',
};

describe('promptEnvOf', () => {
  it('names every key the loop gives a prompt with a session', () => {
    expect(
      promptEnvOf({
        branch: 'bug/x',
        worktree: '/w',
        session: { flag: '--resume', id: 'h-1' },
        correctionFile: '/w/PLOT-CORRECTION.md',
        continuationHeading: '',
        scriptDir: '/s',
        agentSettings: '/repo/.plot/agent-settings.json',
      }),
    ).toEqual({
      PLOT_BRANCH: 'bug/x',
      PLOT_WORKTREE: '/w',
      PLOT_SESSION_FLAG: '--resume',
      PLOT_SESSION_ID: 'h-1',
      PLOT_CORRECTION_FILE: '/w/PLOT-CORRECTION.md',
      PLOT_CONTINUATION_HEADING: '',
      PLOT_SCRIPT_DIR: '/s',
      PLOT_AGENT_SETTINGS: '/repo/.plot/agent-settings.json',
      ...GATE,
    });
  });

  it('carries no session, settings or script directory where the readings hold none', () => {
    expect(promptEnvOf({ branch: 'write-probe/scratch', worktree: '/tmp/p', scriptDir: '', agentSettings: '' })).toEqual({
      PLOT_BRANCH: 'write-probe/scratch',
      PLOT_WORKTREE: '/tmp/p',
      ...GATE,
    });
  });

  it('names an amendment under PLOT_AMENDMENT_HEADING and leaves PLOT_CONTINUATION_HEADING empty', () => {
    const env = promptEnvOf({ branch: 'b', worktree: '/w', continuationHeading: '', amendmentHeading: '## Amendment 0123456789ab', agentSettings: '' });
    expect(env.PLOT_AMENDMENT_HEADING).toBe('## Amendment 0123456789ab');
    expect(env.PLOT_CONTINUATION_HEADING).toBe('');
  });

  it('names a continuation under PLOT_CONTINUATION_HEADING and leaves PLOT_AMENDMENT_HEADING empty', () => {
    const env = promptEnvOf({ branch: 'b', worktree: '/w', continuationHeading: '## Continuation answer 0123456789ab', amendmentHeading: '', agentSettings: '' });
    expect(env.PLOT_CONTINUATION_HEADING).toBe('## Continuation answer 0123456789ab');
    expect(env.PLOT_AMENDMENT_HEADING).toBe('');
  });

  it('never names PLOT_MODEL, PLOT_CAPABILITIES, PLOT_HARNESS or PLOT_EFFORT', () => {
    const keys = Object.keys(promptEnvOf({ branch: 'b', worktree: '/w', session: { flag: '--session-id', id: '' }, agentSettings: '' }));
    for (const key of ['PLOT_MODEL', 'PLOT_CAPABILITIES', 'PLOT_HARNESS', 'PLOT_EFFORT']) expect(keys).not.toContain(key);
  });
});

describe('workerCommandPromptEnv', () => {
  it('reads the prompt keys among the leading assignments', () => {
    expect(
      workerCommandPromptEnv('PLOT_UNATTENDED=1 CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000 PLOT_MODEL=opus PLOT_EFFORT=high skills/plot/scripts/plot-worker-loop.sh'),
    ).toEqual({ PLOT_MODEL: 'opus', PLOT_EFFORT: 'high' });
  });

  it('stops at the command word', () => {
    expect(workerCommandPromptEnv('loop.sh PLOT_MODEL=opus')).toEqual({});
  });

  it('stops at a quoted or expanded value', () => {
    expect(workerCommandPromptEnv('PLOT_HARNESS="my claude" PLOT_MODEL=opus loop.sh')).toEqual({});
    expect(workerCommandPromptEnv('PLOT_MODEL=$MODEL PLOT_EFFORT=high loop.sh')).toEqual({});
  });

  it('answers nothing for an empty command', () => {
    expect(workerCommandPromptEnv('')).toEqual({});
  });
});
