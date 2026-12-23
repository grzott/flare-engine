import type { Edge, OriginSpec } from './conventions';
import type { CustomLivePreset, CustomShaderPreset } from './custom';
import { checkEasing, resolveSpring, springSettleTime, type TimingInput } from './timing';

/**
 * A motion path in element pixels: `cubic` is groups of 8 numbers (p0, c1, c2, p3), `points` is
 * x, y pairs joined by a Catmull-Rom spline, `svg` is SVG path data.
 */
export type PathSpec =
  | { cubic: readonly number[] }
  | { points: readonly number[]; curviness?: number }
  | { svg: string };

/**
 * Fields every preset accepts: its timing, and what plays instead under reduced motion. Of the
 * timing, `shatter` and `disintegrate` take only `delay`.
 */
export interface PresetCommon extends TimingInput {
  reduceMotion?: 'system' | 'always' | 'never';
  fallback?: LivePreset;
}

/** `opacity` is the away state: enter animates from it to 1, exit from 1 to it. */
export interface FadePreset {
  kind: 'fade';
  opacity: number;
}

export interface SlidePreset {
  kind: 'slide';
  from: Edge | { angle: number; distance: number } | { x: number; y: number };
  distance: number;
  path: PathSpec | null;
  alignOrigin: { x: number; y: number };
  autoRotate: boolean | number;
  rotationLimit: number;
  start: number;
  end: number;
}

export interface PressPreset {
  kind: 'press';
  scale: number;
  opacity: number;
  brightness: number;
}

export interface EmergePreset {
  kind: 'emerge';
  variant: 'live' | 'shader';
  angle: number;
  softness: number;
  falloff: 'linear' | 'smoothstep' | 'exp';
  distance: number;
  shadow: { color: string; opacity: number; lag: number; blur: number; length: number };
  sheen: { width: number; intensity: number; color: string; delay: number } | null;
}

/**
 * A turn in 3D about the `x` or `y` axis through `origin`. `angle` is the away rotation in
 * degrees: enter animates from it to 0, exit from 0 to it. `perspective` is the viewing distance
 * in pixels. `fadeAtEdge` fades the element out as it nears edge-on, and hides its back face.
 */
export interface FlipPreset {
  kind: 'flip';
  axis: 'x' | 'y';
  angle: number;
  perspective: number;
  origin: OriginSpec;
  fadeAtEdge: boolean;
}

export interface FragmentSpec {
  pattern: 'grid' | 'jittered-grid' | 'triangles' | 'radial-glass' | 'cells';
  /**
   * The number of pieces asked for, read by every pattern but `'cells'`. A pattern gives at most
   * this many, with two floors: `'radial-glass'` can give 8 pieces for any count below 8, and
   * `'triangles'` gives 2 for a count of 1.
   */
  count: number;
  cell: number;
  distribution: 'uniform' | 'normal' | 'inverse-normal' | 'exponential';
  focus: OriginSpec;
  deviation: number;
  jitter: number;
  anisotropy: { x: number; y: number };
  gap: number;
  rotation: number;
  seed: number;
  subdivide: { depth: number; chance: number; select: 'near-impact' | 'small' | 'random' } | null;
}

/** `radius` is in element diagonals, `strength` in px/s; a negative strength pulls. */
export interface ForceSpec {
  kind: 'radial' | 'directional' | 'vortex' | 'implode';
  origin: OriginSpec;
  radius: number;
  strength: number;
  falloff: 'none' | 'linear' | 'inverse-square' | 'smoothstep';
  angle: number;
  spread: number;
}

/** `duration` is the time the release front takes to cross the element. */
export interface ReleaseSpec {
  order: 'radial' | 'sweep' | 'random';
  duration: number;
  softness: number;
  timingRandomness: number;
  angle: number;
}

export interface PhysicsSpec {
  gravity: number;
  gravityAngle: number;
  drag: number;
  angularDrag: number;
  spin: number;
  randomness: number;
  massVariance: number;
  depth: number;
  collide: 'none' | 'floor' | 'bounds';
}

/** `opacity` and `scale` are `[at birth, at death]`; `fadeStart` is a fraction of the lifetime. */
export interface LifeSpec {
  opacity: [number, number];
  scale: [number, number];
  lifetime: number;
  lifetimeVariance: number;
  fadeStart: number;
}

/** How a fragment preset plays as an enter (assemble-in). */
export type FragmentReverse = 'rewind' | 'home' | 'spring-home';

export interface ShatterPreset {
  kind: 'shatter';
  fragment: FragmentSpec;
  forces: readonly ForceSpec[];
  release: ReleaseSpec;
  physics: PhysicsSpec;
  life: LifeSpec;
  reverse: FragmentReverse;
  /**
   * The piece budget: the runtime keeps at most this many pieces, but for two patterns that have
   * a floor. `'radial-glass'` breaks along at least 8 rays, so a budget below 8 can still give 8
   * pieces, and `'triangles'` gives 2 pieces for a budget of 1. It is not compared with
   * `fragment.count`, so a count above it is not an error.
   */
  maxFragments: number;
}

export interface DisintegratePreset {
  kind: 'disintegrate';
  fragment: FragmentSpec;
  forces: readonly ForceSpec[];
  release: ReleaseSpec;
  physics: PhysicsSpec;
  life: LifeSpec;
  reverse: FragmentReverse;
  /**
   * The piece budget: the runtime keeps at most this many pieces, but for two patterns that have
   * a floor. `'radial-glass'` breaks along at least 8 rays, so a budget below 8 can still give 8
   * pieces, and `'triangles'` gives 2 pieces for a budget of 1. It is not compared with
   * `fragment.count`, so a count above it is not an error.
   */
  maxFragments: number;
}

export interface DustPreset {
  kind: 'dust';
  sweepAngle: number;
  noiseScale: number;
  noiseAmount: number;
  softness: number;
  edgeWidth: number;
  edgeColor: string;
  spread: number;
  grainsAtFront: number;
  seed: number;
}

/**
 * A shape that opens from `origin`, with a capture of the element drawn inside it. `feather` is
 * the width of its soft edge in pixels. `ring` draws a band of `color` that reaches `width`
 * pixels either side of the edge.
 */
export interface IrisPreset {
  kind: 'iris';
  origin: OriginSpec;
  shape: 'circle' | 'rounded-rect' | 'diamond';
  feather: number;
  ring: { width: number; color: string } | null;
}

/** Presets that animate the live element's own style. */
export type LivePreset =
  | FadePreset
  | SlidePreset
  | PressPreset
  | (EmergePreset & { variant: 'live' })
  | FlipPreset
  | CustomLivePreset;

/** Presets that hide the element and animate a capture of it. */
export type SnapshotPreset =
  | ShatterPreset
  | DisintegratePreset
  | DustPreset
  | IrisPreset
  | (EmergePreset & { variant: 'shader' })
  | CustomShaderPreset;

export type FlarePreset = (LivePreset | SnapshotPreset) & PresetCommon;

/** `true` when `T` is a union; `DeepPartial` uses it to leave union-typed fields whole. */
export type IsUnion<T, U = T> = T extends unknown ? ([U] extends [T] ? false : true) : never;

/**
 * Options for a preset factory. Plain nested objects are optional key by key and merge over the
 * defaults; a list takes partial elements, each merged over the default element; anything typed
 * as a union (`from`, `focus`, `sheen`, …) or a tuple is given whole and replaces the default.
 */
export type DeepPartial<T> =
  IsUnion<T> extends true
    ? T
    : T extends readonly unknown[]
      ? number extends T['length']
        ? readonly DeepPartial<T[number]>[]
        : T
      : T extends object
        ? { [K in keyof T]?: DeepPartial<T[K]> }
        : T;

/** What a preset factory accepts: any part of the preset, plus the common fields. */
export type PresetOptions<P> = DeepPartial<Omit<P, 'kind'>> & PresetCommon;

/**
 * What `shatter` and `disintegrate` accept: {@link PresetOptions} without `duration`, `easing` and
 * `spring`, since a fragment preset's run length comes from `release` and `life`.
 */
export type FragmentPresetOptions<P> = DeepPartial<Omit<P, 'kind'>> &
  Omit<PresetCommon, 'duration' | 'easing' | 'spring'> & {
    duration?: never;
    easing?: never;
    spring?: never;
  };

const SHARD_CAP = 300;
const CELL_CAP = 3000;
/** The `maxFragments` of a `disintegrate` that names none; `CELL_CAP` is the most it accepts. */
const CELL_DEFAULT = 1000;

/**
 * Seconds a preset runs when it has neither a `duration` nor a spring. The factories and
 * `presetDuration` both read it, so a hand-written preset measures the same as a built one.
 */
const DEFAULT_DURATION = {
  fade: 0.25,
  slide: 0.35,
  press: 0.12,
  emerge: 0.45,
  flip: 0.45,
  dust: 1.2,
  iris: 0.5,
  'custom-shader': 0.6,
} as const;

/** Seconds a `shaderEffect` runs when it is given neither a `duration` nor a spring. */
export const CUSTOM_SHADER_DURATION: 0.6 = DEFAULT_DURATION['custom-shader'];

function check(
  name: string,
  field: string,
  value: number,
  min: number,
  max: number,
  integer = false,
): void {
  // Number.isFinite also turns away non-numbers that the comparisons would coerce.
  if (
    Number.isFinite(value) &&
    value >= min &&
    value <= max &&
    (!integer || Number.isInteger(value))
  ) {
    return;
  }
  let wanted: string;
  if (max !== Number.POSITIVE_INFINITY) {
    wanted = `${integer ? 'an integer in' : 'in'} ${min}..${max}`;
  } else if (min !== Number.NEGATIVE_INFINITY) {
    wanted = `${integer ? 'an integer' : 'a finite number'} >= ${min}`;
  } else {
    wanted = integer ? 'an integer' : 'a finite number';
  }
  throw new RangeError(`${name}: ${field} must be ${wanted}, got ${value}`);
}

const checkFinite = (name: string, field: string, value: number): void =>
  check(name, field, value, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY);

export const checkMin0 = (name: string, field: string, value: number): void =>
  check(name, field, value, 0, Number.POSITIVE_INFINITY);

const checkUnit = (name: string, field: string, value: number): void =>
  check(name, field, value, 0, 1);

/** How a value of the wrong shape reads in a message. */
export function shown(value: unknown): string {
  if (Array.isArray(value)) return `an array of ${value.length}`;
  return typeof value === 'object' && value !== null ? 'an object' : String(value);
}

export const isPlainObject = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// The option types rule these shapes out, but a preset loaded from JSON can still carry a null
// or a scalar where an object belongs. These turn that into a RangeError naming the field.
function checkObject(name: string, field: string, value: unknown): void {
  if (isPlainObject(value)) return;
  throw new RangeError(`${name}: ${field} must be an object, got ${shown(value)}`);
}

function checkPair(name: string, field: string, value: unknown): void {
  if (Array.isArray(value) && value.length === 2) return;
  throw new RangeError(`${name}: ${field} must be an array of 2 numbers, got ${shown(value)}`);
}

function checkString(name: string, field: string, value: unknown): void {
  if (typeof value === 'string') return;
  throw new RangeError(`${name}: ${field} must be a string, got ${shown(value)}`);
}

function checkOrigin(name: string, field: string, origin: OriginSpec): void {
  if (origin === 'center' || origin === 'press') return;
  if (!isPlainObject(origin)) {
    throw new RangeError(
      `${name}: ${field} must be 'center', 'press' or { x, y }, got ${shown(origin)}`,
    );
  }
  checkFinite(name, `${field}.x`, origin.x);
  checkFinite(name, `${field}.y`, origin.y);
}

/**
 * `base` with every defined key of `over` on top. Throws a `RangeError` naming `field` when
 * `over` is given and is not an object.
 */
function merge<T extends object>(
  name: string,
  field: string,
  base: T,
  over: Partial<T> | undefined,
): T {
  const out = { ...base };
  if (over === undefined) return out;
  checkObject(name, field, over);
  for (const key of Object.keys(over) as (keyof T)[]) {
    const value = over[key];
    if (value !== undefined) out[key] = value as T[keyof T];
  }
  return out;
}

/** Every object and array `frozenCopy` produced. Each is deeply frozen and owned by this module. */
const ours = new WeakSet<object>();

/**
 * A deeply frozen copy without `undefined` keys. Objects this module produced are kept as they
 * are, so a preset passed as `fallback` keeps its identity. Anything else is copied, even when the
 * caller froze it, so nothing the caller owns gets frozen or stays shared. A typed array is kept
 * as it is: one with elements cannot be frozen.
 */
export function frozenCopy<T>(value: T): T {
  if (typeof value !== 'object' || value === null || ours.has(value)) return value;
  if (ArrayBuffer.isView(value)) return value;
  let out: object;
  if (Array.isArray(value)) {
    out = Object.freeze(value.map(frozenCopy));
  } else {
    const copy: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (entry !== undefined) copy[key] = frozenCopy(entry);
    }
    out = Object.freeze(copy);
  }
  ours.add(out);
  return out as T;
}

/**
 * The validated common fields. A spring sets its own duration, so the default duration and easing
 * apply only without one.
 */
export function commonOf(
  name: string,
  opts: PresetCommon,
  defaultDuration?: number,
  defaultEasing?: TimingInput['easing'],
): PresetCommon {
  const { spring, delay, fallback } = opts;
  let duration = opts.duration;
  let easing = opts.easing;
  if (spring !== undefined) {
    if (duration !== undefined || easing !== undefined) {
      throw new RangeError(
        `${name}: a spring sets its own duration; do not combine it with duration or easing`,
      );
    }
    checkObject(name, 'spring', spring);
    resolveSpring(spring);
  } else {
    duration ??= defaultDuration;
    easing ??= defaultEasing;
  }
  if (duration !== undefined) checkMin0(name, 'duration', duration);
  // A null easing is left alone: `compileTiming` reads it as none given.
  if (easing != null) checkEasing(name, easing);
  if (delay !== undefined) checkMin0(name, 'delay', delay);
  if (fallback !== undefined) {
    if (!isPlainObject(fallback)) {
      throw new RangeError(`${name}: fallback must be a live preset, got ${shown(fallback)}`);
    }
    if (isSnapshotPreset(fallback)) {
      throw new RangeError(`${name}: fallback must be a live preset`);
    }
  }
  return { duration, easing, spring, delay, reduceMotion: opts.reduceMotion, fallback };
}

/** Fade between opacity 1 and the away `opacity`. Defaults: `opacity 0`, `duration 0.25`. */
export function fade(opts: PresetOptions<FadePreset> = {}): FadePreset & PresetCommon {
  const opacity = opts.opacity ?? 0;
  checkUnit('fade', 'opacity', opacity);
  return frozenCopy({
    kind: 'fade',
    opacity,
    ...commonOf('fade', opts, DEFAULT_DURATION.fade),
  });
}

const SLIDE_ALIGN_ORIGIN = { x: 0.5, y: 0.5 };

/**
 * Slide in from an edge, a direction of travel or a pixel offset, optionally along a path.
 * Defaults: from the `'bottom'` edge, `distance 48`, `duration 0.35`, `easing 'easeOutCubic'`, no
 * path.
 */
export function slide(opts: PresetOptions<SlidePreset> = {}): SlidePreset & PresetCommon {
  const from = opts.from ?? 'bottom';
  const distance = opts.distance ?? 48;
  const alignOrigin = merge('slide', 'alignOrigin', SLIDE_ALIGN_ORIGIN, opts.alignOrigin);
  const autoRotate = opts.autoRotate ?? false;
  const rotationLimit = opts.rotationLimit ?? 180;
  const start = opts.start ?? 0;
  const end = opts.end ?? 1;

  if (typeof from !== 'string') {
    if (!isPlainObject(from)) {
      throw new RangeError(
        `slide: from must be an edge, { angle, distance } or { x, y }, got ${shown(from)}`,
      );
    }
    if ('angle' in from) {
      checkFinite('slide', 'from.angle', from.angle);
      checkMin0('slide', 'from.distance', from.distance);
    } else {
      checkFinite('slide', 'from.x', from.x);
      checkFinite('slide', 'from.y', from.y);
    }
  }
  checkMin0('slide', 'distance', distance);
  checkFinite('slide', 'alignOrigin.x', alignOrigin.x);
  checkFinite('slide', 'alignOrigin.y', alignOrigin.y);
  if (typeof autoRotate === 'number') checkFinite('slide', 'autoRotate', autoRotate);
  checkMin0('slide', 'rotationLimit', rotationLimit);
  checkFinite('slide', 'start', start);
  checkFinite('slide', 'end', end);

  return frozenCopy({
    kind: 'slide',
    from,
    distance,
    path: opts.path ?? null,
    alignOrigin,
    autoRotate,
    rotationLimit,
    start,
    end,
    ...commonOf('slide', opts, DEFAULT_DURATION.slide, 'easeOutCubic'),
  });
}

/**
 * The pressed-in pose. Defaults: `scale 0.96`, `opacity 1`, `brightness 1`, `duration 0.12`.
 * On native `brightness` is not drawn: a `brightness` shows there only in a play that has a live
 * `emerge` in it.
 */
export function press(opts: PresetOptions<PressPreset> = {}): PressPreset & PresetCommon {
  const scale = opts.scale ?? 0.96;
  const opacity = opts.opacity ?? 1;
  const brightness = opts.brightness ?? 1;
  checkMin0('press', 'scale', scale);
  checkUnit('press', 'opacity', opacity);
  checkMin0('press', 'brightness', brightness);
  return frozenCopy({
    kind: 'press',
    scale,
    opacity,
    brightness,
    ...commonOf('press', opts, DEFAULT_DURATION.press),
  });
}

const EMERGE_SHADOW: EmergePreset['shadow'] = {
  color: '#000',
  opacity: 0.6,
  lag: 0.3,
  blur: 8,
  length: 0,
};

/**
 * Rise out of the surface behind a moving shadow edge. `variant 'live'` animates the element's
 * style; `'shader'` is a snapshot effect. Defaults: `variant 'live'`, `angle 135`, `softness 0.4`,
 * `falloff 'smoothstep'`, `distance 12`, `duration 0.45`, no sheen.
 */
export function emerge(
  opts?: PresetOptions<EmergePreset> & { variant?: 'live' },
): EmergePreset & { variant: 'live' } & PresetCommon;
export function emerge(
  opts: PresetOptions<EmergePreset> & { variant: 'shader' },
): EmergePreset & { variant: 'shader' } & PresetCommon;
export function emerge(opts?: PresetOptions<EmergePreset>): EmergePreset & PresetCommon;
export function emerge(opts: PresetOptions<EmergePreset> = {}): EmergePreset & PresetCommon {
  const angle = opts.angle ?? 135;
  const softness = opts.softness ?? 0.4;
  const distance = opts.distance ?? 12;
  const shadow = merge('emerge', 'shadow', EMERGE_SHADOW, opts.shadow);
  const sheen = opts.sheen ?? null;

  checkFinite('emerge', 'angle', angle);
  checkUnit('emerge', 'softness', softness);
  checkMin0('emerge', 'distance', distance);
  checkString('emerge', 'shadow.color', shadow.color);
  checkUnit('emerge', 'shadow.opacity', shadow.opacity);
  checkUnit('emerge', 'shadow.lag', shadow.lag);
  checkMin0('emerge', 'shadow.blur', shadow.blur);
  checkMin0('emerge', 'shadow.length', shadow.length);
  if (sheen !== null) {
    checkMin0('emerge', 'sheen.width', sheen.width);
    checkMin0('emerge', 'sheen.intensity', sheen.intensity);
    checkString('emerge', 'sheen.color', sheen.color);
    checkMin0('emerge', 'sheen.delay', sheen.delay);
  }

  return frozenCopy({
    kind: 'emerge',
    variant: opts.variant ?? 'live',
    angle,
    softness,
    falloff: opts.falloff ?? 'smoothstep',
    distance,
    shadow,
    sheen,
    ...commonOf('emerge', opts, DEFAULT_DURATION.emerge),
  });
}

/**
 * Turn in 3D between flat and the away `angle`. Defaults: `axis 'y'`, `angle 90`,
 * `perspective 800`, `origin 'center'`, `fadeAtEdge true`, `duration 0.45`,
 * `easing 'easeOutCubic'`.
 *
 * `angle` is in -180..180 and `perspective` at least 100; anything else throws a `RangeError`.
 * With `fadeAtEdge` the opacity is `smoothstep(0, 0.25, cos(rotation))`: 1 up to about 75° either
 * way, 0 edge-on and for as long as the back faces the viewer.
 */
export function flip(opts: PresetOptions<FlipPreset> = {}): FlipPreset & PresetCommon {
  const angle = opts.angle ?? 90;
  const perspective = opts.perspective ?? 800;
  const origin = opts.origin ?? 'center';
  check('flip', 'angle', angle, -180, 180);
  check('flip', 'perspective', perspective, 100, Number.POSITIVE_INFINITY);
  checkOrigin('flip', 'origin', origin);
  return frozenCopy({
    kind: 'flip',
    axis: opts.axis ?? 'y',
    angle,
    perspective,
    origin,
    fadeAtEdge: opts.fadeAtEdge ?? true,
    ...commonOf('flip', opts, DEFAULT_DURATION.flip, 'easeOutCubic'),
  });
}

type FragmentBody = Omit<ShatterPreset, 'kind'>;

const SHATTER_FORCE: ForceSpec = {
  kind: 'radial',
  origin: 'press',
  radius: 1.5,
  strength: 900,
  falloff: 'linear',
  angle: 0,
  spread: 30,
};

const SHATTER_BODY: FragmentBody = {
  fragment: {
    pattern: 'radial-glass',
    count: 40,
    cell: 4,
    distribution: 'uniform',
    focus: 'press',
    deviation: 0.2,
    jitter: 0.5,
    anisotropy: { x: 1, y: 1 },
    gap: 0,
    rotation: 0,
    seed: 1,
    subdivide: null,
  },
  forces: [SHATTER_FORCE],
  release: { order: 'radial', duration: 0.15, softness: 0.5, timingRandomness: 0.2, angle: 90 },
  physics: {
    gravity: 1800,
    gravityAngle: 180,
    drag: 1.2,
    angularDrag: 0.8,
    spin: 360,
    randomness: 0.35,
    massVariance: 0.3,
    depth: 0,
    collide: 'none',
  },
  life: {
    opacity: [1, 0],
    scale: [1, 0.85],
    lifetime: 0.9,
    lifetimeVariance: 0.25,
    fadeStart: 0.55,
  },
  reverse: 'home',
  maxFragments: SHARD_CAP,
};

const DISINTEGRATE_BODY: FragmentBody = {
  ...SHATTER_BODY,
  fragment: { ...SHATTER_BODY.fragment, pattern: 'cells', cell: 4 },
  release: { ...SHATTER_BODY.release, order: 'sweep', angle: 90, duration: 0.5 },
  maxFragments: CELL_DEFAULT,
};

function fragmentBodyOf(
  name: string,
  base: FragmentBody,
  cap: number,
  opts: FragmentPresetOptions<FragmentBody>,
): FragmentBody & PresetCommon {
  for (const field of ['duration', 'easing', 'spring'] as const) {
    if (opts[field] !== undefined) {
      throw new RangeError(
        `${name}: ${field} is not used; the run length comes from release and life`,
      );
    }
  }
  if (opts.fragment !== undefined) checkObject(name, 'fragment', opts.fragment);
  const { anisotropy, ...fragmentFlat } = opts.fragment ?? {};
  const fragment: FragmentSpec = {
    ...merge(name, 'fragment', base.fragment, fragmentFlat),
    anisotropy: merge(name, 'fragment.anisotropy', base.fragment.anisotropy, anisotropy),
  };
  let forces = base.forces;
  if (opts.forces !== undefined) {
    if (!Array.isArray(opts.forces)) {
      throw new RangeError(`${name}: forces must be an array, got ${shown(opts.forces)}`);
    }
    const baseForce = base.forces[0] ?? SHATTER_FORCE;
    forces = opts.forces.map((f, i) => merge(name, `forces[${i}]`, baseForce, f));
  }
  const release = merge(name, 'release', base.release, opts.release);
  const physics = merge(name, 'physics', base.physics, opts.physics);
  const life = merge(name, 'life', base.life, opts.life);
  const maxFragments = opts.maxFragments ?? base.maxFragments;

  check(name, 'fragment.count', fragment.count, 2, cap, true);
  check(name, 'fragment.cell', fragment.cell, 1, 8);
  checkOrigin(name, 'fragment.focus', fragment.focus);
  check(name, 'fragment.deviation', fragment.deviation, 0.01, 0.7);
  checkUnit(name, 'fragment.jitter', fragment.jitter);
  checkMin0(name, 'fragment.anisotropy.x', fragment.anisotropy.x);
  checkMin0(name, 'fragment.anisotropy.y', fragment.anisotropy.y);
  checkMin0(name, 'fragment.gap', fragment.gap);
  checkFinite(name, 'fragment.rotation', fragment.rotation);
  check(name, 'fragment.seed', fragment.seed, 0, 0xffffffff, true);
  if (fragment.subdivide !== null) {
    check(name, 'fragment.subdivide.depth', fragment.subdivide.depth, 0, Infinity, true);
    checkUnit(name, 'fragment.subdivide.chance', fragment.subdivide.chance);
  }

  check(name, 'forces.length', forces.length, 0, 2, true);
  for (let i = 0; i < forces.length; i++) {
    const force = forces[i]!;
    checkOrigin(name, `forces[${i}].origin`, force.origin);
    checkMin0(name, `forces[${i}].radius`, force.radius);
    checkFinite(name, `forces[${i}].strength`, force.strength);
    checkFinite(name, `forces[${i}].angle`, force.angle);
    checkMin0(name, `forces[${i}].spread`, force.spread);
  }

  checkMin0(name, 'release.duration', release.duration);
  checkUnit(name, 'release.softness', release.softness);
  checkUnit(name, 'release.timingRandomness', release.timingRandomness);
  checkFinite(name, 'release.angle', release.angle);

  checkFinite(name, 'physics.gravity', physics.gravity);
  checkFinite(name, 'physics.gravityAngle', physics.gravityAngle);
  checkMin0(name, 'physics.drag', physics.drag);
  checkMin0(name, 'physics.angularDrag', physics.angularDrag);
  checkFinite(name, 'physics.spin', physics.spin);
  checkUnit(name, 'physics.randomness', physics.randomness);
  checkUnit(name, 'physics.massVariance', physics.massVariance);
  checkFinite(name, 'physics.depth', physics.depth);

  checkPair(name, 'life.opacity', life.opacity);
  checkPair(name, 'life.scale', life.scale);
  for (let i = 0; i < 2; i++) {
    checkUnit(name, `life.opacity[${i}]`, life.opacity[i]!);
    checkMin0(name, `life.scale[${i}]`, life.scale[i]!);
  }
  checkMin0(name, 'life.lifetime', life.lifetime);
  checkUnit(name, 'life.lifetimeVariance', life.lifetimeVariance);
  checkUnit(name, 'life.fadeStart', life.fadeStart);

  check(name, 'maxFragments', maxFragments, 1, cap, true);

  return {
    fragment,
    forces,
    release,
    physics,
    life,
    reverse: opts.reverse ?? base.reverse,
    maxFragments,
    ...commonOf(name, opts),
  };
}

/**
 * Break a capture of the element into shards thrown by up to two forces. Defaults: 40
 * `'radial-glass'` shards around the press point, one radial force of 900 px/s, gravity 1800
 * downward, lifetime 0.9, `reverse 'home'`, `maxFragments 300`.
 *
 * The run length comes from `release` and `life` (see {@link presetDuration}), so `duration`,
 * `easing` and `spring` are not accepted: each throws a `RangeError`. `delay`, `reduceMotion` and
 * `fallback` are.
 *
 * `maxFragments` is a budget, not a bound on `fragment.count`: a count above it is valid, and
 * both values are kept as given.
 */
export function shatter(
  opts: FragmentPresetOptions<ShatterPreset> = {},
): ShatterPreset & PresetCommon {
  return frozenCopy({
    kind: 'shatter',
    ...fragmentBodyOf('shatter', SHATTER_BODY, SHARD_CAP, opts),
  });
}

/**
 * {@link shatter} with grain-sized pieces: `pattern 'cells'` at `cell 4` px, released by a 0.5 s
 * sweep travelling at 90°, `maxFragments 1000`.
 *
 * `maxFragments` and `fragment.count` each accept up to 3000, but a run makes at most
 * `maxFragments` pieces, so asking for more than 1,000 needs a higher `maxFragments` too. Without
 * it a `cell` that would give more grows a pixel at a time until the grid fits, and a `count`
 * above it (read by every pattern but `'cells'`) is lowered to it. A `'radial-glass'` or
 * `'triangles'` pattern keeps its floor: see {@link DisintegratePreset.maxFragments}.
 */
export function disintegrate(
  opts: FragmentPresetOptions<DisintegratePreset> = {},
): DisintegratePreset & PresetCommon {
  return frozenCopy({
    kind: 'disintegrate',
    ...fragmentBodyOf('disintegrate', DISINTEGRATE_BODY, CELL_CAP, opts),
  });
}

/**
 * Dissolve a capture of the element behind a noisy front. Defaults: `sweepAngle 90`,
 * `noiseScale 24`, `noiseAmount 0.6`, `softness 0.15`, `edgeWidth 0.04`, `edgeColor '#ffffff'`,
 * `spread 48`, `grainsAtFront 0`, `duration 1.2`.
 */
export function dust(opts: PresetOptions<DustPreset> = {}): DustPreset & PresetCommon {
  const sweepAngle = opts.sweepAngle ?? 90;
  const noiseScale = opts.noiseScale ?? 24;
  const noiseAmount = opts.noiseAmount ?? 0.6;
  const softness = opts.softness ?? 0.15;
  const edgeWidth = opts.edgeWidth ?? 0.04;
  const spread = opts.spread ?? 48;
  const grainsAtFront = opts.grainsAtFront ?? 0;
  const edgeColor = opts.edgeColor ?? '#ffffff';
  const seed = opts.seed ?? 1;

  checkFinite('dust', 'sweepAngle', sweepAngle);
  checkMin0('dust', 'noiseScale', noiseScale);
  checkUnit('dust', 'noiseAmount', noiseAmount);
  checkUnit('dust', 'softness', softness);
  checkUnit('dust', 'edgeWidth', edgeWidth);
  checkString('dust', 'edgeColor', edgeColor);
  checkMin0('dust', 'spread', spread);
  checkMin0('dust', 'grainsAtFront', grainsAtFront);
  check('dust', 'seed', seed, 0, 0xffffffff, true);

  return frozenCopy({
    kind: 'dust',
    sweepAngle,
    noiseScale,
    noiseAmount,
    softness,
    edgeWidth,
    edgeColor,
    spread,
    grainsAtFront,
    seed,
    ...commonOf('dust', opts, DEFAULT_DURATION.dust),
  });
}

/**
 * Show a capture of the element through a shape that opens from `origin`: an enter opens the
 * shape, an exit closes it. In a swap the shape is a hole that opens in the old content.
 * Defaults: `origin 'press'`, `shape 'circle'`, `feather 2`, `ring null`, `duration 0.5`,
 * `easing 'easeInOutCubic'`.
 */
export function iris(opts: PresetOptions<IrisPreset> = {}): IrisPreset & PresetCommon {
  const origin = opts.origin ?? 'press';
  const feather = opts.feather ?? 2;
  const ring = opts.ring ?? null;
  checkOrigin('iris', 'origin', origin);
  checkMin0('iris', 'feather', feather);
  if (ring !== null) {
    checkObject('iris', 'ring', ring);
    checkMin0('iris', 'ring.width', ring.width);
    checkString('iris', 'ring.color', ring.color);
  }
  return frozenCopy({
    kind: 'iris',
    origin,
    shape: opts.shape ?? 'circle',
    feather,
    ring,
    ...commonOf('iris', opts, DEFAULT_DURATION.iris, 'easeInOutCubic'),
  });
}

/** Whether a preset animates a capture of the element rather than the element itself. */
export function isSnapshotPreset(p: LivePreset | SnapshotPreset): p is SnapshotPreset {
  return (
    p.kind === 'shatter' ||
    p.kind === 'disintegrate' ||
    p.kind === 'dust' ||
    p.kind === 'iris' ||
    p.kind === 'custom-shader' ||
    (p.kind === 'emerge' && p.variant === 'shader')
  );
}

const DEFAULT_FALLBACK = /* @__PURE__ */ fade({ opacity: 0, duration: 0.15 });

const instantPresses = new WeakMap<object, LivePreset>();

/**
 * The live preset that stands in for `p` under reduced motion or without a snapshot runtime: its
 * own `fallback` when it has one. Otherwise a fade stands in for itself, a press holds the same
 * pose with `duration 0` (a press is a pose, not an exit, so fading it would hide a held control),
 * and every other preset becomes `fade({ opacity: 0, duration: 0.15 })`.
 */
export function liveFallbackOf(p: FlarePreset): LivePreset {
  if (p.fallback !== undefined) return p.fallback;
  if (p.kind === 'fade') return p;
  if (p.kind === 'press') {
    let instant = instantPresses.get(p);
    if (instant === undefined) {
      instant = press({
        scale: p.scale,
        opacity: p.opacity,
        brightness: p.brightness,
        duration: 0,
      });
      instantPresses.set(p, instant);
    }
    return instant;
  }
  return DEFAULT_FALLBACK;
}

/**
 * Seconds from trigger to rest, delay included. A spring lasts its settle time. Without a spring a
 * preset lasts its `duration`, or the default of its kind when it has none: the one its factory
 * fills in, so a hand-written preset measures the same as a built one. A fragment preset lasts
 * `release.duration + life.lifetime × (1 + life.lifetimeVariance)`, the latest release plus the
 * longest life; its timing fields other than `delay` are not read. A `defineLivePreset` preset
 * has no default of its kind: its factory fills in what the definition's `duration` returns, and
 * a hand-written one without a `duration` lasts only its delay.
 */
export function presetDuration(p: FlarePreset): number {
  const delay = p.delay ?? 0;
  if (p.kind === 'shatter' || p.kind === 'disintegrate') {
    return delay + p.release.duration + p.life.lifetime * (1 + p.life.lifetimeVariance);
  }
  if (p.spring !== undefined) return delay + springSettleTime(resolveSpring(p.spring));
  if (p.kind === 'custom-live') return delay + (p.duration ?? 0);
  return delay + (p.duration ?? DEFAULT_DURATION[p.kind]);
}
