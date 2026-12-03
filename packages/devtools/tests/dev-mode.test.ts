import { afterEach, describe, expect, it } from 'bun:test';
import { isDevMode } from '../src/dev-mode.js';

const g = globalThis as Record<string, unknown>;

// Deleted, not set to undefined: only an undeclared global exercises the typeof guard.
afterEach(() => {
  delete g.__DEV__;
});

describe('isDevMode', () => {
  it('returns false without throwing when __DEV__ is not declared (Bun default)', () => {
    delete g.__DEV__;
    expect('__DEV__' in g).toBe(false);
    expect(() => isDevMode()).not.toThrow();
    expect(isDevMode()).toBe(false);
  });

  it('returns false when __DEV__ is declared but undefined', () => {
    g.__DEV__ = undefined;
    expect(isDevMode()).toBe(false);
  });

  it('returns true when __DEV__ is set to true', () => {
    g.__DEV__ = true;
    expect(isDevMode()).toBe(true);
  });

  it('returns false when __DEV__ is explicitly false', () => {
    g.__DEV__ = false;
    expect(isDevMode()).toBe(false);
  });
});
