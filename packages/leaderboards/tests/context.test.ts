import { beforeEach, describe, expect, mock, test } from 'bun:test';
import * as RealReact from 'react';
import { createContextReader } from '../../../scripts/test-support/context-hook.js';
import { type LeaderboardsProvider, NoopLeaderboardsProvider } from '../src/provider.js';

// This package has no renderer to mount a tree with, so only `useContext` is replaced;
// `createContext` stays real and the reader resolves the real context object.
const reader = createContextReader();
mock.module('react', () => ({ ...RealReact, useContext: reader.useContext }));

const { LeaderboardsContext, useLeaderboards } = await import('../src/context.js');

beforeEach(() => {
  reader.reset();
});

describe('useLeaderboards', () => {
  test('returns NoopLeaderboardsProvider when no provider is mounted', () => {
    expect(useLeaderboards()).toBe(NoopLeaderboardsProvider);
  });

  test('returns the value provided on LeaderboardsContext', () => {
    const provider: LeaderboardsProvider = { ...NoopLeaderboardsProvider };
    reader.provide(LeaderboardsContext, provider);
    expect(useLeaderboards()).toBe(provider);
  });
});
