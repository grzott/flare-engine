import { describe, expect, it, mock } from 'bun:test';

// createContext is recorded so the test asserts what game-context.ts passed and exports.
const createContextCalls: unknown[] = [];
const createdContexts: object[] = [];

mock.module('react', () => ({
  createContext: (defaultValue: unknown) => {
    createContextCalls.push(defaultValue);
    const context = {};
    createdContexts.push(context);
    return context;
  },
}));

// Dynamic import after mocks are set up
const { GameContext } = await import('../src/game-context.js');

describe('GameContext', () => {
  it('creates exactly one context, defaulted to null, and exports it', () => {
    expect(createContextCalls).toEqual([null]);
    expect(GameContext as unknown).toBe(createdContexts[0]);
  });
});
