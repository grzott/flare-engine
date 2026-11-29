import { directionInto, resolveOriginInto, type Vec2Out } from './conventions';
import type { DustPreset, IrisPreset } from './presets';

/**
 * The dust dissolve, for a rect that reaches `u_spread` beyond the element on every side. `xy` is
 * measured from that rect's corner, and `image` is the capture, sampled in layout pixels from the
 * element's corner. A noisy front crosses the element along `u_dir` as `u_progress` goes from 0
 * to 1; what it has passed drifts along `u_dir` and fades, behind a rim of `u_edgeColor`.
 *
 * The place along the sweep is clamped to 0..1. Around the element, and in the far corners of a
 * diagonal sweep, it would otherwise pass 1, where the front never arrives: a rest of the capture
 * would still be drawn at progress 1.
 */
export const DUST_SKSL = `uniform shader image; uniform float u_progress; uniform float2 u_dir; uniform float u_softness;
uniform float u_noiseScale; uniform float u_noiseAmount; uniform float u_edgeWidth;
uniform half4 u_edgeColor; uniform float2 u_size; uniform float u_spread; uniform float u_seed;
float hash(float2 p) { return fract(sin(dot(p, float2(12.9898, 78.233)) + u_seed) * 43758.5453); }
float vnoise(float2 p) { float2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+float2(1,0)), f.x), mix(hash(i+float2(0,1)), hash(i+float2(1,1)), f.x), f.y); }
half4 main(float2 xy) {
  float2 uv0 = (xy - u_spread) / u_size;
  float sweep = clamp(dot(uv0 - 0.5, u_dir) + 0.5, 0.0, 1.0);
  float field = mix(sweep, vnoise(uv0 * u_noiseScale), u_noiseAmount);
  float edge = u_progress * (1.0 + u_softness) - u_softness;
  float gone = smoothstep(edge, edge + u_softness, field);      // 1 = still solid
  float2 drift = u_dir * u_spread * (1.0 - gone) * u_progress;   // grains drift along the sweep
  half4 c = image.eval(xy - u_spread - drift);
  half rim = half(1.0 - smoothstep(0.0, u_edgeWidth, abs(field - edge)));
  return half4(c.rgb + u_edgeColor.rgb * rim * c.a, c.a) * half(gone);
}
`;

/** The uniforms of {@link DUST_SKSL}, in the order it declares them. */
export const DUST_UNIFORMS = [
  'u_progress',
  'u_dir',
  'u_softness',
  'u_noiseScale',
  'u_noiseAmount',
  'u_edgeWidth',
  'u_edgeColor',
  'u_size',
  'u_spread',
  'u_seed',
] as const;

/** How many floats each of {@link DUST_UNIFORMS} takes, in the same order. */
export const DUST_UNIFORM_SIZES = [1, 2, 1, 1, 1, 1, 4, 2, 1, 1] as const;

/** The length of the block `packDustUniformsInto` fills. */
export const DUST_UNIFORM_FLOATS = 15;

// `smoothstep` is undefined when its two edges are equal.
const MIN_BAND = 1e-4;

// `hash` adds the seed to a float before taking its sine: past a few thousand the sum loses the
// fraction the noise is made of.
const SEED_RANGE = 4096;

const _dir: Vec2Out = { x: 0, y: 0 };

/** The value of the hex digit with character code `code`, or -1. */
function hexDigit(code: number): number {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 97 && code <= 102) return code - 87;
  if (code >= 65 && code <= 70) return code - 55;
  return -1;
}

/**
 * Write `color` as r, g, b, a in 0..1 into `out` at `o`. It reads `#rgb`, `#rgba`, `#rrggbb` and
 * `#rrggbbaa`; anything else is written as opaque white.
 */
function hexColorInto(color: string, out: Float32Array, o: number): void {
  out[o] = 1;
  out[o + 1] = 1;
  out[o + 2] = 1;
  out[o + 3] = 1;
  const digits = color.length - 1;
  if (color.charCodeAt(0) !== 35 || (digits !== 3 && digits !== 4 && digits !== 6 && digits !== 8))
    return;
  for (let i = 1; i <= digits; i++) if (hexDigit(color.charCodeAt(i)) < 0) return;
  const wide = digits > 4;
  const channels = wide ? digits / 2 : digits;
  for (let c = 0; c < channels; c++) {
    const high = hexDigit(color.charCodeAt(wide ? 1 + c * 2 : 1 + c));
    const low = wide ? hexDigit(color.charCodeAt(2 + c * 2)) : high;
    out[o + c] = (high * 16 + low) / 255;
  }
}

/**
 * Fill `out` with the uniforms of {@link DUST_SKSL} for `p` at `progress`, 0 whole to 1 gone, in
 * the {@link DUST_UNIFORMS} order, and return it. `w` and `h` are the element's size in layout
 * pixels. It allocates nothing.
 *
 * `u_dir` is `directionInto(p.sweepAngle)`. A `softness` or `edgeWidth` of 0 is packed as a very
 * small band instead, and the seed is folded into 0..4095, where the shader's noise keeps its
 * precision. `edgeColor` is read as hex (`#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`); any other
 * string packs as white.
 *
 * Throws a `RangeError` when `out` holds fewer than `DUST_UNIFORM_FLOATS` floats.
 */
export function packDustUniformsInto(
  p: DustPreset,
  progress: number,
  w: number,
  h: number,
  out: Float32Array,
): Float32Array {
  if (out.length < DUST_UNIFORM_FLOATS) {
    throw new RangeError(
      `packDustUniformsInto: out needs ${DUST_UNIFORM_FLOATS} numbers, got ${out.length}`,
    );
  }
  directionInto(p.sweepAngle, _dir);
  out[0] = progress;
  out[1] = _dir.x;
  out[2] = _dir.y;
  out[3] = p.softness > MIN_BAND ? p.softness : MIN_BAND;
  out[4] = p.noiseScale;
  out[5] = p.noiseAmount;
  out[6] = p.edgeWidth > MIN_BAND ? p.edgeWidth : MIN_BAND;
  hexColorInto(p.edgeColor, out, 7);
  out[11] = w;
  out[12] = h;
  out[13] = p.spread;
  out[14] = p.seed % SEED_RANGE;
  return out;
}

/**
 * The iris, for a rect that reaches the capture's padding beyond the element on every side. `xy`
 * is measured from that rect's corner, and `image` is the capture, sampled in layout pixels from
 * the same corner. A shape around `u_origin` opens as `u_progress` goes from 0 to 1. The capture
 * is drawn inside the shape, or outside it when `u_hole` is 1, under a ring of `u_ringColor`.
 *
 * The distance from the origin follows `u_shape`: 0 is a circle, 1 a square whose corners are
 * rounded by 0.3 of its half side, 2 a diamond. The edge is at `u_progress * (u_maxR + u_feather)`,
 * so at progress 1 the soft edge too is past the farthest corner. The ring fades over the first
 * and last twentieth of the progress, where the shape is a point or covers the rect.
 */
export const IRIS_SKSL = `uniform shader image; uniform float u_progress; uniform float2 u_origin; uniform float u_maxR;
uniform float u_feather; uniform float u_shape; uniform float u_hole; uniform float u_ringWidth;
uniform half4 u_ringColor;
float dist(float2 p) {
  float2 q = abs(p);
  if (u_shape > 1.5) return q.x + q.y;
  if (u_shape < 0.5) return length(q);
  float hi = max(q.x, q.y), lo = min(q.x, q.y), s = hi + lo;
  if (lo <= 0.7 * hi) return hi;
  return (0.7 * s - sqrt(max(0.49 * s * s - 0.89 * (hi * hi + lo * lo), 0.0))) / 0.89;
}
half4 main(float2 xy) {
  half4 c = image.eval(xy);
  float d = dist(xy - u_origin);
  float r = u_progress * (u_maxR + u_feather);
  float outside = smoothstep(r - u_feather, r, d);
  float keep = mix(1.0 - outside, outside, u_hole);
  float band = 1.0 - smoothstep(u_ringWidth - 1.0, u_ringWidth, abs(d - r));
  float moving = min(1.0, 20.0 * min(u_progress, 1.0 - u_progress));
  half ring = half(band * moving) * u_ringColor.a * c.a;
  return c * half(keep) * (1.0 - ring) + half4(u_ringColor.rgb * ring, ring);
}
`;

/** The uniforms of {@link IRIS_SKSL}, in the order it declares them. */
export const IRIS_UNIFORMS = [
  'u_progress',
  'u_origin',
  'u_maxR',
  'u_feather',
  'u_shape',
  'u_hole',
  'u_ringWidth',
  'u_ringColor',
] as const;

/** How many floats each of {@link IRIS_UNIFORMS} takes, in the same order. */
export const IRIS_UNIFORM_SIZES = [1, 2, 1, 1, 1, 1, 1, 4] as const;

/** The length of the block `packIrisUniformsInto` fills. */
export const IRIS_UNIFORM_FLOATS = 12;

// `smoothstep` is undefined when its two edges are equal. The feather is in pixels, where a
// float holding a screen-sized distance cannot tell 1e-4 apart.
const MIN_FEATHER = 0.01;

const _origin: Vec2Out = { x: 0, y: 0 };

/** How far (`dx`, `dy`) is from the origin, as `dist` in {@link IRIS_SKSL} measures it. */
function irisDistance(shape: IrisPreset['shape'], dx: number, dy: number): number {
  const x = Math.abs(dx);
  const y = Math.abs(dy);
  if (shape === 'diamond') return x + y;
  if (shape !== 'rounded-rect') return Math.hypot(x, y);
  const hi = x > y ? x : y;
  const lo = x > y ? y : x;
  if (lo <= 0.7 * hi) return hi;
  const s = hi + lo;
  return (0.7 * s - Math.sqrt(Math.max(0.49 * s * s - 0.89 * (hi * hi + lo * lo), 0))) / 0.89;
}

/**
 * Fill `out` with the uniforms of {@link IRIS_SKSL} for `p`, in the {@link IRIS_UNIFORMS} order,
 * and return it. `progress` is how far the shape is open, from 0, a point, to 1, past every
 * corner. `w` and `h` are the element's size in layout pixels, and `pad` is how far the rect the
 * shader fills reaches beyond the element on every side. With `hole` the capture is drawn outside
 * the shape instead of inside it. It allocates nothing.
 *
 * `u_origin` is `p.origin` on the element, measured from the rect's corner: `'press'` is `press`,
 * and the element's centre when `press` is `null`. `u_maxR` is the distance from there to the
 * rect's farthest corner as the shape measures it: for a circle, the hypotenuse. A `feather` of 0
 * is packed as a very small one. `ring.color` is read as hex (`#rgb`, `#rgba`, `#rrggbb`,
 * `#rrggbbaa`), and any other string packs as white; without a ring the width and colour are 0.
 *
 * Throws a `RangeError` when `out` holds fewer than `IRIS_UNIFORM_FLOATS` floats.
 */
export function packIrisUniformsInto(
  p: IrisPreset,
  progress: number,
  w: number,
  h: number,
  pad: number,
  press: Vec2Out | null,
  hole: boolean,
  out: Float32Array,
): Float32Array {
  if (out.length < IRIS_UNIFORM_FLOATS) {
    throw new RangeError(
      `packIrisUniformsInto: out needs ${IRIS_UNIFORM_FLOATS} numbers, got ${out.length}`,
    );
  }
  resolveOriginInto(p.origin, w, h, press, _origin);
  const x = _origin.x + pad;
  const y = _origin.y + pad;
  const right = w + 2 * pad - x;
  const bottom = h + 2 * pad - y;
  const { shape, ring } = p;
  out[0] = progress;
  out[1] = x;
  out[2] = y;
  out[3] = Math.max(
    irisDistance(shape, x, y),
    irisDistance(shape, right, y),
    irisDistance(shape, x, bottom),
    irisDistance(shape, right, bottom),
  );
  out[4] = p.feather > MIN_FEATHER ? p.feather : MIN_FEATHER;
  out[5] = shape === 'diamond' ? 2 : shape === 'rounded-rect' ? 1 : 0;
  out[6] = hole ? 1 : 0;
  if (ring === null) {
    out.fill(0, 7, 12);
  } else {
    out[7] = ring.width;
    hexColorInto(ring.color, out, 8);
  }
  return out;
}
