import { describe, expect, it } from 'bun:test';
import { createUpgradeTrack } from '../src/index.js';

const track = createUpgradeTrack({ base: 500, growth: 1.5, cap: 10 });

describe('createUpgradeTrack — price', () => {
  it('level 0 returns base', () => {
    expect(track.price(0)).toBe(500);
  });

  it('level 1 = round(base * growth^1)', () => {
    expect(track.price(1)).toBe(750);
  });

  it('level 3 = round(base * growth^3), a half rounding up', () => {
    expect(track.price(3)).toBe(1688); // 1687.5
  });

  it('at cap returns Infinity', () => {
    expect(track.price(10)).toBe(Number.POSITIVE_INFINITY);
  });

  it('above cap returns Infinity', () => {
    expect(track.price(99)).toBe(Number.POSITIVE_INFINITY);
  });

  it('every level below the cap is round(base * growth^level) (known-answer table)', () => {
    const cases: readonly (readonly [number, number])[] = [
      [0, 500],
      [1, 750],
      [2, 1125],
      [3, 1688], // 1687.5
      [4, 2531], // 2531.25
      [5, 3797], // 3796.875
      [6, 5695], // 5695.3125
      [7, 8543], // 8542.96875
      [8, 12814], // 12814.453125
      [9, 19222], // 19221.6796875
    ];
    for (const [level, want] of cases) {
      expect([level, track.price(level)]).toEqual([level, want]);
    }
  });
});

describe('createUpgradeTrack — canBuy', () => {
  it('returns false when at cap', () => {
    expect(track.canBuy(999999, 10)).toBe(false);
  });

  it('returns false when wallet insufficient', () => {
    expect(track.canBuy(499, 0)).toBe(false);
  });

  it('returns true when wallet exactly meets price', () => {
    expect(track.canBuy(500, 0)).toBe(true);
  });

  it('returns true with surplus wallet', () => {
    expect(track.canBuy(10000, 3)).toBe(true);
  });
});

describe('createUpgradeTrack — buy', () => {
  it('blocked when at cap', () => {
    const r = track.buy(99999, 10);
    expect(r.ok).toBe(false);
    expect(r.wallet).toBe(99999);
    expect(r.level).toBe(10);
  });

  it('blocked when wallet insufficient', () => {
    const r = track.buy(100, 0);
    expect(r.ok).toBe(false);
    expect(r.wallet).toBe(100);
    expect(r.level).toBe(0);
  });

  it('successful buy deducts price and increments level', () => {
    const r = track.buy(1000, 0);
    expect(r.ok).toBe(true);
    expect(r.wallet).toBe(500);
    expect(r.level).toBe(1);
  });

  it('blocked one short of the price leaves the wallet untouched', () => {
    const wallet = 499;
    const r = track.buy(wallet, 0);
    expect(r.ok).toBe(false);
    expect(r.wallet).toBe(wallet);
  });
});

describe('createUpgradeTrack — resolveStats', () => {
  it('zero level: stat stays at base', () => {
    const r = track.resolveStats({ hp: 100 }, { hp: 15 }, () => 0);
    expect(r.hp).toBe(100);
  });

  it('level 3: base + delta * 3', () => {
    const r = track.resolveStats({ hp: 100 }, { hp: 15 }, () => 3);
    expect(r.hp).toBe(145);
  });

  it('negative level clamped to 0', () => {
    const r = track.resolveStats({ hp: 100 }, { hp: 15 }, () => -5);
    expect(r.hp).toBe(100);
  });

  it('multiple keys resolved independently', () => {
    const r = track.resolveStats({ hp: 100, speed: 1.0 }, { hp: 15, speed: 0.03 }, (k) =>
      k === 'hp' ? 2 : 5,
    );
    expect(r.hp).toBe(130);
    expect(r.speed).toBeCloseTo(1.15, 10);
  });

  it('reads each key level from a caller-held record', () => {
    const base = { hp: 100, speed: 1.0 };
    const deltas = { hp: 15, speed: 0.03 };
    const levels = { hp: 4, speed: 3 };
    const r = track.resolveStats(base, deltas, (k) => levels[k as keyof typeof levels] ?? 0);
    expect(r.hp).toBe(160);
    expect(r.speed).toBeCloseTo(1.09, 10);
  });
});
