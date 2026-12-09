import { describe, expect, test } from 'bun:test';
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
import {
  BLOOM_SKSL_SNAPSHOT,
  CHROMATIC_ABERRATION_SKSL_SNAPSHOT,
  COLOR_GRADING_LUT_SKSL_SNAPSHOT,
  COMPOSITE_SKSL_SNAPSHOT,
  CRT_SKSL_SNAPSHOT,
  GOD_RAYS_SKSL_SNAPSHOT,
  GRAYSCALE_FLASH_SKSL_SNAPSHOT,
  VIGNETTE_SKSL_SNAPSHOT,
  WEATHER_CLOUDS_SKSL_SNAPSHOT,
  WEATHER_DARK_VIGNETTE_SKSL_SNAPSHOT,
  WEATHER_RAIN_SKSL_SNAPSHOT,
  WEATHER_SUN_SHAFT_SKSL_SNAPSHOT,
} from './fixtures/standalone-sksl.js';

// ── 1. Shader strings are byte-identical to their pinned copies ──────────────

describe('SkSL strings are byte-identical to the pinned copies', () => {
  const pinned: ReadonlyArray<readonly [name: string, actual: string, snapshot: string]> = [
    ['WEATHER_RAIN_SKSL', WEATHER_RAIN_SKSL, WEATHER_RAIN_SKSL_SNAPSHOT],
    ['WEATHER_SUN_SHAFT_SKSL', WEATHER_SUN_SHAFT_SKSL, WEATHER_SUN_SHAFT_SKSL_SNAPSHOT],
    ['WEATHER_DARK_VIGNETTE_SKSL', WEATHER_DARK_VIGNETTE_SKSL, WEATHER_DARK_VIGNETTE_SKSL_SNAPSHOT],
    ['WEATHER_CLOUDS_SKSL', WEATHER_CLOUDS_SKSL, WEATHER_CLOUDS_SKSL_SNAPSHOT],
    ['VIGNETTE_SKSL', VIGNETTE_SKSL, VIGNETTE_SKSL_SNAPSHOT],
    ['GRAYSCALE_FLASH_SKSL', GRAYSCALE_FLASH_SKSL, GRAYSCALE_FLASH_SKSL_SNAPSHOT],
    ['CHROMATIC_ABERRATION_SKSL', CHROMATIC_ABERRATION_SKSL, CHROMATIC_ABERRATION_SKSL_SNAPSHOT],
    ['CRT_SKSL', CRT_SKSL, CRT_SKSL_SNAPSHOT],
    ['BLOOM_SKSL', BLOOM_SKSL, BLOOM_SKSL_SNAPSHOT],
    ['COLOR_GRADING_LUT_SKSL', COLOR_GRADING_LUT_SKSL, COLOR_GRADING_LUT_SKSL_SNAPSHOT],
    ['GOD_RAYS_SKSL', GOD_RAYS_SKSL, GOD_RAYS_SKSL_SNAPSHOT],
    ['COMPOSITE_SKSL', COMPOSITE_SKSL, COMPOSITE_SKSL_SNAPSHOT],
  ];

  for (const [name, actual, snapshot] of pinned) {
    test(name, () => {
      expect(snapshot.length).toBeGreaterThan(100);
      expect(actual).toBe(snapshot);
    });
  }
});

// ── 2. Composite uniform declarations — the slot order packUniforms relies on ─

describe('COMPOSITE_SKSL uniform declarations', () => {
  test('are declared in packed-slot order, with nothing added or removed', () => {
    const declared = COMPOSITE_SKSL.split('\n').filter((line) => line.startsWith('uniform '));
    expect(declared).toEqual([
      'uniform shader src;',
      'uniform float2 resolution;',
      'uniform float vignetteIntensity;',
      'uniform float vignetteRadius;',
      'uniform float3 vignetteColor;',
      'uniform float bloomThreshold;',
      'uniform float bloomIntensity;',
      'uniform float flashIntensity;',
      'uniform float chromaAmount;',
      'uniform float crtScanlineIntensity;',
      'uniform float crtCurvature;',
      'uniform float crtEnabled;',
      'uniform float weatherKind;',
      'uniform float weatherIntensity;',
      'uniform float weatherDirection;',
      'uniform float weatherScrollX;',
      'uniform float weatherScrollY;',
      'uniform float3 weatherColor;',
      'uniform float weatherDensity;',
      'uniform float weatherStreakLen;',
    ]);
    expect(COMPOSITE_SKSL.match(/\buniform\b/g)?.length).toBe(20);
  });
});
