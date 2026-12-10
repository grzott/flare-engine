import { describe, expect, test } from 'bun:test';
import * as layout from '../../../src/core/motion/layout';

/** Whether `offsets` are whole numbers in 0..`length` − 1, no two the same. */
const areDistinctSlots = (offsets: readonly number[], length: number): boolean =>
  new Set(offsets).size === offsets.length &&
  offsets.every((offset) => Number.isInteger(offset) && offset >= 0 && offset < length);

describe('fragment layout', () => {
  test('the fragment offsets are distinct slots of a FRAG_STRIDE row', () => {
    expect(
      areDistinctSlots(
        [
          layout.HX,
          layout.HY,
          layout.VX,
          layout.VY,
          layout.A0,
          layout.OMEGA,
          layout.DELAY,
          layout.LIFE,
          layout.MASS,
          layout.VZ,
          layout.SRC,
          layout.CX,
        ],
        layout.FRAG_STRIDE,
      ),
    ).toBe(true);
  });

  test('the physics offsets are distinct slots of a PHYS_LEN block', () => {
    expect(
      areDistinctSlots(
        [
          layout.GX,
          layout.GY,
          layout.DRAG,
          layout.ADRAG,
          layout.DEPTH,
          layout.OP0,
          layout.OP1,
          layout.SC0,
          layout.SC1,
          layout.FADE_START,
          layout.REVERSE_MODE,
          layout.OMEGA0,
          layout.ZETA,
          layout.TOTAL,
          layout.COLLIDE,
          layout.SIM,
        ],
        layout.PHYS_LEN,
      ),
    ).toBe(true);
  });

  test('the simulation offsets are distinct slots of a SIM_STRIDE row', () => {
    expect(
      areDistinctSlots(
        [
          layout.SIM_X,
          layout.SIM_Y,
          layout.SIM_VX,
          layout.SIM_VY,
          layout.SIM_ROTATION,
          layout.SIM_OMEGA,
          layout.SIM_STEPS,
        ],
        layout.SIM_STRIDE,
      ),
    ).toBe(true);
  });

  test('the collision block has room for its four walls', () => {
    expect(layout.SIM_HEADER).toBeGreaterThanOrEqual(4);
  });
});
