import type { LivePose } from '../../src/core/live';

/** A pose with every channel at 0, so a test sees each channel the evaluator writes. */
export const zeroLivePose = (): LivePose => ({
  tx: 0,
  ty: 0,
  rotationDeg: 0,
  rotateXDeg: 0,
  rotateYDeg: 0,
  perspective: 0,
  scale: 0,
  opacity: 0,
  brightness: 0,
  shadowEdge: 0,
  shadowOpacity: 0,
});

/** The pose of an element at rest. */
export const restLivePose = (): LivePose => ({
  ...zeroLivePose(),
  scale: 1,
  opacity: 1,
  brightness: 1,
  shadowEdge: 1,
});

/** Columns of a row `sampleLivePosesInto` writes, which are the `LivePose` fields in order. */
export const ROW_TY = 1;
export const ROW_ROTATION = 2;
export const ROW_ROTATE_Y = 4;
export const ROW_PERSPECTIVE = 5;
export const ROW_OPACITY = 7;
