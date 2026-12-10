import { describe, expect, test } from 'bun:test';
import * as core from '../../src/core';
import { defineLivePreset, type LivePresetDefinition, shaderEffect } from '../../src/core/custom';
import {
  compileLive,
  LIVE_POSE_STRIDE,
  livePoseAtInto,
  sampleLivePosesInto,
} from '../../src/core/live';
import {
  emerge,
  type FlarePreset,
  fade,
  flip,
  isSnapshotPreset,
  liveFallbackOf,
  presetDuration,
  slide,
} from '../../src/core/presets';
import { liveEntries, sequence, snapshotEntry } from '../../src/core/timeline';
import { restLivePose as pose, ROW_ROTATION } from '../support/live-pose';

const SKSL = `uniform shader image; uniform float u_progress; uniform float2 u_size;
half4 main(float2 xy) { return image.eval(xy) * half(1.0 - u_progress); }`;

interface Wobble {
  speed: number;
  degrees: number;
}

const WOBBLE: LivePresetDefinition<Wobble> = {
  defaults: { speed: 20, degrees: 5 },
  duration: () => 0.5,
  pack(params, out) {
    out[0] = params.speed;
    out[1] = params.degrees;
    return out.subarray(0, 2);
  },
  pose(t, _direction, _w, _h, params, out) {
    'worklet';
    out.rotationDeg = Math.sin(t * params[0]!) * params[1]!;
  },
};

const wobble = defineLivePreset('wobble', WOBBLE);

describe('defineLivePreset', () => {
  test('returns a factory of frozen custom-live presets with packed params', () => {
    const preset = wobble();
    expect(preset.kind).toBe('custom-live');
    expect(preset.name).toBe('wobble');
    expect(preset.params).toBeInstanceOf(Float32Array);
    expect([...preset.params]).toEqual([20, 5]);
    expect(preset.duration).toBe(0.5);
    expect(Object.isFrozen(preset)).toBe(true);
    expect(preset.def.pose).toBe(WOBBLE.pose);
  });

  test('options merge over the defaults, and the common fields stay out of the params', () => {
    const seen: unknown[] = [];
    const probe = defineLivePreset<Wobble>('probe', {
      ...WOBBLE,
      duration(params) {
        seen.push(params);
        return params.speed / 10;
      },
    });
    const preset = probe({ speed: 40, duration: undefined, delay: 0.25, easing: 'easeInQuad' });
    expect(seen).toEqual([{ speed: 40, degrees: 5 }]);
    expect([...preset.params]).toEqual([40, 5]);
    expect(preset.duration).toBe(4);
    expect(preset.delay).toBe(0.25);
    expect(preset.easing).toBe('easeInQuad');
    expect(presetDuration(preset)).toBe(4.25);
    expect(probe({ duration: 1 }).duration).toBe(1);
  });

  test('the packed params are a copy the definition cannot reach', () => {
    const handed: Float32Array[] = [];
    const kept = defineLivePreset<Wobble>('kept', {
      ...WOBBLE,
      pack(params, out) {
        handed.push(out);
        out[0] = params.speed;
        return out.subarray(0, 1);
      },
    });
    const preset = kept();
    handed[0]!.fill(99);
    expect([...preset.params]).toEqual([20]);
  });

  test('params longer than 16 floats throw a RangeError', () => {
    const wide = defineLivePreset<Wobble>('wide', {
      ...WOBBLE,
      pack: () => new Float32Array(17),
    });
    expect(() => wide()).toThrow(RangeError);
    expect(() => wide()).toThrow('wide: pack must return at most 16 floats, got 17');

    const full = defineLivePreset<Wobble>('full', { ...WOBBLE, pack: (_params, out) => out });
    expect(full().params).toHaveLength(16);
  });

  test.each([
    [
      'a pack that returns no Float32Array',
      defineLivePreset<Wobble>('broken', {
        ...WOBBLE,
        pack: () => [1, 2] as unknown as Float32Array,
      }),
      'broken: pack must return a Float32Array, got an array of 2',
    ],
    [
      'a duration function that returns NaN',
      defineLivePreset<Wobble>('endless', { ...WOBBLE, duration: () => Number.NaN }),
      'endless: duration must be a finite number >= 0, got NaN',
    ],
    [
      'a negative duration option',
      () => wobble({ duration: -1 }),
      'wobble: duration must be a finite number >= 0, got -1',
    ],
  ])('%s throws a RangeError', (_refused, make, message) => {
    expect(() => make()).toThrow(RangeError);
    expect(() => make()).toThrow(message);
  });

  test('a preset without a name throws a RangeError', () => {
    expect(() => defineLivePreset('', WOBBLE)).toThrow(RangeError);
  });

  for (const field of ['duration', 'pack', 'pose'] as const) {
    test(`a definition without its ${field} function throws a RangeError`, () => {
      const partial = { ...WOBBLE, [field]: undefined } as unknown as typeof WOBBLE;
      expect(() => defineLivePreset('partial', partial)).toThrow(RangeError);
      expect(() => defineLivePreset('partial', partial)).toThrow(
        `partial: ${field} must be a function, got undefined`,
      );
    });
  }

  test('a definition that is not an object throws a RangeError', () => {
    for (const def of [null, [WOBBLE], 42]) {
      const notADefinition = def as unknown as typeof WOBBLE;
      expect(() => defineLivePreset('bare', notADefinition)).toThrow(RangeError);
      expect(() => defineLivePreset('bare', notADefinition)).toThrow(
        'bare: the definition must be an object',
      );
    }
  });

  test('made with a spring it has no duration of its own, and still compiles', () => {
    const spring = { duration: 0.4, bounce: 0 };
    const preset = wobble({ spring });
    expect(preset.duration).toBeUndefined();
    expect(preset.easing).toBeUndefined();
    expect(preset.spring).toEqual(spring);

    const c = compileLive(preset, 100, 40, false);
    expect(c.kind).toBe(7);
    expect(c.custom).toHaveLength(1);
    expect(c.duration).toBeGreaterThan(0);
    // The run ends at eased progress 1, where the wobble has turned by sin(20) × 5 degrees.
    const out = livePoseAtInto(c, c.duration, 1, 0, pose());
    expect(out.rotationDeg).toBeCloseTo(Math.sin(20) * 5, 3);
  });

  test('a custom live preset can be a fallback, and keeps its params there', () => {
    const fallback = wobble({ degrees: 2 });
    const preset = fade({ fallback });
    expect(preset.fallback).toBe(fallback);
    expect([...fallback.params]).toEqual([20, 2]);
    expect(liveFallbackOf(shaderEffect({ sksl: SKSL, fallback }))).toBe(fallback);
  });
});

describe('a custom live preset, compiled', () => {
  test('the wobble samples to non-zero rotationDeg rows, as the web driver reads them', () => {
    const c = compileLive(wobble(), 100, 40, false);
    const rows = new Float32Array(64 * LIVE_POSE_STRIDE);
    const count = sampleLivePosesInto(c, 1, 60, rows);
    expect(count).toBe(31);

    const rotations = Array.from(
      { length: count },
      (_, i) => rows[i * LIVE_POSE_STRIDE + ROW_ROTATION]!,
    );
    // A row is 1/60 s of the 0.5 s run, so 1/30 of the progress: rows 6, 15 and 24 are 0.2, 0.5
    // and 0.8 of the way. The wobble turns by sin(20 × progress) × 5 degrees.
    expect(rotations[0]).toBe(0);
    expect(rotations[6]!).toBeCloseTo(Math.sin(4) * 5, 3);
    expect(rotations[15]!).toBeCloseTo(Math.sin(10) * 5, 3);
    expect(rotations[24]!).toBeCloseTo(Math.sin(16) * 5, 3);
    expect(rotations[30]!).toBeCloseTo(Math.sin(20) * 5, 3);
    expect(rotations.filter((rotation) => rotation !== 0).length).toBeGreaterThan(25);
    // Every channel the pose left alone is at rest.
    const second = [...rows.subarray(LIVE_POSE_STRIDE, 2 * LIVE_POSE_STRIDE)];
    second[ROW_ROTATION] = 0;
    expect(second).toEqual([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0]);
  });

  test('the pose is given the eased progress, the direction, the size and its params', () => {
    const calls: number[][] = [];
    const spy = defineLivePreset<Wobble>('spy', {
      ...WOBBLE,
      pose(t, direction, w, h, params, out) {
        calls.push([t, direction, w, h, ...params]);
        out.tx = 7;
      },
    });
    const c = compileLive(spy({ duration: 1, easing: 'easeInQuad' }), 120, 48, false);
    const out = pose();
    livePoseAtInto(c, 0.5, -1, 0, out);
    expect(calls).toHaveLength(1);
    expect(calls[0]![0]).toBeCloseTo(0.25, 3);
    expect(calls[0]!.slice(1)).toEqual([-1, 120, 48, 20, 5]);
    expect(out.tx).toBe(7);
  });

  test('a channel left over from the last frame does not leak into the next', () => {
    const once = defineLivePreset<Wobble>('once', {
      ...WOBBLE,
      pose(t, _direction, _w, _h, _params, out) {
        if (t < 0.5) out.opacity = 0.25;
      },
    });
    const c = compileLive(once({ duration: 1 }), 100, 40, false);
    const out = pose();
    livePoseAtInto(c, 0.25, 1, 0, out);
    expect(out.opacity).toBe(0.25);
    livePoseAtInto(c, 0.75, 1, 0, out);
    expect(out.opacity).toBe(1);
  });

  test('in a list it composes with the built-in presets', () => {
    const lift = defineLivePreset<Wobble>('lift', {
      ...WOBBLE,
      pose(_t, _direction, _w, _h, _params, out) {
        out.ty = -10;
        out.scale = 2;
        out.opacity = 0.5;
        out.perspective = 300;
        out.rotateYDeg = 15;
      },
    });
    const c = compileLive(
      [
        { start: 0, preset: slide({ from: { x: 0, y: 30 }, duration: 1, easing: 'linear' }) },
        { start: 0, preset: lift({ duration: 1 }) },
        { start: 0, preset: fade({ opacity: 0, duration: 1 }) },
      ],
      100,
      40,
      false,
    );
    const out = livePoseAtInto(c, 0.5, 1, 0, pose());
    expect(out.ty).toBeCloseTo(5, 4);
    expect(out.scale).toBe(2);
    expect(out.opacity).toBeCloseTo(0.25, 4);
    expect(out.perspective).toBe(300);
    expect(out.rotateYDeg).toBe(15);
    expect(c.uses3d).toBe(true);
  });

  test('a pose that leaves the shadow at rest does not touch the shadow of a live emerge', () => {
    const idle = defineLivePreset<Wobble>('idle', {
      ...WOBBLE,
      pose() {
        'worklet';
      },
    });
    const rise = emerge({ shadow: { opacity: 0.5 }, duration: 1 });
    for (const presets of [
      [rise, idle({ duration: 1 })],
      [idle({ duration: 1 }), rise],
    ]) {
      const c = compileLive(
        presets.map((preset) => ({ start: 0, preset })),
        100,
        40,
        false,
      );
      // Entering at t = 0 the emerge is fully away: its edge has not moved and its shadow is whole.
      const out = livePoseAtInto(c, 0, 1, 0, pose());
      expect(out.shadowEdge).toBe(0);
      expect(out.shadowOpacity).toBe(0.5);
    }
  });

  test('a shadow the pose does write counts once its shadowOpacity is above 0', () => {
    const shade = defineLivePreset<Wobble>('shade', {
      ...WOBBLE,
      pose(_t, _direction, _w, _h, _params, out) {
        out.shadowEdge = 0.25;
        out.shadowOpacity = 0.75;
      },
    });
    const out = livePoseAtInto(compileLive(shade(), 100, 40, false), 0, 1, 0, pose());
    expect(out.shadowEdge).toBe(0.25);
    expect(out.shadowOpacity).toBe(0.75);
  });

  test('beside a flip the smallest perspective wins, and a perspective of 0 asks for none', () => {
    const deep = defineLivePreset<{ depth: number }>('deep', {
      defaults: { depth: 0 },
      duration: () => 1,
      pack(params, out) {
        out[0] = params.depth;
        return out.subarray(0, 1);
      },
      pose(_t, _direction, _w, _h, params, out) {
        'worklet';
        out.perspective = params[0]!;
      },
    });
    const perspectiveWith = (depth: number, flipFirst: boolean): number => {
      const presets = [flip({ perspective: 800, duration: 1 }), deep({ depth })];
      if (!flipFirst) presets.reverse();
      const c = compileLive(
        presets.map((preset) => ({ start: 0, preset })),
        100,
        40,
        false,
      );
      return livePoseAtInto(c, 0.5, 1, 0, pose()).perspective;
    };
    for (const flipFirst of [true, false]) {
      expect(perspectiveWith(300, flipFirst)).toBe(300);
      expect(perspectiveWith(0, flipFirst)).toBe(800);
      expect(perspectiveWith(2000, flipFirst)).toBe(800);
    }
  });

  test('a timeline keeps it among its live entries', () => {
    const timeline = sequence(wobble(), fade());
    expect(liveEntries(timeline).map((entry) => entry.preset.kind)).toEqual([
      'custom-live',
      'fade',
    ]);
    expect(snapshotEntry(timeline)).toBeNull();
  });
});

describe('shaderEffect', () => {
  test('returns a frozen custom-shader preset with its defaults', () => {
    const preset = shaderEffect({ sksl: SKSL });
    expect(preset).toEqual({
      kind: 'custom-shader',
      sksl: SKSL,
      uniforms: {},
      spread: 0,
      duration: 0.6,
    });
    expect(Object.isFrozen(preset)).toBe(true);
    expect(presetDuration(preset)).toBe(0.6);
  });

  test('keeps a copy of the uniforms, the spread and the timing', () => {
    const tint = [1, 0, 0, 1];
    const preset = shaderEffect({
      sksl: SKSL,
      uniforms: { u_tint: tint, u_gain: 2 },
      duration: 2,
      spread: 12,
      easing: 'easeOutCubic',
    });
    tint[0] = 0;
    expect(preset.uniforms).toEqual({ u_tint: [1, 0, 0, 1], u_gain: 2 });
    expect(Object.isFrozen(preset.uniforms.u_tint)).toBe(true);
    expect(preset.spread).toBe(12);
    expect(preset.duration).toBe(2);
    expect(preset.easing).toBe('easeOutCubic');
  });

  test.each([
    ['an empty sksl', { sksl: '' }, 'shaderEffect: sksl must be a non-empty string'],
    [
      'a negative spread',
      { sksl: SKSL, spread: -1 },
      'shaderEffect: spread must be a finite number >= 0, got -1',
    ],
    [
      'a negative duration',
      { sksl: SKSL, duration: -1 },
      'shaderEffect: duration must be a finite number >= 0, got -1',
    ],
    [
      'a NaN uniform',
      { sksl: SKSL, uniforms: { u_gain: Number.NaN } },
      'shaderEffect: uniforms.u_gain must be a finite number or a list of them, got NaN',
    ],
    [
      'a NaN in a uniform list',
      { sksl: SKSL, uniforms: { u_tint: [1, Number.NaN] } },
      'shaderEffect: uniforms.u_tint must be a finite number or a list of them, got an array of 2',
    ],
    // The engine writes these two itself.
    [
      'a value for u_progress',
      { sksl: SKSL, uniforms: { u_progress: 0.5 } },
      'shaderEffect: uniforms.u_progress is written by the engine',
    ],
    [
      'a value for u_size',
      { sksl: SKSL, uniforms: { u_size: [1, 1] } },
      'shaderEffect: uniforms.u_size is written by the engine',
    ],
  ])('refuses %s with a RangeError', (_refused, options, message) => {
    expect(() => shaderEffect(options)).toThrow(RangeError);
    expect(() => shaderEffect(options)).toThrow(message);
  });

  test('refuses blank SkSL and an empty uniform list with a RangeError', () => {
    expect(() => shaderEffect({ sksl: '   ' })).toThrow(RangeError);
    expect(() => shaderEffect({ sksl: ' \n\t' })).toThrow(
      'shaderEffect: sksl must be a non-empty string',
    );
    expect(() => shaderEffect({ sksl: SKSL, uniforms: { u_x: [] } })).toThrow(RangeError);
    expect(() => shaderEffect({ sksl: SKSL, uniforms: { u_x: [] } })).toThrow(
      'shaderEffect: uniforms.u_x must be a finite number or a list of them, got an array of 0',
    );
  });

  test('refuses options or uniforms that are not objects with a RangeError', () => {
    type Options = Parameters<typeof shaderEffect>[0];
    for (const options of [null, 'sksl', [SKSL]]) {
      expect(() => shaderEffect(options as unknown as Options)).toThrow(RangeError);
      expect(() => shaderEffect(options as unknown as Options)).toThrow(
        'shaderEffect: the options must be an object',
      );
    }
    for (const uniforms of [[1, 2], 3]) {
      const options = { sksl: SKSL, uniforms } as unknown as Options;
      expect(() => shaderEffect(options)).toThrow(RangeError);
      expect(() => shaderEffect(options)).toThrow('shaderEffect: uniforms must be an object');
    }
  });

  test('is a snapshot step of a timeline, and no live preset', () => {
    const preset = shaderEffect({ sksl: SKSL });
    expect(snapshotEntry(sequence(fade(), preset))?.preset).toBe(preset);
    const notLive = preset as unknown as Parameters<typeof compileLive>[0];
    expect(() => compileLive(notLive, 100, 40, false)).toThrow(
      'compileLive: "custom-shader" is not a live preset',
    );
    expect(() => fade({ fallback: notLive as never })).toThrow(RangeError);
  });
});

describe('the preset union', () => {
  test('isSnapshotPreset is true for custom-shader and false for custom-live', () => {
    expect(isSnapshotPreset(shaderEffect({ sksl: SKSL }))).toBe(true);
    expect(isSnapshotPreset(wobble())).toBe(false);
  });

  test('both kinds are FlarePresets, and fall back to the default fade', () => {
    const presets: FlarePreset[] = [wobble(), shaderEffect({ sksl: SKSL })];
    for (const preset of presets) {
      expect(liveFallbackOf(preset)).toMatchObject({ kind: 'fade', opacity: 0, duration: 0.15 });
    }
  });

  test('./core exports both factories', () => {
    expect(core.defineLivePreset).toBe(defineLivePreset);
    expect(core.shaderEffect).toBe(shaderEffect);
  });
});
