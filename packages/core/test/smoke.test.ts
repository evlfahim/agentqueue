import { describe, it, expect } from 'vitest';
import { smokeTest, CORE_VERSION } from '../src/index.js';

describe('core smoke test', () => {
  it('returns ok', () => {
    const r = smokeTest();
    expect(r.ok).toBe(true);
    expect(r.message).toContain('smoke');
  });
  it('exposes version', () => {
    expect(CORE_VERSION).toBe('0.1.0');
  });
});
