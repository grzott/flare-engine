import { describe, expect, test } from 'bun:test';
import * as shaders from '../src/shaders.js';
import * as snapshots from './fixtures/shaders-sksl.js';

const exported: Readonly<Record<string, unknown>> = shaders;
const pinned: Readonly<Record<string, unknown>> = snapshots;

// Every shader string `shaders.ts` exports, by name. Listed rather than
// discovered by suffix, so a shader exported under another name fails the
// first test instead of going unpinned.
const SHADER_NAMES = [
  'CAVE_INTERIOR_SKSL',
  'FIRE_SKSL',
  'FOG_SKSL',
  'FOREST_CANOPY_SKSL',
  'MOON_CRATER_SKSL',
  'MOUNTAIN_HILLS_SKSL',
  'RIVER_WAVE_SKSL',
  'ROOFS_CITY_SKSL',
  'WATER_SKSL',
] as const;

describe('exported SkSL strings are byte-identical to the pinned copies', () => {
  test('every exported shader string has a pinned copy, and nothing else is pinned', () => {
    const exportedStrings = Object.keys(exported).filter(
      (name) => typeof exported[name] === 'string',
    );
    expect(exportedStrings.sort()).toEqual([...SHADER_NAMES]);
    expect(Object.keys(pinned).sort()).toEqual(SHADER_NAMES.map((name) => `${name}_SNAPSHOT`));
  });

  for (const name of SHADER_NAMES) {
    test(name, () => {
      expect(typeof exported[name]).toBe('string');
      expect(exported[name]).toBe(pinned[`${name}_SNAPSHOT`]);
    });
  }
});
