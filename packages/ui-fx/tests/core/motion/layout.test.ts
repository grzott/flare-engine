import { describe, expect, test } from 'bun:test';
import * as layout from '../../../src/core/motion/layout';

describe('fragment layout', () => {
  test('a fragment is 12 floats at the documented offsets', () => {
    expect(layout.FRAG_STRIDE).toBe(12);
    expect([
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
    ]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  test('the physics block is 16 floats', () => {
    expect(layout.PHYS_LEN).toBe(16);
    expect([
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
    ]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  });

  test('a simulated piece is 7 floats, after the 4 walls of the collision block', () => {
    expect(layout.SIM_HEADER).toBe(4);
    expect(layout.SIM_STRIDE).toBe(7);
    expect([
      layout.SIM_X,
      layout.SIM_Y,
      layout.SIM_VX,
      layout.SIM_VY,
      layout.SIM_ROTATION,
      layout.SIM_OMEGA,
      layout.SIM_STEPS,
    ]).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
});
