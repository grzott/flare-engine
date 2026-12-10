import { describe, expect, test } from 'bun:test';
import { EffectChain } from '../src/chain.js';
import { createGodRays } from '../src/effect.js';
import { createPostFxRuntime } from '../src/runtime.js';
import { GOD_RAYS_SKSL } from '../src/shaders.js';
import { createMockSkia } from './support/mock-skia.js';

describe('god-rays effect', () => {
  test('createGodRays default factory', () => {
    const e = createGodRays();
    expect(e.id).toBe('god-rays');
    expect(e.enabled).toBe(true);
    expect(e.uniforms).toEqual({
      kind: 'god-rays',
      lightX: 0.5,
      lightY: 0.1,
      color: [1.0, 0.95, 0.8],
      intensity: 0.6,
      decay: 0.96,
      density: 0.5,
      weight: 0.4,
      samples: 48,
    });
  });

  test('createGodRays with partial uniforms respects overrides', () => {
    const e = createGodRays('my-rays', { intensity: 0.9, lightX: 0.2 });
    expect(e.id).toBe('my-rays');
    // intensity and lightX are overridden; the other fields keep their defaults.
    expect(e.uniforms).toEqual({
      kind: 'god-rays',
      lightX: 0.2,
      lightY: 0.1,
      color: [1.0, 0.95, 0.8],
      intensity: 0.9,
      decay: 0.96,
      density: 0.5,
      weight: 0.4,
      samples: 48,
    });
  });

  test('packUniforms layout — all 12 slots in shader declaration order', () => {
    const { skia } = createMockSkia();
    const rt = createPostFxRuntime(skia);

    const e = createGodRays('gr', {
      lightX: 0.3,
      lightY: 0.15,
      color: [1.0, 0.9, 0.7],
      intensity: 0.8,
      decay: 0.95,
      density: 0.6,
      weight: 0.3,
      samples: 32,
    });
    const packed = rt.packUniforms(e, 800, 600);
    // width, height, lightX, lightY, color.rgb, intensity, decay, density, weight, samples
    expect(Array.from(packed)).toEqual(
      [800, 600, 0.3, 0.15, 1, 0.9, 0.7, 0.8, 0.95, 0.6, 0.3, 32].map(Math.fround),
    );
  });

  test.each([
    [200, 64],
    [0, 1],
    [-5, 1],
    [32.6, 33],
    [32.4, 32],
  ])('packUniforms rounds and clamps samples %p to %p', (samples, expected) => {
    const { skia } = createMockSkia();
    const rt = createPostFxRuntime(skia);
    const packed = rt.packUniforms(createGodRays('gr', { samples }), 800, 600);
    expect(packed[11]).toBe(expected);
  });

  test('scaleIntensity via buildPass scales packed[7] only', () => {
    const { skia } = createMockSkia();
    const rt = createPostFxRuntime(skia);
    const chain = new EffectChain();
    chain.add(createGodRays('gr', { lightX: 0.3, intensity: 0.8, samples: 32 }));
    chain.globalIntensity = 0.5;
    const pass = rt.buildPass(chain, 800, 600);
    // intensity halved
    expect(pass[0]?.uniforms[7]).toBeCloseTo(0.4, 5);
    // lightX untouched
    expect(pass[0]?.uniforms[2]).toBeCloseTo(0.3, 5);
    // samples untouched
    expect(pass[0]?.uniforms[11]).toBe(32);
  });

  test('SKSL_SOURCE wiring — compile calls Make with GOD_RAYS_SKSL', () => {
    const { skia, compiled } = createMockSkia();
    const rt = createPostFxRuntime(skia);
    rt.compile('god-rays');
    expect(compiled).toContain(GOD_RAYS_SKSL);
  });
});
