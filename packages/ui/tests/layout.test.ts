import { describe, expect, test } from 'bun:test';
import { resolveLayout } from '../src/layout.js';

describe('resolveLayout', () => {
  test('returns an empty array for zero children', () => {
    expect(resolveLayout({ width: 100, height: 100, direction: 'row' }, [])).toEqual([]);
  });

  test('row with fixed basis, no gap, starts at 0,0', () => {
    const rects = resolveLayout({ width: 300, height: 50, direction: 'row' }, [
      { basis: 100 },
      { basis: 100 },
      { basis: 100 },
    ]);
    expect(rects.map((r) => r.x)).toEqual([0, 100, 200]);
    expect(rects.every((r) => r.y === 0)).toBe(true);
    expect(rects.every((r) => r.height === 50)).toBe(true);
  });

  test('column with padding offsets the first rect', () => {
    const rects = resolveLayout(
      {
        width: 100,
        height: 300,
        direction: 'column',
        padding: { top: 10, left: 20, right: 0, bottom: 0 },
      },
      [{ basis: 50 }, { basis: 50 }],
    );
    const first = rects[0];
    const second = rects[1];
    if (!first || !second) throw new Error('expected two rects');
    expect(first.y).toBe(10);
    expect(first.x).toBe(20);
    expect(second.y).toBe(60);
  });

  test('gap spaces children along the main axis', () => {
    const rects = resolveLayout({ width: 300, height: 50, direction: 'row', gap: 10 }, [
      { basis: 50 },
      { basis: 50 },
      { basis: 50 },
    ]);
    expect(rects.map((r) => r.x)).toEqual([0, 60, 120]);
  });

  test('grow distributes leftover space proportionally', () => {
    const rects = resolveLayout({ width: 300, height: 50, direction: 'row' }, [
      { basis: 50, grow: 1 },
      { basis: 50, grow: 2 },
    ]);
    // leftover = 300 - 100 = 200; first gets 50 + 200*1/3 ≈ 116.67, second 50 + 200*2/3 ≈ 183.33
    const first = rects[0];
    const second = rects[1];
    if (!first || !second) throw new Error('expected two rects');
    expect(first.width).toBeCloseTo(116.667, 1);
    expect(second.width).toBeCloseTo(183.333, 1);
    expect(first.width + second.width).toBeCloseTo(300, 5);
  });

  test('justifyContent: center offsets by half the free space', () => {
    const rects = resolveLayout(
      { width: 300, height: 50, direction: 'row', justifyContent: 'center' },
      [{ basis: 100 }],
    );
    const first = rects[0];
    if (!first) throw new Error('expected rect');
    expect(first.x).toBe(100);
  });

  test('justifyContent: space-between spreads to the edges', () => {
    const rects = resolveLayout(
      { width: 300, height: 50, direction: 'row', justifyContent: 'space-between' },
      [{ basis: 50 }, { basis: 50 }, { basis: 50 }],
    );
    expect(rects.map((r) => r.x)).toEqual([0, 125, 250]);
  });

  test('alignItems: stretch fills the cross axis', () => {
    const rects = resolveLayout(
      { width: 300, height: 50, direction: 'row', alignItems: 'stretch' },
      [{ basis: 100 }],
    );
    const first = rects[0];
    if (!first) throw new Error('expected rect');
    expect(first.height).toBe(50);
  });

  test('alignItems: center centers children with explicit crossSize', () => {
    const rects = resolveLayout(
      { width: 300, height: 50, direction: 'row', alignItems: 'center' },
      [{ basis: 100, crossSize: 20 }],
    );
    const first = rects[0];
    if (!first) throw new Error('expected rect');
    expect(first.y).toBe(15);
    expect(first.height).toBe(20);
  });

  test('column direction uses height as the main axis', () => {
    const rects = resolveLayout({ width: 100, height: 300, direction: 'column' }, [
      { basis: 100 },
      { basis: 100 },
      { basis: 100 },
    ]);
    expect(rects.map((r) => r.y)).toEqual([0, 100, 200]);
    expect(rects.every((r) => r.x === 0)).toBe(true);
    expect(rects.every((r) => r.width === 100)).toBe(true);
  });

  test('padding reduces the available cross axis for stretch', () => {
    const rects = resolveLayout(
      {
        width: 300,
        height: 100,
        direction: 'row',
        padding: { top: 10, bottom: 10, left: 0, right: 0 },
      },
      [{ basis: 100 }],
    );
    const first = rects[0];
    if (!first) throw new Error('expected rect');
    expect(first.height).toBe(80);
    expect(first.y).toBe(10);
  });

  test('justifyContent: space-evenly splits free space into n+1 gaps', () => {
    const rects = resolveLayout(
      { width: 400, height: 50, direction: 'row', justifyContent: 'space-evenly' },
      [{ basis: 100 }, { basis: 100 }],
    );
    // free = 200, gap = 200/3 ≈ 66.67
    const a = rects[0];
    const b = rects[1];
    if (!a || !b) throw new Error('expected two rects');
    expect(a.x).toBeCloseTo(66.667, 1);
    expect(b.x).toBeCloseTo(233.333, 1);
  });

  test('justifyContent: end pushes the children against the far edge', () => {
    const rects = resolveLayout(
      { width: 300, height: 50, direction: 'row', justifyContent: 'end' },
      [{ basis: 100 }, { basis: 50 }],
    );
    // free = 300 - 150 = 150
    expect(rects.map((r) => r.x)).toEqual([150, 250]);
  });

  test('justifyContent: end measures free space inside left + right padding', () => {
    const rects = resolveLayout(
      {
        width: 300,
        height: 50,
        direction: 'row',
        justifyContent: 'end',
        padding: { left: 10, right: 30 },
      },
      [{ basis: 100 }],
    );
    // main size = 300 - 10 - 30 = 260; free = 160; x = left pad 10 + 160
    expect(rects).toEqual([{ x: 170, y: 0, width: 100, height: 50 }]);
  });

  test('justifyContent: end in a column stops at the bottom padding', () => {
    const rects = resolveLayout(
      {
        width: 100,
        height: 300,
        direction: 'column',
        justifyContent: 'end',
        padding: { top: 10, bottom: 40 },
      },
      [{ basis: 50 }],
    );
    // main size = 300 - 10 - 40 = 250; free = 200; y = top pad 10 + 200
    expect(rects).toEqual([{ x: 0, y: 210, width: 100, height: 50 }]);
  });

  test('justifyContent: space-around puts half a gap at each edge', () => {
    const rects = resolveLayout(
      { width: 300, height: 50, direction: 'row', justifyContent: 'space-around' },
      [{ basis: 50 }, { basis: 50 }],
    );
    // free = 200, per-child share = 100: edges get 50, the gap between children 100
    expect(rects.map((r) => r.x)).toEqual([50, 200]);
  });

  test('justifyContent: space-around starts after the left padding and adds to gap', () => {
    const rects = resolveLayout(
      {
        width: 300,
        height: 50,
        direction: 'row',
        justifyContent: 'space-around',
        gap: 10,
        padding: { left: 20 },
      },
      [{ basis: 50 }, { basis: 50 }],
    );
    // main size = 280; used = 100 + gap 10; free = 170, share = 85
    // first x = 20 + 42.5; second x = 62.5 + 50 + (10 + 85)
    expect(rects.map((r) => r.x)).toEqual([62.5, 207.5]);
  });

  test('grow fills the main axis left between left and right padding', () => {
    const rects = resolveLayout(
      { width: 300, height: 50, direction: 'row', padding: { left: 20, right: 30 } },
      [{ grow: 1 }],
    );
    // 300 - 20 - 30 = 250
    expect(rects).toEqual([{ x: 20, y: 0, width: 250, height: 50 }]);
  });

  test('alignItems: start pins children to the cross-axis start, after padding', () => {
    const rects = resolveLayout(
      { width: 300, height: 50, direction: 'row', alignItems: 'start', padding: { top: 5 } },
      [{ basis: 100, crossSize: 20 }],
    );
    expect(rects).toEqual([{ x: 0, y: 5, width: 100, height: 20 }]);
  });

  test('alignItems: end pins children to the cross-axis end, before padding', () => {
    const rects = resolveLayout(
      {
        width: 300,
        height: 50,
        direction: 'row',
        alignItems: 'end',
        padding: { top: 5, bottom: 10 },
      },
      [{ basis: 100, crossSize: 20 }],
    );
    // cross size = 50 - 5 - 10 = 35; offset = 35 - 20 = 15; y = top pad 5 + 15
    expect(rects).toEqual([{ x: 0, y: 20, width: 100, height: 20 }]);
  });

  test('alignItems: end in a column offsets x', () => {
    const rects = resolveLayout(
      { width: 100, height: 300, direction: 'column', alignItems: 'end' },
      [{ basis: 40, crossSize: 30 }],
    );
    expect(rects).toEqual([{ x: 70, y: 0, width: 30, height: 40 }]);
  });

  test('crossSize overrides stretch', () => {
    const rects = resolveLayout(
      { width: 300, height: 50, direction: 'row', alignItems: 'stretch' },
      [{ basis: 100, crossSize: 20 }],
    );
    expect(rects).toEqual([{ x: 0, y: 0, width: 100, height: 20 }]);
  });

  test('a child with no crossSize has zero cross length under non-stretch alignment', () => {
    const container = { width: 300, height: 50, direction: 'row' } as const;

    expect(resolveLayout({ ...container, alignItems: 'start' }, [{ basis: 100 }])).toEqual([
      { x: 0, y: 0, width: 100, height: 0 },
    ]);
    expect(resolveLayout({ ...container, alignItems: 'center' }, [{ basis: 100 }])).toEqual([
      { x: 0, y: 25, width: 100, height: 0 },
    ]);
    expect(resolveLayout({ ...container, alignItems: 'end' }, [{ basis: 100 }])).toEqual([
      { x: 0, y: 50, width: 100, height: 0 },
    ]);
  });

  test('children wider than the container overflow past the end, never before the start', () => {
    const container = { width: 100, height: 50, direction: 'row' } as const;
    const children = [{ basis: 80 }, { basis: 80 }];

    // 160 of basis in 100 of space: free space clamps to 0, so every justify starts at 0.
    for (const justifyContent of [
      'start',
      'end',
      'center',
      'space-between',
      'space-around',
      'space-evenly',
    ] as const) {
      const rects = resolveLayout({ ...container, justifyContent }, children);
      expect(rects.map((r) => r.x)).toEqual([0, 80]);
      expect(rects.map((r) => r.width)).toEqual([80, 80]);
    }
  });

  test('an overflowing container gives grow children no extra space', () => {
    const rects = resolveLayout({ width: 100, height: 50, direction: 'row' }, [
      { basis: 80, grow: 1 },
      { basis: 80, grow: 1 },
    ]);
    expect(rects.map((r) => r.width)).toEqual([80, 80]);
    expect(rects.map((r) => r.x)).toEqual([0, 80]);
  });
});
