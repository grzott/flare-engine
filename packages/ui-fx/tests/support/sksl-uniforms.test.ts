import { beforeAll, describe, expect, test } from 'bun:test';
import type { CanvasKit } from 'canvaskit-wasm';
import { shaderEffect } from '../../src/core/custom';
import { customUniformLayout } from '../../src/fx/custom-shader';
import { type DeclaredUniform, declaredUniforms, uniformReflection } from './sksl-uniforms';
import { effectOf, loadCanvasKit } from './web-pixels';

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

// The mock kits answer for a compiled effect in every `shaderEffect` test, so what they report
// is held against what a real CanvasKit reports for the same SkSL.
describe('against the SkSL a real CanvasKit compiled', () => {
  // A matrix and an array sit before the two uniforms the engine writes, and between them.
  const SKSL = `uniform shader image; uniform float2x2 u_turn; uniform float u_progress;
uniform float u_stops[3]; uniform half4 u_tint; uniform float3x3 u_warp; uniform float2 u_size;
half4 main(float2 xy) { return image.eval(xy); }`;

  let kit: CanvasKit;

  beforeAll(async () => {
    kit = await loadCanvasKit();
  }, 30_000);

  test('the stand-in reports the names, shapes and slots the compiled effect reports', () => {
    const sksl = `${SKSL} uniform int u_steps; uniform int2 u_cell;`;
    const effect = effectOf(kit, sksl);
    const real: DeclaredUniform[] = [];
    for (let i = 0; i < effect.getUniformCount(); i++) {
      const { columns, rows, isInteger, slot } = effect.getUniform(i);
      real.push({ name: effect.getUniformName(i), columns, rows, isInteger, slot });
    }

    expect(real).toEqual([
      { name: 'u_turn', columns: 2, rows: 2, isInteger: false, slot: 0 },
      { name: 'u_progress', columns: 1, rows: 1, isInteger: false, slot: 4 },
      { name: 'u_stops', columns: 1, rows: 3, isInteger: false, slot: 5 },
      { name: 'u_tint', columns: 4, rows: 1, isInteger: false, slot: 8 },
      { name: 'u_warp', columns: 3, rows: 3, isInteger: false, slot: 12 },
      { name: 'u_size', columns: 2, rows: 1, isInteger: false, slot: 21 },
      { name: 'u_steps', columns: 1, rows: 1, isInteger: true, slot: 23 },
      { name: 'u_cell', columns: 2, rows: 1, isInteger: true, slot: 24 },
    ]);
    expect(declaredUniforms(sksl)).toEqual(real);
    expect(effect.getUniformFloatCount()).toBe(26);
    expect(uniformReflection(sksl).getUniformFloatCount()).toBe(26);
  });

  test('customUniformLayout puts u_progress and u_size at the slots the compiled effect gives them', () => {
    const effect = effectOf(kit, SKSL);
    const preset = shaderEffect({
      sksl: SKSL,
      uniforms: {
        u_turn: [1, 2, 3, 4],
        u_stops: [5, 6, 7],
        u_tint: [8, 9, 10, 11],
        u_warp: [12, 13, 14, 15, 16, 17, 18, 19, 20],
      },
    });

    const layout = customUniformLayout(preset, effect);

    expect(layout.floats).toHaveLength(effect.getUniformFloatCount());
    expect(layout.progressAt).toBe(4);
    expect(layout.sizeAt).toBe(21);
    expect([...layout.floats]).toEqual([
      ...[1, 2, 3, 4],
      0,
      ...[5, 6, 7],
      ...[8, 9, 10, 11],
      ...[12, 13, 14, 15, 16, 17, 18, 19, 20],
      ...[0, 0],
    ]);
  });
});
