import type { Vec2Out } from '../../src/core/conventions';
import { generateFracture } from '../../src/core/fracture/generate';
import type { FractureMesh } from '../../src/core/fracture/types';
import { fragmentStateLength, initCollisionInto } from '../../src/core/motion/collide';
import { initFragmentsInto, packPhysicsInto } from '../../src/core/motion/init';
import { FRAG_STRIDE, PHYS_LEN } from '../../src/core/motion/layout';
import type { FragmentPose } from '../../src/core/motion/pose';
import type { DisintegratePreset, ShatterPreset } from '../../src/core/presets';

export const newPose = (): FragmentPose => ({ x: 0, y: 0, rotation: 0, scale: 0, alpha: 0 });

/** A state buffer of `rows.length` fragments, each row its 12 values in layout order. */
export const stateOf = (...rows: readonly number[][]): Float32Array => {
  const state = new Float32Array(rows.length * FRAG_STRIDE);
  rows.forEach((row, i) => {
    state.set(row, i * FRAG_STRIDE);
  });
  return state;
};

/** A physics block from its values in layout order; the rest stays 0. */
export const physOf = (values: readonly number[]): Float32Array => {
  const phys = new Float32Array(PHYS_LEN);
  phys.set(values);
  return phys;
};

/** A copy of the fragment row `values` with the slots `over` names replaced: `{ [LIFE]: 0 }`. */
export const pieceWith = (
  values: readonly number[],
  over: Readonly<Record<number, number>>,
): number[] => values.map((value, slot) => over[slot] ?? value);

/** The physics block of `values` with the slots `over` names replaced: `{ [ADRAG]: 0 }`. */
export const physWith = (
  values: readonly number[],
  over: Readonly<Record<number, number>>,
): Float32Array => physOf(pieceWith(values, over));

export interface BuiltFragments {
  mesh: FractureMesh;
  state: Float32Array;
  phys: Float32Array;
  count: number;
}

/**
 * The mesh, launch state and physics block of `preset` on a `w` by `h` element, as a run builds
 * them. Collision is turned on when the preset asks for it.
 */
export const buildFragments = (
  preset: ShatterPreset | DisintegratePreset,
  { w, h, press = null }: { w: number; h: number; press?: Vec2Out | null },
): BuiltFragments => {
  const mesh = generateFracture(preset.fragment, w, h);
  const { collide } = preset.physics;
  const state = new Float32Array(fragmentStateLength(mesh.count, collide));
  const count = initFragmentsInto(mesh, preset, w, h, press, state);
  const phys = packPhysicsInto(preset, new Float32Array(PHYS_LEN));
  if (collide !== 'none') initCollisionInto(collide, count, w, h, state, phys);
  return { mesh, state, phys, count };
};
