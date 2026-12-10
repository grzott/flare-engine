import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { act } from 'react';
import { shaderEffect } from '../../../src/core/custom';
import type { RectLike } from '../../../src/core/placement';
import { disintegrate, dust, iris, type SnapshotPreset, shatter } from '../../../src/core/presets';
import {
  IRIS_SKSL,
  IRIS_UNIFORM_FLOATS,
  IRIS_UNIFORM_SIZES,
  IRIS_UNIFORMS,
  packIrisUniformsInto,
} from '../../../src/core/sksl';
import type { FxImage, FxRun, FxRuntime, ProgressSource } from '../../../src/runtime/contracts';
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

spyOn(console, 'warn').mockImplementation(() => {});

// Loaded after the mocks, so neither module reaches the real Reanimated or Skia.
let { FlareFxHost } = await import('../../../src/fx/native/host');
let { irisEffect } = await import('../../../src/fx/native/layers/iris');

type Uniforms = Record<(typeof IRIS_UNIFORMS)[number], number | number[]>;

const RECT = { x: 10, y: 20, width: 100, height: 40 };
const PADDING = 8;
const PIXEL_RATIO = 2;

const rendered: Rendered[] = [];

beforeEach(async () => {
  // The layer keeps its compiled shader for the life of the process, so each test takes a new
  // one: it has compiled nothing, whatever ran before.
  ({ FlareFxHost } = await freshHost('fx/native/layers/iris'));
  ({ irisEffect } = await import('../../../src/fx/native/layers/iris'));
  skia.reset();
  reanimated.reset();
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
  run: FxRun;
  /** `'handoff'`, `'end:true'`, `'end:false'` and `'fallback'`, in call order. */
  events: string[];
}

/** Starts a run of `preset` on the public host, and waits for its layer to mount. */
async function play(
  preset: SnapshotPreset,
  o: {
    direction?: 1 | -1;
    progress?: ProgressSource;
    press?: { x: number; y: number };
    swap?: boolean;
  } = {},
): Promise<Played> {
  const fx = mount();
  const image = capture(RECT, PIXEL_RATIO);
  const target: FakeTarget = { ...createFakeTarget({ rect: RECT }) };
  target.capture = () => Promise.resolve(image);
  const events: string[] = [];
  const run = fx.run(target, preset, {
    direction: o.direction ?? -1,
    press: o.press ?? null,
    progress: o.progress,
    swap: o.swap,
    onHandoff: () => events.push('handoff'),
    onEnd: (finished) => events.push(`end:${finished}`),
    onFallback: () => events.push('fallback'),
  });
  await settle();
  return { target, image, run, events };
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
const progress = (): number => uniforms().u_progress as number;

/** The offset a list of `translateX` and `translateY` transforms adds up to. */
const offsetOf = (transform: Record<string, number>[]): { x: number; y: number } => {
  const at = { x: 0, y: 0 };
  for (const step of transform) {
    at.x += step.translateX ?? 0;
    at.y += step.translateY ?? 0;
  }
  return at;
};

const linear = (o: Parameters<typeof iris>[0] = {}) =>
  iris({ easing: 'linear', duration: 1, ...o });

describe('SkSL that does not compile', () => {
  test('plays the live fallback, and mounts nothing', async () => {
    skia.failEffect = true;
    expect(irisEffect()).toBeNull();
    expect(skia.effects).toEqual([IRIS_SKSL]);
    const { events, target } = await play(iris());

    expect(skia.effects).toContain(IRIS_SKSL);
    expect(events).toEqual(['fallback']);
    expect(target.hidden.value).toBe(0);
    expect(skia.rect.mounts).toBe(0);
    expect(skia.shader.mounts).toBe(0);
  });
});

describe('the iris layer', () => {
  test('compiles IRIS_SKSL, and fills its rect through <Shader>, never RuntimeShader', async () => {
    await play(iris());
    frame(0);

    expect(skia.effects).toEqual([IRIS_SKSL]);
    expect(skia.rect.mounts).toBe(1);
    expect(skia.shader.mounts).toBe(1);
    expect(propOf<unknown>(skia.shader.props, 'source')).toEqual({ source: IRIS_SKSL });
    expect(skia.runtimeShader.mounts).toBe(0);
    expect(skia.atlas.mounts).toBe(1);
  });

  test('a later run draws with the shader the first one compiled', async () => {
    await play(iris());
    frame(0);
    await play(iris());
    frame(1);

    expect(skia.effects).toEqual([IRIS_SKSL]);
    expect(skia.shader.mounts).toBe(2);
  });

  test('the rect is the whole capture, with the shader measuring from its corner', async () => {
    await play(iris());
    frame(0);

    const corner = offsetOf(propOf<Record<string, number>[]>(skia.group.props, 'transform'));
    expect(corner).toEqual({ x: RECT.x - PADDING, y: RECT.y - PADDING });
    expect(propOf<number>(skia.rect.props, 'x')).toBe(0);
    expect(propOf<number>(skia.rect.props, 'y')).toBe(0);
    expect(propOf<number>(skia.rect.props, 'width')).toBe(RECT.width + 2 * PADDING);
    expect(propOf<number>(skia.rect.props, 'height')).toBe(RECT.height + 2 * PADDING);
  });

  test('samples the capture in layout pixels, and nothing beyond it', async () => {
    const { image } = await play(iris());
    frame(0);

    expect(skia.imageShader.mounts).toBe(1);
    expect(propOf<unknown>(skia.imageShader.props, 'image')).toBe(image.handle);
    expect(propOf<string>(skia.imageShader.props, 'tx')).toBe('decal');
    expect(propOf<string>(skia.imageShader.props, 'ty')).toBe('decal');
    expect(propOf<unknown>(skia.imageShader.props, 'transform')).toEqual([
      { scale: 1 / PIXEL_RATIO },
    ]);
  });

  test('gives the shader every uniform of IRIS_UNIFORMS, by name', async () => {
    const preset = linear({ feather: 4, shape: 'diamond', ring: { width: 3, color: '#ff0000' } });
    const press = { x: 30, y: 10 };
    await play(preset, { press, direction: 1 });
    frame(0);

    const given = uniforms();
    expect(Object.keys(given)).toEqual([...IRIS_UNIFORMS]);
    const packed = packIrisUniformsInto(
      preset,
      0,
      RECT.width,
      RECT.height,
      PADDING,
      press,
      false,
      new Float32Array(IRIS_UNIFORM_FLOATS),
    );
    let o = 0;
    for (let i = 0; i < IRIS_UNIFORMS.length; i++) {
      const size = IRIS_UNIFORM_SIZES[i]!;
      const value = given[IRIS_UNIFORMS[i]!];
      const floats = typeof value === 'number' ? [value] : value;
      expect(floats).toEqual([...packed.subarray(o, o + size)]);
      o += size;
    }
    expect(given.u_origin).toEqual([PADDING + 30, PADDING + 10]);
    expect(given.u_shape).toBe(2);
    expect(given.u_ringColor).toEqual([1, 0, 0, 1]);
  });

  test('without a press point the origin is the centre of the element', async () => {
    await play(iris());
    frame(0);
    expect(uniforms().u_origin).toEqual([PADDING + RECT.width / 2, PADDING + RECT.height / 2]);
  });

  test('an exit closes the shape: u_progress runs from 1 to 0, and hides the element', async () => {
    const { events, target } = await play(linear());
    frame(5);
    expect(progress()).toBe(1);
    expect(uniforms().u_hole).toBe(0);
    expect(target.hidden.value).toBe(1);
    expect(events).toEqual(['handoff']);
    frame(5.25);
    expect(progress()).toBeCloseTo(0.75, 5);
    frame(6);
    expect(progress()).toBe(0);
    expect(events).toEqual(['handoff', 'end:true']);
    expect(target.hidden.value).toBe(1);
    expect(skia.rect.unmounts).toBe(1);
  });

  test('an enter opens the shape: u_progress runs from 0 to 1, and shows the element', async () => {
    const { events, target } = await play(linear(), { direction: 1 });
    frame(0);
    expect(progress()).toBe(0);
    expect(target.hidden.value).toBe(1);
    frame(0.25);
    expect(progress()).toBeCloseTo(0.25, 5);
    frame(1);
    expect(progress()).toBe(1);
    expect(target.hidden.value).toBe(0);
    expect(events).toEqual(['handoff', 'end:true']);
  });

  test('follows the easing and the delay of the preset', async () => {
    await play(iris({ easing: 'easeInQuad', duration: 1, delay: 0.5 }), { direction: 1 });
    frame(0);
    frame(0.5);
    expect(progress()).toBe(0);
    frame(1);
    expect(progress()).toBeCloseTo(0.25, 3);
  });

  test('follows an external progress, and does not end on its own', async () => {
    const source = { value: 0.25 };
    const { events } = await play(linear(), { direction: 1, progress: source });
    frame(0);
    expect(progress()).toBeCloseTo(0.25, 5);
    source.value = 0.75;
    frame(10);
    expect(progress()).toBeCloseTo(0.75, 5);
    expect(events).toEqual(['handoff']);
  });

  test('writes nothing after the end', async () => {
    await play(linear());
    frame(0);
    frame(1);
    const given = uniforms();
    given.u_progress = 0.123;
    frame(2);
    expect(uniforms().u_progress).toBe(0.123);
  });
});

describe('an iris swap', () => {
  test('the first frame is the old image at full size, and the handoff follows it', async () => {
    const { events } = await play(linear(), { swap: true });
    expect(events).toEqual([]);
    frame(3);
    // A closed hole: the whole capture shows.
    expect(progress()).toBe(0);
    expect(uniforms().u_hole).toBe(1);
    expect(events).toEqual(['handoff']);
  });

  test('never hides its target', async () => {
    const { run, target, events } = await play(linear(), { swap: true });
    frame(0);
    frame(0.5);
    expect(target.hidden.value).toBe(0);
    act(() => run.resume());
    frame(1);
    frame(2);
    expect(events).toEqual(['handoff', 'end:true']);
    expect(target.hidden.value).toBe(0);
    expect(target.hideSyncs).toBe(0);
  });

  test('holds the hole closed until it is resumed, then opens it over the duration', async () => {
    const { run, events } = await play(linear(), { swap: true });
    frame(0);
    frame(0.4);
    frame(3);
    expect(progress()).toBe(0);
    expect(events).toEqual(['handoff']);

    act(() => run.resume());
    // The clock starts on the last frame that was held.
    frame(3.25);
    expect(progress()).toBeCloseTo(0.25, 5);
    frame(3.5);
    expect(progress()).toBeCloseTo(0.5, 5);
    frame(4);
    expect(progress()).toBe(1);
    expect(events).toEqual(['handoff', 'end:true']);
    expect(skia.rect.unmounts).toBe(1);
  });

  test('a resume is harmless on a run that is no swap', async () => {
    const { run } = await play(linear());
    frame(0);
    act(() => run.resume());
    frame(0.5);
    expect(progress()).toBeCloseTo(0.5, 5);
  });
});

describe('a swap with another snapshot preset', () => {
  test('dust is held at its start until it is resumed, and never hides its target', async () => {
    const { run, target } = await play(dust({ duration: 1, easing: 'linear' }), { swap: true });
    frame(0);
    frame(2);
    expect(progress()).toBe(0);
    expect(target.hidden.value).toBe(0);
    act(() => run.resume());
    frame(2.5);
    expect(progress()).toBeCloseTo(0.5, 5);
    expect(target.hidden.value).toBe(0);
  });

  test('a shader effect is held at its start until it is resumed', async () => {
    const preset = shaderEffect({
      sksl: 'uniform shader image; uniform float u_progress; uniform float2 u_size; half4 main(float2 xy) { return image.eval(xy); }',
      duration: 1,
      easing: 'linear',
    });
    const { run, target } = await play(preset, { swap: true });
    frame(0);
    frame(2);
    expect(progress()).toBe(0);
    act(() => run.resume());
    frame(2.5);
    expect(progress()).toBeCloseTo(0.5, 5);
    expect(target.hidden.value).toBe(0);
  });

  test.each([
    ['shards', shatter()],
    ['grains', disintegrate()],
  ])('%s are held too: the run lasts its length from the resume', async (_name, preset) => {
    const { run, target, events } = await play(preset, { swap: true });
    frame(0);
    // Long past the run's length.
    frame(50);
    expect(events).toEqual(['handoff']);
    act(() => run.resume());
    frame(50.1);
    expect(events).toEqual(['handoff']);
    expect(target.hidden.value).toBe(0);
    frame(60);
    await settle();
    expect(events).toEqual(['handoff', 'end:true']);
  });
});
