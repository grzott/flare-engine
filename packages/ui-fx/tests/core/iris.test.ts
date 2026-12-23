import { describe, expect, test } from 'bun:test';
import {
  fade,
  type IrisPreset,
  iris,
  isSnapshotPreset,
  liveFallbackOf,
  presetDuration,
} from '../../src/core/presets';
import {
  IRIS_SKSL,
  IRIS_UNIFORM_FLOATS,
  IRIS_UNIFORM_SIZES,
  IRIS_UNIFORMS,
  packIrisUniformsInto,
} from '../../src/core/sksl';

/** The floats of the uniform `name` in a packed block. */
const uniformOf = (packed: Float32Array, name: (typeof IRIS_UNIFORMS)[number]): number[] => {
  let o = 0;
  for (let i = 0; i < IRIS_UNIFORMS.length; i++) {
    const size = IRIS_UNIFORM_SIZES[i]!;
    if (IRIS_UNIFORMS[i] === name) return [...packed.subarray(o, o + size)];
    o += size;
  }
  throw new Error(`there is no uniform ${name}`);
};

const pack = (
  preset: IrisPreset,
  o: { progress?: number; pad?: number; press?: { x: number; y: number }; hole?: boolean } = {},
): Float32Array =>
  packIrisUniformsInto(
    preset,
    o.progress ?? 0,
    100,
    40,
    o.pad ?? 0,
    o.press ?? null,
    o.hole ?? false,
    new Float32Array(IRIS_UNIFORM_FLOATS),
  );

describe('iris', () => {
  test('defaults', () => {
    expect(iris()).toEqual({
      kind: 'iris',
      origin: 'press',
      shape: 'circle',
      feather: 2,
      ring: null,
      duration: 0.5,
      easing: 'easeInOutCubic',
    });
  });

  test('is a frozen snapshot preset that lasts its duration', () => {
    const preset = iris({ delay: 0.1 });
    expect(Object.isFrozen(preset)).toBe(true);
    expect(isSnapshotPreset(preset)).toBe(true);
    expect(presetDuration(preset)).toBeCloseTo(0.6, 6);
    expect(
      presetDuration({ kind: 'iris', origin: 'center', shape: 'circle', feather: 0, ring: null }),
    ).toBe(0.5);
  });

  test('keeps the options it is given', () => {
    const fallback = fade({ opacity: 0.5 });
    const preset = iris({
      origin: { x: 0, y: 1 },
      shape: 'diamond',
      feather: 8,
      ring: { width: 3, color: '#f00' },
      duration: 1,
      easing: 'linear',
      fallback,
    });
    expect(preset.origin).toEqual({ x: 0, y: 1 });
    expect(preset.shape).toBe('diamond');
    expect(preset.feather).toBe(8);
    expect(preset.ring).toEqual({ width: 3, color: '#f00' });
    expect(preset.duration).toBe(1);
    expect(preset.easing).toBe('linear');
    expect(liveFallbackOf(preset)).toBe(fallback);
  });

  test('a spring replaces the default duration and easing', () => {
    const preset = iris({ spring: { duration: 0.4, bounce: 0 } });
    expect(preset.duration).toBeUndefined();
    expect(preset.easing).toBeUndefined();
  });

  test.each([
    ['a negative feather', { feather: -1 }, 'iris: feather must be a finite number >= 0, got -1'],
    [
      'a negative ring width',
      { ring: { width: -1, color: '#fff' } },
      'iris: ring.width must be a finite number >= 0, got -1',
    ],
    [
      'a NaN origin',
      { origin: { x: Number.NaN, y: 0 } },
      'iris: origin.x must be a finite number, got NaN',
    ],
    [
      'an origin word other than center and press',
      JSON.parse('{"origin":"top-left"}') as Parameters<typeof iris>[0],
      "iris: origin must be 'center', 'press' or { x, y }, got top-left",
    ],
    [
      'a ring without a colour',
      JSON.parse('{"ring":{"width":2}}') as Parameters<typeof iris>[0],
      'iris: ring.color must be a string, got undefined',
    ],
    [
      'a negative duration',
      { duration: -1 },
      'iris: duration must be a finite number >= 0, got -1',
    ],
  ])('rejects %s', (_rejected, options, message) => {
    expect(() => iris(options)).toThrow(RangeError);
    expect(() => iris(options)).toThrow(message);
  });
});

describe('IRIS_UNIFORMS', () => {
  test('lists the uniforms in the order the shader declares them', () => {
    const declared = [...IRIS_SKSL.matchAll(/uniform (?:float|float2|half4) (u_\w+);/g)].map(
      (match) => match[1],
    );
    expect(declared).toEqual([...IRIS_UNIFORMS]);
    expect(declared).toEqual([
      'u_progress',
      'u_origin',
      'u_maxR',
      'u_feather',
      'u_shape',
      'u_hole',
      'u_ringWidth',
      'u_ringColor',
    ]);
  });

  test('the sizes are the float count of each declared type', () => {
    const floats: Record<string, number> = { float: 1, float2: 2, half4: 4 };
    const declared = [...IRIS_SKSL.matchAll(/uniform (float|float2|half4) u_\w+;/g)].map(
      (match) => floats[match[1] ?? ''] ?? 0,
    );
    const sizes: number[] = [...IRIS_UNIFORM_SIZES];
    expect(sizes).toEqual(declared);
    expect(IRIS_UNIFORM_FLOATS).toBe(12);
    expect(IRIS_UNIFORM_SIZES.reduce((sum, size) => sum + size, 0)).toBe(IRIS_UNIFORM_FLOATS);
  });

  test('the shader takes the capture as its one child', () => {
    expect([...IRIS_SKSL.matchAll(/uniform shader (\w+);/g)].map((match) => match[1])).toEqual([
      'image',
    ]);
  });
});

describe('packIrisUniformsInto', () => {
  test('packs the uniforms in the IRIS_UNIFORMS order, and returns out', () => {
    const preset = iris({ feather: 4, ring: { width: 3, color: '#ff8000' } });
    const out = new Float32Array(IRIS_UNIFORM_FLOATS);
    expect(packIrisUniformsInto(preset, 0.25, 100, 40, 0, { x: 30, y: 10 }, true, out)).toBe(out);
    const expected = [0.25, 30, 10, Math.hypot(70, 30), 4, 0, 1, 3, 1, 128 / 255, 0, 1];
    for (let i = 0; i < expected.length; i++) expect(out[i]!).toBeCloseTo(expected[i]!, 5);
  });

  test("u_origin is the press point for 'press', and the centre without one", () => {
    expect(uniformOf(pack(iris(), { press: { x: 12, y: 5 } }), 'u_origin')).toEqual([12, 5]);
    expect(uniformOf(pack(iris()), 'u_origin')).toEqual([50, 20]);
  });

  test("u_origin is the centre for 'center', and a share of the box for { x, y }", () => {
    const press = { x: 12, y: 5 };
    expect(uniformOf(pack(iris({ origin: 'center' }), { press }), 'u_origin')).toEqual([50, 20]);
    expect(uniformOf(pack(iris({ origin: { x: 0.25, y: 1 } }), { press }), 'u_origin')).toEqual([
      25, 40,
    ]);
  });

  test('u_maxR is the hypotenuse to the farthest corner', () => {
    expect(uniformOf(pack(iris()), 'u_maxR')[0]!).toBeCloseTo(Math.hypot(50, 20), 4);
    expect(uniformOf(pack(iris(), { press: { x: 10, y: 30 } }), 'u_maxR')[0]!).toBeCloseTo(
      Math.hypot(90, 30),
      4,
    );
    expect(uniformOf(pack(iris({ origin: { x: 1, y: 1 } })), 'u_maxR')[0]!).toBeCloseTo(
      Math.hypot(100, 40),
      4,
    );
  });

  test('with a pad, the origin and the farthest corner are those of the padded rect', () => {
    const packed = pack(iris(), { press: { x: 10, y: 30 }, pad: 8 });
    expect(uniformOf(packed, 'u_origin')).toEqual([18, 38]);
    expect(uniformOf(packed, 'u_maxR')[0]!).toBeCloseTo(Math.hypot(98, 38), 4);
  });

  test('u_maxR follows the shape', () => {
    const press = { x: 10, y: 30 };
    const diamond = pack(iris({ shape: 'diamond' }), { press });
    expect(uniformOf(diamond, 'u_shape')).toEqual([2]);
    expect(uniformOf(diamond, 'u_maxR')[0]!).toBeCloseTo(120, 4);

    const rounded = pack(iris({ shape: 'rounded-rect' }), { press });
    expect(uniformOf(rounded, 'u_shape')).toEqual([1]);
    // The farthest corner, (90, 30), is on the flat side of a rounded square of half side 90.
    expect(uniformOf(rounded, 'u_maxR')[0]!).toBeCloseTo(90, 4);

    // On the diagonal the corner's arc is reached at 0.7 + 0.3 / sqrt(2) of the half side.
    const square = packIrisUniformsInto(
      iris({ shape: 'rounded-rect', origin: 'center' }),
      0,
      80,
      80,
      0,
      null,
      false,
      new Float32Array(IRIS_UNIFORM_FLOATS),
    );
    expect(uniformOf(square, 'u_maxR')[0]!).toBeCloseTo(40 / (0.7 + 0.3 / Math.SQRT2), 3);
  });

  test('each parameter changes only its own uniform', () => {
    const base = pack(iris(), { progress: 0.5 });
    const changed = (packed: Float32Array): string[] =>
      IRIS_UNIFORMS.filter(
        (name) => uniformOf(packed, name).join() !== uniformOf(base, name).join(),
      );
    expect(changed(pack(iris(), { progress: 0.75 }))).toEqual(['u_progress']);
    expect(changed(pack(iris({ feather: 9 }), { progress: 0.5 }))).toEqual(['u_feather']);
    expect(changed(pack(iris(), { progress: 0.5, hole: true }))).toEqual(['u_hole']);
    expect(
      changed(pack(iris({ ring: { width: 2, color: '#000000' } }), { progress: 0.5 })),
    ).toEqual(['u_ringWidth', 'u_ringColor']);
  });

  test('a hand-written preset whose ring has no colour packs it as white', () => {
    const preset = { ...iris(), ring: { width: 2 } } as unknown as IrisPreset;
    const packed = pack(preset, { progress: 0.5 });
    expect(uniformOf(packed, 'u_ringWidth')).toEqual([2]);
    expect(uniformOf(packed, 'u_ringColor')).toEqual([1, 1, 1, 1]);
  });

  test('a hand-written preset with an origin word other than center and press opens from the centre', () => {
    const preset = { ...iris(), origin: 'top-left' } as unknown as IrisPreset;
    const packed = pack(preset, { progress: 0.5, press: { x: 5, y: 5 } });
    expect([...packed]).toEqual([...pack(iris({ origin: 'center' }), { progress: 0.5 })]);
  });

  test('no ring packs a zero width and a clear colour', () => {
    const out = new Float32Array(IRIS_UNIFORM_FLOATS).fill(9);
    packIrisUniformsInto(iris(), 0, 100, 40, 0, null, false, out);
    expect(uniformOf(out, 'u_ringWidth')).toEqual([0]);
    expect(uniformOf(out, 'u_ringColor')).toEqual([0, 0, 0, 0]);
  });

  test('a feather of 0 is packed as a very small one', () => {
    const feather = uniformOf(pack(iris({ feather: 0 })), 'u_feather')[0]!;
    expect(feather).toBeGreaterThan(0);
    expect(feather).toBeLessThan(0.1);
  });

  test('throws when out is too short', () => {
    expect(() =>
      packIrisUniformsInto(iris(), 0, 100, 40, 0, null, false, new Float32Array(11)),
    ).toThrow(RangeError);
  });
});
