import { heapStats } from 'bun:jsc';
import { describe, expect, it } from 'bun:test';
import { countAllocations } from '@flare-engine/testing/alloc';
import { createDropTable, rollDrop } from '../src/index.js';

type MyKind = 'medikit' | 'ammo' | 'bomb';

const TABLE = [
  { item: 'medikit' as MyKind, weight: 8 },
  { item: 'ammo' as MyKind, weight: 60 },
  { item: 'bomb' as MyKind, weight: 4 },
];
const THRESHOLDS: Partial<Record<MyKind, number>> = { medikit: 25, bomb: 40 };
const CHANCE = 0.12;
const ZERO_PITY: Record<MyKind, number> = { medikit: 0, ammo: 0, bomb: 0 };

describe('createDropTable — pity override', () => {
  it('fires medikit when medikit dry count + 1 == threshold', () => {
    const table = createDropTable(TABLE);
    const pity: Record<MyKind, number> = { medikit: 24, ammo: 0, bomb: 0 };
    const out = rollDrop(table, 0.99, 0.99, CHANCE, pity, THRESHOLDS);
    expect(out.item).toBe('medikit');
  });

  it('does NOT fire medikit when dry count + 1 < threshold (one below)', () => {
    const table = createDropTable(TABLE);
    // medikit: 23 -> 23 + 1 = 24 < 25 (threshold), must NOT trigger pity
    const pity: Record<MyKind, number> = { medikit: 23, ammo: 0, bomb: 0 };
    // chance gate closed (rollChance01 >= chancePerRoll) so only pity could fire
    const out = rollDrop(table, 0.99, 0.99, CHANCE, pity, THRESHOLDS);
    expect(out.item).toBe('none');
  });

  it('fires bomb when bomb threshold reached and medikit not yet due', () => {
    const table = createDropTable(TABLE);
    const pity: Record<MyKind, number> = { medikit: 0, ammo: 0, bomb: 39 };
    const out = rollDrop(table, 0.99, 0.99, CHANCE, pity, THRESHOLDS);
    expect(out.item).toBe('bomb');
  });

  it('medikit pity wins over bomb pity (first entry order)', () => {
    const table = createDropTable(TABLE);
    const pity: Record<MyKind, number> = { medikit: 24, ammo: 0, bomb: 39 };
    const out = rollDrop(table, 0.99, 0.99, CHANCE, pity, THRESHOLDS);
    expect(out.item).toBe('medikit');
  });

  it('pity fires even when rollChance01 is above chancePerRoll', () => {
    const table = createDropTable(TABLE);
    const pity: Record<MyKind, number> = { medikit: 24, ammo: 0, bomb: 0 };
    const out = rollDrop(table, 0.5, 0.99, CHANCE, pity, THRESHOLDS);
    expect(out.item).toBe('medikit');
  });
});

describe('createDropTable — chance gate', () => {
  it('rollChance01 >= chancePerRoll yields none without pity', () => {
    const table = createDropTable(TABLE);
    const out = rollDrop(table, 0.5, CHANCE, CHANCE, ZERO_PITY, {});
    expect(out.item).toBe('none');
  });

  it('rollChance01 < chancePerRoll triggers the table pick', () => {
    const table = createDropTable(TABLE);
    const out = rollDrop(table, 0.0, 0.0, CHANCE, ZERO_PITY, {});
    expect(out.item).toBe('medikit');
  });
});

describe('createDropTable — pity counter updates', () => {
  it('dropped item resets its counter to 0', () => {
    const table = createDropTable(TABLE);
    const pity: Record<MyKind, number> = { medikit: 24, ammo: 0, bomb: 0 };
    const out = rollDrop(table, 0.99, 0.99, CHANCE, pity, THRESHOLDS);
    expect(out.pity.medikit).toBe(0);
  });

  it('non-dropped items advance counter by 1', () => {
    const table = createDropTable(TABLE);
    const pity: Record<MyKind, number> = { medikit: 24, ammo: 5, bomb: 0 };
    const out = rollDrop(table, 0.99, 0.99, CHANCE, pity, THRESHOLDS);
    expect(out.item).toBe('medikit');
    expect(out.pity.ammo).toBe(6);
    expect(out.pity.bomb).toBe(1);
  });

  it('none result advances all counters by 1', () => {
    const table = createDropTable(TABLE);
    const pity: Record<MyKind, number> = { medikit: 3, ammo: 1, bomb: 2 };
    const out = rollDrop(table, 0.5, 0.99, CHANCE, pity, {});
    expect(out.item).toBe('none');
    expect(out.pity.medikit).toBe(4);
    expect(out.pity.ammo).toBe(2);
    expect(out.pity.bomb).toBe(3);
  });
});

describe('createDropTable — isAllowed gate', () => {
  it('gated kind excluded even on pity', () => {
    const table = createDropTable(TABLE);
    const pity: Record<MyKind, number> = { medikit: 24, ammo: 0, bomb: 39 };
    const out = rollDrop(
      table,
      0.99,
      0.99,
      CHANCE,
      pity,
      THRESHOLDS,
      (k) => k !== 'medikit' && k !== 'bomb',
    );
    // Both due items are gated and the chance gate is closed, so nothing drops.
    expect(out.item).toBe('none');
  });

  it('fully-gated pool with open chance gate fizzles to none', () => {
    const table = createDropTable(TABLE);
    const pity: Record<MyKind, number> = { medikit: 0, ammo: 0, bomb: 0 };
    // rollChance01=0.0 < chancePerRoll=1.0 — gate is open, but every entry blocked
    const out = rollDrop(table, 0.5, 0.0, 1.0, pity, {}, () => false);
    expect(out.item).toBe('none');
  });

  it('open chance gate with gated high-pity item picks only from allowed entries', () => {
    // bomb has high pity (threshold met) but is blocked by isAllowed.
    // medikit pity is also at threshold but blocked.
    // ammo is allowed. Chance gate is OPEN (rollChance01=0.0 < chancePerRoll=1.0).
    const table = createDropTable(TABLE);
    const pity: Record<MyKind, number> = { medikit: 24, ammo: 0, bomb: 39 };
    // isAllowed blocks medikit and bomb — only ammo survives the weighted pick.
    const out = rollDrop(
      table,
      0.5, // rollTable01 — lands on ammo (weight 60 dominates)
      0.0, // rollChance01 < chancePerRoll=1.0 → gate open
      1.0,
      pity,
      THRESHOLDS,
      (k) => k === 'ammo',
    );
    expect(out.item).toBe('ammo');
    expect(out.item).not.toBe('medikit');
    expect(out.item).not.toBe('bomb');
  });
});

describe('createDropTable — rollInto writes in place', () => {
  it('writes into out object in-place', () => {
    const table = createDropTable(TABLE);
    const pity: Record<MyKind, number> = { medikit: 24, ammo: 0, bomb: 0 };
    const out = { item: 'none' as MyKind | 'none', pity: { ...pity } };
    table.rollInto(0.99, 0.99, CHANCE, pity, THRESHOLDS, () => true, out);
    expect(out.item).toBe('medikit');
  });

  it('out.pity aliased to input pity — safe (reads before writes)', () => {
    const table = createDropTable(TABLE);
    const pity: Record<MyKind, number> = { medikit: 24, ammo: 5, bomb: 3 };
    const out = { item: 'none' as MyKind | 'none', pity };
    table.rollInto(0.99, 0.99, CHANCE, pity, THRESHOLDS, () => true, out);
    expect(out.item).toBe('medikit');
    expect(out.pity.medikit).toBe(0);
    expect(out.pity.ammo).toBe(6);
    expect(out.pity.bomb).toBe(4);
  });

  it('repeated rollInto calls are stable (no closure pollution)', () => {
    const table = createDropTable(TABLE);
    const zero: Record<MyKind, number> = { medikit: 0, ammo: 0, bomb: 0 };
    const out = { item: 'none' as MyKind | 'none', pity: { ...zero } };
    for (let i = 0; i < 20; i++) {
      table.rollInto(0.0, 0.0, CHANCE, zero, {}, () => true, out);
      expect(out.item).toBe('medikit');
    }
  });

  // Bounds retained heap only: the forced GC on both sides of the loop
  // collects per-roll garbage, so this does not measure whether rollInto
  // allocates.
  it('retains nothing across repeated rolls', () => {
    const table = createDropTable(TABLE);
    const pity: Record<MyKind, number> = { medikit: 0, ammo: 0, bomb: 0 };
    const out = { item: 'none' as MyKind | 'none', pity };
    const allowAll = (): boolean => true;
    // Alternates the weighted pick (chance gate open) with the pity path.
    const roll = (i: number): void =>
      table.rollInto((i % 97) / 97, (i % 2) * 0.99, CHANCE, pity, THRESHOLDS, allowAll, out);
    for (let i = 0; i < 2_000; i++) roll(i);

    Bun.gc(true);
    const objectsBefore = heapStats().objectCount;
    const bytesBefore = heapStats().heapSize;
    for (let i = 0; i < 20_000; i++) roll(i);
    Bun.gc(true);
    const objects = heapStats().objectCount - objectsBefore;
    const bytes = heapStats().heapSize - bytesBefore;

    // One object kept per roll would retain 20 000.
    expect(objects).toBeLessThan(2_000);
    expect(bytes).toBeLessThan(256 * 1024);
  });

  // Counts the objects a roll creates, collected or not.
  it('rollInto allocates nothing', () => {
    const table = createDropTable(TABLE);
    const pity: Record<MyKind, number> = { medikit: 0, ammo: 0, bomb: 0 };
    const out = { item: 'none' as MyKind | 'none', pity };
    const allowAll = (): boolean => true;
    const picked = { medikit: 0, ammo: 0, bomb: 0, none: 0 };
    let i = 0;
    // Alternates the weighted pick (chance gate open) with the pity path.
    const roll = (): void => {
      table.rollInto((i % 97) / 97, (i % 2) * 0.99, CHANCE, pity, THRESHOLDS, allowAll, out);
      picked[out.item]++;
      i++;
    };
    for (let n = 0; n < 2_000; n++) roll();

    expect(countAllocations(roll)).toBe(0);
    // Every outcome was rolled, so every branch of rollInto was measured.
    expect(Math.min(picked.medikit, picked.ammo, picked.bomb, picked.none)).toBeGreaterThan(0);
  });
});

describe('createDropTable — weighted distribution', () => {
  it('an even sweep of rolls splits by weight when no pity/chance gate', () => {
    const table = createDropTable(TABLE);
    const zero: Record<MyKind, number> = { medikit: 0, ammo: 0, bomb: 0 };
    const counts: Record<string, number> = {};
    const N = 200;
    for (let i = 0; i < N; i++) {
      const roll = i / N;
      const out = rollDrop(table, roll, 0.0, 1.0, zero, {});
      counts[out.item] = (counts[out.item] ?? 0) + 1;
    }
    // Roll i lands at i · 72 / 200 = 0.36 i on the cumulative weights 8 | 68 | 72:
    // medikit for i 0..22, ammo for i 23..188, bomb for i 189..199.
    expect(counts).toEqual({ medikit: 23, ammo: 166, bomb: 11 });
  });
});
