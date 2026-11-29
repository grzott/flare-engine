import type { Vec2Out } from '../core/conventions';
import type { RectLike } from '../core/placement';
import { type IrisPreset, presetDuration } from '../core/presets';
import { IRIS_UNIFORM_FLOATS, packIrisUniformsInto } from '../core/sksl';
import { compileTiming, type TimingInput } from '../core/timing';
import type { FxImage } from '../runtime/contracts';

/** An iris preset, with the timing its factory may have added. */
export type IrisRunPreset = IrisPreset & TimingInput;

/** What one iris run draws from. Made once per run. */
export interface IrisRun {
  /** The shape's progress over time: see `timingAt`. */
  samples: Float32Array;
  delay: number;
  duration: number;
  /** Seconds the run lasts, the delay included. */
  total: number;
  /**
   * The shader's uniforms, packed with the shape closed, for a rect that reaches the capture's
   * padding beyond the element. Only `u_progress`, the first float, changes during the run.
   */
  uniforms: Float32Array;
}

/**
 * What a run of `p` draws from, for the element measured as `rect` and captured as `image`.
 * `press` is the press point in element pixels, or `null`. With `hole`, as in a swap, the capture
 * is drawn outside the shape.
 */
export function createIrisRun(
  p: IrisRunPreset,
  rect: RectLike,
  image: FxImage,
  press: Vec2Out | null,
  hole: boolean,
): IrisRun {
  const timing = compileTiming(p, presetDuration(p) - (p.delay ?? 0));
  const uniforms = packIrisUniformsInto(
    p,
    0,
    rect.width,
    rect.height,
    image.padding,
    press,
    hole,
    new Float32Array(IRIS_UNIFORM_FLOATS),
  );
  return {
    samples: timing.samples,
    delay: timing.delay,
    duration: timing.duration,
    total: timing.delay + timing.duration,
    uniforms,
  };
}
