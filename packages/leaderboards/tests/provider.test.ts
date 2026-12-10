import { describe, expect, test } from 'bun:test';
import { NoopLeaderboardsProvider } from '../src/provider.js';

describe('NoopLeaderboardsProvider', () => {
  test('submitScore resolves with no value', async () => {
    const result = await NoopLeaderboardsProvider.submitScore('daily', 100);
    expect(result).toBeUndefined();
  });

  test('submitScore with a meta payload resolves to undefined and retains nothing', async () => {
    expect(await NoopLeaderboardsProvider.submitScore('daily', 100, { run: 1 })).toBeUndefined();
    expect(await NoopLeaderboardsProvider.getTopN('daily', 10)).toEqual([]);
    expect(await NoopLeaderboardsProvider.getPlayerRank('daily')).toBeNull();
  });

  test('getTopN returns empty array', async () => {
    const top = await NoopLeaderboardsProvider.getTopN('daily', 10);
    expect(top).toEqual([]);
  });

  test('getTopN returns the same shape regardless of n', async () => {
    expect(await NoopLeaderboardsProvider.getTopN('daily', 0)).toEqual([]);
    expect(await NoopLeaderboardsProvider.getTopN('daily', 1000)).toEqual([]);
  });

  test('getPlayerRank resolves to null', async () => {
    const rank = await NoopLeaderboardsProvider.getPlayerRank('daily');
    expect(rank).toBeNull();
  });
});
