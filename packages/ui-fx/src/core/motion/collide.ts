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

/** Steps between two checkpoints of a piece. */
export const CHECKPOINT_STEPS = 16;
/** Floats per checkpoint: position, velocity, rotation and spin, in the order of a collision row. */
export const CHECKPOINT_STRIDE = 6;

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
 * Floats the state buffer of `count` pieces needs for every piece to keep a checkpoint each
 * `CHECKPOINT_STEPS` steps of a life of `seconds`: `fragmentStateLength`, and for a colliding run
 * the checkpoint block after it. That block is one float, the checkpoints per piece, then for
 * each piece the number it has taken so far and `CHECKPOINT_STRIDE` floats per checkpoint.
 */
export function checkpointedStateLength(
  count: number,
  collide: PhysicsSpec['collide'],
  seconds: number,
): number {
  const length = fragmentStateLength(count, collide);
  if (collide === 'none') return length;
  const kept = Math.floor((seconds * STEP_RATE) / CHECKPOINT_STEPS);
  return length + 1 + count * (1 + kept * CHECKPOINT_STRIDE);
}

/**
 * Turn collision on for a run of `count` pieces: write the walls into the collision block of
 * `state`, mark every piece as not yet stepped, and set `COLLIDE` and `SIM` in `phys`. From then
 * on `fragmentPoseInto` steps the pieces instead of evaluating the closed form.
 *
 * `'floor'` is one wall, the bottom edge of the element. `'bounds'` is the element's box, all
 * four edges. A piece collides at its centroid.
 *
 * Floats of `state` after the collision block become checkpoints and are written to: one float,
 * then for each piece one float and 6 per checkpoint, as many checkpoints as fit. A piece takes a
 * checkpoint each 16 steps of 1/120 s. A buffer of `fragmentStateLength` floats has none.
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
  if (state.length > needed) {
    const room = count > 0 ? (state.length - needed - 1) / count - 1 : 0;
    const kept = room > 0 ? Math.floor(room / CHECKPOINT_STRIDE) : 0;
    state[needed] = kept;
    const row = 1 + kept * CHECKPOINT_STRIDE;
    if (kept > 0) for (let i = 0; i < count; i++) state[needed + 1 + i * row] = 0;
  }
  phys[COLLIDE] = CODE[collide];
  phys[SIM] = sim;
}

/**
 * Where piece `i` of a colliding run is `tau` seconds after its release: `x`, `y` and `rotation`
 * of `out`. The piece is stepped at a fixed 1/120 s by semi-implicit Euler, and its collision row
 * holds it as of the last whole step.
 *
 * A later `tau` steps on from that row. An earlier one starts again from the last checkpoint at
 * or before it, or from the release when the buffer has no checkpoint there. The result depends
 * on `tau` alone, never on the calls made before: a row and a checkpoint are kept in the
 * buffer's own precision. Between two steps the piece moves along its velocity, held inside the
 * walls.
 *
 * A piece's checkpoints are taken in order as it is first stepped past them, one each
 * `CHECKPOINT_STEPS` steps. So once a piece has been stepped to its latest time, any `tau` up to
 * the last checkpoint the buffer has room for costs fewer than `CHECKPOINT_STEPS` steps.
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

  // The launch rows end where the collision block starts, and the checkpoint block follows it.
  const marks = walls + SIM_HEADER + (walls / FRAG_STRIDE) * SIM_STRIDE;
  const kept = marks < state.length ? state[marks]! : 0;
  const c = marks + 1 + i * (1 + kept * CHECKPOINT_STRIDE);
  let taken = kept > 0 ? state[c]! : 0;
  // The last checkpoint taken, or an earlier one when the target is before it.
  let from = taken;
  if (target < taken * CHECKPOINT_STEPS) {
    from = target > 0 ? Math.floor(target / CHECKPOINT_STEPS) : 0;
  }

  let steps = state[s + SIM_STEPS]!;
  if (steps < 0 || target < steps || steps < from * CHECKPOINT_STEPS) {
    if (from === 0) {
      const o = i * FRAG_STRIDE;
      state[s + SIM_X] = state[o + HX]!;
      state[s + SIM_Y] = state[o + HY]!;
      state[s + SIM_VX] = state[o + VX]!;
      state[s + SIM_VY] = state[o + VY]!;
      state[s + SIM_ROTATION] = state[o + A0]!;
      state[s + SIM_OMEGA] = state[o + OMEGA]!;
    } else {
      const o = c + 1 + (from - 1) * CHECKPOINT_STRIDE;
      state[s + SIM_X] = state[o + SIM_X]!;
      state[s + SIM_Y] = state[o + SIM_Y]!;
      state[s + SIM_VX] = state[o + SIM_VX]!;
      state[s + SIM_VY] = state[o + SIM_VY]!;
      state[s + SIM_ROTATION] = state[o + SIM_ROTATION]!;
      state[s + SIM_OMEGA] = state[o + SIM_OMEGA]!;
    }
    steps = from * CHECKPOINT_STEPS;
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
    // The step the next checkpoint is taken after, if the buffer has room for one more.
    let mark = taken < kept ? (taken + 1) * CHECKPOINT_STEPS : -1;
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
      if (steps + 1 === mark) {
        const o = c + 1 + taken * CHECKPOINT_STRIDE;
        state[o + SIM_X] = x;
        state[o + SIM_Y] = y;
        state[o + SIM_VX] = vx;
        state[o + SIM_VY] = vy;
        state[o + SIM_ROTATION] = rotation;
        state[o + SIM_OMEGA] = omega;
        taken++;
        state[c] = taken;
        mark = taken < kept ? mark + CHECKPOINT_STEPS : -1;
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
