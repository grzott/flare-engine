import { beforeEach, describe, expect, mock, test } from 'bun:test';
import * as RealReact from 'react';
import { createContextReader } from '../../../scripts/test-support/context-hook.js';
import { type AnalyticsProvider, NoopAnalyticsProvider } from '../src/provider.js';

// This package has no renderer to mount a tree with, so only `useContext` is replaced;
// `createContext` stays real and the reader resolves the real context object.
const reader = createContextReader();
mock.module('react', () => ({ ...RealReact, useContext: reader.useContext }));

const { AnalyticsContext, useAnalytics } = await import('../src/context.js');

beforeEach(() => {
  reader.reset();
});

describe('useAnalytics', () => {
  test('returns NoopAnalyticsProvider when no provider is mounted', () => {
    expect(useAnalytics()).toBe(NoopAnalyticsProvider);
  });

  test('returns the value provided on AnalyticsContext', () => {
    const provider: AnalyticsProvider = { ...NoopAnalyticsProvider };
    reader.provide(AnalyticsContext, provider);
    expect(useAnalytics()).toBe(provider);
  });
});
