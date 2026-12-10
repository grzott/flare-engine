import type { LivePose } from '../../src/core/live';
import { LIVE_POSE_COLUMNS, restLivePose } from './live-pose';

/** One pose row: the pose at rest, with the fields of `values` in their columns. */
export const poseRow = (values: Partial<LivePose> = {}): number[] => {
  const pose: LivePose = { ...restLivePose(), ...values };
  return LIVE_POSE_COLUMNS.map((field) => pose[field]);
};
