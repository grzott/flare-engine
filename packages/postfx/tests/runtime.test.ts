import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { EffectChain } from '../src/chain.js';
import {
  createBloom,
  createChromaticAberration,
  createCrt,
  createGodRays,
  createGrayscaleFlash,
  createVignette,
  type EffectKind,
} from '../src/effect.js';
import {
  createPostFxRuntime,
  type SkiaPostFxModuleLike,
  type SkiaRuntimeEffectLike,
} from '../src/runtime.js';
import {
  BLOOM_SKSL,
  CHROMATIC_ABERRATION_SKSL,
  COLOR_GRADING_LUT_SKSL,
  COMPOSITE_SKSL,
  CRT_SKSL,
  GOD_RAYS_SKSL,
  GRAYSCALE_FLASH_SKSL,
  VIGNETTE_SKSL,
  WEATHER_CLOUDS_SKSL,
  WEATHER_DARK_VIGNETTE_SKSL,
  WEATHER_RAIN_SKSL,
  WEATHER_SUN_SHAFT_SKSL,
} from '../src/shaders.js';
import { createMockSkia } from './support/mock-skia.js';

describe('createPostFxRuntime', () => {
  test('reports unsupported when Skia is missing', () => {
    const rt = createPostFxRuntime(null);
    expect(rt.supported).toBe(false);
    expect(rt.compile('vignette')).toBe(null);
    expect(rt.buildPass(new EffectChain(), 800, 600)).toEqual([]);
  });

  test('reports unsupported when RuntimeEffect.Make is absent', () => {
    const rt = createPostFxRuntime({ RuntimeEffect: {} as never });
    expect(rt.supported).toBe(false);
  });

  test('compile caches per-kind shaders', () => {
    const { skia, compiled } = createMockSkia();
    const rt = createPostFxRuntime(skia);
    expect(rt.supported).toBe(true);
    rt.compile('vignette');
    rt.compile('vignette');
    rt.compile('bloom');
    expect(compiled.length).toBe(2);
  });

  test('reset() drops the compile cache', () => {
    const { skia, compiled } = createMockSkia();
    const rt = createPostFxRuntime(skia);
    rt.compile('vignette');
    rt.reset();
    rt.compile('vignette');
    expect(compiled.length).toBe(2);
  });

  // Written out by hand, not read from the runtime's own kind → source record.
  const SOURCE_BY_KIND: readonly (readonly [EffectKind, string])[] = [
    ['vignette', VIGNETTE_SKSL],
    ['grayscale-flash', GRAYSCALE_FLASH_SKSL],
    ['chromatic-aberration', CHROMATIC_ABERRATION_SKSL],
    ['crt', CRT_SKSL],
    ['bloom', BLOOM_SKSL],
    ['god-rays', GOD_RAYS_SKSL],
    ['color-grading-lut', COLOR_GRADING_LUT_SKSL],
    ['weather-rain', WEATHER_RAIN_SKSL],
    ['weather-sun-shaft', WEATHER_SUN_SHAFT_SKSL],
    ['weather-dark-vignette', WEATHER_DARK_VIGNETTE_SKSL],
    ['weather-clouds', WEATHER_CLOUDS_SKSL],
    ['composite', COMPOSITE_SKSL],
  ];

  test.each(SOURCE_BY_KIND)(
    'compile(%p) hands its own SkSL to RuntimeEffect.Make',
    (kind, source) => {
      const { skia, compiled } = createMockSkia();
      const rt = createPostFxRuntime(skia);
      rt.compile(kind);
      expect(compiled).toEqual([source]);
    },
  );

  test('the twelve SkSL sources are pairwise distinct', () => {
    expect(new Set(SOURCE_BY_KIND.map(([, source]) => source)).size).toBe(12);
  });

  test('packUniforms lays a vignette out as resolution, intensity, radius, color', () => {
    const rt = createPostFxRuntime(createMockSkia().skia);
    const vig = createVignette('v', { intensity: 0.5, radius: 0.7 });
    expect(Array.from(rt.packUniforms(vig, 800, 600))).toEqual(
      [800, 600, 0.5, 0.7, 0, 0, 0].map(Math.fround),
    );
  });

  test('packUniforms lays a grayscale-flash out as its intensity alone', () => {
    const rt = createPostFxRuntime(createMockSkia().skia);
    const gf = createGrayscaleFlash('g', { intensity: 0.3 });
    expect(Array.from(rt.packUniforms(gf, 800, 600))).toEqual([Math.fround(0.3)]);
  });

  test('packUniforms lays a crt out as resolution, scanlineIntensity, curvature', () => {
    const rt = createPostFxRuntime(createMockSkia().skia);
    const crt = createCrt('c', { scanlineIntensity: 0.2, curvature: 0.1 });
    expect(Array.from(rt.packUniforms(crt, 320, 240))).toEqual(
      [320, 240, 0.2, 0.1].map(Math.fround),
    );
  });

  test('buildPass emits enabled entries only', () => {
    const { skia } = createMockSkia();
    const rt = createPostFxRuntime(skia);
    const chain = new EffectChain();
    chain.add(createVignette('v'));
    chain.add(createBloom('b'));
    chain.add(createCrt('c'));
    chain.setEnabled('b', false);
    const pass = rt.buildPass(chain, 800, 600);
    expect(pass.map((p) => p.id)).toEqual(['v', 'c']);
    expect(pass.every((p) => p.uniforms.length > 0)).toBe(true);
  });

  describe('chain.globalIntensity modulates packed uniforms', () => {
    test('default (1.0) leaves uniforms untouched', () => {
      const { skia } = createMockSkia();
      const rt = createPostFxRuntime(skia);
      const chain = new EffectChain();
      chain.add(createVignette('v', { intensity: 0.5, radius: 0.8 }));
      const pass = rt.buildPass(chain, 800, 600);
      expect(Array.from(pass[0]?.uniforms ?? [])).toEqual(
        [800, 600, 0.5, 0.8, 0, 0, 0].map(Math.fround),
      );
    });

    test('vignette — intensity scales, radius does not', () => {
      const { skia } = createMockSkia();
      const rt = createPostFxRuntime(skia);
      const chain = new EffectChain();
      chain.add(createVignette('v', { intensity: 0.8, radius: 0.7 }));
      chain.globalIntensity = 0.5;
      const pass = rt.buildPass(chain, 800, 600);
      expect(Array.from(pass[0]?.uniforms ?? [])).toEqual(
        [800, 600, 0.4, 0.7, 0, 0, 0].map(Math.fround),
      );
    });

    test('grayscale-flash — intensity scales', () => {
      const { skia } = createMockSkia();
      const rt = createPostFxRuntime(skia);
      const chain = new EffectChain();
      chain.add(createGrayscaleFlash('g', { intensity: 0.6 }));
      chain.globalIntensity = 0.25;
      const pass = rt.buildPass(chain, 800, 600);
      expect(Array.from(pass[0]?.uniforms ?? [])).toEqual([Math.fround(0.15)]);
    });

    test('chromatic-aberration — amount scales', () => {
      const { skia } = createMockSkia();
      const rt = createPostFxRuntime(skia);
      const chain = new EffectChain();
      chain.add(createChromaticAberration('ca', { amount: 0.02 }));
      chain.globalIntensity = 0.5;
      const pass = rt.buildPass(chain, 800, 600);
      expect(Array.from(pass[0]?.uniforms ?? [])).toEqual([800, 600, Math.fround(0.01)]);
    });

    test('crt — scanlineIntensity scales, curvature does not', () => {
      const { skia } = createMockSkia();
      const rt = createPostFxRuntime(skia);
      const chain = new EffectChain();
      chain.add(createCrt('c', { scanlineIntensity: 0.4, curvature: 0.3 }));
      chain.globalIntensity = 0.5;
      const pass = rt.buildPass(chain, 800, 600);
      expect(Array.from(pass[0]?.uniforms ?? [])).toEqual([800, 600, 0.2, 0.3].map(Math.fround));
    });

    test('bloom — intensity scales, threshold does not', () => {
      const { skia } = createMockSkia();
      const rt = createPostFxRuntime(skia);
      const chain = new EffectChain();
      chain.add(createBloom('b', { threshold: 0.7, intensity: 0.8 }));
      chain.globalIntensity = 0.5;
      const pass = rt.buildPass(chain, 800, 600);
      expect(Array.from(pass[0]?.uniforms ?? [])).toEqual([800, 600, 0.7, 0.4].map(Math.fround));
    });

    test('setting globalIntensity=0 zeroes strength uniforms across kinds', () => {
      const { skia } = createMockSkia();
      const rt = createPostFxRuntime(skia);
      const chain = new EffectChain();
      chain.add(createVignette('v', { intensity: 0.8, radius: 0.7 }));
      chain.add(createBloom('b', { threshold: 0.7, intensity: 0.8 }));
      chain.add(createGrayscaleFlash('g', { intensity: 1 }));
      chain.globalIntensity = 0;
      const pass = rt.buildPass(chain, 800, 600);
      // vignette intensity
      expect(pass[0]?.uniforms[2]).toBe(0);
      // bloom intensity (threshold unchanged)
      expect(pass[1]?.uniforms[2]).toBe(Math.fround(0.7));
      expect(pass[1]?.uniforms[3]).toBe(0);
      // grayscale-flash intensity
      expect(pass[2]?.uniforms[0]).toBe(0);
    });

    test('does not mutate the underlying effect uniforms', () => {
      const { skia } = createMockSkia();
      const rt = createPostFxRuntime(skia);
      const chain = new EffectChain();
      chain.add(createVignette('v', { intensity: 0.8, radius: 0.7 }));
      chain.globalIntensity = 0.25;
      rt.buildPass(chain, 800, 600);
      expect(chain.get('v')?.uniforms).toEqual({
        kind: 'vignette',
        intensity: 0.8,
        radius: 0.7,
        color: [0, 0, 0],
      });
    });
  });

  describe('compile diagnostics', () => {
    let warnSpy: ReturnType<typeof spyOn>;
    let infoSpy: ReturnType<typeof spyOn>;

    beforeEach(() => {
      warnSpy = spyOn(console, 'warn').mockImplementation(() => {});
      infoSpy = spyOn(console, 'info').mockImplementation(() => {});
    });

    afterEach(() => {
      warnSpy.mockRestore();
      infoSpy.mockRestore();
    });

    test('logs warning once when RuntimeEffect.Make returns null', () => {
      const nullSkia: SkiaPostFxModuleLike = {
        RuntimeEffect: { Make: () => null },
      };
      const rt = createPostFxRuntime(nullSkia);
      rt.compile('vignette');
      expect(warnSpy).toHaveBeenCalledTimes(1);
      const msg: string = (warnSpy.mock.calls[0] as string[])[0] ?? '';
      expect(msg).toContain('vignette');
      rt.compile('vignette');
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    test('returns null and logs the same warning once when RuntimeEffect.Make throws', () => {
      const throwingSkia: SkiaPostFxModuleLike = {
        RuntimeEffect: {
          Make() {
            throw new Error('the SkSL did not compile');
          },
        },
      };
      const rt = createPostFxRuntime(throwingSkia);
      expect(rt.compile('vignette')).toBeNull();
      expect(warnSpy).toHaveBeenCalledTimes(1);
      const msg: string = (warnSpy.mock.calls[0] as string[])[0] ?? '';
      expect(msg).toContain('vignette');
      expect(rt.compile('vignette')).toBeNull();
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    test.each([
      ['returns null', (): null => null],
      [
        'throws',
        (): never => {
          throw new Error('the SkSL did not compile');
        },
      ],
    ])('buildPass skips an effect whose compile %s and still emits the rest', (_mode, fail) => {
      const fake: SkiaRuntimeEffectLike = { makeShaderWithChildren: () => ({}) };
      const bloomFails: SkiaPostFxModuleLike = {
        RuntimeEffect: { Make: (sksl: string) => (sksl === BLOOM_SKSL ? fail() : fake) },
      };
      const rt = createPostFxRuntime(bloomFails);
      const chain = new EffectChain();
      chain.add(createVignette('v'));
      chain.add(createBloom('b'));
      chain.add(createCrt('c'));
      const passes = rt.buildPass(chain, 800, 600);
      expect(passes.map((p) => p.id)).toEqual(['v', 'c']);
      expect(passes.map((p) => p.kind)).toEqual(['vignette', 'crt']);
    });

    test.each([
      ['returns null', (): null => null],
      [
        'throws',
        (): never => {
          throw new Error('the SkSL did not compile');
        },
      ],
    ])('a kind whose compile %s is not compiled again until reset()', (_mode, fail) => {
      const fake: SkiaRuntimeEffectLike = { makeShaderWithChildren: () => ({}) };
      const made: string[] = [];
      let bloomCompiles = false;
      const skia: SkiaPostFxModuleLike = {
        RuntimeEffect: {
          Make(sksl: string) {
            made.push(sksl === BLOOM_SKSL ? 'bloom' : 'other');
            return sksl === BLOOM_SKSL && !bloomCompiles ? fail() : fake;
          },
        },
      };
      const rt = createPostFxRuntime(skia);
      const chain = new EffectChain();
      chain.add(createVignette('v'));
      chain.add(createBloom('b'));

      for (let frame = 0; frame < 60; frame++) {
        expect(rt.buildPass(chain, 800, 600).map((p) => p.id)).toEqual(['v']);
      }
      expect(rt.compile('bloom')).toBeNull();
      // One attempt for the kind that fails, as for the one that compiles.
      expect(made).toEqual(['other', 'bloom']);

      // reset() forgets the failure with the compiled shaders, so both are tried again.
      bloomCompiles = true;
      rt.reset();
      expect(rt.buildPass(chain, 800, 600).map((p) => p.id)).toEqual(['v', 'b']);
      expect(made).toEqual(['other', 'bloom', 'other', 'bloom']);
    });

    test('logs info once when compile succeeds and getUniformFloatCount is available (verbose:true)', () => {
      const stubEffect: SkiaRuntimeEffectLike = {
        makeShaderWithChildren: () => ({}),
        getUniformFloatCount: () => 19,
      };
      const countSkia: SkiaPostFxModuleLike = {
        RuntimeEffect: { Make: () => stubEffect },
      };
      const rt = createPostFxRuntime(countSkia, { verbose: true });
      rt.compile('composite');
      expect(infoSpy).toHaveBeenCalledTimes(1);
      const msg: string = (infoSpy.mock.calls[0] as string[])[0] ?? '';
      expect(msg).toContain('composite');
      expect(msg).toContain('getUniformFloatCount=19');
      rt.compile('composite');
      expect(infoSpy).toHaveBeenCalledTimes(1);
    });

    test('does NOT log info by default even when getUniformFloatCount is present', () => {
      const stubEffect: SkiaRuntimeEffectLike = {
        makeShaderWithChildren: () => ({}),
        getUniformFloatCount: () => 7,
      };
      const countSkia: SkiaPostFxModuleLike = {
        RuntimeEffect: { Make: () => stubEffect },
      };
      const rt = createPostFxRuntime(countSkia);
      rt.compile('vignette');
      expect(infoSpy).not.toHaveBeenCalled();
    });
  });

  describe('array-uniform truncation regression', () => {
    test('god-rays: the pass buildPass emits carries a Float32Array of 12 uniforms', () => {
      const rt = createPostFxRuntime(createMockSkia().skia);
      const chain = new EffectChain();
      chain.add(createGodRays('gr'));
      const passes = rt.buildPass(chain, 800, 600);
      expect(passes.length).toBe(1);
      expect(passes[0]?.uniforms).toBeInstanceOf(Float32Array);
      expect(passes[0]?.uniforms.length).toBe(12);
    });
  });
});
