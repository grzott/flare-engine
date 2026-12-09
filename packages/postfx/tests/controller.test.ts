import { describe, expect, test } from 'bun:test';
import {
  createGrayscaleFlash,
  createPostFxController,
  createVignette,
  type PostFxController,
} from '../src/index.js';
import { createMockSkia, makeController } from './support/mock-skia.js';

function flashIntensity(pfx: PostFxController): number {
  const flash = pfx.chain.get('flash');
  if (flash?.uniforms.kind !== 'grayscale-flash') throw new Error('unexpected kind');
  return flash.uniforms.intensity;
}

describe('createPostFxController', () => {
  test('builds a chain with the supplied effects in order', () => {
    const pfx = makeController();
    expect(pfx.chain.all().map((e) => e.id)).toEqual(['v', 'bloom', 'chrom', 'flash']);
  });

  test('triggerHitFlash spikes grayscale-flash to 1', () => {
    const pfx = makeController();
    pfx.triggerHitFlash();
    expect(flashIntensity(pfx)).toBe(1);
  });

  test('update(dt) decays the flash at the configured rate', () => {
    const pfx = makeController();
    pfx.triggerHitFlash();
    pfx.update(0.1); // -0.4
    expect(flashIntensity(pfx)).toBeCloseTo(0.6, 5);
    pfx.update(1); // clamp at 0
    expect(flashIntensity(pfx)).toBe(0);
  });

  test('update is a no-op when flash has not fired', () => {
    // A non-zero start value tells "left alone" apart from "decayed to 0".
    const pfx = makeController({ effects: [createGrayscaleFlash('flash', { intensity: 0.25 })] });
    pfx.update(10);
    expect(flashIntensity(pfx)).toBe(0.25);
  });

  test('buildPass returns empty when Skia is unsupported', () => {
    const pfx = makeController();
    expect(pfx.buildPass(320, 240)).toEqual([]);
  });

  test('buildPass returns one pass per effect, in chain order, when Skia is supported', () => {
    const pfx = makeController({ skia: createMockSkia().skia });
    expect(pfx.buildPass(320, 240).map((p) => p.id)).toEqual(['v', 'bloom', 'chrom', 'flash']);
  });

  test('setMotionScale forwards to EffectChain.globalIntensity', () => {
    const pfx = makeController();
    pfx.setMotionScale(0);
    expect(pfx.chain.globalIntensity).toBe(0);
    pfx.setMotionScale(1);
    expect(pfx.chain.globalIntensity).toBe(1);
  });

  test('triggerHitFlash is a no-op when no flash is configured', () => {
    const pfx = createPostFxController({
      effects: [createVignette('v', { intensity: 0.4, radius: 0.8 })],
    });
    pfx.triggerHitFlash();
    pfx.update(0.1);
    expect(pfx.chain.all().map((e) => e.id)).toEqual(['v']);
    expect(pfx.chain.get('v')?.enabled).toBe(true);
    expect(pfx.chain.get('v')?.uniforms).toEqual({
      kind: 'vignette',
      intensity: 0.4,
      radius: 0.8,
      color: [0, 0, 0],
    });
  });

  test('flash decays at 4.2 per second when no decay is configured', () => {
    const pfx = createPostFxController({
      effects: [createGrayscaleFlash('flash', { intensity: 0 })],
      flash: { id: 'flash' },
    });
    pfx.triggerHitFlash();
    pfx.update(0.1);
    expect(flashIntensity(pfx)).toBeCloseTo(0.58, 10);
  });
});
