import type { CustomShaderPreset } from '../core/custom';
import { presetDuration } from '../core/presets';
import { compileTiming, type TimingInput } from '../core/timing';

declare const process: { env: { NODE_ENV?: string } } | undefined;

/** A shader effect preset, with the timing its factory may have added. */
export type CustomShaderRunPreset = CustomShaderPreset & TimingInput;

/** What a compiled runtime effect tells of its uniforms, on RN-Skia and CanvasKit alike. */
export interface UniformSource {
  getUniformCount(): number;
  getUniformName(index: number): string;
  getUniform(index: number): { columns: number; rows: number; isInteger: boolean };
}

/** Where each uniform of a shader effect sits among the floats its shader is given. */
export interface CustomUniformLayout {
  /** The uniforms in the order the SkSL declares them. */
  names: string[];
  /** How many floats each takes, in the same order. */
  sizes: number[];
  /** Every uniform packed in that order, with `u_progress` and `u_size` at 0. */
  floats: Float32Array;
  /** The index of `u_progress` in `floats`. */
  progressAt: number;
  /** The index of the first of the two floats of `u_size` in `floats`. */
  sizeAt: number;
}

/** The timing of one shader effect run. */
export interface CustomShaderRun {
  /** The effect's progress over time: see `timingAt`. */
  samples: Float32Array;
  delay: number;
  duration: number;
  /** Seconds the run lasts, the delay included. */
  total: number;
}

const IMAGE_CHILD = /\buniform\s+shader\s+image\s*;/;

/** The error of a shader effect whose SkSL does not compile or breaks the contract. */
export function shaderEffectError(text: string): RangeError {
  return new RangeError(`ui-fx: shaderEffect SkSL failed: ${text}`);
}

// By SkSL text, as the compiled effects are kept: a preset made anew on every render warns once.
const warned = new Set<string>();

/**
 * Report `error`, why the shader effect of `sksl` cannot draw, as a warning: once per SkSL text,
 * and never in production.
 */
export function warnShaderEffectOnce(sksl: string, error: unknown): void {
  if (warned.has(sksl)) return;
  if (typeof process === 'undefined' || process.env.NODE_ENV === 'production') return;
  warned.add(sksl);
  const text = error instanceof Error ? error.message : String(error);
  console.warn(`${text}. Playing the live fallback.`);
}

/**
 * Lay out the uniforms of `p` as `source`, its compiled SkSL, declares them, with the values of
 * `p.uniforms` packed in.
 *
 * Throws the shader effect `RangeError` when the SkSL does not keep the contract: it has to
 * declare `uniform shader image`, `uniform float u_progress` and `uniform float2 u_size`, and
 * every other uniform it declares has to be of a float type and needs a value of its own length
 * in `p.uniforms`. An `int` uniform is refused: the uniforms are handed over as floats, which is
 * not how a shader reads an integer. The `image` child is looked for in the source text, since a
 * compiled effect does not list its children.
 */
export function customUniformLayout(
  p: CustomShaderPreset,
  source: UniformSource,
): CustomUniformLayout {
  if (!IMAGE_CHILD.test(p.sksl))
    throw shaderEffectError('it has to declare "uniform shader image"');
  const count = source.getUniformCount();
  const names: string[] = [];
  const sizes: number[] = [];
  const values: number[] = [];
  let progressAt = -1;
  let sizeAt = -1;
  for (let i = 0; i < count; i++) {
    const name = source.getUniformName(i);
    const { columns, rows, isInteger } = source.getUniform(i);
    const size = columns * rows;
    names.push(name);
    sizes.push(size);
    if (name === 'u_progress' || name === 'u_size') {
      // Of another type it stays unplaced, and the check below names what it has to be.
      if (name === 'u_progress' && size === 1 && !isInteger) progressAt = values.length;
      if (name === 'u_size' && size === 2 && !isInteger) sizeAt = values.length;
      for (let k = 0; k < size; k++) values.push(0);
      continue;
    }
    if (isInteger) {
      throw shaderEffectError(`uniform ${name} is an integer, and only float uniforms can be set`);
    }
    const value = Object.hasOwn(p.uniforms, name) ? p.uniforms[name] : undefined;
    if (value === undefined) throw shaderEffectError(`uniform ${name} has no value in uniforms`);
    const given = typeof value === 'number' ? 1 : value.length;
    if (given !== size) {
      throw shaderEffectError(
        `uniform ${name} takes ${size} ${size === 1 ? 'number' : 'numbers'}, got ${given}`,
      );
    }
    if (typeof value === 'number') values.push(value);
    else values.push(...value);
  }
  if (progressAt < 0) throw shaderEffectError('it has to declare "uniform float u_progress"');
  if (sizeAt < 0) throw shaderEffectError('it has to declare "uniform float2 u_size"');
  return { names, sizes, floats: Float32Array.from(values), progressAt, sizeAt };
}

/** The floats of one run on an element `w` by `h` layout pixels, at progress 0. Made per run. */
export function customUniformsFor(layout: CustomUniformLayout, w: number, h: number): Float32Array {
  const floats = layout.floats.slice();
  floats[layout.sizeAt] = w;
  floats[layout.sizeAt + 1] = h;
  return floats;
}

/** The timing a run of `p` plays along. */
export function createCustomShaderRun(p: CustomShaderRunPreset): CustomShaderRun {
  const timing = compileTiming(p, presetDuration(p) - (p.delay ?? 0));
  return {
    samples: timing.samples,
    delay: timing.delay,
    duration: timing.duration,
    total: timing.delay + timing.duration,
  };
}
