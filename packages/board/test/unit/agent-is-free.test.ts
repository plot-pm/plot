// AN AGENT SAYS WHEN IT IS FREE — the board's half.
//
// `DESIGN-agent.md:483` names the gap the process states leave: *"The process
// states do not say whether an agent is free."* Availability is a SECOND
// question, and the two words a reader reaches for are both wrong on their own.
// **`running` is not busy** — an agent between slices is running with no branch
// and is available. **`finished` is not free** — its worker exited and nothing
// marks the transition back.
//
// THE DERIVATION IS THE DOMAIN'S and is unit-tested there, with no browser and
// no live process (`packages/domain/test/free.test.ts`). What THIS file asserts
// is that the board asks it, so an agent between units reads free rather than
// `finished` or `unknown`.
//
// NOTHING HERE STARTS A PROCESS OR A SERVER. The free answer is a function of
// two fields of a registry entry.
import { describe, it, expect } from 'vitest';

import { agentAvailability, agentStateStatus } from '../../src/app/lib/tuple-row.ts';
import { freeAgentCount, freeAgentLabels } from '@plot-pm/domain';
import type { AgentEntry, FleetReading } from '../../src/contract/schema.ts';

const pulse = (merged: string[]): FleetReading => ({
  plans: [{
    file: 'docs/plans/2026-09-02-p.md', slug: 'p', title: 'P', phase: 'approved',
    slices: [{
      name: 'W', verdict: 'eligible',
      branches: merged.map((branch) => ({ branch, state: 'merged' as const })),
    }],
  }],
} as unknown as FleetReading);

describe('agentAvailability — an agent between units reads free', () => {
  const between = { state: 'running', branch: '' } as Pick<AgentEntry, 'state' | 'branch'>;

  it('reads FREE for a running agent holding no branch', () => {
    // The assertion the brief asks for: between units, not `finished`, not
    // `unknown`.
    expect(agentAvailability(between, false)).toBe('free');
  });

  it('still reads `running` as its state word — both are true at once', () => {
    // Availability does not overwrite the state word. The agent IS running and
    // it IS free; a row that said only one of them would lose a fact.
    expect(agentStateStatus('running')).toBe('running');
    expect(agentAvailability(between, false)).toBe('free');
  });

  it('reads FREE for a running agent whose branch has landed', () => {
    expect(agentAvailability({ state: 'running', branch: 'feature/done' }, true)).toBe('free');
  });

  it('refuses FINISHED, whose worker exited — nothing is there to hand work to', () => {
    expect(agentAvailability({ state: 'finished', branch: '' }, true)).toBe('');
  });

  it('refuses UNKNOWN, which is the board unable to say — never a guess', () => {
    expect(agentAvailability({ state: 'unknown', branch: '' }, true)).toBe('');
  });

  it('refuses WAITING, which is live and blocked on a person', () => {
    // The block is the person, not the branch, so a merged slice does not
    // release it.
    expect(agentAvailability({ state: 'waiting', branch: 'feature/done' }, true)).toBe('');
  });

  it('refuses a running agent still holding an unlanded branch', () => {
    expect(agentAvailability({ state: 'running', branch: 'feature/x' }, false)).toBe('');
  });
});

describe('a registry entry answers the fleet directly', () => {
  // An entry as a registry reader leaves it in the window between finishing a
  // slice and being handed the next: `branch` cleared to `''`.
  const entry = (branch: string) => ({ identity: 'manifest', branch, state: 'running' });

  it('counts an agent between units as free', () => {
    expect(freeAgentCount([entry('')], pulse([]))).toBe(1);
    expect(freeAgentLabels([entry('')], pulse([]))).toEqual(['(between slices)']);
  });

  it('counts nothing free while the same agent still holds an unlanded branch', () => {
    expect(freeAgentCount([entry('feature/x')], pulse([]))).toBe(0);
  });
});
