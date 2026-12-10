import { LIVE_POSE_STRIDE, type LivePose } from '../../src/core/live';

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

/**
 * The columns of a row `sampleLivePosesInto` writes, which are the `LivePose` fields in order.
 * The source writes them by number and exports no names for them, so this is the one table the
 * tests name a column from.
 */
export const LIVE_POSE_COLUMNS: readonly (keyof LivePose)[] = [
  'tx',
  'ty',
  'rotationDeg',
  'rotateXDeg',
  'rotateYDeg',
  'perspective',
  'scale',
  'opacity',
  'brightness',
  'shadowEdge',
  'shadowOpacity',
];

if (LIVE_POSE_COLUMNS.length !== LIVE_POSE_STRIDE) {
  throw new Error(
    `a pose row has ${LIVE_POSE_STRIDE} columns, and ${LIVE_POSE_COLUMNS.length} are named`,
  );
}

export const ROW_TY = LIVE_POSE_COLUMNS.indexOf('ty');
export const ROW_ROTATION = LIVE_POSE_COLUMNS.indexOf('rotationDeg');
export const ROW_ROTATE_Y = LIVE_POSE_COLUMNS.indexOf('rotateYDeg');
export const ROW_PERSPECTIVE = LIVE_POSE_COLUMNS.indexOf('perspective');
export const ROW_OPACITY = LIVE_POSE_COLUMNS.indexOf('opacity');
