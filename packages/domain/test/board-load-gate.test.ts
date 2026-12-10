import { describe, expect, it } from 'vitest';
import { finishLoad, IDLE_LOAD_GATE, requestLoad, type BoardLoadGate } from '../src/rules/board-load-gate.js';

const BUSY: BoardLoadGate = { inFlight: true, again: false };

describe('requestLoad', () => {
  it('starts a request on an idle gate for either cause', () => {
    for (const cause of ['poll', 'demand'] as const) {
      expect(requestLoad(IDLE_LOAD_GATE, cause)).toEqual({ answer: 'start', gate: { inFlight: true, again: false } });
    }
  });

  it('queues a demand and drops a poll while a request is in flight', () => {
    expect(requestLoad(BUSY, 'demand')).toEqual({ answer: 'queued', gate: { inFlight: true, again: true } });
    expect(requestLoad(BUSY, 'poll')).toEqual({ answer: 'dropped', gate: BUSY });
  });

  it('sets again once for ten demands during one request', () => {
    let gate = BUSY;
    for (let i = 0; i < 10; i++) gate = requestLoad(gate, 'demand').gate;
    expect(gate).toEqual({ inFlight: true, again: true });
    const first = finishLoad(gate);
    expect(first.runAgain).toBe(true);
    expect(finishLoad(first.gate)).toEqual({ runAgain: false, gate: IDLE_LOAD_GATE });
  });
});

describe('finishLoad', () => {
  it('runs one follow-up that holds the slot after a queued demand', () => {
    const gate = requestLoad(BUSY, 'demand').gate;
    expect(finishLoad(gate)).toEqual({ runAgain: true, gate: { inFlight: true, again: false } });
  });

  it('answers the idle gate when only polls arrived during the request', () => {
    let gate = BUSY;
    for (let i = 0; i < 3; i++) gate = requestLoad(gate, 'poll').gate;
    expect(finishLoad(gate)).toEqual({ runAgain: false, gate: IDLE_LOAD_GATE });
  });
});
