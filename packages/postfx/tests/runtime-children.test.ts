import { describe, expect, test } from 'bun:test';
import { EffectChain } from '../src/chain.js';
import {
  createBloom,
  createChromaticAberration,
  createCrt,
  createGodRays,
  createGrayscaleFlash,
  createPostFxComposite,
  createVignette,
  createWeatherClouds,
  createWeatherDarkVignette,
  createWeatherRain,
  createWeatherSunShaft,
  type Effect,
  type EffectKind,
} from '../src/effect.js';
import { createPostFxRuntime } from '../src/runtime.js';
import { createMockSkia } from './support/mock-skia.js';

// Every kind except color-grading-lut, whose LUT child is covered in color-grading-lut.test.ts.
const CHILDLESS: readonly (readonly [EffectKind, () => Effect])[] = [
  ['vignette', createVignette],
  ['grayscale-flash', createGrayscaleFlash],
  ['chromatic-aberration', createChromaticAberration],
  ['crt', createCrt],
  ['bloom', createBloom],
  ['god-rays', createGodRays],
  ['weather-rain', createWeatherRain],
  ['weather-sun-shaft', createWeatherSunShaft],
  ['weather-dark-vignette', createWeatherDarkVignette],
  ['weather-clouds', createWeatherClouds],
  ['composite', createPostFxComposite],
];

describe('CompiledPass.children — Convention A', () => {
  test.each(CHILDLESS)('a %s pass has no extra children', (kind, create) => {
    const rt = createPostFxRuntime(createMockSkia().skia);
    const chain = new EffectChain();
    chain.add(create());
    const passes = rt.buildPass(chain, 1280, 720);
    expect(passes.map((p) => p.kind)).toEqual([kind]);
    expect(passes[0]?.children.length).toBe(0);
  });

  test('zero-alloc: passes within a single buildPass call share === sentinel', () => {
    const rt = createPostFxRuntime(createMockSkia().skia);
    const chain = new EffectChain();
    chain.add(createVignette('v'));
    chain.add(createBloom('b'));
    const passes = rt.buildPass(chain, 800, 600);
    expect(passes.length).toBe(2);
    expect(passes[0]?.children).toBe(passes[1]?.children);
  });

  test('cross-call stability: two separate buildPass calls produce passes sharing the sentinel', () => {
    const rt = createPostFxRuntime(createMockSkia().skia);
    const chain = new EffectChain();
    chain.add(createVignette());
    const [passA] = rt.buildPass(chain, 800, 600);
    const [passB] = rt.buildPass(chain, 800, 600);
    expect(passA?.children).toBe(passB?.children);
  });

  test('null-runtime path: buildPass returns [] and result.length === 0 does not throw', () => {
    const rt = createPostFxRuntime(null);
    const chain = new EffectChain();
    chain.add(createVignette());
    const result = rt.buildPass(chain, 800, 600);
    expect(result.length).toBe(0);
  });
});
