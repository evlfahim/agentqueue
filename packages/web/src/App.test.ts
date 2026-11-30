import { describe, it, expect } from 'vitest';
import { smokeTest } from '@agentqueue/core';

describe('web smoke', () => {
  it('core import works', () => {
    expect(smokeTest().ok).toBe(true);
  });
});
