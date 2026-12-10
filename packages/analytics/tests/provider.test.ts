import { describe, expect, test } from 'bun:test';
import { NoopAnalyticsProvider } from '../src/provider.js';

describe('NoopAnalyticsProvider', () => {
  test('track resolves silently', async () => {
    expect(await NoopAnalyticsProvider.track('level_start')).toBeUndefined();
  });

  test('track with a props payload resolves to undefined', async () => {
    expect(
      await NoopAnalyticsProvider.track('level_start', { level: 1, seed: 42 }),
    ).toBeUndefined();
  });

  test('identify resolves to undefined', async () => {
    expect(await NoopAnalyticsProvider.identify('user-1', { plan: 'pro' })).toBeUndefined();
  });

  test('screen resolves to undefined', async () => {
    expect(await NoopAnalyticsProvider.screen('menu')).toBeUndefined();
  });

  test('flush resolves silently', async () => {
    expect(await NoopAnalyticsProvider.flush()).toBeUndefined();
  });
});
