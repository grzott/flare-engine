import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { directionInto } from '../../../src/core/conventions';
import { emerge, presetDuration, type SnapshotPreset } from '../../../src/core/presets';
import { EMERGE_SKSL, EMERGE_UNIFORMS } from '../../../src/core/sksl';
import { installDom } from '../../support/dom';
import { installReanimatedMock } from '../../support/mock-reanimated';
import { installRnMock } from '../../support/mock-rn';
import { installSkiaMock } from '../../support/mock-skia';
import {
  atlasProp,
  cancelThenLateFrame,
  displayMode,
  drawn,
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
let { emergeEffect } = await import('../../../src/fx/native/layers/emerge');

type Uniforms = Record<(typeof EMERGE_UNIFORMS)[number], number | number[]>;

beforeEach(async () => {
  // The layer keeps its compiled shader for the life of the process, so each test takes a new
  // one: it has compiled nothing, whatever ran before.
  ({ FlareFxHost, NativeFxHost } = await freshHost('fx/native/layers/emerge'));
  ({ emergeEffect } = await import('../../../src/fx/native/layers/emerge'));
  skia.reset();
  reanimated.reset();
});

afterEach(unmountAll);

/** Starts a run of `preset` on a new public host, and waits for its layer to mount. */
const play = (preset: SnapshotPreset, o: PlayOptions = {}): Promise<Played> =>
  playOn(mountHost(<FlareFxHost />).fx, preset, o);

const uniforms = (): Uniforms => propOf<Uniforms>(skia.shader.props, 'uniforms');
const shader = (o: Parameters<typeof emerge>[0] = {}) => emerge({ ...o, variant: 'shader' });

describe('SkSL that does not compile', () => {
  test.each(['throw', 'null'] as const)(
    'plays the live fallback, and mounts nothing: the compiler answers with a %s',
    async (failure) => {
      skia.failEffect = failure;
      const { events, target } = await play(shader());

      expect(skia.effects).toEqual([EMERGE_SKSL]);
      expect(events).toEqual(['fallback']);
      expect(target.hidden.value).toBe(0);
      expect(skia.rect.mounts).toBe(0);
      expect(skia.shader.mounts).toBe(0);
      // No other effect stands in for it.
      expect(skia.vertices.mounts).toBe(0);
    },
  );
});

describe('the shader emerge layer', () => {
  test('compiles EMERGE_SKSL, and fills its rect through <Shader>', async () => {
    await play(shader());
    frame(0);

    expect(skia.effects).toEqual([EMERGE_SKSL]);
    expect(skia.rect.mounts).toBe(1);
    expect(skia.shader.mounts).toBe(1);
    expect(propOf<unknown>(skia.shader.props, 'source')).toEqual({ source: EMERGE_SKSL });
  });

  test('never mounts the RuntimeShader image filter', async () => {
    const preset = shader({ shadow: { length: 40 } });
    await play(preset);
    frame(0);
    frame(0.2);
    frame(presetDuration(preset));

    expect(skia.runtimeShader.mounts).toBe(0);
    expect(skia.runtimeShader.props).toBeNull();
  });

  test("the rect is around the element's corner, out to the padding, the way and the shadow", async () => {
    await play(shader({ distance: 10, shadow: { blur: 5, length: 20 } }));
    frame(0);

    // The padding, and past it the 10 pixels of the way, the 20 of the shadow and half its blur.
    const reach = PADDING + 33;
    // The shader measures from the element's corner, so the group moves the origin there.
    const corner = offsetOf(propOf<Record<string, number>[]>(skia.group.props, 'transform'));
    expect(corner).toEqual({ x: RECT.x, y: RECT.y });
    expect(propOf<number>(skia.rect.props, 'x')).toBe(-reach);
    expect(propOf<number>(skia.rect.props, 'y')).toBe(-reach);
    expect(propOf<number>(skia.rect.props, 'width')).toBe(RECT.width + 2 * reach);
    expect(propOf<number>(skia.rect.props, 'height')).toBe(RECT.height + 2 * reach);
  });

  test('gives the shader every uniform of EMERGE_UNIFORMS, by name', async () => {
    const preset = shader({
      angle: 37,
      softness: 0.25,
      falloff: 'exp',
      distance: 16,
      shadow: { color: '#ff0000', opacity: 0.5, lag: 0.125, blur: 6, length: 100 },
      sheen: { width: 0.25, intensity: 0.75, color: '#00ff00', delay: 0.0625 },
    });
    await play(preset, { direction: 1 });
    frame(0);

    const given = uniforms();
    expect(Object.keys(given)).toEqual([...EMERGE_UNIFORMS]);
    const dir = directionInto(37, { x: 0, y: 0 });
    const [dx, dy] = given.u_dir as number[];
    expect(dx).toBeCloseTo(dir.x, 6);
    expect(dy).toBeCloseTo(dir.y, 6);
    expect(given).toMatchObject({
      u_progress: 0,
      u_softness: 0.25,
      u_falloff: 2,
      u_distance: 16,
      u_shadowColor: [1, 0, 0, 1],
      u_shadowOpacity: 0.5,
      u_shadowLag: 0.125,
      u_shadowBlur: 6,
      // The long shadow's tap count is capped.
      u_longShadow: [100, 24],
      u_sheenWidth: 0.25,
      u_sheenIntensity: 0.75,
      u_sheenColor: [0, 1, 0, 1],
      u_sheenDelay: 0.0625,
      u_size: [RECT.width, RECT.height],
    });
  });

  test('samples the capture where the element is in it, and nothing beyond it', async () => {
    const { image } = await play(shader());
    frame(0);

    expect(skia.imageShader.mounts).toBe(1);
    expect(propOf<unknown>(skia.imageShader.props, 'image')).toBe(image.handle);
    expect(propOf<string>(skia.imageShader.props, 'tx')).toBe('decal');
    expect(propOf<string>(skia.imageShader.props, 'ty')).toBe('decal');
    // Image pixels to layout pixels from the element's corner: scaled down, then moved back by
    // the padding.
    expect(propOf<unknown>(skia.imageShader.props, 'transform')).toEqual([
      { translateX: -PADDING },
      { translateY: -PADDING },
      { scale: 1 / PIXEL_RATIO },
    ]);
  });

  test('an enter comes out: u_progress runs from 0 to 1, and the element is revealed', async () => {
    const preset = shader({ duration: 2, easing: 'linear' });
    const { events, target } = await play(preset, { direction: 1 });
    frame(5);
    expect(events).toEqual(['handoff']);
    expect(target.hidden.value).toBe(1);
    expect(uniforms().u_progress).toBe(0);
    frame(5.5);
    expect(uniforms().u_progress as number).toBeCloseTo(0.25, 5);
    frame(6.5);
    expect(uniforms().u_progress as number).toBeCloseTo(0.75, 5);
    expect(target.hidden.value).toBe(1);

    frame(7);
    expect(uniforms().u_progress).toBe(1);
    expect(target.hidden.value).toBe(0);
    expect(events).toEqual(['handoff', 'end:true']);
  });

  test('a cancelled enter does not show the element on a frame that runs after the exit hid it', async () => {
    const played = await play(shader({ duration: 2, easing: 'linear' }), { direction: 1 });
    frame(0);
    expect(played.events).toEqual(['handoff']);

    // The late frame is the one the enter would have ended on.
    expect(cancelThenLateFrame(played, 60, true)).toBe(true);
    expect(played.target.hidden.value).toBe(1);
    expect(played.events).toEqual(['handoff', 'end:false']);
  });

  test('a cancelled enter does not hide the element on a first frame that runs late', async () => {
    const played = await play(shader({ duration: 2, easing: 'linear' }), { direction: 1 });

    expect(cancelThenLateFrame(played, 0, false)).toBe(true);
    expect(played.target.hidden.value).toBe(0);
    expect(played.events).toEqual(['end:false']);
  });

  test('an exit sinks back: u_progress runs from 1 to 0, and the element stays hidden', async () => {
    const preset = shader({ duration: 2, easing: 'linear' });
    const { events, target } = await play(preset);
    frame(5);
    expect(uniforms().u_progress).toBe(1);
    frame(5.5);
    expect(uniforms().u_progress as number).toBeCloseTo(0.75, 5);

    frame(7);
    expect(uniforms().u_progress).toBe(0);
    expect(target.hidden.value).toBe(1);
    expect(events).toEqual(['handoff', 'end:true']);
    expect(skia.rect.unmounts).toBe(1);
  });

  test('follows the easing of the preset, after its delay', async () => {
    await play(shader({ delay: 0.5, duration: 1, easing: 'easeInQuad' }), { direction: 1 });
    frame(0);
    frame(0.5);
    expect(uniforms().u_progress).toBe(0);
    frame(1);
    expect(uniforms().u_progress as number).toBeCloseTo(0.25, 3);
  });

  test('rewrites the same uniforms on frames 2 and 3', async () => {
    await play(shader({ duration: 1, easing: 'linear' }), { direction: 1 });
    frame(0);
    frame(0.1);
    const second = uniforms();
    frame(0.2);
    expect(uniforms()).toBe(second);
    expect(second.u_progress as number).toBeCloseTo(0.2, 5);
  });

  test('follows an external progress, and has no end of its own', async () => {
    const progress = { value: 0 };
    const { events } = await play(shader({ easing: 'linear' }), { direction: 1, progress });
    frame(0);
    frame(60);
    expect(uniforms().u_progress).toBe(0);

    progress.value = 0.5;
    frame(61);
    expect(uniforms().u_progress as number).toBeCloseTo(0.5, 5);

    progress.value = 1;
    frame(62);
    expect(uniforms().u_progress).toBe(1);
    expect(events).toEqual(['handoff']);
  });

  test('a frame after the last one does not call onDone a second time', async () => {
    const { effects, reported } = withheldDone(emergeEffect());
    const preset = shader({ duration: 1 });
    await playOn(mountHost(<NativeFxHost effects={effects} />).fx, preset);
    frame(0);
    frame(presetDuration(preset) - 0.01);
    expect(reported).toEqual([]);
    frame(presetDuration(preset));
    expect(reported).toEqual([true]);

    frame(presetDuration(preset) + 1);
    expect(reported).toEqual([true]);
  });

  test('it claims no pool sprite', async () => {
    const preset = shader();
    const { image } = await play(preset);
    frame(0);
    frame(0.2);

    expect(emergeEffect()?.sprites(preset, RECT, image)).toBe(0);
    expect(drawn()).toBe(0);
    expect(atlasProp<unknown>('image')).toBeNull();
  });
});
