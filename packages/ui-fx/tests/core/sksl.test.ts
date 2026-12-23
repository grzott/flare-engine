import { describe, expect, test } from 'bun:test';
import { type DustPreset, dust, type EmergePreset, emerge } from '../../src/core/presets';
import {
  DUST_SKSL,
  DUST_UNIFORM_FLOATS,
  DUST_UNIFORM_SIZES,
  DUST_UNIFORMS,
  EMERGE_SHADOW_TAPS,
  EMERGE_SKSL,
  EMERGE_UNIFORM_FLOATS,
  EMERGE_UNIFORM_SIZES,
  EMERGE_UNIFORMS,
  packDustUniformsInto,
  packEmergeUniformsInto,
} from '../../src/core/sksl';
import { uniformSlice } from '../support/core-helpers';

/** The floats of the dust uniform `name` in a packed block. */
const uniformOf = (packed: Float32Array, name: (typeof DUST_UNIFORMS)[number]): number[] =>
  uniformSlice(packed, DUST_UNIFORMS, DUST_UNIFORM_SIZES, name);

// [angle in degrees, x, y] with screen y pointing down: 0° is up and angles turn clockwise.
const DIRECTIONS: [number, number, number][] = [
  [0, 0, -1],
  [37, 0.60181502, -0.79863551],
  [90, 1, 0],
  [135, Math.SQRT1_2, Math.SQRT1_2],
  [180, 0, 1],
  [225, -Math.SQRT1_2, Math.SQRT1_2],
  [-45, -Math.SQRT1_2, -Math.SQRT1_2],
];

describe('DUST_UNIFORMS', () => {
  test('lists the uniforms in the order the shader declares them', () => {
    expect([...DUST_UNIFORMS]).toEqual([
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
    ]);
    const declared = [...DUST_SKSL.matchAll(/uniform (?:float|float2|half4) (u_\w+);/g)].map(
      (match) => match[1],
    );
    expect(declared).toEqual([...DUST_UNIFORMS]);
  });

  test('the sizes are the float count of each declared type', () => {
    const floats: Record<string, number> = { float: 1, float2: 2, half4: 4 };
    const declared = [...DUST_SKSL.matchAll(/uniform (float|float2|half4) u_\w+;/g)].map(
      (match) => floats[match[1] ?? ''] ?? 0,
    );
    const sizes: number[] = [...DUST_UNIFORM_SIZES];
    expect(sizes).toEqual(declared);
    expect(DUST_UNIFORM_FLOATS).toBe(15);
    expect(DUST_UNIFORM_SIZES.reduce((sum, size) => sum + size, 0)).toBe(DUST_UNIFORM_FLOATS);
  });

  test('the shader takes the capture as its one child', () => {
    expect([...DUST_SKSL.matchAll(/uniform shader (\w+);/g)].map((match) => match[1])).toEqual([
      'image',
    ]);
  });
});

describe('packDustUniformsInto', () => {
  test('packs the uniforms in the DUST_UNIFORMS order, and returns out', () => {
    const preset = dust({
      sweepAngle: 90,
      softness: 0.2,
      noiseScale: 12,
      noiseAmount: 0.5,
      edgeWidth: 0.1,
      edgeColor: '#ff8000',
      spread: 32,
      seed: 7,
    });
    const out = new Float32Array(DUST_UNIFORM_FLOATS);
    expect(packDustUniformsInto(preset, 0.25, 100, 40, out)).toBe(out);

    const expected = [
      0.25, // u_progress
      1,
      0, // u_dir
      0.2, // u_softness
      12, // u_noiseScale
      0.5, // u_noiseAmount
      0.1, // u_edgeWidth
      1,
      128 / 255,
      0,
      1, // u_edgeColor
      100,
      40, // u_size
      32, // u_spread
      7, // u_seed
    ];
    expect(out).toHaveLength(expected.length);
    for (let i = 0; i < expected.length; i++) expect(out[i]).toBeCloseTo(expected[i]!, 6);
  });

  test.each(DIRECTIONS)(
    'u_dir at a sweepAngle of %d° is (%d, %d): 0° is up, clockwise',
    (sweepAngle, dirX, dirY) => {
      const out = new Float32Array(DUST_UNIFORM_FLOATS);
      const [x, y] = uniformOf(packDustUniformsInto(dust({ sweepAngle }), 0, 10, 10, out), 'u_dir');
      expect(x).toBeCloseTo(dirX, 6);
      expect(y).toBeCloseTo(dirY, 6);
    },
  );

  test('reads the edge colour from every hex form', () => {
    const out = new Float32Array(DUST_UNIFORM_FLOATS);
    const colorOf = (edgeColor: string): number[] =>
      uniformOf(packDustUniformsInto(dust({ edgeColor }), 0, 10, 10, out), 'u_edgeColor');

    expect(colorOf('#ffffff')).toEqual([1, 1, 1, 1]);
    expect(colorOf('#000')).toEqual([0, 0, 0, 1]);
    expect(colorOf('#F00')).toEqual([1, 0, 0, 1]);
    expect(colorOf('#00ff0000')).toEqual([0, 1, 0, 0]);
    expect(colorOf('#00f0')).toEqual([0, 0, 1, 0]);
    expect(colorOf('#336699')[0]).toBeCloseTo(0x33 / 255, 6);
    expect(colorOf('#336699')[1]).toBeCloseTo(0x66 / 255, 6);
    expect(colorOf('#336699')[2]).toBeCloseTo(0x99 / 255, 6);
  });

  test('a colour that is not hex packs as white', () => {
    const out = new Float32Array(DUST_UNIFORM_FLOATS);
    for (const edgeColor of ['red', '#12', '#gggggg', 'rgb(0, 0, 0)', '']) {
      expect(
        uniformOf(packDustUniformsInto(dust({ edgeColor }), 0, 10, 10, out), 'u_edgeColor'),
      ).toEqual([1, 1, 1, 1]);
    }
  });

  test('a hand-written preset whose colour is not a string packs it as white', () => {
    const out = new Float32Array(DUST_UNIFORM_FLOATS);
    for (const edgeColor of [0xff0000, null, undefined, ['#f00']]) {
      const preset = { ...dust(), edgeColor } as unknown as DustPreset;
      expect(uniformOf(packDustUniformsInto(preset, 0, 10, 10, out), 'u_edgeColor')).toEqual([
        1, 1, 1, 1,
      ]);
    }
  });

  test('keeps the smoothstep edges apart when softness or edgeWidth is 0', () => {
    const out = new Float32Array(DUST_UNIFORM_FLOATS);
    packDustUniformsInto(dust({ softness: 0, edgeWidth: 0 }), 0, 10, 10, out);
    expect(uniformOf(out, 'u_softness')[0]).toBeGreaterThan(0);
    expect(uniformOf(out, 'u_softness')[0]).toBeLessThan(1e-3);
    expect(uniformOf(out, 'u_edgeWidth')[0]).toBeGreaterThan(0);
    expect(uniformOf(out, 'u_edgeWidth')[0]).toBeLessThan(1e-3);
  });

  test('folds a large seed into a range a float keeps exact', () => {
    const out = new Float32Array(DUST_UNIFORM_FLOATS);
    const seed = uniformOf(
      packDustUniformsInto(dust({ seed: 0xffffffff }), 0, 10, 10, out),
      'u_seed',
    )[0]!;
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(seed).toBeLessThan(4096);
    expect(Number.isInteger(seed)).toBe(true);
    const other = uniformOf(
      packDustUniformsInto(dust({ seed: 0xfffffffe }), 0, 10, 10, out),
      'u_seed',
    )[0]!;
    expect(other).not.toBe(seed);
  });

  test('writes every one of the first DUST_UNIFORM_FLOATS floats of out, and none past them', () => {
    const out = new Float32Array(DUST_UNIFORM_FLOATS + 2).fill(9);
    packDustUniformsInto(dust(), 1, 10, 10, out);
    expect(out[0]).toBe(1);
    expect([...out.subarray(0, DUST_UNIFORM_FLOATS)]).not.toContain(9);
    expect([...out.subarray(DUST_UNIFORM_FLOATS)]).toEqual([9, 9]);
  });

  test('throws when out is too short', () => {
    expect(() => packDustUniformsInto(dust(), 0, 10, 10, new Float32Array(14))).toThrow(RangeError);
  });
});

type EmergeUniform = (typeof EMERGE_UNIFORMS)[number];

/** The floats of the emerge uniform `name` in a packed block. */
const emergeUniformOf = (packed: Float32Array, name: EmergeUniform): number[] =>
  uniformSlice(packed, EMERGE_UNIFORMS, EMERGE_UNIFORM_SIZES, name);

const packEmerge = (preset: EmergePreset, progress = 0.5, w = 100, h = 40): Float32Array =>
  packEmergeUniformsInto(preset, progress, w, h, new Float32Array(EMERGE_UNIFORM_FLOATS));

/** The emerge uniforms whose floats differ between two packed blocks. */
const emergeDiff = (a: Float32Array, b: Float32Array): EmergeUniform[] =>
  EMERGE_UNIFORMS.filter(
    (name) => emergeUniformOf(a, name).join() !== emergeUniformOf(b, name).join(),
  );

describe('EMERGE_UNIFORMS', () => {
  test('lists the uniforms in the order the shader declares them', () => {
    expect([...EMERGE_UNIFORMS]).toEqual([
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
    ]);
    const declared = [...EMERGE_SKSL.matchAll(/uniform (?:float|float2|half4) (u_\w+);/g)].map(
      (match) => match[1],
    );
    expect(declared).toEqual([...EMERGE_UNIFORMS]);
  });

  test('the sizes are the float count of each declared type', () => {
    const floats: Record<string, number> = { float: 1, float2: 2, half4: 4 };
    const declared = [...EMERGE_SKSL.matchAll(/uniform (float|float2|half4) u_\w+;/g)].map(
      (match) => floats[match[1] ?? ''] ?? 0,
    );
    const sizes: number[] = [...EMERGE_UNIFORM_SIZES];
    expect(sizes).toEqual(declared);
    expect(EMERGE_UNIFORM_FLOATS).toBe(24);
    expect(EMERGE_UNIFORM_SIZES.reduce((sum, size) => sum + size, 0)).toBe(EMERGE_UNIFORM_FLOATS);
  });

  test('the shader takes the capture as its one child', () => {
    expect([...EMERGE_SKSL.matchAll(/uniform shader (\w+);/g)].map((match) => match[1])).toEqual([
      'image',
    ]);
  });

  test('the long-shadow loop has a constant bound: the tap cap, 24', () => {
    expect(EMERGE_SHADOW_TAPS).toBe(24);
    const loops = [...EMERGE_SKSL.matchAll(/for \(int i = 1; i <= (\d+); i\+\+\)/g)];
    expect(loops.map((match) => Number(match[1]))).toEqual([EMERGE_SHADOW_TAPS]);
    expect([...EMERGE_SKSL.matchAll(/\b(?:for|while|do)\b/g)]).toHaveLength(1);
  });
});

describe('packEmergeUniformsInto', () => {
  const full = {
    variant: 'shader',
    angle: 90,
    softness: 0.25,
    falloff: 'exp',
    distance: 16,
    shadow: { color: '#ff8000', opacity: 0.5, lag: 0.125, blur: 6, length: 20 },
    sheen: { width: 0.25, intensity: 0.75, color: '#00ff00', delay: 0.0625 },
  } as const;

  test('packs the uniforms in the EMERGE_UNIFORMS order, and returns out', () => {
    const out = new Float32Array(EMERGE_UNIFORM_FLOATS);
    expect(packEmergeUniformsInto(emerge(full), 0.25, 100, 40, out)).toBe(out);

    const expected = [
      0.25, // u_progress
      1,
      0, // u_dir
      0.25, // u_softness
      2, // u_falloff
      16, // u_distance
      1,
      128 / 255,
      0,
      1, // u_shadowColor
      0.5, // u_shadowOpacity
      0.125, // u_shadowLag
      6, // u_shadowBlur
      20,
      10, // u_longShadow
      0.25, // u_sheenWidth
      0.75, // u_sheenIntensity
      0,
      1,
      0,
      1, // u_sheenColor
      0.0625, // u_sheenDelay
      100,
      40, // u_size
    ];
    expect(out).toHaveLength(expected.length);
    for (let i = 0; i < expected.length; i++) expect(out[i]).toBeCloseTo(expected[i]!, 6);
  });

  test.each(DIRECTIONS)(
    'u_dir at an angle of %d° is (%d, %d): 0° is up, clockwise',
    (angle, dirX, dirY) => {
      const [x, y] = emergeUniformOf(packEmerge(emerge({ angle })), 'u_dir');
      expect(x).toBeCloseTo(dirX, 6);
      expect(y).toBeCloseTo(dirY, 6);
    },
  );

  test('each parameter changes exactly its own uniform', () => {
    const base = packEmerge(emerge(full));
    const changes: [EmergeUniform, Parameters<typeof emerge>[0]][] = [
      ['u_dir', { angle: 200 }],
      ['u_softness', { softness: 0.75 }],
      ['u_falloff', { falloff: 'linear' }],
      ['u_falloff', { falloff: 'smoothstep' }],
      ['u_distance', { distance: 40 }],
      ['u_shadowColor', { shadow: { ...full.shadow, color: '#123456' } }],
      ['u_shadowOpacity', { shadow: { ...full.shadow, opacity: 0.9 } }],
      ['u_shadowLag', { shadow: { ...full.shadow, lag: 0.5 } }],
      ['u_shadowBlur', { shadow: { ...full.shadow, blur: 1 } }],
      ['u_longShadow', { shadow: { ...full.shadow, length: 8 } }],
      ['u_sheenWidth', { sheen: { ...full.sheen, width: 0.5 } }],
      ['u_sheenIntensity', { sheen: { ...full.sheen, intensity: 0.1 } }],
      ['u_sheenColor', { sheen: { ...full.sheen, color: '#abcdef' } }],
      ['u_sheenDelay', { sheen: { ...full.sheen, delay: 0.5 } }],
    ];
    for (const [uniform, change] of changes) {
      expect(emergeDiff(base, packEmerge(emerge({ ...full, ...change })))).toEqual([uniform]);
    }
    // Every uniform but the two the preset has no parameter for is covered.
    const covered = new Set(changes.map(([uniform]) => uniform));
    expect(EMERGE_UNIFORMS.filter((name) => !covered.has(name))).toEqual(['u_progress', 'u_size']);
  });

  test('the progress and the size change only u_progress and u_size', () => {
    const preset = emerge(full);
    const base = packEmerge(preset, 0.5, 100, 40);
    expect(emergeDiff(base, packEmerge(preset, 0.75, 100, 40))).toEqual(['u_progress']);
    expect(emergeDiff(base, packEmerge(preset, 0.5, 60, 40))).toEqual(['u_size']);
    expect(emergeDiff(base, packEmerge(preset, 0.5, 100, 90))).toEqual(['u_size']);
  });

  test('the variant and the timing change no uniform', () => {
    const base = packEmerge(emerge(full));
    for (const change of [{ variant: 'live' }, { duration: 3 }, { delay: 1 }] as const) {
      expect(emergeDiff(base, packEmerge(emerge({ ...full, ...change })))).toEqual([]);
    }
  });

  test('u_falloff is 0 for linear, 1 for smoothstep and 2 for exp', () => {
    const falloffOf = (falloff: EmergePreset['falloff']): number =>
      emergeUniformOf(packEmerge(emerge({ falloff })), 'u_falloff')[0]!;
    expect(falloffOf('linear')).toBe(0);
    expect(falloffOf('smoothstep')).toBe(1);
    expect(falloffOf('exp')).toBe(2);
  });

  test('the long shadow has a tap for every 2 px of its length', () => {
    const longShadowOf = (length: number): number[] =>
      emergeUniformOf(packEmerge(emerge({ shadow: { length } })), 'u_longShadow');
    expect(longShadowOf(0)).toEqual([0, 0]);
    expect(longShadowOf(1)).toEqual([1, 1]);
    expect(longShadowOf(2)).toEqual([2, 1]);
    expect(longShadowOf(7)).toEqual([7, 4]);
    expect(longShadowOf(20)).toEqual([20, 10]);
    expect(longShadowOf(48)).toEqual([48, 24]);
  });

  test('the long-shadow tap count is capped at 24, whatever the length', () => {
    for (const length of [49, 50, 100, 2048, 1e9]) {
      const [packedLength, taps] = emergeUniformOf(
        packEmerge(emerge({ shadow: { length } })),
        'u_longShadow',
      );
      expect(packedLength).toBe(Math.fround(length));
      expect(taps).toBe(24);
    }
  });

  test('without a sheen its uniforms are 0', () => {
    const packed = packEmerge(emerge());
    expect(emergeUniformOf(packed, 'u_sheenWidth')).toEqual([0]);
    expect(emergeUniformOf(packed, 'u_sheenIntensity')).toEqual([0]);
    expect(emergeUniformOf(packed, 'u_sheenColor')).toEqual([0, 0, 0, 0]);
    expect(emergeUniformOf(packed, 'u_sheenDelay')).toEqual([0]);
  });

  test('reads the shadow and the sheen colour as hex, and anything else as white', () => {
    const packed = packEmerge(
      emerge({ shadow: { color: '#00f8' }, sheen: { ...full.sheen, color: 'gold' } }),
    );
    const shadow = emergeUniformOf(packed, 'u_shadowColor');
    expect(shadow.slice(0, 3)).toEqual([0, 0, 1]);
    expect(shadow[3]).toBeCloseTo(0x88 / 255, 6);
    expect(emergeUniformOf(packed, 'u_sheenColor')).toEqual([1, 1, 1, 1]);
  });

  test('a hand-written preset whose shadow or sheen colour is not a string packs it as white', () => {
    const preset = {
      ...emerge(full),
      shadow: { ...full.shadow, color: null },
      sheen: { width: 0.25, intensity: 0.75, delay: 0 },
    } as unknown as EmergePreset;
    const packed = packEmerge(preset);
    expect(emergeUniformOf(packed, 'u_shadowColor')).toEqual([1, 1, 1, 1]);
    expect(emergeUniformOf(packed, 'u_sheenColor')).toEqual([1, 1, 1, 1]);
  });

  test('keeps the ramp from dividing by 0 when softness is 0', () => {
    const softness = emergeUniformOf(packEmerge(emerge({ softness: 0 })), 'u_softness')[0]!;
    expect(softness).toBeGreaterThan(0);
    expect(softness).toBeLessThan(1e-3);
  });

  test('writes every one of the first EMERGE_UNIFORM_FLOATS floats of out, and none past them', () => {
    const out = new Float32Array(EMERGE_UNIFORM_FLOATS + 2).fill(9);
    packEmergeUniformsInto(emerge(full), 1, 10, 10, out);
    expect(out[0]).toBe(1);
    expect([...out.subarray(0, EMERGE_UNIFORM_FLOATS)]).not.toContain(9);
    expect([...out.subarray(EMERGE_UNIFORM_FLOATS)]).toEqual([9, 9]);
  });

  test('without a sheen, too, every one of the first EMERGE_UNIFORM_FLOATS floats is written', () => {
    const out = new Float32Array(EMERGE_UNIFORM_FLOATS + 2).fill(9);
    packEmergeUniformsInto(emerge(), 1, 10, 10, out);
    expect([...out.subarray(0, EMERGE_UNIFORM_FLOATS)]).not.toContain(9);
    expect([...out.subarray(EMERGE_UNIFORM_FLOATS)]).toEqual([9, 9]);
  });

  test('throws when out is too short', () => {
    expect(() =>
      packEmergeUniformsInto(emerge(), 0, 10, 10, new Float32Array(EMERGE_UNIFORM_FLOATS - 1)),
    ).toThrow(RangeError);
  });
});
