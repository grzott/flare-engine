/**
 * Real-pixel test for the dust shader: `DUST_SKSL` is compiled by a real CanvasKit, drawn on a
 * CPU surface the way the web effect draws it, and the rasterized bytes are read back.
 *
 * The mock-kit tests in `dust.test.ts` pin what the effect calls. This pins that the SkSL
 * compiles, that `packDustUniformsInto` matches the layout the compiler gives the uniforms, and
 * what the shader then draws.
 *
 * `EMERGE_SKSL` is pinned the same way in `emerge-pixels.test.ts`.
 */
import { beforeAll, describe, expect, test } from 'bun:test';
import type { CanvasKit, Image as CKImage } from 'canvaskit-wasm';
import { type DustPreset, dust } from '../../src/core/presets';
import {
  DUST_SKSL,
  DUST_UNIFORM_FLOATS,
  DUST_UNIFORMS,
  packDustUniformsInto,
} from '../../src/core/sksl';
import {
  alphaOutside,
  alphaOver,
  type Drawn,
  drawShader,
  effectOf,
  H,
  loadCanvasKit,
  redCapture,
  rgbaAt,
  W,
  WHOLE,
} from '../support/web-pixels';

let kit: CanvasKit;
/** An opaque red element, captured at 2x with 8 clear layout pixels around it. */
let capture: CKImage;

beforeAll(async () => {
  kit = await loadCanvasKit();
  capture = redCapture(kit);
}, 30_000);

/**
 * Draws the rect of `preset` at `progress`, as the web effect does: `spread` beyond the element
 * on every side. The shader measures from that rect's corner.
 */
const draw = (preset: DustPreset, progress: number): Drawn =>
  drawShader(
    kit,
    effectOf(kit, DUST_SKSL),
    capture,
    packDustUniformsInto(preset, progress, W, H, new Float32Array(DUST_UNIFORM_FLOATS)),
    preset.spread,
    'rect',
  );

describe('DUST_SKSL under a real CanvasKit', () => {
  test('compiles without an error', () => {
    let error = '';
    const made = kit.RuntimeEffect.Make(DUST_SKSL, (message) => {
      error = message;
    });
    expect(error).toBe('');
    expect(made).not.toBeNull();
    made?.delete();
  });

  test('declares its uniforms in the DUST_UNIFORMS order, DUST_UNIFORM_FLOATS floats in all', () => {
    const effect = effectOf(kit, DUST_SKSL);
    const names: string[] = [];
    for (let i = 0; i < effect.getUniformCount(); i++) names.push(effect.getUniformName(i));
    expect(names).toEqual([...DUST_UNIFORMS]);
    expect(effect.getUniformFloatCount()).toBe(DUST_UNIFORM_FLOATS);
  });

  test('at progress 0 the element is whole, and nothing is drawn around it', () => {
    const drawn = draw(dust(), 0);
    expect(alphaOver(drawn, 0, W)).toBe(WHOLE);
    expect(alphaOutside(drawn)).toBe(0);
    // The capture's own colour, with no rim on it.
    expect(rgbaAt(drawn, 50, 20)).toEqual([255, 0, 0, 255]);
  });

  test('at progress 1 nothing is left', () => {
    const drawn = draw(dust(), 1);
    expect(alphaOver(drawn, 0, W)).toBe(0);
    expect(alphaOutside(drawn)).toBe(0);
  });

  test('a diagonal sweep starts whole and leaves nothing either', () => {
    for (const sweepAngle of [45, 135, 225, 315]) {
      const preset = dust({ sweepAngle });
      const whole = draw(preset, 0);
      expect(alphaOver(whole, 0, W)).toBe(WHOLE);
      expect(alphaOutside(whole)).toBe(0);
      const gone = draw(preset, 1);
      expect(alphaOver(gone, 0, W)).toBe(0);
      expect(alphaOutside(gone)).toBe(0);
    }
  });

  test('less of the element is left as progress grows', () => {
    const preset = dust();
    let last = WHOLE + 1;
    for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
      const left = alphaOver(draw(preset, progress), 0, W);
      expect(left).toBeLessThan(last);
      last = left;
    }
  });

  test('the front travels along sweepAngle: at 90 the left goes first, at 270 the right', () => {
    const toRight = draw(dust({ sweepAngle: 90, noiseAmount: 0 }), 0.5);
    expect(alphaOver(toRight, 0, 30)).toBe(0);
    expect(alphaOver(toRight, 70, W)).toBe(30 * H * 255);

    const toLeft = draw(dust({ sweepAngle: 270, noiseAmount: 0 }), 0.5);
    expect(alphaOver(toLeft, 0, 30)).toBe(30 * H * 255);
    expect(alphaOver(toLeft, 70, W)).toBe(0);
  });

  test('the rim is edgeColor, at the front', () => {
    const drawn = draw(
      dust({ noiseAmount: 0, softness: 0.2, edgeWidth: 0.2, edgeColor: '#00ff00' }),
      0.5,
    );
    let rim = 0;
    for (let x = 0; x < W; x++) {
      const [, green, , alpha] = rgbaAt(drawn, x, 20);
      if (alpha! > 0 && green! > 128) rim++;
    }
    expect(rim).toBeGreaterThan(0);
    expect(rim).toBeLessThan(W / 2);
  });

  test('a softness and an edgeWidth of 0 still draw a clean cut', () => {
    const preset = dust({ softness: 0, edgeWidth: 0, noiseAmount: 0 });
    expect(alphaOver(draw(preset, 0), 0, W)).toBe(WHOLE);
    expect(alphaOver(draw(preset, 1), 0, W)).toBe(0);
    const half = draw(preset, 0.5);
    expect(alphaOver(half, 0, 45)).toBe(0);
    expect(alphaOver(half, 55, W)).toBe(45 * H * 255);
  });

  test('the largest seed still gives noise, not a flat field', () => {
    const drawn = draw(dust({ seed: 0xffffffff, noiseAmount: 1, softness: 0 }), 0.5);
    const left = alphaOver(drawn, 0, W);
    // With a noise that kept its precision about half the element is past the front.
    expect(left).toBeGreaterThan(WHOLE * 0.25);
    expect(left).toBeLessThan(WHOLE * 0.75);
  });
});
