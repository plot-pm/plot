import { describe, expect, it } from 'vitest';

import type { Charter, CharterReading } from '../src/entities/charter-reading.ts';
import { FALLBACK_PROMPT, resolveLaunch, resolvePrompt } from '../src/rules/prompt.ts';

const charter = (over: Partial<Charter> = {}): Charter => ({
  name: 'reviewer',
  prompt: '.plot/prompts/reviewer.sh',
  harness: 'claude',
  model: 'opus',
  effort: 'high',
  capabilities: ['review', 'typescript'],
  bounds: { contextCeiling: 0.8, contextWindow: 0, atCeiling: 'finish' },
  ...over,
});

const declared = (over: Partial<Charter> = {}): CharterReading => ({ read: 'declared', charter: charter(over) });
const UNNAMED: CharterReading = { read: 'unnamed' };
const ABSENT: CharterReading = { read: 'absent', name: 'reviewer' };
const UNREADABLE: CharterReading = { read: 'unreadable', name: 'reviewer', why: 'is not JSON' };

describe('the prompt resolves through the declaration', () => {
  it('runs the prompt the charter names', () => {
    expect(resolvePrompt(declared())).toEqual({
      resolve: 'declared',
      prompt: '.plot/prompts/reviewer.sh',
      charter: 'reviewer',
    });
  });

  it('keeps the repo prompt when no agent is named', () => {
    expect(resolvePrompt(UNNAMED)).toEqual({ resolve: 'fallback', prompt: FALLBACK_PROMPT, why: 'no agent named' });
    expect(FALLBACK_PROMPT).toBe('.plot/worker-prompt.sh');
  });

  it('keeps the repo prompt when the named charter is not on this clone', () => {
    const resolution = resolvePrompt(ABSENT);

    expect(resolution.resolve).toBe('fallback');
    if (resolution.resolve !== 'fallback') throw new Error('unreachable');
    expect(resolution.prompt).toBe(FALLBACK_PROMPT);
    expect(resolution.why).toContain('reviewer');
  });

  it('refuses rather than falls back when a charter cannot be believed', () => {
    expect(resolvePrompt(UNREADABLE)).toEqual({ resolve: 'refused', why: "charter 'reviewer' is not JSON" });
  });
});

describe('the launch resolves through the declaration', () => {
  it('carries the harness, model and effort a charter declared', () => {
    expect(resolveLaunch(declared())).toEqual({
      resolve: 'declared',
      harness: 'claude',
      model: 'opus',
      effort: 'high',
      charter: 'reviewer',
    });
  });

  it('falls back when nothing named an agent', () => {
    expect(resolveLaunch(UNNAMED)).toEqual({ resolve: 'fallback', why: 'no agent named' });
  });

  it('falls back when the named charter is not on this clone', () => {
    const resolution = resolveLaunch(ABSENT);

    expect(resolution.resolve).toBe('fallback');
    if (resolution.resolve !== 'fallback') throw new Error('unreachable');
    expect(resolution.why).toContain('reviewer');
  });

  it('refuses rather than falls back when a charter cannot be believed', () => {
    expect(resolveLaunch(UNREADABLE)).toEqual({ resolve: 'refused', why: "charter 'reviewer' is not JSON" });
  });

  it('resolves a charter declaring only a model, leaving the other two empty', () => {
    expect(resolveLaunch(declared({ harness: '', effort: '' }))).toEqual({
      resolve: 'declared',
      harness: '',
      model: 'opus',
      effort: '',
      charter: 'reviewer',
    });
  });
});
