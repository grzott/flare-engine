import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { act } from 'react';
import { shaderEffect } from '../../../src/core/custom';
import type { RectLike } from '../../../src/core/placement';
import { dust, type SnapshotPreset } from '../../../src/core/presets';
import type { FxImage, FxRuntime, ProgressSource } from '../../../src/runtime/contracts';
import { installDom, type Rendered, render } from '../../support/dom';
import { createFakeTarget, type FakeTarget } from '../../support/fakes';
import { installReanimatedMock } from '../../support/mock-reanimated';
import { installRnMock } from '../../support/mock-rn';
import { createMockImage, installSkiaMock } from '../../support/mock-skia';
import { settle } from '../../support/run';
import { ContextProbe, freshHost } from './support';

installDom();
installRnMock();
const reanimated = installReanimatedMock();
const skia = installSkiaMock();

const warn = spyOn(console, 'warn').mockImplementation(() => {});

// Loaded after the mocks, so neither module reaches the real Reanimated or Skia.
let { FlareFxHost } = await import('../../../src/fx/native/host');
let { compileCustomShader, customShaderEffect } = await import(
  '../../../src/fx/native/layers/custom-shader'
);

type Uniforms = Record<string, number | number[]>;

const RECT = { x: 10, y: 20, width: 100, height: 40 };
const PADDING = 8;
const PIXEL_RATIO = 2;

// The tint is declared between the two uniforms the engine writes, and the gain after them.
const TINT_SKSL = `uniform shader image; uniform float u_progress; uniform half4 u_tint;
uniform float2 u_size; uniform float u_gain;
half4 main(float2 xy) { return image.eval(xy) * u_tint * half(u_gain * (1.0 - u_progress)); }`;

const PLAIN_SKSL = `uniform shader image; uniform float u_progress; uniform float2 u_size;
half4 main(float2 xy) { return image.eval(xy) * half(1.0 - u_progress); }`;

const NO_PROGRESS_SKSL = `uniform shader image; uniform float2 u_size;
half4 main(float2 xy) { return image.eval(xy); }`;

const rendered: Rendered[] = [];

beforeEach(async () => {
  // The layer keeps every SkSL text it compiled, and the module under it every text it warned
  // of, for the life of the process, so each test takes new ones: they have compiled and warned
  // of nothing, whatever ran before.
  ({ FlareFxHost } = await freshHost('fx/custom-shader', 'fx/native/layers/custom-shader'));
  ({ compileCustomShader, customShaderEffect } = await import(
    '../../../src/fx/native/layers/custom-shader'
  ));
  skia.reset();
  reanimated.reset();
  warn.mockClear();
});

afterEach(() => {
  for (const r of rendered.splice(0)) r.unmount();
});

function mount(): FxRuntime {
  let fx: FxRuntime | null = null;
  rendered.push(
    render(
      <FlareFxHost>
        <ContextProbe
          onContext={(ctx) => {
            fx = ctx.fx;
          }}
        />
      </FlareFxHost>,
    ),
  );
  if (fx === null) throw new Error('the host provided no runtime');
  return fx;
}

/** A capture of `rect` at `pixelRatio`, reaching 8 layout pixels beyond it. */
const capture = (rect: RectLike, pixelRatio: number): FxImage => {
  const width = (rect.width + 2 * PADDING) * pixelRatio;
  const height = (rect.height + 2 * PADDING) * pixelRatio;
  return { width, height, pixelRatio, padding: PADDING, handle: createMockImage(width, height) };
};

interface Played {
  target: FakeTarget;
  image: FxImage;
  /** `'handoff'`, `'end:true'`, `'end:false'` and `'fallback'`, in call order. */
  events: string[];
}

/** Starts a run of `preset` on the public host, and waits for its layer to mount. */
async function play(
  preset: SnapshotPreset,
  o: { direction?: 1 | -1; progress?: ProgressSource } = {},
): Promise<Played> {
  const fx = mount();
  const image = capture(RECT, PIXEL_RATIO);
  const target: FakeTarget = { ...createFakeTarget({ rect: RECT }) };
  target.capture = () => Promise.resolve(image);
  const events: string[] = [];
  fx.run(target, preset, {
    direction: o.direction ?? -1,
    press: null,
    progress: o.progress,
    onHandoff: () => events.push('handoff'),
    onEnd: (finished) => events.push(`end:${finished}`),
    onFallback: () => events.push('fallback'),
  });
  await settle();
  return { target, image, events };
}

/** One UI frame at `seconds` on the frame clock. */
const frame = (seconds: number): void => {
  act(() => {
    reanimated.frame(seconds * 1000);
  });
};

/** A prop of the latest node of one kind, evaluated now. */
const propOf = <T,>(props: Record<string, unknown> | null, name: string): T => {
  if (props === null) throw new Error(`nothing was rendered to read ${name} from`);
  const value = props[name];
  return (
    typeof value === 'object' && value !== null && 'value' in value ? value.value : value
  ) as T;
};
const uniforms = (): Uniforms => propOf<Uniforms>(skia.shader.props, 'uniforms');

/** The offset a list of `translateX` and `translateY` transforms adds up to. */
const offsetOf = (transform: Record<string, number>[]): { x: number; y: number } => {
  const at = { x: 0, y: 0 };
  for (const step of transform) {
    at.x += step.translateX ?? 0;
    at.y += step.translateY ?? 0;
  }
  return at;
};

describe('the uniforms of a shader effect', () => {
  test('are given by name in declaration order: u_progress, u_tint, u_size, u_gain', async () => {
    const preset = shaderEffect({
      sksl: TINT_SKSL,
      // Listed in another order than the SkSL declares them.
      uniforms: { u_gain: 2, u_tint: [1, 0, 0, 1] },
    });
    await play(preset);
    frame(0);

    const given = uniforms();
    expect(Object.keys(given)).toEqual(['u_progress', 'u_tint', 'u_size', 'u_gain']);
    expect(given).toEqual({
      u_progress: 0,
      u_tint: [1, 0, 0, 1],
      u_size: [RECT.width, RECT.height],
      u_gain: 2,
    });
  });

  test('with only a tint: u_progress, u_size and u_tint, as the SkSL declares them', async () => {
    const sksl = `uniform shader image; uniform float u_progress; uniform float2 u_size;
uniform half4 u_tint; half4 main(float2 xy) { return image.eval(xy) * u_tint; }`;
    await play(shaderEffect({ sksl, uniforms: { u_tint: [1, 0, 0, 1] } }));
    frame(0);

    expect(Object.keys(uniforms())).toEqual(['u_progress', 'u_size', 'u_tint']);
    expect(uniforms()).toEqual({
      u_progress: 0,
      u_size: [RECT.width, RECT.height],
      u_tint: [1, 0, 0, 1],
    });
  });

  test('the layout packs the same order into floats', () => {
    const preset = shaderEffect({
      sksl: TINT_SKSL,
      uniforms: { u_gain: 2, u_tint: [1, 0, 0, 1] },
    });
    const { layout } = compileCustomShader(preset);
    expect(layout.names).toEqual(['u_progress', 'u_tint', 'u_size', 'u_gain']);
    expect(layout.sizes).toEqual([1, 4, 2, 1]);
    expect([...layout.floats]).toEqual([0, 1, 0, 0, 1, 0, 0, 2]);
    expect(layout.progressAt).toBe(0);
    expect(layout.sizeAt).toBe(5);
  });

  test('a matrix takes its columns times its rows, and moves the uniforms after it', async () => {
    const sksl = `uniform shader image; uniform float u_progress; uniform float3x3 u_warp;
uniform float2 u_size; uniform float u_gain;
half4 main(float2 xy) { return image.eval((u_warp * float3(xy, 1.0)).xy) * half(u_gain); }`;
    const warp = [1, 0, 0, 0, 1, 0, 5, 6, 1];
    const preset = shaderEffect({ sksl, uniforms: { u_warp: warp, u_gain: 2 } });

    const { layout } = compileCustomShader(preset);
    expect(layout.names).toEqual(['u_progress', 'u_warp', 'u_size', 'u_gain']);
    expect(layout.sizes).toEqual([1, 9, 2, 1]);
    expect([...layout.floats]).toEqual([0, 1, 0, 0, 0, 1, 0, 5, 6, 1, 0, 0, 2]);
    expect(layout.progressAt).toBe(0);
    expect(layout.sizeAt).toBe(10);

    const { events } = await play(preset);
    frame(0);
    expect(events).toEqual(['handoff']);
    expect(uniforms()).toEqual({
      u_progress: 0,
      u_warp: warp,
      u_size: [RECT.width, RECT.height],
      u_gain: 2,
    });
  });

  test('an array takes a float per element, and moves the uniforms after it', async () => {
    const sksl = `uniform shader image; uniform float u_progress; uniform float u_stops[4];
uniform float2 u_size; uniform float2 u_points[2];
half4 main(float2 xy) { return image.eval(xy + u_points[1]) * half(u_stops[3]); }`;
    const preset = shaderEffect({
      sksl,
      uniforms: { u_stops: [0.1, 0.2, 0.3, 0.4], u_points: [5, 6, 7, 8] },
    });

    const { layout } = compileCustomShader(preset);
    expect(layout.names).toEqual(['u_progress', 'u_stops', 'u_size', 'u_points']);
    expect(layout.sizes).toEqual([1, 4, 2, 4]);
    expect(layout.floats).toEqual(new Float32Array([0, 0.1, 0.2, 0.3, 0.4, 0, 0, 5, 6, 7, 8]));
    expect(layout.progressAt).toBe(0);
    expect(layout.sizeAt).toBe(5);

    const { events } = await play(preset);
    frame(0);
    expect(events).toEqual(['handoff']);
    expect(uniforms().u_size).toEqual([RECT.width, RECT.height]);
    expect(uniforms().u_points).toEqual([5, 6, 7, 8]);
  });
});

describe('the shader effect layer', () => {
  test('compiles the SkSL once per preset, and fills its rect through <Shader>', async () => {
    const preset = shaderEffect({ sksl: PLAIN_SKSL });
    await play(preset);
    frame(0);
    await play(preset);
    frame(1);

    expect(skia.effects).toEqual([PLAIN_SKSL]);
    expect(skia.rect.mounts).toBe(2);
    expect(skia.shader.mounts).toBe(2);
    expect(propOf<unknown>(skia.shader.props, 'source')).toEqual({ source: PLAIN_SKSL });
    expect(skia.runtimeShader.mounts).toBe(0);
    expect(warn).not.toHaveBeenCalled();
  });

  test("the shader measures from the element's corner, over a rect grown by spread", async () => {
    await play(shaderEffect({ sksl: PLAIN_SKSL, spread: 30 }));
    frame(0);

    const corner = offsetOf(propOf<Record<string, number>[]>(skia.group.props, 'transform'));
    expect(corner).toEqual({ x: RECT.x, y: RECT.y });
    expect(propOf<number>(skia.rect.props, 'x')).toBe(-30);
    expect(propOf<number>(skia.rect.props, 'y')).toBe(-30);
    expect(propOf<number>(skia.rect.props, 'width')).toBe(RECT.width + 60);
    expect(propOf<number>(skia.rect.props, 'height')).toBe(RECT.height + 60);
  });

  test('samples the capture where the element is in it, and nothing beyond it', async () => {
    const { image } = await play(shaderEffect({ sksl: PLAIN_SKSL }));
    frame(0);

    expect(skia.imageShader.mounts).toBe(1);
    expect(propOf<unknown>(skia.imageShader.props, 'image')).toBe(image.handle);
    expect(propOf<string>(skia.imageShader.props, 'tx')).toBe('decal');
    expect(propOf<string>(skia.imageShader.props, 'ty')).toBe('decal');
    expect(propOf<unknown>(skia.imageShader.props, 'transform')).toEqual([
      { translateX: -PADDING },
      { translateY: -PADDING },
      { scale: 1 / PIXEL_RATIO },
    ]);
  });

  test('u_progress follows the timing, in the same uniforms object every frame', async () => {
    await play(shaderEffect({ sksl: PLAIN_SKSL, duration: 2, easing: 'easeInQuad' }));
    frame(5);
    expect(uniforms().u_progress).toBe(0);
    frame(6);
    const second = uniforms();
    expect(second.u_progress as number).toBeCloseTo(0.25, 3);
    frame(6.5);
    expect(uniforms()).toBe(second);
    expect(second.u_progress as number).toBeCloseTo(0.5625, 3);
  });

  test('hands off on its first frame, and ends when the preset has run', async () => {
    const { events, target } = await play(shaderEffect({ sksl: PLAIN_SKSL, duration: 1 }));
    expect(events).toEqual([]);

    frame(3);
    expect(events).toEqual(['handoff']);
    expect(target.hidden.value).toBe(1);

    frame(3.99);
    expect(events).toEqual(['handoff']);

    frame(4);
    expect(events).toEqual(['handoff', 'end:true']);
    expect(target.hidden.value).toBe(1);
    expect(skia.rect.unmounts).toBe(1);
  });

  test('follows an external progress, and has no end of its own', async () => {
    const progress = { value: 0 };
    const { events } = await play(shaderEffect({ sksl: PLAIN_SKSL }), { progress });
    frame(0);
    frame(60);
    expect(uniforms().u_progress).toBe(0);
    progress.value = 0.5;
    frame(61);
    expect(uniforms().u_progress as number).toBeCloseTo(0.5, 5);
    expect(events).toEqual(['handoff']);
  });

  test('an enter starts at u_progress 1, ends at 0 and reveals the element', async () => {
    const { events, target } = await play(shaderEffect({ sksl: PLAIN_SKSL, duration: 1 }), {
      direction: 1,
    });
    frame(0);
    expect(uniforms().u_progress).toBe(1);
    expect(target.hidden.value).toBe(1);
    frame(0.75);
    expect(uniforms().u_progress as number).toBeCloseTo(0.25, 5);
    frame(1);
    expect(target.hidden.value).toBe(0);
    expect(events).toEqual(['handoff', 'end:true']);
  });

  test('claims no pool sprite, and draws nothing for another preset', () => {
    const preset = shaderEffect({ sksl: PLAIN_SKSL });
    const image = capture(RECT, PIXEL_RATIO);
    expect(customShaderEffect(preset)?.sprites(preset, RECT, image)).toBe(0);
    expect(customShaderEffect(dust())).toBeNull();
  });
});

describe('SkSL that breaks the contract', () => {
  test('missing u_progress: the contract error is thrown on the first run, and the fallback plays', async () => {
    const preset = shaderEffect({ sksl: NO_PROGRESS_SKSL });
    // Making the preset compiles nothing.
    expect(skia.effects).toEqual([]);

    const { events, target } = await play(preset);
    expect(skia.effects).toEqual([NO_PROGRESS_SKSL]);
    expect(events).toEqual(['fallback']);
    expect(target.hidden.value).toBe(0);
    expect(skia.rect.mounts).toBe(0);
    expect(skia.shader.mounts).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain(
      'ui-fx: shaderEffect SkSL failed: it has to declare "uniform float u_progress"',
    );

    expect(() => compileCustomShader(preset)).toThrow(RangeError);
    expect(() => compileCustomShader(preset)).toThrow(
      'ui-fx: shaderEffect SkSL failed: it has to declare "uniform float u_progress"',
    );
  });

  test('a later run of the same preset falls back again, without compiling or warning again', async () => {
    const sksl = `${NO_PROGRESS_SKSL} // a later run`;
    const preset = shaderEffect({ sksl });
    await play(preset);
    const { events } = await play(preset);

    expect(events).toEqual(['fallback']);
    expect(skia.effects).toEqual([sksl]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('a preset made anew for each run is compiled and warned of once', async () => {
    const sksl = `${NO_PROGRESS_SKSL} // inline`;
    const first = await play(shaderEffect({ sksl }));
    const second = await play(shaderEffect({ sksl }));

    expect(first.events).toEqual(['fallback']);
    expect(second.events).toEqual(['fallback']);
    expect(skia.effects).toEqual([sksl]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('two presets of one SkSL compile it once, and keep their own uniform values', () => {
    const sksl = `${TINT_SKSL} // shared`;
    const red = compileCustomShader(
      shaderEffect({ sksl, uniforms: { u_gain: 2, u_tint: [1, 0, 0, 1] } }),
    );
    const green = compileCustomShader(
      shaderEffect({ sksl, uniforms: { u_gain: 3, u_tint: [0, 1, 0, 1] } }),
    );

    expect(skia.effects).toEqual([sksl]);
    expect(green.source).toBe(red.source);
    expect([...red.layout.floats]).toEqual([0, 1, 0, 0, 1, 0, 0, 2]);
    expect([...green.layout.floats]).toEqual([0, 0, 1, 0, 1, 0, 0, 3]);
  });

  test.each<[string, string, Record<string, number[]>, string]>([
    [
      'an integer uniform',
      `${PLAIN_SKSL} uniform int u_steps;`,
      { u_steps: [3] },
      'uniform u_steps is an integer, and only float uniforms can be set',
    ],
    [
      'no image child',
      'uniform float u_progress; uniform float2 u_size; half4 main(float2 xy) { return half4(0); }',
      {},
      'it has to declare "uniform shader image"',
    ],
    [
      'no u_size',
      'uniform shader image; uniform float u_progress; half4 main(float2 xy) { return image.eval(xy); }',
      {},
      'it has to declare "uniform float2 u_size"',
    ],
    [
      'u_size of the wrong type',
      'uniform shader image; uniform float u_progress; uniform float u_size; half4 main(float2 xy) { return image.eval(xy); }',
      {},
      'it has to declare "uniform float2 u_size"',
    ],
    [
      'a uniform without a value',
      `${PLAIN_SKSL} uniform half4 u_tint;`,
      {},
      'uniform u_tint has no value in uniforms',
    ],
    [
      'a value of the wrong length',
      `${PLAIN_SKSL} uniform half4 u_tint;`,
      { u_tint: [1, 0, 0] },
      'uniform u_tint takes 4 numbers, got 3',
    ],
    [
      'a list for a float',
      `${PLAIN_SKSL} uniform float u_gain;`,
      { u_gain: [1, 2] },
      'uniform u_gain takes 1 number, got 2',
    ],
  ])('%s throws the contract error', (_name, sksl, values, text) => {
    const preset = shaderEffect({ sksl, uniforms: values });
    expect(() => compileCustomShader(preset)).toThrow(RangeError);
    expect(() => compileCustomShader(preset)).toThrow(`ui-fx: shaderEffect SkSL failed: ${text}`);
  });

  test('SkSL that does not compile throws with the compiler error, and falls back', async () => {
    skia.failEffect = true;
    const preset = shaderEffect({ sksl: PLAIN_SKSL });
    const { events } = await play(preset);

    expect(events).toEqual(['fallback']);
    expect(() => compileCustomShader(preset)).toThrow(
      new RangeError('ui-fx: shaderEffect SkSL failed: mock-skia: the SkSL did not compile'),
    );
    expect(skia.effects).toEqual([PLAIN_SKSL]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('a compiler that answers null, and throws nothing, falls back the same way', async () => {
    skia.failEffect = 'null';
    const preset = shaderEffect({ sksl: PLAIN_SKSL });
    const { events } = await play(preset);

    expect(events).toEqual(['fallback']);
    expect(skia.shader.mounts).toBe(0);
    expect(() => compileCustomShader(preset)).toThrow(
      new RangeError('ui-fx: shaderEffect SkSL failed: the shader did not compile'),
    );
    expect(skia.effects).toEqual([PLAIN_SKSL]);
    expect(warn.mock.calls).toEqual([
      ['ui-fx: shaderEffect SkSL failed: the shader did not compile. Playing the live fallback.'],
    ]);
  });
});
