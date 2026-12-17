import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act } from 'react';
import { iris, type SnapshotPreset } from '../../../src/core/presets';
import { IRIS_SKSL, IRIS_UNIFORMS } from '../../../src/core/sksl';
import { installDom } from '../../support/dom';
import { installReanimatedMock } from '../../support/mock-reanimated';
import { installRnMock } from '../../support/mock-rn';
import { installSkiaMock } from '../../support/mock-skia';
import {
  cancelThenLateFrame,
  displayMode,
  frame,
  freshHost,
  mountHost,
  offsetOf,
  PADDING,
  PIXEL_RATIO,
  type Played,
  type PlayOptions,
  playOn,
  propOf,
  RECT,
  unmountAll,
  withheldDone,
} from './support';

installDom();
installRnMock();
const reanimated = installReanimatedMock();
const skia = installSkiaMock();
displayMode.install();

// Loaded after the mocks, so neither module reaches the real Reanimated or Skia.
let { FlareFxHost, NativeFxHost } = await import('../../../src/fx/native/host');
let { irisEffect } = await import('../../../src/fx/native/layers/iris');

type Uniforms = Record<(typeof IRIS_UNIFORMS)[number], number | number[]>;

beforeEach(async () => {
  // The layer keeps its compiled shader for the life of the process, so each test takes a new
  // one: it has compiled nothing, whatever ran before.
  ({ FlareFxHost, NativeFxHost } = await freshHost('fx/native/layers/iris'));
  ({ irisEffect } = await import('../../../src/fx/native/layers/iris'));
  skia.reset();
  reanimated.reset();
});

afterEach(unmountAll);

/** Starts a run of `preset` on a new public host, and waits for its layer to mount. */
const play = (preset: SnapshotPreset, o: PlayOptions = {}): Promise<Played> =>
  playOn(mountHost(<FlareFxHost />).fx, preset, o);

const uniforms = (): Uniforms => propOf<Uniforms>(skia.shader.props, 'uniforms');
const progress = (): number => uniforms().u_progress as number;

const linear = (o: Parameters<typeof iris>[0] = {}) =>
  iris({ easing: 'linear', duration: 1, ...o });

describe('SkSL that does not compile', () => {
  test.each(['throw', 'null'] as const)(
    'plays the live fallback, and mounts nothing: the compiler answers with a %s',
    async (failure) => {
      skia.failEffect = failure;
      expect(irisEffect()).toBeNull();
      expect(skia.effects).toEqual([IRIS_SKSL]);
      const { events, target } = await play(iris());

      expect(skia.effects).toContain(IRIS_SKSL);
      expect(events).toEqual(['fallback']);
      expect(target.hidden.value).toBe(0);
      expect(skia.rect.mounts).toBe(0);
      expect(skia.shader.mounts).toBe(0);
    },
  );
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
    await play(preset, { press: { x: 30, y: 10 }, direction: 1 });
    frame(0);

    const given = uniforms();
    expect(Object.keys(given)).toEqual([...IRIS_UNIFORMS]);
    expect(given).toEqual({
      u_progress: 0,
      // The press point, in the capture: the padding is to its left and above it.
      u_origin: [38, 18],
      // A diamond measures |x| + |y|. The 116 by 56 capture's farthest corner from the origin is
      // its bottom right one, 78 to the right and 38 down.
      u_maxR: 116,
      u_feather: 4,
      u_shape: 2,
      u_hole: 0,
      u_ringWidth: 3,
      u_ringColor: [1, 0, 0, 1],
    });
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

  test('a cancelled enter does not show the element on a frame that runs after the exit hid it', async () => {
    const played = await play(linear(), { direction: 1 });
    frame(0);
    expect(played.events).toEqual(['handoff']);

    // The late frame is the one the enter would have ended on.
    expect(cancelThenLateFrame(played, 60, true)).toBe(true);
    expect(played.target.hidden.value).toBe(1);
    expect(played.events).toEqual(['handoff', 'end:false']);
  });

  test('a cancelled enter does not hide the element on a first frame that runs late', async () => {
    const played = await play(linear(), { direction: 1 });

    expect(cancelThenLateFrame(played, 0, false)).toBe(true);
    expect(played.target.hidden.value).toBe(0);
    expect(played.events).toEqual(['end:false']);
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

  test('a frame after the last one does not call onDone a second time', async () => {
    const { effects, reported } = withheldDone(irisEffect());
    await playOn(mountHost(<NativeFxHost effects={effects} />).fx, linear());
    frame(0);
    frame(0.99);
    expect(reported).toEqual([]);
    frame(1);
    expect(reported).toEqual([true]);

    frame(2);
    expect(reported).toEqual([true]);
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
