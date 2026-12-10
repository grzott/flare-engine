import { LIVE_POSE_STRIDE, type LivePose } from '../../src/core/live';

/** The columns of a pose row, as `sampleLivePosesInto` writes them: the `LivePose` fields in order. */
const COLUMNS: readonly (keyof LivePose)[] = [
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

if (COLUMNS.length !== LIVE_POSE_STRIDE) {
  throw new Error(`a pose row has ${LIVE_POSE_STRIDE} columns, and ${COLUMNS.length} are named`);
}

const REST: LivePose = {
  tx: 0,
  ty: 0,
  rotationDeg: 0,
  rotateXDeg: 0,
  rotateYDeg: 0,
  perspective: 0,
  scale: 1,
  opacity: 1,
  brightness: 1,
  shadowEdge: 1,
  shadowOpacity: 0,
};

/** One pose row: the pose at rest, with the fields of `values` in their columns. */
export const poseRow = (values: Partial<LivePose> = {}): number[] => {
  const pose: LivePose = { ...REST, ...values };
  return COLUMNS.map((field) => pose[field]);
};
