import { describe, expect, test } from 'bun:test';
import * as core from '../../src/core';
import { defineLivePreset, type LivePresetDefinition, shaderEffect } from '../../src/core/custom';
import {
  compileLive,
  LIVE_POSE_STRIDE,
  type LivePose,
  livePoseAtInto,
  sampleLivePosesInto,
} from '../../src/core/live';
import {
  type FlarePreset,
  fade,
  isSnapshotPreset,
  liveFallbackOf,
  presetDuration,
  slide,
} from '../../src/core/presets';
import { liveEntries, sequence, snapshotEntry } from '../../src/core/timeline';

const ROTATION = 2;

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

const pose = (): LivePose => ({
  tx: 0,
  ty: 0,
  rotationDeg: 0,
  rotateXDeg: 0,
  rotateYDeg: 0,
  perspective: 0,
  scale: 1,
  opacity: 1,
  brightness: 1,
  shadowEdge: 1,
  shadowOpacity: 0,
});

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

  test('a pack that returns no Float32Array, or a bad duration, throws a RangeError', () => {
    const broken = defineLivePreset<Wobble>('broken', {
      ...WOBBLE,
      pack: () => [1, 2] as unknown as Float32Array,
    });
    expect(() => broken()).toThrow(RangeError);
    const endless = defineLivePreset<Wobble>('endless', { ...WOBBLE, duration: () => Number.NaN });
    expect(() => endless()).toThrow(RangeError);
    expect(() => wobble({ duration: -1 })).toThrow(RangeError);
  });

  test('a definition without a pose, or a preset without a name, throws a RangeError', () => {
    expect(() => defineLivePreset('', WOBBLE)).toThrow(RangeError);
    expect(() =>
      defineLivePreset('poseless', { ...WOBBLE, pose: undefined } as unknown as typeof WOBBLE),
    ).toThrow(RangeError);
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

    let turned = 0;
    for (let i = 0; i < count; i++) {
      const t = i === count - 1 ? 1 : i / 60 / 0.5;
      expect(rows[i * LIVE_POSE_STRIDE + ROTATION]!).toBeCloseTo(Math.sin(t * 20) * 5, 3);
      if (rows[i * LIVE_POSE_STRIDE + ROTATION]! !== 0) turned++;
    }
    expect(turned).toBeGreaterThan(25);
    // Every channel the pose left alone is at rest.
    expect(
      [...rows.subarray(LIVE_POSE_STRIDE, 2 * LIVE_POSE_STRIDE)].map((v, i) =>
        i === ROTATION ? 0 : v,
      ),
    ).toEqual([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0]);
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

  test('refuses what cannot be a shader effect with a RangeError', () => {
    expect(() => shaderEffect({ sksl: '' })).toThrow(RangeError);
    expect(() => shaderEffect({ sksl: SKSL, spread: -1 })).toThrow(RangeError);
    expect(() => shaderEffect({ sksl: SKSL, duration: -1 })).toThrow(RangeError);
    expect(() => shaderEffect({ sksl: SKSL, uniforms: { u_gain: Number.NaN } })).toThrow(
      RangeError,
    );
    expect(() => shaderEffect({ sksl: SKSL, uniforms: { u_tint: [1, Number.NaN] } })).toThrow(
      RangeError,
    );
    // The engine writes these two itself.
    expect(() => shaderEffect({ sksl: SKSL, uniforms: { u_progress: 0.5 } })).toThrow(RangeError);
    expect(() => shaderEffect({ sksl: SKSL, uniforms: { u_size: [1, 1] } })).toThrow(RangeError);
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
