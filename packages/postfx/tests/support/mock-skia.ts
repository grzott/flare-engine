import {
  createBloom,
  createChromaticAberration,
  createGrayscaleFlash,
  createPostFxController,
  createVignette,
  type PostFxController,
  type PostFxControllerOptions,
  type SkiaPostFxModuleLike,
  type SkiaRuntimeEffectLike,
} from '../../src/index.js';

/** A Skia module whose `RuntimeEffect.Make` always succeeds; `compiled` records each SkSL source it was given. */
export function createMockSkia(): { skia: SkiaPostFxModuleLike; compiled: string[] } {
  const compiled: string[] = [];
  const fake: SkiaRuntimeEffectLike = { makeShaderWithChildren: () => ({}) };
  return {
    compiled,
    skia: {
      RuntimeEffect: {
        Make: (sksl: string) => {
          compiled.push(sksl);
          return fake;
        },
      },
    },
  };
}

/** Controller over `v`, `bloom`, `chrom` and `flash` (decay 4 per second), with no Skia unless overridden. */
export function makeController(overrides: Partial<PostFxControllerOptions> = {}): PostFxController {
  return createPostFxController({
    effects: [
      createVignette('v', { intensity: 0.4, radius: 0.8 }),
      createBloom('bloom', { threshold: 0.7, intensity: 0.5 }),
      createChromaticAberration('chrom', { amount: 0.01 }),
      createGrayscaleFlash('flash', { intensity: 0 }),
    ],
    flash: { id: 'flash', decay: 4 },
    ...overrides,
  });
}
