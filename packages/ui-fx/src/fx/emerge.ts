import type { RectLike } from '../core/placement';
import { type EmergePreset, presetDuration } from '../core/presets';
import { EMERGE_UNIFORM_FLOATS, packEmergeUniformsInto } from '../core/sksl';
import { compileTiming, type TimingInput } from '../core/timing';
import type { FxImage } from '../runtime/contracts';

/** An emerge preset, with the timing its factory may have added. */
export type EmergeRunPreset = EmergePreset & TimingInput;

/** What one shader emerge run draws from. Made once per run. */
export interface EmergeRun {
  /** The emerge's progress over time: see `timingAt`. */
  samples: Float32Array;
  delay: number;
  duration: number;
  /** Seconds the run lasts, the delay included. */
  total: number;
  /**
   * The shader's uniforms, packed unseen. Only `u_progress`, the first float, changes during the
   * run.
   */
  uniforms: Float32Array;
  /** How far the rect the shader fills reaches beyond the element on every side, in pixels. */
  reach: number;
}

/**
 * How far a run of `p` draws beyond the element: the capture's padding, and past it the way the
 * element comes and the long shadow it casts from there.
 */
export function emergeReach(p: EmergePreset, image: FxImage): number {
  return image.padding + Math.ceil(p.distance + p.shadow.length + p.shadow.blur / 2);
}

/** What a run of `p` draws from, for the element measured as `rect` and captured as `image`. */
export function createEmergeRun(p: EmergeRunPreset, rect: RectLike, image: FxImage): EmergeRun {
  const timing = compileTiming(p, presetDuration(p) - (p.delay ?? 0));
  const uniforms = packEmergeUniformsInto(
    p,
    0,
    rect.width,
    rect.height,
    new Float32Array(EMERGE_UNIFORM_FLOATS),
  );
  return {
    samples: timing.samples,
    delay: timing.delay,
    duration: timing.duration,
    total: timing.delay + timing.duration,
    uniforms,
    reach: emergeReach(p, image),
  };
}
