import { directionInto, resolveOriginInto, type Vec2Out } from './conventions';
import type { DustPreset, EmergePreset, IrisPreset } from './presets';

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
  // The type rules it out, but a preset written by hand or loaded from JSON can carry one.
  if (typeof color !== 'string') return;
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

// The shader spells this number out, so that `isolatedDeclarations` can emit its type from a
// plain literal; tests/core/sksl.test.ts holds the two equal.
/** The most taps the long shadow of {@link EMERGE_SKSL} takes: the bound of its loop. */
export const EMERGE_SHADOW_TAPS = 24;

/**
 * The emerge from shadow. `xy` is measured from the element's corner in layout pixels, and
 * `image` is the capture, sampled from the same corner; the rect the shader fills reaches beyond
 * the element. As `u_progress` goes from 0 to 1 a front of light crosses the element along
 * `u_dir`, and the element comes `u_distance` pixels the same way to its place. Nothing is drawn
 * at progress 0, and the capture as it is at progress 1.
 *
 * `s` is the place along `u_dir`, 0 where the front enters the element and 1 where it leaves:
 * the distance from the centre along `u_dir` over the element's extent that way,
 * `|w * dir.x| + |h * dir.y|`. It is clamped, as in {@link DUST_SKSL}. The front is a ramp
 * `u_softness` wide, shaped by `u_falloff`: 0 linear, 1 smoothstep, 2 exponential. What it has
 * passed is drawn, mixed towards `u_shadowColor` by `u_shadowOpacity`, until a second front,
 * `u_shadowLag` of the progress behind, lights it.
 *
 * The long shadow is `u_longShadow.y` taps of the capture's alpha, `EMERGE_SHADOW_TAPS` at most,
 * spread over `u_longShadow.x` pixels against `u_dir`. Each tap is the mean of two, which part
 * sideways by up to `u_shadowBlur`, and counts for less the farther it is, by `u_falloff`. The
 * shadow leaves as the second front does. The sheen is a band `u_sheenWidth` of `s` wide around
 * `u_progress - u_sheenDelay`, added to what is drawn; it fades over the first and last twentieth
 * of the progress, and is not drawn at a progress an overshoot takes below 0 or above 1.
 */
export const EMERGE_SKSL = `uniform shader image; uniform float u_progress; uniform float2 u_dir; uniform float u_softness;
uniform float u_falloff; uniform float u_distance; uniform half4 u_shadowColor;
uniform float u_shadowOpacity; uniform float u_shadowLag; uniform float u_shadowBlur;
uniform float2 u_longShadow; uniform float u_sheenWidth; uniform float u_sheenIntensity;
uniform half4 u_sheenColor; uniform float u_sheenDelay; uniform float2 u_size;
float shape(float r) {
  if (u_falloff < 0.5) return r;
  if (u_falloff < 1.5) return r * r * (3.0 - 2.0 * r);
  return (1.0 - exp(-4.0 * r)) / (1.0 - exp(-4.0));
}
float along(float2 p) {
  return clamp(dot(p - 0.5 * u_size, u_dir) / dot(abs(u_dir), u_size) + 0.5, 0.0, 1.0);
}
float front(float progress, float s) {
  float edge = (1.0 - progress) * (1.0 + u_softness) - u_softness;
  return shape(clamp((1.0 - s - edge) / u_softness, 0.0, 1.0));   // 1 = the front has passed
}
half4 main(float2 xy) {
  float late = u_progress >= 1.0 ? 1.0
    : clamp((u_progress - u_shadowLag) / max(1.0 - u_shadowLag, 0.0001), 0.0, 1.0);
  float2 p = xy + u_dir * u_distance * (1.0 - u_progress);
  float s = along(p);
  float depth = u_shadowOpacity * float(u_shadowColor.a);
  half4 c = image.eval(p);
  half3 rgb = mix(c.rgb, u_shadowColor.rgb * c.a, half(depth * (1.0 - front(late, s))));
  float band = 1.0 - smoothstep(0.0, max(0.5 * u_sheenWidth, 0.0001), abs(s - (u_progress - u_sheenDelay)));
  float moving = clamp(20.0 * min(u_progress, 1.0 - u_progress), 0.0, 1.0);
  half sheen = half(band * moving * u_sheenIntensity) * u_sheenColor.a * c.a;
  rgb = min(rgb + u_sheenColor.rgb * sheen, half3(c.a));
  half4 lifted = half4(rgb, c.a) * half(front(u_progress, s));
  float2 side = float2(-u_dir.y, u_dir.x) * (0.5 * u_shadowBlur);
  float shade = 0.0;
  for (int i = 1; i <= 24; i++) {
    float n = float(i);
    if (n > u_longShadow.y) break;
    float t = n / u_longShadow.y;
    float2 at = p + u_dir * (u_longShadow.x * t);
    float cover = 0.5 * float(image.eval(at + side * t).a + image.eval(at - side * t).a);
    shade = max(shade, cover * front(u_progress, along(at)) * shape(1.0 - (n - 1.0) / u_longShadow.y));
  }
  half thrown = half(shade * depth * (1.0 - late));
  return lifted + half4(u_shadowColor.rgb * thrown, thrown) * (1.0 - lifted.a);
}
`;

/** The uniforms of {@link EMERGE_SKSL}, in the order it declares them. */
export const EMERGE_UNIFORMS = [
  'u_progress',
  'u_dir',
  'u_softness',
  'u_falloff',
  'u_distance',
  'u_shadowColor',
  'u_shadowOpacity',
  'u_shadowLag',
  'u_shadowBlur',
  'u_longShadow',
  'u_sheenWidth',
  'u_sheenIntensity',
  'u_sheenColor',
  'u_sheenDelay',
  'u_size',
] as const;

/** How many floats each of {@link EMERGE_UNIFORMS} takes, in the same order. */
export const EMERGE_UNIFORM_SIZES = [1, 2, 1, 1, 1, 4, 1, 1, 1, 2, 1, 1, 4, 1, 2] as const;

/** The length of the block `packEmergeUniformsInto` fills. */
export const EMERGE_UNIFORM_FLOATS = 24;

// Pixels of long shadow to a tap.
const SHADOW_TAP_PX = 2;

/**
 * Fill `out` with the uniforms of {@link EMERGE_SKSL} for `p` at `progress`, 0 unseen to 1 at
 * rest, in the {@link EMERGE_UNIFORMS} order, and return it. `w` and `h` are the element's size
 * in layout pixels. It allocates nothing.
 *
 * Each field of the preset packs into one uniform: `angle` into `u_dir`, as
 * `directionInto(p.angle)`; `falloff` into `u_falloff`, as 0 for `'linear'`, 1 for `'smoothstep'`
 * and 2 for `'exp'`; `shadow.length` into `u_longShadow`, as the length and the tap count, one
 * per 2 pixels and `EMERGE_SHADOW_TAPS` at most; every other one into the uniform of its name. A
 * `softness` of 0 is packed as a very small ramp instead. The colours are read as hex (`#rgb`,
 * `#rgba`, `#rrggbb`, `#rrggbbaa`), and any other string packs as white; without a sheen its four
 * uniforms are 0.
 *
 * Throws a `RangeError` when `out` holds fewer than `EMERGE_UNIFORM_FLOATS` floats.
 */
export function packEmergeUniformsInto(
  p: EmergePreset,
  progress: number,
  w: number,
  h: number,
  out: Float32Array,
): Float32Array {
  if (out.length < EMERGE_UNIFORM_FLOATS) {
    throw new RangeError(
      `packEmergeUniformsInto: out needs ${EMERGE_UNIFORM_FLOATS} numbers, got ${out.length}`,
    );
  }
  const { shadow, sheen } = p;
  directionInto(p.angle, _dir);
  out[0] = progress;
  out[1] = _dir.x;
  out[2] = _dir.y;
  out[3] = p.softness > MIN_BAND ? p.softness : MIN_BAND;
  out[4] = p.falloff === 'exp' ? 2 : p.falloff === 'smoothstep' ? 1 : 0;
  out[5] = p.distance;
  hexColorInto(shadow.color, out, 6);
  out[10] = shadow.opacity;
  out[11] = shadow.lag;
  out[12] = shadow.blur;
  out[13] = shadow.length;
  out[14] = Math.min(EMERGE_SHADOW_TAPS, Math.ceil(shadow.length / SHADOW_TAP_PX));
  if (sheen === null) {
    out.fill(0, 15, 22);
  } else {
    out[15] = sheen.width;
    out[16] = sheen.intensity;
    hexColorInto(sheen.color, out, 17);
    out[21] = sheen.delay;
  }
  out[22] = w;
  out[23] = h;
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
 * and last twentieth of the progress, where the shape is a point or covers the rect, and is not
 * drawn at a progress an overshoot takes below 0 or above 1.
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
  float moving = clamp(20.0 * min(u_progress, 1.0 - u_progress), 0.0, 1.0);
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
