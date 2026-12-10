/**
 * Real-pixel test for the emerge shader: `EMERGE_SKSL` is compiled by a real CanvasKit, drawn on a
 * CPU surface the way the web effect draws it, and the rasterized bytes are read back.
 *
 * The mock-kit tests in `dust.test.ts` pin what the effect calls. This pins that the SkSL
 * compiles, that `packEmergeUniformsInto` matches the layout the compiler gives the uniforms, and
 * what the shader then draws.
 */
import { beforeAll, describe, expect, test } from 'bun:test';
import type { CanvasKit, Image as CKImage } from 'canvaskit-wasm';
import { type EmergePreset, emerge } from '../../src/core/presets';
import {
  EMERGE_SKSL,
  EMERGE_UNIFORM_FLOATS,
  EMERGE_UNIFORMS,
  packEmergeUniformsInto,
} from '../../src/core/sksl';
import { emergeReach } from '../../src/fx/emerge';
import {
  alphaOutside,
  alphaOver,
  type Drawn,
  drawShader,
  effectOf,
  H,
  loadCanvasKit,
  PADDING,
  PIXEL_RATIO,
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

const EMERGE_IMAGE = {
  width: (W + 2 * PADDING) * PIXEL_RATIO,
  height: (H + 2 * PADDING) * PIXEL_RATIO,
  pixelRatio: PIXEL_RATIO,
  padding: PADDING,
  handle: null,
};

/**
 * Draws the rect of `preset` at `progress`, as the web effect does: `emergeReach` beyond the
 * element on every side, or `reach` when given. The shader measures from the element's corner.
 */
const drawEmerge = (preset: EmergePreset, progress: number, reach?: number): Drawn =>
  drawShader(
    kit,
    effectOf(kit, EMERGE_SKSL),
    capture,
    packEmergeUniformsInto(preset, progress, W, H, new Float32Array(EMERGE_UNIFORM_FLOATS)),
    reach ?? emergeReach(preset, EMERGE_IMAGE),
    'element',
  );

/** A sweep to the right behind a thin front, and nothing else: no way to come, shadow or sheen. */
const PLAIN = {
  variant: 'shader',
  angle: 90,
  softness: 0.02,
  distance: 0,
  shadow: { color: '#000', opacity: 0, lag: 0, blur: 0, length: 0 },
} as const;

describe('EMERGE_SKSL under a real CanvasKit', () => {
  const everything = emerge({
    variant: 'shader',
    shadow: { length: 20 },
    sheen: { width: 0.3, intensity: 1, color: '#00ff00', delay: 0 },
  });

  test('compiles without an error', () => {
    let error = '';
    const made = kit.RuntimeEffect.Make(EMERGE_SKSL, (message) => {
      error = message;
    });
    expect(error).toBe('');
    expect(made).not.toBeNull();
    made?.delete();
  });

  test('declares its uniforms in the EMERGE_UNIFORMS order, EMERGE_UNIFORM_FLOATS floats in all', () => {
    const effect = effectOf(kit, EMERGE_SKSL);
    const names: string[] = [];
    for (let i = 0; i < effect.getUniformCount(); i++) names.push(effect.getUniformName(i));
    expect(names).toEqual([...EMERGE_UNIFORMS]);
    expect(effect.getUniformFloatCount()).toBe(EMERGE_UNIFORM_FLOATS);
  });

  test('at progress 0 nothing is drawn', () => {
    for (const preset of [emerge({ variant: 'shader' }), everything]) {
      const drawn = drawEmerge(preset, 0);
      expect(alphaOver(drawn, 0, W)).toBe(0);
      expect(alphaOutside(drawn)).toBe(0);
    }
  });

  test('at progress 1 the capture is drawn as it is: no shadow, no sheen, nothing around it', () => {
    for (const preset of [emerge({ variant: 'shader' }), everything]) {
      const drawn = drawEmerge(preset, 1);
      expect(alphaOver(drawn, 0, W)).toBe(WHOLE);
      expect(alphaOutside(drawn)).toBe(0);
      for (const x of [0, 25, 50, 75, 99]) expect(rgbaAt(drawn, x, 20)).toEqual([255, 0, 0, 255]);
    }
  });

  test('a diagonal emerge starts unseen and ends whole too', () => {
    for (const angle of [45, 135, 225, 315]) {
      const preset = emerge({ variant: 'shader', angle });
      const unseen = drawEmerge(preset, 0);
      expect(alphaOver(unseen, 0, W)).toBe(0);
      expect(alphaOutside(unseen)).toBe(0);
      const whole = drawEmerge(preset, 1);
      expect(alphaOver(whole, 0, W)).toBe(WHOLE);
      expect(alphaOutside(whole)).toBe(0);
    }
  });

  test('more of the element is drawn as progress grows', () => {
    const preset = emerge({ variant: 'shader' });
    let last = -1;
    for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
      const seen = alphaOver(drawEmerge(preset, progress), 0, W);
      expect(seen).toBeGreaterThan(last);
      last = seen;
    }
  });

  test('the front travels along angle: at 90 the left is drawn first, at 270 the right', () => {
    const toRight = drawEmerge(emerge(PLAIN), 0.5);
    expect(alphaOver(toRight, 0, 40)).toBe(40 * H * 255);
    expect(alphaOver(toRight, 60, W)).toBe(0);

    const toLeft = drawEmerge(emerge({ ...PLAIN, angle: 270 }), 0.5);
    expect(alphaOver(toLeft, 0, 40)).toBe(0);
    expect(alphaOver(toLeft, 60, W)).toBe(40 * H * 255);
  });

  test("the place along the sweep is measured over the element's extent that way", () => {
    // Up: the front enters at the bottom edge, and is half way up the 40 pixels at progress 0.5.
    const up = drawEmerge(emerge({ ...PLAIN, angle: 0 }), 0.5);
    expect(rgbaAt(up, 50, 30)[3]).toBe(255);
    expect(rgbaAt(up, 50, 22)[3]).toBe(255);
    expect(rgbaAt(up, 50, 17)[3]).toBe(0);
    expect(rgbaAt(up, 50, 10)[3]).toBe(0);
  });

  test('a softness of 0 still draws a clean cut', () => {
    const preset = emerge({ ...PLAIN, softness: 0 });
    expect(alphaOver(drawEmerge(preset, 0), 0, W)).toBe(0);
    expect(alphaOver(drawEmerge(preset, 1), 0, W)).toBe(WHOLE);
    const half = drawEmerge(preset, 0.5);
    expect(alphaOver(half, 0, 45)).toBe(45 * H * 255);
    expect(alphaOver(half, 55, W)).toBe(0);
  });

  test('softness widens the front', () => {
    const partial = (softness: number): number => {
      const drawn = drawEmerge(emerge({ ...PLAIN, softness }), 0.5);
      let count = 0;
      for (let x = 0; x < W; x++) {
        const alpha = rgbaAt(drawn, x, 20)[3]!;
        if (alpha > 0 && alpha < 255) count++;
      }
      return count;
    };
    expect(partial(0.4)).toBeGreaterThan(partial(0.1));
    expect(partial(0.1)).toBeGreaterThan(partial(0));
  });

  test('falloff shapes the front: linear, smoothstep and exp differ a quarter of the way in', () => {
    // At progress 0.5 a front 0.4 wide runs from s 0.7 back to 0.3: x 60 is a quarter in.
    const alphaOf = (falloff: EmergePreset['falloff']): number =>
      rgbaAt(drawEmerge(emerge({ ...PLAIN, softness: 0.4, falloff }), 0.5), 60, 20)[3]!;
    const linear = alphaOf('linear');
    expect(linear / 255).toBeCloseTo(0.25, 1);
    expect(alphaOf('smoothstep')).toBeLessThan(linear);
    expect(alphaOf('exp')).toBeGreaterThan(linear);
  });

  test('what the front has passed is in shadow until the lagging front lights it', () => {
    const shadow = { ...PLAIN.shadow, opacity: 0.6 };
    // The second front has not set off: all that is drawn is 0.6 of the way to black.
    const dark = drawEmerge(emerge({ ...PLAIN, shadow: { ...shadow, lag: 0.9 } }), 0.5);
    const [r, g, b, a] = rgbaAt(dark, 10, 20);
    expect(a).toBe(255);
    expect(r! / 255).toBeCloseTo(0.4, 1);
    expect([g, b]).toEqual([0, 0]);

    // Without a lag the two fronts are one.
    const lit = drawEmerge(emerge({ ...PLAIN, shadow }), 0.5);
    expect(rgbaAt(lit, 10, 20)).toEqual([255, 0, 0, 255]);

    // Half a lag: the second front is at s 0.2 when the first is at 0.6.
    const between = drawEmerge(emerge({ ...PLAIN, shadow: { ...shadow, lag: 0.5 } }), 0.6);
    expect(rgbaAt(between, 10, 20)).toEqual([255, 0, 0, 255]);
    expect(rgbaAt(between, 40, 20)[0]! / 255).toBeCloseTo(0.4, 1);
    expect(rgbaAt(between, 40, 20)[3]).toBe(255);
    expect(rgbaAt(between, 80, 20)[3]).toBe(0);
  });

  test('the shadow is shadow.color, as deep as shadow.opacity', () => {
    const at = (color: string, opacity: number): number[] =>
      rgbaAt(
        drawEmerge(
          emerge({ ...PLAIN, shadow: { ...PLAIN.shadow, color, opacity, lag: 0.9 } }),
          0.5,
        ),
        10,
        20,
      );
    expect(at('#0000ff', 1)).toEqual([0, 0, 255, 255]);
    const half = at('#0000ff', 0.5);
    expect(half[0]! / 255).toBeCloseTo(0.5, 1);
    expect(half[2]! / 255).toBeCloseTo(0.5, 1);
    expect(at('#0000ff', 0)).toEqual([255, 0, 0, 255]);
    // The colour's own alpha counts too.
    expect(at('#0000ff80', 1)[2]! / 255).toBeCloseTo(0.5, 1);
  });

  test('the element comes distance pixels along angle to its place', () => {
    // Half way there, 10 of the 20 pixels are left: the element's left edge is at x -10.
    const away = drawEmerge(emerge({ ...PLAIN, distance: 20 }), 0.5);
    expect(rgbaAt(away, -5, 20)[3]).toBe(255);
    expect(rgbaAt(away, -15, 20)[3]).toBe(0);
    expect(rgbaAt(drawEmerge(emerge(PLAIN), 0.5, 30), -5, 20)[3]).toBe(0);
    // The front moves with it: 10 pixels short of where it is at rest.
    expect(rgbaAt(away, 35, 20)[3]).toBe(255);
    expect(rgbaAt(away, 45, 20)[3]).toBe(0);
  });

  test('the long shadow trails the element against angle, and is gone at rest', () => {
    const shadow = { color: '#000', opacity: 0.5, lag: 0.9, blur: 0, length: 20 };
    const preset = emerge({ ...PLAIN, shadow });
    const drawn = drawEmerge(preset, 0.5);
    // Just behind the element the nearest tap counts in full.
    const [r, g, b, a] = rgbaAt(drawn, -2, 20);
    expect([r, g, b]).toEqual([0, 0, 0]);
    expect(a! / 255).toBeCloseTo(0.5, 1);
    // It thins out along its length, and ends there.
    const far = rgbaAt(drawn, -15, 20)[3]!;
    expect(far).toBeGreaterThan(0);
    expect(far).toBeLessThan(a!);
    expect(rgbaAt(drawn, -22, 20)[3]).toBe(0);
    // Nothing is cast beside the element.
    expect(rgbaAt(drawn, 20, -3)[3]).toBe(0);
    expect(rgbaAt(drawn, 20, H + 2)[3]).toBe(0);

    const none = drawEmerge(emerge({ ...PLAIN, shadow: { ...shadow, length: 0 } }), 0.5, 30);
    expect(rgbaAt(none, -2, 20)[3]).toBe(0);
    expect(alphaOutside(drawEmerge(preset, 1))).toBe(0);
  });

  test('the long shadow leaves as the lagging front crosses', () => {
    const cast = (lag: number, progress: number): number =>
      rgbaAt(
        drawEmerge(
          emerge({ ...PLAIN, shadow: { color: '#000', opacity: 1, lag, blur: 0, length: 20 } }),
          progress,
        ),
        -2,
        20,
      )[3]!;
    expect(cast(0, 0.25) / 255).toBeCloseTo(0.75, 1);
    expect(cast(0, 0.75) / 255).toBeCloseTo(0.25, 1);
    expect(cast(0.5, 0.5) / 255).toBeCloseTo(1, 1);
    expect(cast(0.5, 0.75) / 255).toBeCloseTo(0.5, 1);
  });

  test('shadow.blur spreads the long shadow sideways', () => {
    const above = (blur: number): number =>
      rgbaAt(
        drawEmerge(
          emerge({ ...PLAIN, shadow: { color: '#000', opacity: 1, lag: 0.9, blur, length: 20 } }),
          0.5,
        ),
        -12,
        -3,
      )[3]!;
    expect(above(0)).toBe(0);
    expect(above(16)).toBeGreaterThan(0);
  });

  test('a length past the tap cap still draws: 24 taps spread over all of it', () => {
    const preset = emerge({
      ...PLAIN,
      shadow: { color: '#000', opacity: 1, lag: 0.9, blur: 0, length: 240 },
    });
    // The taps are 10 pixels apart.
    const drawn = drawEmerge(preset, 0.9, 60);
    const near = rgbaAt(drawn, -5, 20)[3]!;
    const far = rgbaAt(drawn, -55, 20)[3]!;
    expect(near).toBe(255);
    expect(far).toBeGreaterThan(0);
    expect(far).toBeLessThan(near);
  });

  test('the sheen is a band of its colour at progress - delay, added to the element', () => {
    const sheen = { width: 0.2, intensity: 1, color: '#00ff00', delay: 0.2 };
    const drawn = drawEmerge(emerge({ ...PLAIN, sheen }), 0.5);
    // The band is centred on s 0.3, and reaches 0.1 either way.
    const [r, g, b, a] = rgbaAt(drawn, 30, 20);
    expect([r, b, a]).toEqual([255, 0, 255]);
    expect(g! / 255).toBeCloseTo(1, 1);
    expect(rgbaAt(drawn, 10, 20)).toEqual([255, 0, 0, 255]);
    expect(rgbaAt(drawn, 45, 20)).toEqual([255, 0, 0, 255]);
    const edge = rgbaAt(drawn, 25, 20)[1]!;
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(g!);
    // Nothing is added where the element is not.
    expect(alphaOutside(drawn)).toBe(0);

    const faint = drawEmerge(emerge({ ...PLAIN, sheen: { ...sheen, intensity: 0.5 } }), 0.5);
    expect(rgbaAt(faint, 30, 20)[1]! / 255).toBeCloseTo(0.5, 1);
    expect(rgbaAt(drawEmerge(emerge(PLAIN), 0.5), 30, 20)).toEqual([255, 0, 0, 255]);
  });

  // The band is centred on s 0.5 at progress 1.1, and reaches s 0.1 at progress -0.1.
  for (const [progress, delay, x] of [
    [1.1, 0.6, 50],
    [-0.1, 0, 2],
  ] as const) {
    test(`at progress ${progress} the sheen is not drawn`, () => {
      const sheen = { width: 0.4, intensity: 1, color: '#ffffff', delay };
      const drawn = drawEmerge(emerge({ ...PLAIN, sheen }), progress);
      const bare = drawEmerge(emerge(PLAIN), progress);
      expect(rgbaAt(drawn, x, 20)).toEqual(rgbaAt(bare, x, 20));
      expect(Buffer.compare(drawn.pixels, bare.pixels)).toBe(0);
    });
  }
});
