import { describe, expect, test } from 'bun:test';
import { EffectChain } from '../src/chain.js';
import {
  createWeatherClouds,
  createWeatherDarkVignette,
  createWeatherRain,
  createWeatherSunShaft,
} from '../src/effect.js';
import { createPostFxRuntime } from '../src/runtime.js';
import { createMockSkia } from './support/mock-skia.js';

// ── 1. Factory defaults ──────────────────────────────────────────────────────

describe('weather factory defaults', () => {
  test('createWeatherRain', () => {
    expect(createWeatherRain()).toEqual({
      id: 'weather-rain',
      enabled: true,
      uniforms: {
        kind: 'weather-rain',
        intensity: 0.5,
        direction: 0,
        scrollOffsetY: 0,
        color: [1, 1, 1],
        density: 0.5,
        streakLen: 0.15,
      },
    });
  });

  test('createWeatherSunShaft', () => {
    expect(createWeatherSunShaft()).toEqual({
      id: 'weather-sun-shaft',
      enabled: true,
      uniforms: { kind: 'weather-sun-shaft', intensity: 0.5, direction: 0 },
    });
  });

  test('createWeatherDarkVignette', () => {
    expect(createWeatherDarkVignette()).toEqual({
      id: 'weather-dark-vignette',
      enabled: true,
      uniforms: { kind: 'weather-dark-vignette', intensity: 0.5 },
    });
  });

  test('createWeatherClouds', () => {
    expect(createWeatherClouds()).toEqual({
      id: 'weather-clouds',
      enabled: true,
      uniforms: { kind: 'weather-clouds', intensity: 0.5, direction: 0, scrollOffsetX: 0 },
    });
  });
});

// ── 2. Factory overrides ─────────────────────────────────────────────────────

describe('factory overrides', () => {
  test('weather-rain — intensity, direction, scrollOffsetY', () => {
    const e = createWeatherRain('r', {
      intensity: 0.8,
      direction: 15,
      scrollOffsetY: 42,
    });
    if (e.uniforms.kind !== 'weather-rain') throw new Error('wrong kind');
    expect(e.uniforms.intensity).toBe(0.8);
    expect(e.uniforms.direction).toBe(15);
    expect(e.uniforms.scrollOffsetY).toBe(42);
  });

  test('weather-sun-shaft — intensity, direction', () => {
    const e = createWeatherSunShaft('s', { intensity: 0.3, direction: -10 });
    if (e.uniforms.kind !== 'weather-sun-shaft') throw new Error('wrong kind');
    expect(e.uniforms.intensity).toBe(0.3);
    expect(e.uniforms.direction).toBe(-10);
  });

  test('weather-dark-vignette — intensity', () => {
    const e = createWeatherDarkVignette('dv', { intensity: 0.9 });
    if (e.uniforms.kind !== 'weather-dark-vignette') throw new Error('wrong kind');
    expect(e.uniforms.intensity).toBe(0.9);
  });

  test('weather-clouds — intensity, direction, scrollOffsetX', () => {
    const e = createWeatherClouds('c', {
      intensity: 0.6,
      direction: 30,
      scrollOffsetX: 100,
    });
    if (e.uniforms.kind !== 'weather-clouds') throw new Error('wrong kind');
    expect(e.uniforms.intensity).toBe(0.6);
    expect(e.uniforms.direction).toBe(30);
    expect(e.uniforms.scrollOffsetX).toBe(100);
  });
});

// ── 3. packUniforms layout ───────────────────────────────────────────────────

describe('packUniforms layout', () => {
  const rt = createPostFxRuntime(createMockSkia().skia);

  test('weather-rain: length = 10', () => {
    const packed = rt.packUniforms(createWeatherRain(), 800, 600);
    expect(packed.length).toBe(10);
  });

  test('weather-rain: intensity at index 2, direction at 3, scrollOffsetY at 4', () => {
    const packed = rt.packUniforms(
      createWeatherRain('r', { intensity: 0.7, direction: 20, scrollOffsetY: 55 }),
      800,
      600,
    );
    expect(packed[0]).toBe(800);
    expect(packed[1]).toBe(600);
    expect(packed[2]).toBeCloseTo(0.7, 5);
    expect(packed[3]).toBeCloseTo(20, 5);
    expect(packed[4]).toBeCloseTo(55, 5);
  });

  test('weather-rain: color at indices 5–7', () => {
    const packed = rt.packUniforms(createWeatherRain('r', { color: [0.5, 0.6, 0.7] }), 800, 600);
    expect(packed[5]).toBeCloseTo(0.5, 5);
    expect(packed[6]).toBeCloseTo(0.6, 5);
    expect(packed[7]).toBeCloseTo(0.7, 5);
  });

  test('weather-rain: color default [1,1,1]', () => {
    const packed = rt.packUniforms(createWeatherRain(), 800, 600);
    expect(packed[5]).toBe(1.0);
    expect(packed[6]).toBe(1.0);
    expect(packed[7]).toBe(1.0);
  });

  test('weather-rain: density at index 8', () => {
    const packed = rt.packUniforms(createWeatherRain('r', { density: 0.7 }), 800, 600);
    expect(packed[8]).toBeCloseTo(0.7, 5);
  });

  test('weather-rain: streakLen at index 9', () => {
    const packed = rt.packUniforms(createWeatherRain('r', { streakLen: 0.25 }), 800, 600);
    expect(packed[9]).toBeCloseTo(0.25, 5);
  });

  test('weather-rain: density default = 0.5 at index 8', () => {
    const packed = rt.packUniforms(createWeatherRain(), 800, 600);
    expect(packed[8]).toBeCloseTo(0.5, 5);
  });

  test('weather-rain: streakLen default = 0.15 at index 9', () => {
    const packed = rt.packUniforms(createWeatherRain(), 800, 600);
    expect(packed[9]).toBeCloseTo(0.15, 5);
  });

  test('weather-rain: uniforms set without color, density, streakLen pack white, 0.5, 0.15', () => {
    const chain = new EffectChain();
    chain.add(createWeatherRain('r', { color: [0.2, 0.3, 0.4], density: 0.9, streakLen: 0.6 }));
    chain.setUniforms('r', {
      kind: 'weather-rain',
      intensity: 0.7,
      direction: 20,
      scrollOffsetY: 55,
    });
    const rain = chain.get('r');
    if (!rain) throw new Error('no effect');
    expect(Array.from(rt.packUniforms(rain, 800, 600))).toEqual(
      [800, 600, 0.7, 20, 55, 1, 1, 1, 0.5, 0.15].map(Math.fround),
    );
  });

  test('weather-sun-shaft: length = 4', () => {
    const packed = rt.packUniforms(createWeatherSunShaft(), 800, 600);
    expect(packed.length).toBe(4);
  });

  test('weather-sun-shaft: intensity at index 2, direction at 3', () => {
    const packed = rt.packUniforms(
      createWeatherSunShaft('s', { intensity: 0.4, direction: -5 }),
      1024,
      768,
    );
    expect(packed[0]).toBe(1024);
    expect(packed[1]).toBe(768);
    expect(packed[2]).toBeCloseTo(0.4, 5);
    expect(packed[3]).toBeCloseTo(-5, 5);
  });

  test('weather-dark-vignette: length = 3', () => {
    const packed = rt.packUniforms(createWeatherDarkVignette(), 800, 600);
    expect(packed.length).toBe(3);
  });

  test('weather-dark-vignette: intensity at index 2', () => {
    const packed = rt.packUniforms(createWeatherDarkVignette('dv', { intensity: 0.9 }), 640, 480);
    expect(packed[0]).toBe(640);
    expect(packed[1]).toBe(480);
    expect(packed[2]).toBeCloseTo(0.9, 5);
  });

  test('weather-clouds: length = 5', () => {
    const packed = rt.packUniforms(createWeatherClouds(), 800, 600);
    expect(packed.length).toBe(5);
  });

  test('weather-clouds: intensity at index 2, scrollOffsetX at 3, direction at 4', () => {
    const packed = rt.packUniforms(
      createWeatherClouds('c', { intensity: 0.6, scrollOffsetX: 123, direction: 45 }),
      800,
      600,
    );
    expect(packed[0]).toBe(800);
    expect(packed[1]).toBe(600);
    expect(packed[2]).toBeCloseTo(0.6, 5);
    expect(packed[3]).toBeCloseTo(123, 5);
    expect(packed[4]).toBeCloseTo(45, 5);
  });

  test('weather-clouds: direction default = 0 at index 4', () => {
    const packed = rt.packUniforms(createWeatherClouds(), 800, 600);
    expect(packed[4]).toBe(0);
  });
});

// ── 4. scaleIntensity via globalIntensity ────────────────────────────────────

describe('globalIntensity scales weather effect intensity', () => {
  test('weather-rain: intensity halved at globalIntensity=0.5', () => {
    const { skia } = createMockSkia();
    const rt = createPostFxRuntime(skia);
    const chain = new EffectChain();
    chain.add(createWeatherRain('r', { intensity: 0.8 }));
    chain.globalIntensity = 0.5;
    const pass = rt.buildPass(chain, 800, 600);
    expect(pass[0]?.uniforms[2]).toBeCloseTo(0.4, 5);
  });

  test('weather-rain: color indices 5–7 are NOT scaled by globalIntensity', () => {
    const { skia } = createMockSkia();
    const rt = createPostFxRuntime(skia);
    const chain = new EffectChain();
    chain.add(createWeatherRain('r', { intensity: 1.0, color: [1.0, 1.0, 1.0] }));
    chain.globalIntensity = 0.5;
    const pass = rt.buildPass(chain, 800, 600);
    expect(pass[0]?.uniforms[5]).toBe(1.0);
    expect(pass[0]?.uniforms[6]).toBe(1.0);
    expect(pass[0]?.uniforms[7]).toBe(1.0);
  });

  test('weather-rain: density [8] and streakLen [9] are NOT scaled by globalIntensity', () => {
    const { skia } = createMockSkia();
    const rt = createPostFxRuntime(skia);
    const chain = new EffectChain();
    chain.add(createWeatherRain('r', { intensity: 1.0, density: 0.5, streakLen: 0.15 }));
    chain.globalIntensity = 0.5;
    const pass = rt.buildPass(chain, 800, 600);
    expect(pass[0]?.uniforms[8]).toBeCloseTo(0.5, 5);
    expect(pass[0]?.uniforms[9]).toBeCloseTo(0.15, 5);
  });

  test('weather-sun-shaft: intensity halved at globalIntensity=0.5', () => {
    const { skia } = createMockSkia();
    const rt = createPostFxRuntime(skia);
    const chain = new EffectChain();
    chain.add(createWeatherSunShaft('s', { intensity: 0.6 }));
    chain.globalIntensity = 0.5;
    const pass = rt.buildPass(chain, 800, 600);
    expect(pass[0]?.uniforms[2]).toBeCloseTo(0.3, 5);
  });

  test('weather-dark-vignette: intensity halved at globalIntensity=0.5', () => {
    const { skia } = createMockSkia();
    const rt = createPostFxRuntime(skia);
    const chain = new EffectChain();
    chain.add(createWeatherDarkVignette('dv', { intensity: 1.0 }));
    chain.globalIntensity = 0.5;
    const pass = rt.buildPass(chain, 800, 600);
    expect(pass[0]?.uniforms[2]).toBeCloseTo(0.5, 5);
  });

  test('weather-clouds: intensity halved at globalIntensity=0.5', () => {
    const { skia } = createMockSkia();
    const rt = createPostFxRuntime(skia);
    const chain = new EffectChain();
    chain.add(createWeatherClouds('c', { intensity: 0.8 }));
    chain.globalIntensity = 0.5;
    const pass = rt.buildPass(chain, 800, 600);
    expect(pass[0]?.uniforms[2]).toBeCloseTo(0.4, 5);
  });
});
