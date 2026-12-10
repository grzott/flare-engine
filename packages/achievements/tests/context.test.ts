import { beforeEach, describe, expect, mock, test } from 'bun:test';
import * as RealReact from 'react';
import { createContextReader } from '../../../scripts/test-support/context-hook.js';
import { type AchievementsProvider, NoopAchievementsProvider } from '../src/provider.js';

// This package has no renderer to mount a tree with, so only `useContext` is replaced;
// `createContext` stays real and the reader resolves the real context object.
const reader = createContextReader();
mock.module('react', () => ({ ...RealReact, useContext: reader.useContext }));

const { AchievementsContext, useAchievements } = await import('../src/context.js');

beforeEach(() => {
  reader.reset();
});

describe('useAchievements', () => {
  test('returns NoopAchievementsProvider when no provider is mounted', () => {
    expect(useAchievements()).toBe(NoopAchievementsProvider);
  });

  test('returns the value provided on AchievementsContext', () => {
    const provider: AchievementsProvider = { ...NoopAchievementsProvider };
    reader.provide(AchievementsContext, provider);
    expect(useAchievements()).toBe(provider);
  });
});
