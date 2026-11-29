import type { LivePose } from './live';
import {
  CUSTOM_SHADER_DURATION,
  checkMin0,
  commonOf,
  frozenCopy,
  isPlainObject,
  type PresetCommon,
  shown,
} from './presets';

/** The most floats a custom live preset packs its parameters into. */
const PARAM_FLOATS = 16;

/**
 * How an app-defined live preset behaves. `P` is the shape of its parameters, as the app writes
 * them.
 */
export interface LivePresetDefinition<P> {
  /** Seconds the preset runs for `params`, unless it is made with a `duration` or a spring. */
  duration(params: P): number;
  /**
   * Write `params` as numbers into `out`, which holds 16 floats, and return `out` or the part of
   * it that was written. The floats are copied into the preset, so `pose` reads them wherever it
   * runs. Called once per preset made.
   */
  pack(params: P, out: Float32Array): Float32Array;
  /**
   * Write the pose into `out`. It has to be a worklet, starting with `'worklet';`: on React
   * Native it runs on the UI thread, inside the element's animated style, every frame, and so
   * may read only its arguments and allocate nothing. On the web it is sampled 60 times per
   * second of the run into keyframes.
   *
   * - `t` is the eased progress of the run: 0 at its start and 1 at its end, whichever way it
   *   plays. An easing or a spring that overshoots takes it outside 0..1.
   * - `direction` is 1 for an enter, which has to end at rest, and -1 for an exit, which starts
   *   there.
   * - `w` and `h` are the element's size in layout pixels.
   * - `params` is what `pack` returned.
   * - `out` arrives at rest: all 0, except `scale`, `opacity`, `brightness` and `shadowEdge`,
   *   which are 1. A channel that is not written stays there.
   */
  pose(
    t: number,
    direction: 1 | -1,
    w: number,
    h: number,
    params: Float32Array,
    out: LivePose,
  ): void;
  /** The parameters a preset has where its options name none. */
  defaults: P;
}

/** A live preset an app defined with {@link defineLivePreset}. */
export interface CustomLivePreset {
  kind: 'custom-live';
  /** The name the preset was defined under. It appears in error messages. */
  name: string;
  def: LivePresetDefinition<unknown>;
  /** The parameters as `def.pack` wrote them: at most 16 floats. */
  params: Float32Array;
}

/** A snapshot preset drawn by an app's own SkSL, made with {@link shaderEffect}. */
export interface CustomShaderPreset {
  kind: 'custom-shader';
  sksl: string;
  /** The values of the uniforms the SkSL declares besides `u_progress` and `u_size`, by name. */
  uniforms: Readonly<Record<string, number | readonly number[]>>;
  /** How far the shader draws beyond the element on every side, in layout pixels. */
  spread: number;
}

const COMMON_KEYS: readonly string[] = [
  'duration',
  'easing',
  'spring',
  'delay',
  'reduceMotion',
  'fallback',
] satisfies readonly (keyof PresetCommon)[];

/**
 * Define a live preset: an animation of the element's own style that the engine does not ship.
 * Returns its factory, which takes any part of the parameters plus the common preset fields, as
 * the built-in factories do. The parameters must not use the names of the common fields
 * (`duration`, `easing`, `spring`, `delay`, `reduceMotion`, `fallback`).
 *
 * A preset it makes plays wherever a built-in live preset does: alone, in a timeline, or as a
 * `fallback`. Under reduced motion it gives way to its own `fallback`, or to the default fade.
 *
 * Throws a `RangeError` for an empty `name` or a definition without its three functions. The
 * factory throws one when `pack` returns anything but a `Float32Array` of at most 16 floats, and
 * for whatever the common fields refuse, a `duration` that is not a finite number >= 0 included.
 */
export function defineLivePreset<P>(
  name: string,
  def: LivePresetDefinition<P>,
): (opts?: Partial<P> & PresetCommon) => CustomLivePreset & PresetCommon {
  if (typeof name !== 'string' || name === '') {
    throw new RangeError(`defineLivePreset: name must be a non-empty string, got ${shown(name)}`);
  }
  if (!isPlainObject(def)) {
    throw new RangeError(`${name}: the definition must be an object, got ${shown(def)}`);
  }
  for (const field of ['duration', 'pack', 'pose'] as const) {
    if (typeof def[field] !== 'function') {
      throw new RangeError(`${name}: ${field} must be a function, got ${shown(def[field])}`);
    }
  }
  // Frozen once, so every preset of the factory shares the one definition.
  const frozen = frozenCopy(def);

  return (opts = {}) => {
    const params: Record<string, unknown> = {};
    Object.assign(params, frozen.defaults);
    for (const [key, value] of Object.entries(opts)) {
      if (value !== undefined && !COMMON_KEYS.includes(key)) params[key] = value;
    }
    // `params` is the defaults with the options over them, which is a `P`.
    const merged = params as P;
    const packed = frozen.pack(merged, new Float32Array(PARAM_FLOATS));
    if (!(packed instanceof Float32Array)) {
      throw new RangeError(`${name}: pack must return a Float32Array, got ${shown(packed)}`);
    }
    if (packed.length > PARAM_FLOATS) {
      throw new RangeError(
        `${name}: pack must return at most ${PARAM_FLOATS} floats, got ${packed.length}`,
      );
    }
    return frozenCopy({
      kind: 'custom-live',
      name,
      def: frozen,
      // A copy: `pack` may keep the buffer it was handed.
      params: packed.slice(),
      ...commonOf(name, opts, frozen.duration(merged)),
    });
  };
}

/**
 * A snapshot preset drawn by `sksl`: the element is captured and hidden, and the shader draws in
 * its place, on React Native and the web alike. Defaults: no extra uniforms, `spread 0`,
 * `duration 0.6`.
 *
 * The SkSL has to declare `uniform shader image; uniform float u_progress; uniform float2 u_size;`.
 *
 * - `main` is given a position in layout pixels from the element's top left corner, and
 *   `image.eval` returns the capture at such a position, premultiplied. Past the capture's edges
 *   it is transparent.
 * - `u_size` is the element's size in layout pixels. The shader fills that box grown by `spread`
 *   on every side.
 * - `u_progress` is 0 with the element whole, where the shader should return the image as it is,
 *   and 1 with it gone. An exit runs it from 0 to 1 along the preset's timing, and an enter back
 *   from 1 to 0.
 *
 * Every other uniform the SkSL declares takes its value from `uniforms` by name: a number for a
 * `float`, a list of as many numbers as the type holds for a vector or a matrix. They are packed
 * in the order the SkSL declares them, whatever the order of `uniforms`. Each has to be of a float
 * type: an `int` uniform, or a vector of them, breaks the contract.
 *
 * The SkSL is compiled on the first run of a preset with that text, not here, and kept by its
 * text, so a preset made anew on every render does not compile again. When it does not compile,
 * or breaks the contract above, that run and every later one play the preset's live fallback, and
 * the failure is a `RangeError('ui-fx: shaderEffect SkSL failed: …')`, reported as a warning
 * outside production, once per SkSL text.
 *
 * Throws a `RangeError` for an empty `sksl`, a negative `spread`, a uniform value that is not a
 * finite number or a list of them, a value for `u_progress` or `u_size`, which the engine
 * writes, and whatever the common fields refuse.
 */
export function shaderEffect(
  o: {
    sksl: string;
    uniforms?: Record<string, number | readonly number[]>;
    spread?: number;
  } & PresetCommon,
): CustomShaderPreset & PresetCommon {
  if (!isPlainObject(o)) {
    throw new RangeError(`shaderEffect: the options must be an object, got ${shown(o)}`);
  }
  const { sksl } = o;
  const uniforms = o.uniforms ?? {};
  const spread = o.spread ?? 0;
  if (typeof sksl !== 'string' || sksl.trim() === '') {
    throw new RangeError(`shaderEffect: sksl must be a non-empty string, got ${shown(sksl)}`);
  }
  if (!isPlainObject(uniforms)) {
    throw new RangeError(`shaderEffect: uniforms must be an object, got ${shown(uniforms)}`);
  }
  for (const [key, value] of Object.entries(uniforms)) {
    if (key === 'u_progress' || key === 'u_size') {
      throw new RangeError(`shaderEffect: uniforms.${key} is written by the engine`);
    }
    const numbers = Array.isArray(value) ? value : [value];
    if (numbers.length === 0 || !numbers.every((n) => Number.isFinite(n))) {
      throw new RangeError(
        `shaderEffect: uniforms.${key} must be a finite number or a list of them, got ${shown(value)}`,
      );
    }
  }
  checkMin0('shaderEffect', 'spread', spread);
  return frozenCopy({
    kind: 'custom-shader',
    sksl,
    uniforms,
    spread,
    ...commonOf('shaderEffect', o, CUSTOM_SHADER_DURATION),
  });
}
