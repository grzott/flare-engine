/**
 * Pure-data ui-fx scenario matrix: no mesh, preset or compiled pose, no closure.
 * Consumed by `../ui-fx.bench.ts`, which binds each row to the real
 * `@flare-engine/ui-fx/core` functions.
 *
 * `width` and `height` are the element's layout size. `n` is the `count` a
 * `fracture` row asks for (radial glass returns at most that many pieces), the
 * piece count of a `pose` row, and the row count of the `live-samples` row. A
 * `pose` row's size is picked so a `'grid'` mesh has exactly `n` cells
 * (`gridDimsFor` rounds the row count from the aspect); the smoke test asserts
 * both counts.
 *
 * `innerIters` puts one sample between 1 and 3 ms on a shared Linux runner
 * (Bun 1.3.11, 2026-11-29), not on the reference machine: retune it there if
 * `bench` warns that a row left the sample window. A `pose` row's value is a
 * multiple of the frame cycle (`POSE_FRAME_CYCLE`), so every sample covers
 * whole runs.
 */
export type UiFxKind = 'fracture' | 'pose' | 'live-samples';

/** Which preset's physics, release and life a `pose` row flies its pieces with. */
export type UiFxMotion = 'shatter' | 'disintegrate';

export type UiFxScenario = {
  readonly name: string;
  readonly kind: UiFxKind;
  readonly n: number;
  readonly width: number;
  readonly height: number;
  readonly motion: UiFxMotion;
  readonly innerIters: number;
};

/** Frames a `pose` row steps through, evenly spaced from the start of the run to its end. */
export const POSE_FRAME_CYCLE = 16;

/** The rate `sampleLivePosesInto` is asked for: the web driver's keyframe rate. */
export const LIVE_SAMPLE_FPS = 60;

export const UI_FX_SCENARIOS: readonly UiFxScenario[] = [
  {
    name: 'ui-fx.generateFracture     radial-glass, count 40',
    kind: 'fracture',
    n: 40,
    width: 320,
    height: 200,
    motion: 'shatter',
    innerIters: 270,
  },
  {
    name: 'ui-fx.generateFracture     radial-glass, count 300',
    kind: 'fracture',
    n: 300,
    width: 320,
    height: 200,
    motion: 'shatter',
    innerIters: 36,
  },
  {
    name: 'ui-fx.fragmentPoseInto     300 shards / frame',
    kind: 'pose',
    n: 300,
    width: 300,
    height: 400,
    motion: 'shatter',
    innerIters: 9 * POSE_FRAME_CYCLE,
  },
  {
    name: 'ui-fx.fragmentPoseInto    2000 grains / frame',
    kind: 'pose',
    n: 2000,
    width: 500,
    height: 400,
    motion: 'disintegrate',
    innerIters: POSE_FRAME_CYCLE,
  },
  {
    name: 'ui-fx.fragmentPoseInto    5000 grains / frame',
    kind: 'pose',
    n: 5000,
    width: 400,
    height: 200,
    motion: 'disintegrate',
    innerIters: POSE_FRAME_CYCLE,
  },
  {
    name: 'ui-fx.sampleLivePosesInto  0.35 s slide at 60 fps',
    kind: 'live-samples',
    n: 22,
    width: 320,
    height: 64,
    motion: 'shatter',
    innerIters: 1800,
  },
];
