import { describe, expect, test } from 'bun:test';
import {
  disintegrate,
  dust,
  emerge,
  type ForceSpec,
  fade,
  flip,
  isSnapshotPreset,
  type LivePreset,
  liveFallbackOf,
  presetDuration,
  press,
  type ShatterPreset,
  shatter,
  slide,
} from '../../src/core/presets';
import { resolveSpring, springSettleTime } from '../../src/core/timing';
import { rangeErrorMessageOf as messageOf } from '../support/core-helpers';

const DEFAULT_FORCE: ForceSpec = {
  kind: 'radial',
  origin: 'press',
  radius: 1.5,
  strength: 900,
  falloff: 'linear',
  angle: 0,
  spread: 30,
};

const SHATTER_DEFAULTS: ShatterPreset = {
  kind: 'shatter',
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
  forces: [DEFAULT_FORCE],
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
  maxFragments: 300,
};

const isDeepFrozen = (value: unknown): boolean =>
  typeof value !== 'object' ||
  value === null ||
  (Object.isFrozen(value) && Object.values(value).every(isDeepFrozen));

describe('defaults', () => {
  test('fade', () => {
    expect(fade()).toEqual({ kind: 'fade', opacity: 0, duration: 0.25 });
  });

  test('slide', () => {
    expect(slide()).toEqual({
      kind: 'slide',
      from: 'bottom',
      distance: 48,
      path: null,
      alignOrigin: { x: 0.5, y: 0.5 },
      autoRotate: false,
      rotationLimit: 180,
      start: 0,
      end: 1,
      duration: 0.35,
      easing: 'easeOutCubic',
    });
  });

  test('press', () => {
    expect(press()).toEqual({
      kind: 'press',
      scale: 0.96,
      opacity: 1,
      brightness: 1,
      duration: 0.12,
    });
  });

  test('emerge', () => {
    expect(emerge()).toEqual({
      kind: 'emerge',
      variant: 'live',
      angle: 135,
      softness: 0.4,
      falloff: 'smoothstep',
      distance: 12,
      shadow: { color: '#000', opacity: 0.6, lag: 0.3, blur: 8, length: 0 },
      sheen: null,
      duration: 0.45,
    });
  });

  test('flip', () => {
    expect(flip()).toEqual({
      kind: 'flip',
      axis: 'y',
      angle: 90,
      perspective: 800,
      origin: 'center',
      fadeAtEdge: true,
      duration: 0.45,
      easing: 'easeOutCubic',
    });
  });

  test('shatter', () => {
    expect(shatter()).toEqual(SHATTER_DEFAULTS);
  });

  test('disintegrate', () => {
    expect(disintegrate()).toEqual({
      ...SHATTER_DEFAULTS,
      kind: 'disintegrate',
      fragment: { ...SHATTER_DEFAULTS.fragment, pattern: 'cells', cell: 4 },
      release: { ...SHATTER_DEFAULTS.release, order: 'sweep', angle: 90, duration: 0.5 },
      maxFragments: 1000,
    });
  });

  test('dust', () => {
    expect(dust()).toEqual({
      kind: 'dust',
      sweepAngle: 90,
      noiseScale: 24,
      noiseAmount: 0.6,
      softness: 0.15,
      edgeWidth: 0.04,
      edgeColor: '#ffffff',
      spread: 48,
      grainsAtFront: 0,
      seed: 1,
      duration: 1.2,
    });
  });

  test('optional common fields are absent, not undefined, until given', () => {
    expect(Object.keys(fade()).sort()).toEqual(['duration', 'kind', 'opacity']);
    expect(Object.keys(shatter())).not.toContain('duration');
  });
});

describe('overrides', () => {
  test('partial overrides deep-merge', () => {
    const p = shatter({ physics: { gravity: 0 } });
    expect(p.physics.gravity).toBe(0);
    expect(p.physics.drag).toBe(1.2);
    expect(p.fragment).toEqual(SHATTER_DEFAULTS.fragment);
  });

  test('nested plain objects merge key by key', () => {
    expect(emerge({ shadow: { blur: 2 } }).shadow).toEqual({
      color: '#000',
      opacity: 0.6,
      lag: 0.3,
      blur: 2,
      length: 0,
    });
    expect(shatter({ fragment: { anisotropy: { x: 2 } } }).fragment.anisotropy).toEqual({
      x: 2,
      y: 1,
    });
    expect(slide({ alignOrigin: { y: 1 } }).alignOrigin).toEqual({ x: 0.5, y: 1 });
  });

  test('each given force merges over the default force; the list itself is replaced', () => {
    const p = shatter({ forces: [{ strength: 500 }, { kind: 'vortex', origin: 'center' }] });
    expect(p.forces).toEqual([
      { ...DEFAULT_FORCE, strength: 500 },
      { ...DEFAULT_FORCE, kind: 'vortex', origin: 'center' },
    ]);
    expect(shatter({ forces: [] }).forces).toEqual([]);
  });

  // Both presets share one default force today, so this cannot tell a preset's own base force
  // from shatter's; it pins that an empty force is the preset's default force either way.
  test('an empty force is the default force of the preset it is given to', () => {
    expect(shatter({ forces: [{}] }).forces).toEqual(shatter().forces);
    expect(disintegrate({ forces: [{}] }).forces).toEqual(disintegrate().forces);
    expect(disintegrate({ forces: [{ strength: 200 }] }).forces).toEqual([
      { ...DEFAULT_FORCE, strength: 200 },
    ]);
  });

  test('unions and tuples are replaced whole', () => {
    expect(slide({ from: { angle: 90, distance: 40 } }).from).toEqual({ angle: 90, distance: 40 });
    expect(shatter({ fragment: { focus: { x: 0.2, y: 0.5 } } }).fragment.focus).toEqual({
      x: 0.2,
      y: 0.5,
    });
    expect(shatter({ life: { opacity: [0.8, 0.1] } }).life.opacity).toEqual([0.8, 0.1]);
    const sheen = { width: 0.2, intensity: 0.5, color: '#fff', delay: 0.1 };
    expect(emerge({ sheen }).sheen).toEqual(sheen);
  });

  test('an explicit undefined keeps the default', () => {
    expect(fade({ opacity: undefined }).opacity).toBe(0);
    expect(shatter({ physics: { drag: undefined } }).physics.drag).toBe(1.2);
  });

  test('common fields pass through', () => {
    const p = fade({ delay: 0.1, easing: 'easeInQuad', reduceMotion: 'never' });
    expect(p).toEqual({
      kind: 'fade',
      opacity: 0,
      duration: 0.25,
      delay: 0.1,
      easing: 'easeInQuad',
      reduceMotion: 'never',
    });
  });

  test('a spring replaces the default duration and easing', () => {
    const p = slide({ from: 'right', spring: { duration: 0.4, bounce: 0.15 } });
    expect(p.spring).toEqual({ duration: 0.4, bounce: 0.15 });
    expect('duration' in p).toBe(false);
    expect('easing' in p).toBe(false);
  });

  test('disintegrate overrides merge over its own defaults', () => {
    const p = disintegrate({ fragment: { cell: 2 }, release: { softness: 0.1 } });
    expect(p.fragment.cell).toBe(2);
    expect(p.fragment.pattern).toBe('cells');
    expect(p.release).toEqual({
      order: 'sweep',
      duration: 0.5,
      softness: 0.1,
      timingRandomness: 0.2,
      angle: 90,
    });
  });
});

describe('frozen results', () => {
  test('every factory returns a deeply frozen object', () => {
    for (const p of [
      fade(),
      slide(),
      press(),
      emerge(),
      flip(),
      shatter(),
      disintegrate(),
      dust(),
    ]) {
      expect(isDeepFrozen(p)).toBe(true);
    }
  });

  test('a flip copies the origin it is given', () => {
    const origin = { x: 0, y: 0.5 };
    const p = flip({ origin });
    expect(Object.isFrozen(origin)).toBe(false);
    origin.x = 1;
    expect(p.origin).toEqual({ x: 0, y: 0.5 });
    expect(isDeepFrozen(p)).toBe(true);
  });

  test('caller-owned option objects are copied, not frozen or aliased', () => {
    const from = { angle: 90, distance: 40 };
    const forces = [{ strength: 500 }];
    const opacity: [number, number] = [1, 0.2];
    const a = slide({ from });
    const b = shatter({ forces, life: { opacity } });
    expect(Object.isFrozen(from)).toBe(false);
    expect(Object.isFrozen(forces)).toBe(false);
    expect(Object.isFrozen(opacity)).toBe(false);
    from.angle = 0;
    opacity[1] = 1;
    expect(a.from).toEqual({ angle: 90, distance: 40 });
    expect(b.life.opacity).toEqual([1, 0.2]);
    expect(isDeepFrozen(a)).toBe(true);
    expect(isDeepFrozen(b)).toBe(true);
  });

  test('two calls do not share nested objects with each other', () => {
    expect(shatter().physics).not.toBe(shatter().physics);
    expect(shatter().forces[0]).not.toBe(disintegrate().forces[0]);
  });

  test('a caller object that is already frozen is still copied deeply', () => {
    const cubic = [0, 0, 10, 0, 20, 0, 30, 0];
    const path = Object.freeze({ cubic });
    const p = slide({ path });
    expect(p.path).not.toBe(path);
    cubic[0] = 99;
    expect(p.path).toEqual({ cubic: [0, 0, 10, 0, 20, 0, 30, 0] });
    expect(isDeepFrozen(p)).toBe(true);
  });
});

describe('validation', () => {
  const sheen = (over: { width?: number; intensity?: number; delay?: number }) => ({
    width: 0.2,
    intensity: 0.5,
    color: '#fff',
    delay: 0,
    ...over,
  });
  const subdivide = (over: { depth?: number; chance?: number }) => ({
    depth: 1,
    chance: 0.5,
    select: 'random' as const,
    ...over,
  });

  // One row per range check of a factory, and one more for each further bound of that check. The
  // message names the factory, the field and the range, so a row passes only on its own check.
  const REJECTIONS: [message: string, run: () => unknown][] = [
    ['fade: opacity must be in 0..1, got 2', () => fade({ opacity: 2 })],
    ['fade: duration must be a finite number >= 0, got -1', () => fade({ duration: -1 })],
    ['fade: delay must be a finite number >= 0, got NaN', () => fade({ delay: Number.NaN })],

    [
      'slide: from.angle must be a finite number, got NaN',
      () => slide({ from: { angle: Number.NaN, distance: 4 } }),
    ],
    [
      'slide: from.distance must be a finite number >= 0, got -5',
      () => slide({ from: { angle: 0, distance: -5 } }),
    ],
    [
      'slide: from.x must be a finite number, got Infinity',
      () => slide({ from: { x: Number.POSITIVE_INFINITY, y: 0 } }),
    ],
    [
      'slide: from.y must be a finite number, got NaN',
      () => slide({ from: { x: 0, y: Number.NaN } }),
    ],
    ['slide: distance must be a finite number >= 0, got -1', () => slide({ distance: -1 })],
    [
      'slide: alignOrigin.x must be a finite number, got NaN',
      () => slide({ alignOrigin: { x: Number.NaN } }),
    ],
    [
      'slide: alignOrigin.y must be a finite number, got Infinity',
      () => slide({ alignOrigin: { y: Number.POSITIVE_INFINITY } }),
    ],
    ['slide: autoRotate must be a finite number, got NaN', () => slide({ autoRotate: Number.NaN })],
    [
      'slide: rotationLimit must be a finite number >= 0, got -1',
      () => slide({ rotationLimit: -1 }),
    ],
    ['slide: start must be a finite number, got NaN', () => slide({ start: Number.NaN })],
    [
      'slide: end must be a finite number, got Infinity',
      () => slide({ end: Number.POSITIVE_INFINITY }),
    ],

    ['press: scale must be a finite number >= 0, got -1', () => press({ scale: -1 })],
    ['press: opacity must be in 0..1, got 1.5', () => press({ opacity: 1.5 })],
    ['press: brightness must be a finite number >= 0, got -0.1', () => press({ brightness: -0.1 })],

    [
      'emerge: angle must be a finite number, got Infinity',
      () => emerge({ angle: Number.POSITIVE_INFINITY }),
    ],
    ['emerge: softness must be in 0..1, got -0.1', () => emerge({ softness: -0.1 })],
    ['emerge: distance must be a finite number >= 0, got -1', () => emerge({ distance: -1 })],
    ['emerge: shadow.opacity must be in 0..1, got 1.5', () => emerge({ shadow: { opacity: 1.5 } })],
    ['emerge: shadow.lag must be in 0..1, got 1.5', () => emerge({ shadow: { lag: 1.5 } })],
    [
      'emerge: shadow.blur must be a finite number >= 0, got -1',
      () => emerge({ shadow: { blur: -1 } }),
    ],
    [
      'emerge: shadow.length must be a finite number >= 0, got -1',
      () => emerge({ shadow: { length: -1 } }),
    ],
    [
      'emerge: sheen.width must be a finite number >= 0, got -1',
      () => emerge({ sheen: sheen({ width: -1 }) }),
    ],
    [
      'emerge: sheen.intensity must be a finite number >= 0, got -1',
      () => emerge({ sheen: sheen({ intensity: -1 }) }),
    ],
    [
      'emerge: sheen.delay must be a finite number >= 0, got -1',
      () => emerge({ sheen: sheen({ delay: -1 }) }),
    ],

    [
      'shatter: fragment.count must be an integer in 2..300, got 1',
      () => shatter({ fragment: { count: 1 } }),
    ],
    [
      'shatter: fragment.count must be an integer in 2..300, got 2.5',
      () => shatter({ fragment: { count: 2.5 } }),
    ],
    [
      'shatter: fragment.count must be an integer in 2..300, got 301',
      () => shatter({ fragment: { count: 301 } }),
    ],
    // The cell cap, not the shard cap.
    [
      'disintegrate: fragment.count must be an integer in 2..3000, got 3001',
      () => disintegrate({ fragment: { count: 3001 } }),
    ],
    [
      'disintegrate: fragment.cell must be in 1..8, got 0',
      () => disintegrate({ fragment: { cell: 0 } }),
    ],
    [
      'disintegrate: fragment.cell must be in 1..8, got 9',
      () => disintegrate({ fragment: { cell: 9 } }),
    ],
    [
      'shatter: fragment.focus.x must be a finite number, got NaN',
      () => shatter({ fragment: { focus: { x: Number.NaN, y: 0 } } }),
    ],
    [
      'shatter: fragment.focus.y must be a finite number, got Infinity',
      () => shatter({ fragment: { focus: { x: 0, y: Number.POSITIVE_INFINITY } } }),
    ],
    [
      'shatter: fragment.deviation must be in 0.01..0.7, got 0.8',
      () => shatter({ fragment: { deviation: 0.8 } }),
    ],
    [
      'shatter: fragment.deviation must be in 0.01..0.7, got 0.005',
      () => shatter({ fragment: { deviation: 0.005 } }),
    ],
    [
      'shatter: fragment.jitter must be in 0..1, got 1.1',
      () => shatter({ fragment: { jitter: 1.1 } }),
    ],
    [
      'shatter: fragment.anisotropy.x must be a finite number >= 0, got -1',
      () => shatter({ fragment: { anisotropy: { x: -1 } } }),
    ],
    [
      'shatter: fragment.anisotropy.y must be a finite number >= 0, got -1',
      () => shatter({ fragment: { anisotropy: { y: -1 } } }),
    ],
    [
      'shatter: fragment.gap must be a finite number >= 0, got -1',
      () => shatter({ fragment: { gap: -1 } }),
    ],
    [
      'shatter: fragment.rotation must be a finite number, got NaN',
      () => shatter({ fragment: { rotation: Number.NaN } }),
    ],
    [
      'shatter: fragment.seed must be an integer in 0..4294967295, got -1',
      () => shatter({ fragment: { seed: -1 } }),
    ],
    [
      'shatter: fragment.seed must be an integer in 0..4294967295, got 1.5',
      () => shatter({ fragment: { seed: 1.5 } }),
    ],
    [
      'shatter: fragment.seed must be an integer in 0..4294967295, got 4294967296',
      () => shatter({ fragment: { seed: 2 ** 32 } }),
    ],
    [
      'shatter: fragment.subdivide.depth must be an integer >= 0, got 1.5',
      () => shatter({ fragment: { subdivide: subdivide({ depth: 1.5 }) } }),
    ],
    [
      'shatter: fragment.subdivide.chance must be in 0..1, got 1.5',
      () => shatter({ fragment: { subdivide: subdivide({ chance: 1.5 }) } }),
    ],

    [
      'shatter: forces.length must be an integer in 0..2, got 3',
      () => shatter({ forces: [{}, {}, {}] }),
    ],
    [
      'shatter: forces[0].origin.x must be a finite number, got NaN',
      () => shatter({ forces: [{ origin: { x: Number.NaN, y: 0 } }] }),
    ],
    [
      'shatter: forces[0].radius must be a finite number >= 0, got -1',
      () => shatter({ forces: [{ radius: -1 }] }),
    ],
    [
      'shatter: forces[0].strength must be a finite number, got NaN',
      () => shatter({ forces: [{ strength: Number.NaN }] }),
    ],
    [
      'shatter: forces[0].angle must be a finite number, got Infinity',
      () => shatter({ forces: [{ angle: Number.POSITIVE_INFINITY }] }),
    ],
    [
      'shatter: forces[1].spread must be a finite number >= 0, got -1',
      () => shatter({ forces: [{}, { spread: -1 }] }),
    ],

    [
      'shatter: release.duration must be a finite number >= 0, got -1',
      () => shatter({ release: { duration: -1 } }),
    ],
    [
      'shatter: release.softness must be in 0..1, got 1.5',
      () => shatter({ release: { softness: 1.5 } }),
    ],
    [
      'shatter: release.timingRandomness must be in 0..1, got 2',
      () => shatter({ release: { timingRandomness: 2 } }),
    ],
    [
      'shatter: release.angle must be a finite number, got NaN',
      () => shatter({ release: { angle: Number.NaN } }),
    ],

    [
      'shatter: physics.gravity must be a finite number, got NaN',
      () => shatter({ physics: { gravity: Number.NaN } }),
    ],
    [
      'shatter: physics.gravityAngle must be a finite number, got Infinity',
      () => shatter({ physics: { gravityAngle: Number.POSITIVE_INFINITY } }),
    ],
    [
      'shatter: physics.drag must be a finite number >= 0, got -1',
      () => shatter({ physics: { drag: -1 } }),
    ],
    [
      'shatter: physics.angularDrag must be a finite number >= 0, got -1',
      () => shatter({ physics: { angularDrag: -1 } }),
    ],
    [
      'shatter: physics.spin must be a finite number, got NaN',
      () => shatter({ physics: { spin: Number.NaN } }),
    ],
    [
      'shatter: physics.randomness must be in 0..1, got 1.5',
      () => shatter({ physics: { randomness: 1.5 } }),
    ],
    [
      'shatter: physics.massVariance must be in 0..1, got -0.1',
      () => shatter({ physics: { massVariance: -0.1 } }),
    ],
    [
      'shatter: physics.depth must be a finite number, got NaN',
      () => shatter({ physics: { depth: Number.NaN } }),
    ],

    [
      'shatter: life.opacity[0] must be in 0..1, got -0.1',
      () => shatter({ life: { opacity: [-0.1, 0] } }),
    ],
    [
      'shatter: life.opacity[1] must be in 0..1, got 2',
      () => shatter({ life: { opacity: [1, 2] } }),
    ],
    [
      'shatter: life.scale[0] must be a finite number >= 0, got -1',
      () => shatter({ life: { scale: [-1, 1] } }),
    ],
    [
      'shatter: life.scale[1] must be a finite number >= 0, got -1',
      () => shatter({ life: { scale: [1, -1] } }),
    ],
    [
      'shatter: life.lifetime must be a finite number >= 0, got -1',
      () => shatter({ life: { lifetime: -1 } }),
    ],
    [
      'shatter: life.lifetimeVariance must be in 0..1, got 1.5',
      () => shatter({ life: { lifetimeVariance: 1.5 } }),
    ],
    [
      'shatter: life.fadeStart must be in 0..1, got 1.2',
      () => shatter({ life: { fadeStart: 1.2 } }),
    ],

    [
      'shatter: maxFragments must be an integer in 1..300, got 301',
      () => shatter({ maxFragments: 301 }),
    ],
    [
      'shatter: maxFragments must be an integer in 1..300, got 0',
      () => shatter({ maxFragments: 0 }),
    ],
    [
      'disintegrate: maxFragments must be an integer in 1..3000, got 3001',
      () => disintegrate({ maxFragments: 3001 }),
    ],

    ['dust: sweepAngle must be a finite number, got NaN', () => dust({ sweepAngle: Number.NaN })],
    ['dust: noiseScale must be a finite number >= 0, got -1', () => dust({ noiseScale: -1 })],
    ['dust: noiseAmount must be in 0..1, got 2', () => dust({ noiseAmount: 2 })],
    ['dust: softness must be in 0..1, got -1', () => dust({ softness: -1 })],
    ['dust: edgeWidth must be in 0..1, got 1.5', () => dust({ edgeWidth: 1.5 })],
    ['dust: spread must be a finite number >= 0, got -1', () => dust({ spread: -1 })],
    ['dust: grainsAtFront must be a finite number >= 0, got -1', () => dust({ grainsAtFront: -1 })],
    ['dust: seed must be an integer in 0..4294967295, got -3', () => dust({ seed: -3 })],
    ['dust: seed must be an integer in 0..4294967295, got 1.5', () => dust({ seed: 1.5 })],
    [
      'dust: seed must be an integer in 0..4294967295, got 4294967296',
      () => dust({ seed: 2 ** 32 }),
    ],
  ];

  test.each(REJECTIONS)('%s', (message, run) => {
    expect(messageOf(run)).toBe(message);
  });

  test('flip angle stays within half a turn either way', () => {
    const wanted = (got: string) => `flip: angle must be in -180..180, got ${got}`;
    expect(messageOf(() => flip({ angle: 181 }))).toBe(wanted('181'));
    expect(messageOf(() => flip({ angle: -180.5 }))).toBe(wanted('-180.5'));
    expect(messageOf(() => flip({ angle: Number.NaN }))).toBe(wanted('NaN'));
    expect(messageOf(() => flip({ angle: Number.POSITIVE_INFINITY }))).toBe(wanted('Infinity'));
    expect(messageOf(() => flip({ angle: Number.NEGATIVE_INFINITY }))).toBe(wanted('-Infinity'));
    expect(messageOf(() => flip({ angle: '90' } as never))).toBe(wanted('90'));
  });

  test('flip perspective is at least 100', () => {
    const wanted = (got: string) => `flip: perspective must be a finite number >= 100, got ${got}`;
    expect(messageOf(() => flip({ perspective: 50 }))).toBe(wanted('50'));
    expect(messageOf(() => flip({ perspective: 99.9 }))).toBe(wanted('99.9'));
    expect(messageOf(() => flip({ perspective: 0 }))).toBe(wanted('0'));
    expect(messageOf(() => flip({ perspective: -800 }))).toBe(wanted('-800'));
    expect(messageOf(() => flip({ perspective: Number.NaN }))).toBe(wanted('NaN'));
    expect(messageOf(() => flip({ perspective: Number.POSITIVE_INFINITY }))).toBe(
      wanted('Infinity'),
    );
  });

  test('flip origin has to be an origin', () => {
    expect(messageOf(() => flip({ origin: { x: Number.NaN, y: 0 } }))).toBe(
      'flip: origin.x must be a finite number, got NaN',
    );
    expect(messageOf(() => flip({ origin: { x: 0, y: Number.POSITIVE_INFINITY } }))).toBe(
      'flip: origin.y must be a finite number, got Infinity',
    );
    expect(messageOf(() => flip(JSON.parse('{"origin":3}') as Parameters<typeof flip>[0]))).toBe(
      "flip: origin must be 'center', 'press' or { x, y }, got 3",
    );
  });

  test('flip takes the common timing checks', () => {
    expect(messageOf(() => flip({ duration: -1 }))).toBe(
      'flip: duration must be a finite number >= 0, got -1',
    );
    expect(messageOf(() => flip({ duration: 0.2, spring: { duration: 0.3 } }))).toBe(
      'flip: a spring sets its own duration; do not combine it with duration or easing',
    );
  });

  test('a spring with a duration or an easing', () => {
    expect(messageOf(() => slide({ duration: 0.2, spring: { duration: 0.3 } }))).toBe(
      'slide: a spring sets its own duration; do not combine it with duration or easing',
    );
    expect(() => fade({ easing: 'linear', spring: { duration: 0.3 } })).toThrow(RangeError);
  });

  test('an invalid spring is rejected when the preset is built', () => {
    expect(() => slide({ spring: { duration: 0 } })).toThrow(RangeError);
    expect(() => slide({ spring: { duration: 0.3, bounce: 1 } })).toThrow(RangeError);
  });

  test('a non-number where a number belongs is rejected, even one that would coerce into range', () => {
    expect(messageOf(() => fade({ opacity: '0.5' } as never))).toBe(
      'fade: opacity must be in 0..1, got 0.5',
    );
  });

  test('a fallback has to be a live preset', () => {
    expect(messageOf(() => shatter({ fallback: dust() } as never))).toBe(
      'shatter: fallback must be a live preset',
    );
  });

  describe('input that the types rule out, as a preset loaded from JSON can carry', () => {
    type Shatter = Parameters<typeof shatter>[0];
    type Slide = Parameters<typeof slide>[0];
    type Emerge = Parameters<typeof emerge>[0];
    type Fade = Parameters<typeof fade>[0];
    type Flip = Parameters<typeof flip>[0];
    type Dust = Parameters<typeof dust>[0];
    const parsed = <T>(json: string): T => JSON.parse(json) as T;

    test('an origin word other than center and press names the field', () => {
      const origin = (name: string, field: string, got: string) =>
        `${name}: ${field} must be 'center', 'press' or { x, y }, got ${got}`;
      expect(messageOf(() => flip(parsed<Flip>('{"origin":"top-left"}')))).toBe(
        origin('flip', 'origin', 'top-left'),
      );
      expect(messageOf(() => shatter(parsed<Shatter>('{"fragment":{"focus":"top"}}')))).toBe(
        origin('shatter', 'fragment.focus', 'top'),
      );
      expect(messageOf(() => shatter(parsed<Shatter>('{"forces":[{"origin":"top"}]}')))).toBe(
        origin('shatter', 'forces[0].origin', 'top'),
      );
      expect(messageOf(() => disintegrate(parsed<Shatter>('{"forces":[{},{"origin":""}]}')))).toBe(
        origin('disintegrate', 'forces[1].origin', ''),
      );
    });

    test('the two origin words still pass', () => {
      expect(flip({ origin: 'press' }).origin).toBe('press');
      expect(flip({ origin: 'center' }).origin).toBe('center');
      const p = shatter({ fragment: { focus: 'center' }, forces: [{ origin: 'center' }] });
      expect(p.fragment.focus).toBe('center');
      expect(p.forces[0]!.origin).toBe('center');
    });

    test('a colour that is not a string names the field', () => {
      expect(messageOf(() => dust(parsed<Dust>('{"edgeColor":16777215}')))).toBe(
        'dust: edgeColor must be a string, got 16777215',
      );
      expect(messageOf(() => emerge(parsed<Emerge>('{"shadow":{"color":null}}')))).toBe(
        'emerge: shadow.color must be a string, got null',
      );
      expect(
        messageOf(() =>
          emerge(
            parsed<Emerge>('{"variant":"shader","sheen":{"width":0.2,"intensity":1,"delay":0}}'),
          ),
        ),
      ).toBe('emerge: sheen.color must be a string, got undefined');
      expect(
        messageOf(() =>
          emerge(parsed<Emerge>('{"sheen":{"width":0.2,"intensity":1,"delay":0,"color":[1,1,1]}}')),
        ),
      ).toBe('emerge: sheen.color must be a string, got an array of 3');
    });

    test('an easing that is not one is rejected when the preset is built', () => {
      expect(messageOf(() => fade(parsed<Fade>('{"easing":"bogus"}')))).toBe(
        'fade: unknown easing "bogus"',
      );
      const shape = (got: string) =>
        `fade: easing must be an easing name or { cubicBezier: [x1, y1, x2, y2] }, got ${got}`;
      expect(messageOf(() => fade(parsed<Fade>('{"easing":{}}')))).toBe(shape('an object'));
      expect(messageOf(() => fade(parsed<Fade>('{"easing":5}')))).toBe(shape('5'));
      expect(messageOf(() => fade(parsed<Fade>('{"easing":{"cubicBezier":0.5}}')))).toBe(
        shape('an object'),
      );
      expect(messageOf(() => slide({ easing: { cubicBezier: [1.5, 0, 1, 1] } }))).toBe(
        'slide: cubicBezier needs x1 and x2 in 0..1 and finite y1 and y2, got [1.5, 0, 1, 1]',
      );
      expect(messageOf(() => slide(parsed<Slide>('{"easing":{"cubicBezier":[0.2,0,1]}}')))).toBe(
        'slide: cubicBezier needs x1 and x2 in 0..1 and finite y1 and y2, got [0.2, 0, 1, undefined]',
      );
    });

    test('an easing name, a cubic bezier and a null easing still pass', () => {
      expect(fade({ easing: 'easeInOutBack' }).easing).toBe('easeInOutBack');
      expect(fade({ easing: { cubicBezier: [0.3, 1.6, 0.6, 1] } }).easing).toEqual({
        cubicBezier: [0.3, 1.6, 0.6, 1],
      });
      // compileTiming reads a null easing as none given, so it is not an error here either.
      expect(() => fade(parsed<Fade>('{"easing":null}'))).not.toThrow();
      expect(slide(parsed<Slide>('{"easing":null}')).easing).toBe('easeOutCubic');
    });

    describe('a null where an object belongs names the field', () => {
      const object = (field: string) => `shatter: ${field} must be an object, got null`;
      const origin = (field: string) =>
        `shatter: ${field} must be 'center', 'press' or { x, y }, got null`;
      const FACTORIES = {
        shatter: (json: string) => shatter(parsed<Shatter>(json)),
        disintegrate: (json: string) => disintegrate(parsed<Shatter>(json)),
        slide: (json: string) => slide(parsed<Slide>(json)),
        emerge: (json: string) => emerge(parsed<Emerge>(json)),
        fade: (json: string) => fade(parsed<Fade>(json)),
      };

      const NULLS: [factory: keyof typeof FACTORIES, json: string, message: string][] = [
        ['shatter', '{"fragment":null}', object('fragment')],
        ['shatter', '{"fragment":{"anisotropy":null}}', object('fragment.anisotropy')],
        ['shatter', '{"fragment":{"focus":null}}', origin('fragment.focus')],
        ['shatter', '{"forces":null}', 'shatter: forces must be an array, got null'],
        ['shatter', '{"forces":[{},null]}', object('forces[1]')],
        ['shatter', '{"forces":[{"origin":null}]}', origin('forces[0].origin')],
        ['shatter', '{"release":null}', object('release')],
        ['shatter', '{"physics":null}', object('physics')],
        ['shatter', '{"life":null}', object('life')],
        [
          'shatter',
          '{"life":{"opacity":null}}',
          'shatter: life.opacity must be an array of 2 numbers, got null',
        ],
        [
          'shatter',
          '{"life":{"scale":null}}',
          'shatter: life.scale must be an array of 2 numbers, got null',
        ],
        ['shatter', '{"fallback":null}', 'shatter: fallback must be a live preset, got null'],
        ['disintegrate', '{"physics":null}', 'disintegrate: physics must be an object, got null'],
        ['slide', '{"alignOrigin":null}', 'slide: alignOrigin must be an object, got null'],
        [
          'slide',
          '{"from":{"angle":null,"distance":4}}',
          'slide: from.angle must be a finite number, got null',
        ],
        ['emerge', '{"shadow":null}', 'emerge: shadow must be an object, got null'],
        ['fade', '{"spring":null}', 'fade: spring must be an object, got null'],
      ];

      test.each(NULLS)('%s(%s)', (factory, json, message) => {
        expect(messageOf(() => FACTORIES[factory](json))).toBe(message);
      });
    });

    test('any other non-object where an object belongs names the field too', () => {
      const shatterMessage = (json: string) => messageOf(() => shatter(parsed<Shatter>(json)));

      expect(shatterMessage('{"physics":7}')).toBe('shatter: physics must be an object, got 7');
      expect(shatterMessage('{"release":[]}')).toBe(
        'shatter: release must be an object, got an array of 0',
      );
      expect(shatterMessage('{"forces":{}}')).toBe(
        'shatter: forces must be an array, got an object',
      );
      expect(shatterMessage('{"fragment":{"focus":3}}')).toBe(
        "shatter: fragment.focus must be 'center', 'press' or { x, y }, got 3",
      );
      expect(shatterMessage('{"life":{"opacity":[1,0,0]}}')).toBe(
        'shatter: life.opacity must be an array of 2 numbers, got an array of 3',
      );
      expect(shatterMessage('{"life":{"scale":1}}')).toBe(
        'shatter: life.scale must be an array of 2 numbers, got 1',
      );
      expect(messageOf(() => slide(parsed<Slide>('{"from":5}')))).toBe(
        'slide: from must be an edge, { angle, distance } or { x, y }, got 5',
      );
    });

    test('a null that is a documented value still passes', () => {
      expect(emerge({ sheen: null }).sheen).toBeNull();
      expect(slide({ path: null }).path).toBeNull();
      expect(shatter({ fragment: { subdivide: null } }).fragment.subdivide).toBeNull();
      expect(shatter(parsed<Shatter>('{"fragment":{"subdivide":null},"forces":[]}'))).toEqual({
        ...SHATTER_DEFAULTS,
        forces: [],
      });
    });
  });

  test('fragment presets reject duration, easing and spring', () => {
    const unused = (name: string, field: string) =>
      `${name}: ${field} is not used; the run length comes from release and life`;
    // @ts-expect-error a fragment preset takes no duration
    expect(messageOf(() => shatter({ duration: 0.5 }))).toBe(unused('shatter', 'duration'));
    // @ts-expect-error a fragment preset takes no easing
    expect(messageOf(() => shatter({ easing: 'linear' }))).toBe(unused('shatter', 'easing'));
    // @ts-expect-error a fragment preset takes no spring
    expect(messageOf(() => shatter({ spring: { duration: 0.4 } }))).toBe(
      unused('shatter', 'spring'),
    );
    // @ts-expect-error a fragment preset takes no duration
    expect(messageOf(() => disintegrate({ duration: 0 }))).toBe(unused('disintegrate', 'duration'));
    // @ts-expect-error a fragment preset takes no easing
    expect(messageOf(() => disintegrate({ easing: 'linear' }))).toBe(
      unused('disintegrate', 'easing'),
    );
    // @ts-expect-error a fragment preset takes no spring
    expect(messageOf(() => disintegrate({ spring: { duration: 0.4 } }))).toBe(
      unused('disintegrate', 'spring'),
    );
  });

  test('fragment presets still take delay, reduceMotion and fallback', () => {
    const fallback = fade();
    const p = shatter({ delay: 0.2, reduceMotion: 'always', fallback });
    expect(p.delay).toBe(0.2);
    expect(p.reduceMotion).toBe('always');
    expect(p.fallback).toBe(fallback);
    expect(disintegrate({ delay: 0.2 }).delay).toBe(0.2);
  });

  test('a count above maxFragments is not an error; both values are kept', () => {
    const p = shatter({ fragment: { count: 300 }, maxFragments: 10 });
    expect(p.fragment.count).toBe(300);
    expect(p.maxFragments).toBe(10);
    const budgeted = shatter({ maxFragments: 20 });
    expect(budgeted.fragment.count).toBe(40);
    expect(budgeted.maxFragments).toBe(20);
    const grains = disintegrate({ fragment: { pattern: 'grid', count: 3000 }, maxFragments: 100 });
    expect(grains.fragment.count).toBe(3000);
    expect(grains.maxFragments).toBe(100);
  });

  const BOUNDARIES: [label: string, kept: () => unknown, expected: unknown][] = [
    ['fade opacity 1', () => fade({ opacity: 1 }).opacity, 1],
    ['shatter fragment.count 2', () => shatter({ fragment: { count: 2 } }).fragment.count, 2],
    ['shatter fragment.count 300', () => shatter({ fragment: { count: 300 } }).fragment.count, 300],
    [
      'disintegrate fragment.cell 1',
      () => disintegrate({ fragment: { cell: 1 } }).fragment.cell,
      1,
    ],
    [
      'disintegrate fragment.count 3000',
      () => disintegrate({ fragment: { pattern: 'grid', count: 3000 } }).fragment.count,
      3000,
    ],
    [
      'disintegrate maxFragments 3000, above its default of 1000',
      () => disintegrate({ maxFragments: 3000 }).maxFragments,
      3000,
    ],
    [
      'disintegrate maxFragments 1200',
      () => disintegrate({ maxFragments: 1200 }).maxFragments,
      1200,
    ],
    [
      'a negative force strength',
      () => shatter({ forces: [{ strength: -400 }] }).forces[0]?.strength,
      -400,
    ],
    ['slide start and end outside 0..1', () => slide({ start: -0.2, end: 1.3 }).end, 1.3],
    ['flip angle 180', () => flip({ angle: 180 }).angle, 180],
    ['flip angle -180', () => flip({ angle: -180 }).angle, -180],
    ['flip angle 0', () => flip({ angle: 0 }).angle, 0],
    ['flip perspective 100', () => flip({ perspective: 100 }).perspective, 100],
    [
      'a flip origin outside the box',
      () => flip({ origin: { x: -0.5, y: 2 } }).origin,
      { x: -0.5, y: 2 },
    ],
    [
      "flip origin 'press', axis 'x', fadeAtEdge false",
      () => {
        const { origin, axis, fadeAtEdge } = flip({
          origin: 'press',
          axis: 'x',
          fadeAtEdge: false,
        });
        return { origin, axis, fadeAtEdge };
      },
      { origin: 'press', axis: 'x', fadeAtEdge: false },
    ],
  ];

  test.each(BOUNDARIES)('a boundary value passes: %s', (_label, kept, expected) => {
    expect(kept()).toEqual(expected);
  });
});

describe('isSnapshotPreset', () => {
  test('emerge depends on its variant', () => {
    expect(isSnapshotPreset(emerge({ variant: 'shader' }))).toBe(true);
    expect(isSnapshotPreset(emerge())).toBe(false);
  });

  test('fragment and dust presets are snapshots; fade, slide and press are live', () => {
    for (const p of [shatter(), disintegrate(), dust()]) expect(isSnapshotPreset(p)).toBe(true);
    for (const p of [fade(), slide(), press()]) expect(isSnapshotPreset(p)).toBe(false);
  });

  test('a flip is live', () => {
    const live: LivePreset = flip();
    expect(isSnapshotPreset(live)).toBe(false);
  });
});

describe('liveFallbackOf', () => {
  test('defaults to a short fade', () => {
    expect(liveFallbackOf(shatter())).toEqual(fade({ opacity: 0, duration: 0.15 }));
    expect(liveFallbackOf(slide())).toEqual(fade({ opacity: 0, duration: 0.15 }));
    expect(liveFallbackOf(flip())).toEqual(fade({ opacity: 0, duration: 0.15 }));
    expect(Object.isFrozen(liveFallbackOf(shatter()))).toBe(true);
  });

  test('returns the given fallback itself', () => {
    const fallback = slide();
    expect(liveFallbackOf(shatter({ fallback }))).toBe(fallback);
    const pressFallback = fade({ opacity: 0.5 });
    expect(liveFallbackOf(press({ fallback: pressFallback }))).toBe(pressFallback);
  });

  test('a press holds its pose at once instead of fading the element out', () => {
    const p = press({ scale: 0.9, opacity: 0.8, brightness: 1.2 });
    const f = liveFallbackOf(p);
    expect(f).toEqual(press({ scale: 0.9, opacity: 0.8, brightness: 1.2, duration: 0 }));
    expect(f).toMatchObject({ scale: 0.9, opacity: 0.8, brightness: 1.2, duration: 0 });
    expect(isDeepFrozen(f)).toBe(true);
    expect(liveFallbackOf(p)).toBe(f);
    expect(liveFallbackOf(press({ spring: { duration: 0.3, bounce: 0.2 } }))).toEqual(
      press({ duration: 0 }),
    );
  });

  test('a fade is already calm, so it stands in for itself', () => {
    const f = fade({ opacity: 0.4, duration: 0.6 });
    expect(liveFallbackOf(f)).toBe(f);
  });

  test('a default or live emerge is a LivePreset; a shader emerge is not', () => {
    const live: LivePreset = emerge();
    const explicit: LivePreset = emerge({ variant: 'live' });
    // @ts-expect-error a shader emerge is a snapshot preset
    const shader: LivePreset = emerge({ variant: 'shader' });
    expect(liveFallbackOf(slide({ fallback: emerge() }))).toEqual(live);
    expect(isSnapshotPreset(explicit)).toBe(false);
    expect(isSnapshotPreset(shader)).toBe(true);
  });
});

describe('presetDuration', () => {
  test('duration plus delay', () => {
    expect(presetDuration(fade({ duration: 0.2, delay: 0.1 }))).toBeCloseTo(0.3, 12);
    expect(presetDuration(fade())).toBe(0.25);
    expect(presetDuration(dust())).toBe(1.2);
  });

  test('a literal without a duration lasts the default of its kind, like the factory', () => {
    expect(presetDuration({ kind: 'fade', opacity: 0 })).toBe(presetDuration(fade()));
    expect(presetDuration({ kind: 'fade', opacity: 0 })).toBe(0.25);
    expect(presetDuration({ ...slide(), duration: undefined })).toBe(0.35);
    expect(presetDuration({ kind: 'press', scale: 0.9, opacity: 1, brightness: 1 })).toBe(0.12);
    expect(presetDuration({ ...emerge(), duration: undefined })).toBe(0.45);
    expect(presetDuration({ ...flip(), duration: undefined })).toBe(0.45);
    expect(presetDuration(flip({ delay: 0.1 }))).toBeCloseTo(0.55, 12);
    expect(presetDuration({ ...dust(), duration: undefined })).toBe(1.2);
    expect(presetDuration({ kind: 'fade', opacity: 0, delay: 0.5 })).toBe(0.75);
    expect(presetDuration({ kind: 'fade', opacity: 0, duration: 0 })).toBe(0);
  });

  test('a spring lasts its settle time', () => {
    const spring = { duration: 0.4, bounce: 0.15 };
    expect(presetDuration(slide({ spring, delay: 0.5 }))).toBeCloseTo(
      0.5 + springSettleTime(resolveSpring(spring)),
      12,
    );
  });

  test('a fragment preset lasts its release plus the longest lifetime', () => {
    expect(presetDuration(shatter())).toBeCloseTo(0.15 + 0.9 * 1.25, 12);
    expect(presetDuration(disintegrate({ delay: 0.1 }))).toBeCloseTo(0.1 + 0.5 + 0.9 * 1.25, 12);
    expect(
      presetDuration(
        shatter({ release: { duration: 0 }, life: { lifetime: 1, lifetimeVariance: 0 } }),
      ),
    ).toBe(1);
  });
});
