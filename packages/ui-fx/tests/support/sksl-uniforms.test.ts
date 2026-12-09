import { expect, test } from 'bun:test';
import { declaredUniforms, uniformReflection } from './sksl-uniforms';

test('a scalar is 1 by 1 and a vector N by 1, each at the slot after the one before', () => {
  const sksl = `uniform shader image; uniform float u_progress; uniform half4 u_tint;
uniform float2 u_size; uniform int u_steps; uniform int3 u_cell;`;
  expect(declaredUniforms(sksl)).toEqual([
    { name: 'u_progress', columns: 1, rows: 1, isInteger: false, slot: 0 },
    { name: 'u_tint', columns: 4, rows: 1, isInteger: false, slot: 1 },
    { name: 'u_size', columns: 2, rows: 1, isInteger: false, slot: 5 },
    { name: 'u_steps', columns: 1, rows: 1, isInteger: true, slot: 7 },
    { name: 'u_cell', columns: 3, rows: 1, isInteger: true, slot: 8 },
  ]);
});

test('a matrix is N by N, and an array multiplies the rows by its length', () => {
  const sksl = `uniform float3x3 u_warp; uniform mat2 u_turn; uniform float u_stops[4];
uniform float2 u_points [ 2 ]; uniform half4x4 u_colors[2]; uniform float u_last;`;
  expect(declaredUniforms(sksl)).toEqual([
    { name: 'u_warp', columns: 3, rows: 3, isInteger: false, slot: 0 },
    { name: 'u_turn', columns: 2, rows: 2, isInteger: false, slot: 9 },
    { name: 'u_stops', columns: 1, rows: 4, isInteger: false, slot: 13 },
    { name: 'u_points', columns: 2, rows: 2, isInteger: false, slot: 17 },
    { name: 'u_colors', columns: 4, rows: 8, isInteger: false, slot: 21 },
    { name: 'u_last', columns: 1, rows: 1, isInteger: false, slot: 53 },
  ]);
  expect(uniformReflection(sksl).getUniformFloatCount()).toBe(54);
});

test('one declaration may name several uniforms', () => {
  expect(declaredUniforms('uniform float u_a, u_b[2], u_c;').map((u) => [u.name, u.slot])).toEqual([
    ['u_a', 0],
    ['u_b', 1],
    ['u_c', 3],
  ]);
});

test('a child and a commented-out declaration are no uniforms', () => {
  const sksl = `uniform shader image; uniform colorFilter grade; // uniform float u_old;
/* uniform float u_older; */ uniform float u_kept;`;
  expect(declaredUniforms(sksl).map((u) => u.name)).toEqual(['u_kept']);
});

test.each([
  ['a type it does not know', 'uniform sampler2D u_texture;'],
  ['a rectangular matrix', 'uniform float2x3 u_m;'],
  ['an array without a literal length', 'uniform float u_k[COUNT];'],
  ['an empty array', 'uniform float u_k[0];'],
  ['a declaration without a name', 'uniform float;'],
  ['an interface block', 'uniform Block { float u_a; };'],
])('throws on %s', (_name, sksl) => {
  expect(() => declaredUniforms(sksl)).toThrow('mock: cannot read the uniform declaration');
});
