import { describe, expect, test } from 'bun:test';
import type { GamepadSnapshot } from '../src/gamepad.js';
import { applyRemap, applyRemapInto, createIdentityRemap, type RemapTable } from '../src/remap.js';

type Button = GamepadSnapshot['buttons'][number];

function emptySnapshot(): GamepadSnapshot {
  return { id: '', index: 0, timestamp: 0, buttons: [], axes: [] };
}

const snap: GamepadSnapshot = {
  id: 'pad-x',
  index: 2,
  timestamp: 1234,
  buttons: [
    { pressed: true, value: 1 },
    { pressed: false, value: 0 },
    { pressed: true, value: 0.5 },
    { pressed: false, value: 0.25 },
  ],
  axes: [0.5, -0.25, 1],
};

/** What `snap` remaps to: `snap`'s identity fields plus the given logical buttons and axes. */
function remapped(buttons: Button[], axes: number[]): GamepadSnapshot {
  return { id: 'pad-x', index: 2, timestamp: 1234, buttons, axes };
}

const released: Button = { pressed: false, value: 0 };

const identity = createIdentityRemap(4, 3);
const swapped: RemapTable = {
  buttons: [1, 0, 3, 2],
  axes: [
    { index: 1, invert: false, scale: 1 },
    { index: 0, invert: false, scale: 1 },
  ],
};
const invertedScaled: RemapTable = {
  buttons: [2],
  axes: [
    { index: 0, invert: true, scale: 0.5 },
    { index: 2, invert: false, scale: 2 },
  ],
};
const unmapped: RemapTable = {
  buttons: [9, 0, 17],
  axes: [
    { index: 7, invert: false, scale: 1 },
    { index: 1, invert: false, scale: 1 },
  ],
};
const wide = createIdentityRemap(17, 4);
const empty: RemapTable = { buttons: [], axes: [] };

const identityExpected = remapped(
  [
    { pressed: true, value: 1 },
    { pressed: false, value: 0 },
    { pressed: true, value: 0.5 },
    { pressed: false, value: 0.25 },
  ],
  [0.5, -0.25, 1],
);
const swappedExpected = remapped(
  [
    { pressed: false, value: 0 },
    { pressed: true, value: 1 },
    { pressed: false, value: 0.25 },
    { pressed: true, value: 0.5 },
  ],
  [-0.25, 0.5],
);
const invertedScaledExpected = remapped([{ pressed: true, value: 0.5 }], [-0.25, 2]);
const unmappedExpected = remapped([released, { pressed: true, value: 1 }, released], [0, -0.25]);
const wideExpected = remapped(
  [
    { pressed: true, value: 1 },
    { pressed: false, value: 0 },
    { pressed: true, value: 0.5 },
    { pressed: false, value: 0.25 },
    ...Array.from({ length: 13 }, () => released),
  ],
  [0.5, -0.25, 1, 0],
);
const emptyExpected = remapped([], []);

const tables: [string, RemapTable, GamepadSnapshot][] = [
  ['identity', identity, identityExpected],
  ['swapped buttons and axes', swapped, swappedExpected],
  ['inverted and scaled axes', invertedScaled, invertedScaledExpected],
  ['unmapped physical buttons and axes', unmapped, unmappedExpected],
  ['wider than the snapshot', wide, wideExpected],
  ['empty', empty, emptyExpected],
];

describe('applyRemapInto', () => {
  for (const [name, table, expected] of tables) {
    test(`writes the remapped snapshot into out: ${name}`, () => {
      const out = emptySnapshot();
      const result = applyRemapInto(snap, table, out);
      expect(result).toBe(out);
      expect(result).toEqual(expected);
    });

    test(`applyRemap returns the same remapped snapshot: ${name}`, () => {
      expect(applyRemap(snap, table)).toEqual(expected);
    });
  }

  test('unmapped buttons read released and unmapped axes read 0', () => {
    const out = applyRemapInto(snap, unmapped, emptySnapshot());
    expect(out.buttons).toEqual([
      { pressed: false, value: 0 },
      { pressed: true, value: 1 },
      { pressed: false, value: 0 },
    ]);
    expect(out.axes[0]).toBeCloseTo(0);
    expect(out.axes[1]).toBe(-0.25);
    expect(out.id).toBe('pad-x');
    expect(out.index).toBe(2);
    expect(out.timestamp).toBe(1234);
  });

  test('an unmapped inverted axis reads 0', () => {
    const table: RemapTable = { buttons: [], axes: [{ index: 7, invert: true, scale: 1 }] };
    const out = applyRemapInto(snap, table, emptySnapshot());
    expect(out.axes).toHaveLength(1);
    expect(out.axes[0]).toBeCloseTo(0);
  });

  test('reuses the scratch arrays and button objects across calls', () => {
    const out = emptySnapshot();
    applyRemapInto(snap, swapped, out);
    const buttons = out.buttons;
    const axes = out.axes;
    const first = out.buttons[0];

    const next: GamepadSnapshot = {
      id: 'pad-y',
      index: 1,
      timestamp: 99,
      buttons: [
        { pressed: false, value: 0 },
        { pressed: false, value: 0 },
        { pressed: false, value: 0 },
        { pressed: true, value: 0.75 },
      ],
      axes: [-1, 1, 0],
    };
    applyRemapInto(next, swapped, out);
    expect(out.buttons).toBe(buttons);
    expect(out.axes).toBe(axes);
    expect(out.buttons[0]).toBe(first as Button);
    expect(out).toEqual({
      id: 'pad-y',
      index: 1,
      timestamp: 99,
      buttons: [
        { pressed: false, value: 0 },
        { pressed: false, value: 0 },
        { pressed: true, value: 0.75 },
        { pressed: false, value: 0 },
      ],
      axes: [1, -1],
    });
    expect(out).toEqual(applyRemap(next, swapped));
  });

  test('a scratch grows for a larger table and shrinks for a smaller one', () => {
    const out = emptySnapshot();
    applyRemapInto(snap, identity, out);
    applyRemapInto(snap, wide, out);
    expect(out.buttons).toHaveLength(17);
    expect(out.axes).toHaveLength(4);
    expect(out).toEqual(wideExpected);
    expect(out).toEqual(applyRemap(snap, wide));

    applyRemapInto(snap, invertedScaled, out);
    expect(out.buttons).toHaveLength(1);
    expect(out.axes).toHaveLength(2);
    expect(out).toEqual(invertedScaledExpected);
    expect(out).toEqual(applyRemap(snap, invertedScaled));
  });

  test('does not mutate the source snapshot', () => {
    const copy = structuredClone(snap);
    applyRemapInto(snap, swapped, emptySnapshot());
    expect(snap).toEqual(copy);
  });

  test('applyRemap still returns a fresh snapshot each call', () => {
    const a = applyRemap(snap, identity);
    const b = applyRemap(snap, identity);
    expect(a).not.toBe(b);
    expect(a.buttons).not.toBe(b.buttons);
    expect(a.buttons[0]).not.toBe(b.buttons[0] as Button);
    expect(a.axes).not.toBe(b.axes);
    expect(a.buttons[0]).not.toBe(snap.buttons[0] as Button);
  });
});
