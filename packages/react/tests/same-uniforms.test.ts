import { describe, expect, it } from 'bun:test';
import { installGameViewMocks } from './support/game-view-mocks.js';

// sameUniforms is pure, but it lives in game-view.tsx, which imports
// react-native and RN-Skia. The mocks are installed only so that module loads.
await installGameViewMocks();
const { sameUniforms } = await import('../src/game-view.js');

describe('sameUniforms', () => {
  type Uniforms = Record<string, number | readonly number[]>;
  const cases: ReadonlyArray<{ name: string; a: Uniforms; b: Uniforms; expected: boolean }> = [
    { name: 'both empty', a: {}, b: {}, expected: true },
    { name: 'equal scalars', a: { x: 1, y: 2 }, b: { x: 1, y: 2 }, expected: true },
    {
      name: 'equal scalars, other key order',
      a: { x: 1, y: 2 },
      b: { y: 2, x: 1 },
      expected: true,
    },
    { name: 'unequal scalar', a: { x: 1, y: 2 }, b: { x: 1, y: 3 }, expected: false },
    { name: 'key missing from b', a: { x: 1, y: 2 }, b: { x: 1 }, expected: false },
    { name: 'key missing from a', a: { x: 1 }, b: { x: 1, y: 2 }, expected: false },
    { name: 'same key count, other key', a: { x: 1, y: 2 }, b: { x: 1, z: 2 }, expected: false },
    { name: 'empty vs non-empty', a: {}, b: { x: 1 }, expected: false },
    {
      name: 'equal vectors, distinct refs',
      a: { c: [1, 0, 0] },
      b: { c: [1, 0, 0] },
      expected: true,
    },
    { name: 'vector element differs', a: { c: [1, 0, 0] }, b: { c: [1, 0, 1] }, expected: false },
    { name: 'vector length differs', a: { c: [1, 0] }, b: { c: [1, 0, 0] }, expected: false },
    { name: 'vector vs scalar', a: { c: [1] }, b: { c: 1 }, expected: false },
    { name: 'scalar vs vector', a: { c: 1 }, b: { c: [1] }, expected: false },
    { name: 'mixed, equal', a: { t: 0.5, c: [1, 2] }, b: { t: 0.5, c: [1, 2] }, expected: true },
    {
      name: 'mixed, vector differs',
      a: { t: 0.5, c: [1, 2] },
      b: { t: 0.5, c: [1, 3] },
      expected: false,
    },
  ];

  for (const { name, a, b, expected } of cases) {
    it(`${name} -> ${expected}`, () => {
      expect(sameUniforms(a, b)).toBe(expected);
    });
  }
});
