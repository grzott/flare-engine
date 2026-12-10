import { describe, expect, test } from 'bun:test';
import { NoopAchievementsProvider } from '../src/provider.js';

describe('NoopAchievementsProvider', () => {
  test('unlock resolves silently', async () => {
    const r = await NoopAchievementsProvider.unlock('first_blood');
    expect(r).toBeUndefined();
  });

  test('unlock with partial progress resolves to undefined and retains nothing', async () => {
    expect(await NoopAchievementsProvider.unlock('marathon', 0.5)).toBeUndefined();
    expect(await NoopAchievementsProvider.getState('marathon')).toEqual({
      id: 'marathon',
      unlocked: false,
      progress: 0,
    });
    expect(await NoopAchievementsProvider.getAll()).toEqual([]);
  });

  test('getState returns default false/0 for any id', async () => {
    const s = await NoopAchievementsProvider.getState('anything');
    expect(s).toEqual({ id: 'anything', unlocked: false, progress: 0 });
  });

  test('getState echoes the requested id', async () => {
    const a = await NoopAchievementsProvider.getState('a');
    const b = await NoopAchievementsProvider.getState('b');
    expect(a.id).toBe('a');
    expect(b.id).toBe('b');
  });

  test('getAll returns empty array', async () => {
    const all = await NoopAchievementsProvider.getAll();
    expect(all).toEqual([]);
  });
});
