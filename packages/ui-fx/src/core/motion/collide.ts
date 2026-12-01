import type { PhysicsSpec } from '../presets';
import {
  A0,
  ADRAG,
  COLLIDE,
  DRAG,
  FRAG_STRIDE,
  GX,
  GY,
  HX,
  HY,
  OMEGA,
  PHYS_LEN,
  SIM,
  SIM_HEADER,
  SIM_OMEGA,
  SIM_ROTATION,
  SIM_STEPS,
  SIM_STRIDE,
  SIM_VX,
  SIM_VY,
  SIM_X,
  SIM_Y,
  VX,
  VY,
} from './layout';
import type { FragmentPose } from './pose';

/** Steps per second of a colliding run. */
const STEP_RATE = 120;
const DT = 1 / STEP_RATE;
/** Share of its speed into a wall that a piece leaves the wall with. */
const RESTITUTION = 0.35;
/** Share of its speed along a wall, and of its spin, that a piece keeps through a contact. */
const FRICTION = 0.8;

const CODE = { floor: 1, bounds: 2 } as const;

/**
 * Floats the state buffer of `count` pieces needs: `FRAG_STRIDE` per piece, and for a colliding
 * run the collision block after them, `SIM_HEADER` floats and `SIM_STRIDE` per piece.
 */
export function fragmentStateLength(count: number, collide: PhysicsSpec['collide']): number {
  const rows = count * FRAG_STRIDE;
  return collide === 'none' ? rows : rows + SIM_HEADER + count * SIM_STRIDE;
}

/**
 * Turn collision on for a run of `count` pieces: write the walls into the collision block of
 * `state`, mark every piece as not yet stepped, and set `COLLIDE` and `SIM` in `phys`. From then
 * on `fragmentPoseInto` steps the pieces instead of evaluating the closed form.
 *
 * `'floor'` is one wall, the bottom edge of the element. `'bounds'` is the element's box, all
 * four edges. A piece collides at its centroid.
 *
 * Throws a `RangeError` when `state` holds fewer than `fragmentStateLength(count, collide)`
 * floats, or `phys` fewer than `PHYS_LEN`.
 */
export function initCollisionInto(
  collide: Exclude<PhysicsSpec['collide'], 'none'>,
  count: number,
  widthPx: number,
  heightPx: number,
  state: Float32Array,
  phys: Float32Array,
): void {
  const needed = fragmentStateLength(count, collide);
  if (state.length < needed) {
    throw new RangeError(`initCollisionInto: state needs ${needed} numbers, got ${state.length}`);
  }
  if (phys.length < PHYS_LEN) {
    throw new RangeError(`initCollisionInto: phys needs ${PHYS_LEN} numbers, got ${phys.length}`);
  }
  const sim = count * FRAG_STRIDE;
  const walled = collide === 'bounds';
  state[sim] = walled ? 0 : Number.NEGATIVE_INFINITY;
  state[sim + 1] = walled ? 0 : Number.NEGATIVE_INFINITY;
  state[sim + 2] = walled ? widthPx : Number.POSITIVE_INFINITY;
  state[sim + 3] = heightPx;
  for (let i = 0; i < count; i++) state[sim + SIM_HEADER + i * SIM_STRIDE + SIM_STEPS] = -1;
  phys[COLLIDE] = CODE[collide];
  phys[SIM] = sim;
}

/**
 * Where piece `i` of a colliding run is `tau` seconds after its release: `x`, `y` and `rotation`
 * of `out`. The piece is stepped at a fixed 1/120 s by semi-implicit Euler, and its collision row
 * holds it as of the last whole step.
 *
 * A later `tau` steps on from that row. An earlier one starts again from the release, so the
 * result depends on `tau` alone, never on the calls made before: a row is kept in the buffer's
 * own precision after every step. Between two steps the piece moves along its velocity, held
 * inside the walls.
 */
export function collidePoseInto(
  state: Float32Array,
  i: number,
  tau: number,
  phys: Float32Array,
  out: FragmentPose,
): void {
  'worklet';
  const walls = phys[SIM]!;
  const s = walls + SIM_HEADER + i * SIM_STRIDE;
  const left = state[walls]!;
  const top = state[walls + 1]!;
  const right = state[walls + 2]!;
  const bottom = state[walls + 3]!;
  const target = Math.floor(tau * STEP_RATE);

  let steps = state[s + SIM_STEPS]!;
  if (steps < 0 || target < steps) {
    const o = i * FRAG_STRIDE;
    state[s + SIM_X] = state[o + HX]!;
    state[s + SIM_Y] = state[o + HY]!;
    state[s + SIM_VX] = state[o + VX]!;
    state[s + SIM_VY] = state[o + VY]!;
    state[s + SIM_ROTATION] = state[o + A0]!;
    state[s + SIM_OMEGA] = state[o + OMEGA]!;
    steps = 0;
  }
  let x = state[s + SIM_X]!;
  let y = state[s + SIM_Y]!;
  let vx = state[s + SIM_VX]!;
  let vy = state[s + SIM_VY]!;
  let rotation = state[s + SIM_ROTATION]!;
  let omega = state[s + SIM_OMEGA]!;

  if (steps < target) {
    const dvx = phys[GX]! * DT;
    const dvy = phys[GY]! * DT;
    // Explicit drag overshoots once it would take more than the whole velocity in a step.
    const keep = phys[DRAG]! * DT < 1 ? 1 - phys[DRAG]! * DT : 0;
    const keepSpin = phys[ADRAG]! * DT < 1 ? 1 - phys[ADRAG]! * DT : 0;
    // A bounce slower than gravity's pull in one step ends on the wall: the piece is at rest.
    const restX = dvx < 0 ? -dvx : dvx;
    const restY = dvy < 0 ? -dvy : dvy;
    for (; steps < target; steps++) {
      vx = Math.fround(vx * keep + dvx);
      vy = Math.fround(vy * keep + dvy);
      omega = Math.fround(omega * keepSpin);
      x = Math.fround(x + vx * DT);
      y = Math.fround(y + vy * DT);
      rotation = Math.fround(rotation + omega * DT);
      if (x < left || x > right) {
        x = x < left ? left : right;
        // A piece already leaving the wall is only moved back onto it.
        if (x === left ? vx < 0 : vx > 0) {
          vx = Math.fround(-vx * RESTITUTION);
          if (vx <= restX && vx >= -restX) vx = 0;
          vy = Math.fround(vy * FRICTION);
          omega = Math.fround(omega * FRICTION);
        }
      }
      if (y < top || y > bottom) {
        y = y < top ? top : bottom;
        if (y === top ? vy < 0 : vy > 0) {
          vy = Math.fround(-vy * RESTITUTION);
          if (vy <= restY && vy >= -restY) vy = 0;
          vx = Math.fround(vx * FRICTION);
          omega = Math.fround(omega * FRICTION);
        }
      }
    }
    state[s + SIM_X] = x;
    state[s + SIM_Y] = y;
    state[s + SIM_VX] = vx;
    state[s + SIM_VY] = vy;
    state[s + SIM_ROTATION] = rotation;
    state[s + SIM_OMEGA] = omega;
  }
  state[s + SIM_STEPS] = steps;

  const rest = tau - steps * DT;
  x += vx * rest;
  y += vy * rest;
  out.x = x < left ? left : x > right ? right : x;
  out.y = y < top ? top : y > bottom ? bottom : y;
  out.rotation = rotation + omega * rest;
}
