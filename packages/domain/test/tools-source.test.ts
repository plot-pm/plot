import { describe, expect, it } from 'vitest';
import { toolsSourceOf } from '../src/rules/tools-source.ts';

describe('toolsSourceOf', () => {
  it('answers vendored where the tools tree holds both bundles', () => {
    expect(toolsSourceOf({ verifyBundle: true, localChecksBundle: true })).toBe('vendored');
  });

  it('answers installed where either bundle is absent', () => {
    expect(toolsSourceOf({ verifyBundle: false, localChecksBundle: true })).toBe('installed');
    expect(toolsSourceOf({ verifyBundle: true, localChecksBundle: false })).toBe('installed');
    expect(toolsSourceOf({ verifyBundle: false, localChecksBundle: false })).toBe('installed');
  });
});
