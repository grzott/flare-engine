import { describe, expect, it } from 'bun:test';
import {
  advanceWindowedStreak,
  cappedBonus,
  remainingInWindow,
  windowExpired,
} from '../src/index.js';

describe('cappedBonus', () => {
  it('returns 0 for zero pay', () => {
    expect(cappedBonus(0, 0.5, 1.0)).toBe(0);
  });

  it('returns 0 for negative pay', () => {
    expect(cappedBonus(-10, 0.5, 1.0)).toBe(0);
  });

  it('floors the result', () => {
    expect(cappedBonus(10, 0.3, 1.0)).toBe(3);
    expect(cappedBonus(10, 0.35, 1.0)).toBe(3);
  });

  it('cap bounds the multiplier', () => {
    // frac=2.0 > capFrac=1.0 → min(2.0, 1.0)=1.0
    expect(cappedBonus(100, 2.0, 1.0)).toBe(100);
  });

  it('frac below cap is used directly', () => {
    expect(cappedBonus(100, 0.6, 1.0)).toBe(60);
  });

  it('a 4%-per-link chain bonus on pay 25 grows one unit per link up to the cap', () => {
    // [frac, bonus]: 25 × 0.04 = 1, 25 × 0.52 = 13, 25 × 1 = 25, and 1.2 is capped to 1.
    const cases: [number, number][] = [
      [0.04, 1],
      [0.52, 13],
      [1, 25],
      [1.2, 25],
    ];
    for (const [frac, bonus] of cases) {
      expect([frac, cappedBonus(25, frac, 1)]).toEqual([frac, bonus]);
    }
    // The same schedule fed the way a caller builds it, frac = chain × 0.04 for chains 1 to 30.
    const bonuses: number[] = [];
    for (let chain = 1; chain <= 30; chain++) bonuses.push(cappedBonus(25, chain * 0.04, 1));
    expect(bonuses).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 25,
      25, 25, 25, 25,
    ]);
  });
});

describe('advanceWindowedStreak', () => {
  it('lastT < 0 (first event) resets to 1', () => {
    expect(advanceWindowedStreak(5, 10, -1, 2.5)).toBe(1);
  });

  it('lastT = 0 is a real event time, not the "no prior event" sentinel', () => {
    expect(advanceWindowedStreak(3, 1.0, 0, 2.5)).toBe(4);
  });

  it('within window increments', () => {
    expect(advanceWindowedStreak(3, 12.0, 10.0, 2.5)).toBe(4);
  });

  it('exactly at window boundary still increments (<=)', () => {
    expect(advanceWindowedStreak(3, 12.5, 10.0, 2.5)).toBe(4);
  });

  it('beyond window resets to 1', () => {
    expect(advanceWindowedStreak(3, 12.51, 10.0, 2.5)).toBe(1);
  });

  it('increments or resets across gaps either side of a 2.5 s window', () => {
    // [prev, elapsed, lastT, streak]
    const cases: [number, number, number, number][] = [
      [1, 5.0, 3.0, 2], // gap 2.0: inside
      [10, 5.0, 2.6, 11], // gap 2.4: inside
      [7, 5.0, 2.4, 1], // gap 2.6: lapsed
      [1, 5.0, -1, 1], // no prior event
      [3, 10.0, 7.4, 1], // gap 2.6: lapsed
    ];
    for (const [prev, elapsed, lastT, streak] of cases) {
      expect([prev, elapsed, lastT, advanceWindowedStreak(prev, elapsed, lastT, 2.5)]).toEqual([
        prev,
        elapsed,
        lastT,
        streak,
      ]);
    }
  });
});

describe('windowExpired', () => {
  it('lastT < 0 never expires', () => {
    expect(windowExpired(1000, -1, 2.5)).toBe(false);
  });

  it('a window opened at lastT = 0 expires like any other', () => {
    expect(windowExpired(3.0, 0, 2.5)).toBe(true);
  });

  it('elapsed <= lastT + window is not expired', () => {
    expect(windowExpired(12.5, 10.0, 2.5)).toBe(false);
  });

  it('elapsed > lastT + window is expired', () => {
    expect(windowExpired(12.51, 10.0, 2.5)).toBe(true);
  });

  it('expires only once the gap exceeds a 2.5 s window', () => {
    // [elapsed, lastT, expired]
    const cases: [number, number, boolean][] = [
      [10.0, -1, false], // no prior event
      [12.5, 10.0, false], // gap exactly the window
      [12.51, 10.0, true], // gap 2.51
      [0.0, 0.0, false], // gap 0
      [5.1, 2.6, false], // gap 2.5: not past the window
    ];
    for (const [elapsed, lastT, expired] of cases) {
      expect([elapsed, lastT, windowExpired(elapsed, lastT, 2.5)]).toEqual([
        elapsed,
        lastT,
        expired,
      ]);
    }
  });
});

describe('remainingInWindow', () => {
  it('returns cap when none awarded', () => {
    expect(remainingInWindow(0, 8)).toBe(8);
  });

  it('decrements correctly', () => {
    expect(remainingInWindow(5, 8)).toBe(3);
  });

  it('clamps to 0 when at cap', () => {
    expect(remainingInWindow(8, 8)).toBe(0);
  });

  it('clamps to 0 when over cap', () => {
    expect(remainingInWindow(10, 8)).toBe(0);
  });

  it('counts down from a cap of 8 and stays at 0 past it', () => {
    const remaining: number[] = [];
    for (let awarded = 0; awarded <= 12; awarded++) remaining.push(remainingInWindow(awarded, 8));
    expect(remaining).toEqual([8, 7, 6, 5, 4, 3, 2, 1, 0, 0, 0, 0, 0]);
  });
});
