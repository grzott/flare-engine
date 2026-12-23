import { describe, expect, test } from 'bun:test';
import { createMemoryLeaderboards, type SeedScore } from '../src/memory.js';

const BOARD = 'daily_high_score';

function seeded(rows: readonly SeedScore[]) {
  return createMemoryLeaderboards({ seed: { [BOARD]: rows } });
}

describe('createMemoryLeaderboards', () => {
  test('ranks seeded competitors and the local submission descending', async () => {
    const lb = seeded([
      { playerId: 'a', displayName: 'A', score: 300 },
      { playerId: 'b', displayName: 'B', score: 200 },
      { playerId: 'c', displayName: 'C', score: 100 },
    ]);
    await lb.submitScore(BOARD, 250);

    const top = await lb.getTopN(BOARD, 10);
    expect(top.map((e) => e.score)).toEqual([300, 250, 200, 100]);
    expect(top.map((e) => e.rank)).toEqual([1, 2, 3, 4]);
    expect(top[1]?.playerId).toBe('local');
    expect(await lb.getPlayerRank(BOARD)).toBe(2);
  });

  test('breaks score ties by insertion order (first seeded ranks higher)', async () => {
    const lb = seeded([
      { playerId: 'first', displayName: 'First', score: 500 },
      { playerId: 'second', displayName: 'Second', score: 500 },
    ]);

    const top = await lb.getTopN(BOARD, 10);
    expect(top[0]?.playerId).toBe('first');
    expect(top[0]?.rank).toBe(1);
    expect(top[1]?.playerId).toBe('second');
    expect(top[1]?.rank).toBe(2);
  });

  test('keeps the local best score and replaces meta on a higher submission', async () => {
    const lb = createMemoryLeaderboards();

    await lb.submitScore(BOARD, 100, { run: 'first' });
    await lb.submitScore(BOARD, 50, { run: 'second' });

    let top = await lb.getTopN(BOARD, 10);
    expect(top).toHaveLength(1);
    expect(top[0]?.score).toBe(100);
    expect(top[0]?.meta).toEqual({ run: 'first' });

    await lb.submitScore(BOARD, 200, { run: 'third' });
    top = await lb.getTopN(BOARD, 10);
    expect(top).toHaveLength(1);
    expect(top[0]?.score).toBe(200);
    expect(top[0]?.meta).toEqual({ run: 'third' });
    expect(await lb.getPlayerRank(BOARD)).toBe(1);
  });

  test('getTopN truncates to the n highest; the local rank is reported from outside the top N', async () => {
    const lb = seeded([
      { playerId: 'a', displayName: 'A', score: 300 },
      { playerId: 'b', displayName: 'B', score: 200 },
      { playerId: 'c', displayName: 'C', score: 100 },
    ]);
    await lb.submitScore(BOARD, 150);

    const top = await lb.getTopN(BOARD, 2);
    expect(top.map((e) => [e.playerId, e.score, e.rank])).toEqual([
      ['a', 300, 1],
      ['b', 200, 2],
    ]);
    expect(await lb.getPlayerRank(BOARD)).toBe(3);

    const top3 = await lb.getTopN(BOARD, 3);
    expect(top3.map((e) => e.playerId)).toEqual(['a', 'b', 'local']);
  });

  test('an equal resubmission is ignored: the first meta stays', async () => {
    const lb = createMemoryLeaderboards();

    await lb.submitScore(BOARD, 100, { run: 'a' });
    await lb.submitScore(BOARD, 100, { run: 'b' });

    const top = await lb.getTopN(BOARD, 10);
    expect(top).toHaveLength(1);
    expect(top[0]?.score).toBe(100);
    expect(top[0]?.meta).toEqual({ run: 'a' });
  });

  test('getPlayerRank is null on a seeded board the local player never submitted to', async () => {
    const lb = seeded([
      { playerId: 'a', displayName: 'A', score: 300 },
      { playerId: 'b', displayName: 'B', score: 200 },
    ]);

    expect(await lb.getPlayerRank(BOARD)).toBeNull();
    expect(await lb.getTopN(BOARD, 10)).toHaveLength(2);
  });

  test('a local score tying a seeded score ranks below it; seed meta passes through', async () => {
    const lb = seeded([{ playerId: 'a', displayName: 'A', score: 500, meta: { region: 'eu' } }]);
    await lb.submitScore(BOARD, 500);

    const top = await lb.getTopN(BOARD, 10);
    expect(top.map((e) => [e.playerId, e.rank])).toEqual([
      ['a', 1],
      ['local', 2],
    ]);
    expect(top[0]?.meta).toEqual({ region: 'eu' });
    expect(await lb.getPlayerRank(BOARD)).toBe(2);
  });

  test('uses configured local identity for submissions', async () => {
    const lb = createMemoryLeaderboards({ playerId: 'me', displayName: 'Me' });
    await lb.submitScore(BOARD, 42);

    const top = await lb.getTopN(BOARD, 10);
    expect(top[0]?.playerId).toBe('me');
    expect(top[0]?.displayName).toBe('Me');
  });

  test('a NaN score is ignored, so a later real score is recorded', async () => {
    const lb = seeded([{ playerId: 'a', displayName: 'A', score: 10 }]);

    await lb.submitScore(BOARD, Number.NaN, { run: 'broken' });
    expect(await lb.getPlayerRank(BOARD)).toBeNull();
    expect((await lb.getTopN(BOARD, 10)).map((e) => e.score)).toEqual([10]);

    await lb.submitScore(BOARD, 500, { run: 'real' });
    await lb.submitScore(BOARD, Number.NaN);
    const top = await lb.getTopN(BOARD, 10);
    expect(top.map((e) => [e.playerId, e.score, e.rank])).toEqual([
      ['local', 500, 1],
      ['a', 10, 2],
    ]);
    expect(top[0]?.meta).toEqual({ run: 'real' });
  });

  test('a NaN score on a board nobody submitted to leaves it empty', async () => {
    const lb = createMemoryLeaderboards();
    await lb.submitScore('fresh', Number.NaN);

    expect(await lb.getTopN('fresh', 10)).toEqual([]);
    expect(await lb.getPlayerRank('fresh')).toBeNull();
  });

  test('getTopN is empty for a board nobody submitted to', async () => {
    const lb = createMemoryLeaderboards();

    expect(await lb.getTopN('missing', 10)).toEqual([]);
  });

  test('getPlayerRank is null for a board nobody submitted to', async () => {
    const lb = createMemoryLeaderboards();

    expect(await lb.getPlayerRank('missing')).toBeNull();
  });

  test.each([0, -1])('getTopN with n = %d is empty on a board that has a score', async (n) => {
    const lb = createMemoryLeaderboards();
    await lb.submitScore(BOARD, 10);

    expect(await lb.getTopN(BOARD, n)).toEqual([]);
  });
});
