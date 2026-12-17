import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act } from 'react';
import { directionInto } from '../../../src/core/conventions';
import { dust, presetDuration, type SnapshotPreset } from '../../../src/core/presets';
import { DUST_SKSL, DUST_UNIFORMS } from '../../../src/core/sksl';
import { installDom } from '../../support/dom';
import { installReanimatedMock } from '../../support/mock-reanimated';
import { installRnMock } from '../../support/mock-rn';
import { installSkiaMock } from '../../support/mock-skia';
import {
  atlasProp,
  cancelThenLateFrame,
  colors,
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
  sprites,
  transforms,
  unmountAll,
} from './support';

installDom();
installRnMock();
const reanimated = installReanimatedMock();
const skia = installSkiaMock();
displayMode.install();

// Loaded after the mocks, so neither module reaches the real Reanimated or Skia.
let { FlareFxHost } = await import('../../../src/fx/native/host');
let { dustEffect } = await import('../../../src/fx/native/layers/dust');

type Uniforms = Record<(typeof DUST_UNIFORMS)[number], number | number[]>;

beforeEach(async () => {
  // The layer keeps its compiled shader for the life of the process, so each test takes a new
  // one: it has compiled nothing, whatever ran before.
  ({ FlareFxHost } = await freshHost('fx/native/layers/dust'));
  ({ dustEffect } = await import('../../../src/fx/native/layers/dust'));
  skia.reset();
  reanimated.reset();
});

afterEach(unmountAll);

/** Starts a run of `preset` on a new public host, and waits for its layer to mount. */
const play = (preset: SnapshotPreset, o: PlayOptions = {}): Promise<Played> =>
  playOn(mountHost(<FlareFxHost />).fx, preset, o);

const uniforms = (): Uniforms => propOf<Uniforms>(skia.shader.props, 'uniforms');

describe('SkSL that does not compile', () => {
  test.each(['throw', 'null'] as const)(
    'plays the live fallback, and mounts nothing: the compiler answers with a %s',
    async (failure) => {
      skia.failEffect = failure;
      const { events, target } = await play(dust());

      expect(skia.effects).toEqual([DUST_SKSL]);
      expect(events).toEqual(['fallback']);
      expect(target.hidden.value).toBe(0);
      expect(skia.rect.mounts).toBe(0);
      expect(skia.shader.mounts).toBe(0);
    },
  );
});

describe('the dust layer', () => {
  test('compiles DUST_SKSL, and fills its rect through <Shader>', async () => {
    await play(dust());
    frame(0);

    expect(skia.effects).toEqual([DUST_SKSL]);
    expect(skia.rect.mounts).toBe(1);
    expect(skia.shader.mounts).toBe(1);
    expect(propOf<unknown>(skia.shader.props, 'source')).toEqual({ source: DUST_SKSL });
  });

  test('a later run draws with the shader the first one compiled', async () => {
    await play(dust());
    frame(0);
    await play(dust());
    frame(1);

    expect(skia.effects).toEqual([DUST_SKSL]);
    expect(skia.shader.mounts).toBe(2);
  });

  test('never mounts the RuntimeShader image filter', async () => {
    const preset = dust({ grainsAtFront: 100 });
    await play(preset);
    frame(0);
    frame(0.5);
    frame(presetDuration(preset));

    expect(skia.runtimeShader.mounts).toBe(0);
    expect(skia.runtimeShader.props).toBeNull();
  });

  test("the rect is the element's box grown by spread on every side", async () => {
    const preset = dust({ spread: 30 });
    await play(preset);
    frame(0);

    const corner = offsetOf(propOf<Record<string, number>[]>(skia.group.props, 'transform'));
    const left = corner.x + propOf<number>(skia.rect.props, 'x');
    const top = corner.y + propOf<number>(skia.rect.props, 'y');
    expect(left).toBe(RECT.x - 30);
    expect(top).toBe(RECT.y - 30);
    expect(propOf<number>(skia.rect.props, 'width')).toBe(RECT.width + 60);
    expect(propOf<number>(skia.rect.props, 'height')).toBe(RECT.height + 60);
    // The shader measures from the rect's corner, so the rect starts at the group's origin.
    expect(propOf<number>(skia.rect.props, 'x')).toBe(0);
    expect(propOf<number>(skia.rect.props, 'y')).toBe(0);
  });

  test('gives the shader every uniform of DUST_UNIFORMS, by name', async () => {
    const preset = dust({
      sweepAngle: 37,
      softness: 0.25,
      noiseScale: 12,
      noiseAmount: 0.5,
      edgeWidth: 0.125,
      edgeColor: '#ff0000',
      spread: 32,
      seed: 7,
    });
    await play(preset);
    frame(0);

    const given = uniforms();
    expect(Object.keys(given)).toEqual([...DUST_UNIFORMS]);
    const dir = directionInto(37, { x: 0, y: 0 });
    const [dx, dy] = given.u_dir as number[];
    expect(dx).toBeCloseTo(dir.x, 6);
    expect(dy).toBeCloseTo(dir.y, 6);
    expect(given).toMatchObject({
      u_progress: 0,
      u_softness: 0.25,
      u_noiseScale: 12,
      u_noiseAmount: 0.5,
      u_edgeWidth: 0.125,
      u_edgeColor: [1, 0, 0, 1],
      u_size: [RECT.width, RECT.height],
      u_spread: 32,
      u_seed: 7,
    });
  });

  test('samples the capture where the element is in it, and nothing beyond it', async () => {
    const { image } = await play(dust());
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

  test('u_progress runs from 0 to 1 over the duration', async () => {
    const preset = dust({ duration: 2 });
    await play(preset);
    frame(5);
    expect(uniforms().u_progress).toBe(0);
    frame(5.5);
    expect(uniforms().u_progress as number).toBeCloseTo(0.25, 5);
    frame(6.5);
    expect(uniforms().u_progress as number).toBeCloseTo(0.75, 5);
  });

  test('follows the easing of the preset', async () => {
    await play(dust({ duration: 1, easing: 'easeInQuad' }));
    frame(0);
    frame(0.5);
    expect(uniforms().u_progress as number).toBeCloseTo(0.25, 3);
  });

  test('rewrites the same uniforms on frames 2 and 3', async () => {
    await play(dust());
    frame(0);
    frame(0.1);
    const second = uniforms();
    frame(0.2);
    expect(uniforms()).toBe(second);
    expect(second.u_progress as number).toBeCloseTo(0.2 / 1.2, 5);
  });

  test('hands off on its first frame, and ends when the preset has run', async () => {
    const preset = dust();
    expect(presetDuration(preset)).toBe(1.2);
    const { events, target } = await play(preset);
    expect(events).toEqual([]);
    expect(target.hidden.value).toBe(0);

    frame(3);
    expect(events).toEqual(['handoff']);
    expect(target.hidden.value).toBe(1);

    frame(3 + 1.19);
    expect(events).toEqual(['handoff']);

    frame(3 + 1.2);
    expect(events).toEqual(['handoff', 'end:true']);
    // An exit leaves its element hidden: the element is on its way out.
    expect(target.hidden.value).toBe(1);
    expect(skia.rect.unmounts).toBe(1);

    frame(10);
    expect(events).toEqual(['handoff', 'end:true']);
  });

  test("waits out the preset's delay undissolved", async () => {
    const preset = dust({ delay: 0.5, duration: 1 });
    const { events } = await play(preset);
    frame(0);
    frame(0.5);
    expect(uniforms().u_progress).toBe(0);
    frame(1);
    expect(uniforms().u_progress as number).toBeCloseTo(0.5, 5);

    frame(1.49);
    expect(events).toEqual(['handoff']);
    frame(1.5);
    expect(events).toEqual(['handoff', 'end:true']);
  });

  test('follows an external progress, and has no end of its own', async () => {
    const progress = { value: 0 };
    const { events } = await play(dust(), { progress });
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

  test('without grains it claims no pool sprite', async () => {
    const preset = dust();
    expect(preset.grainsAtFront).toBe(0);
    const { image } = await play(preset);
    frame(0);
    frame(0.5);

    expect(dustEffect()?.sprites(preset, RECT, image)).toBe(0);
    expect(drawn()).toBe(0);
    expect(atlasProp<unknown>('image')).toBeNull();
  });
});

describe('grains at the front', () => {
  test('are claimed from the pool: no layer of their own is mounted', async () => {
    const preset = dust({ grainsAtFront: 200 });
    const { image, events } = await play(preset);
    frame(0);

    const count = dustEffect()?.sprites(preset, RECT, image) ?? 0;
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThanOrEqual(200);
    expect(events).toEqual(['handoff']);
    expect(drawn()).toBe(count);
    expect(atlasProp<unknown>('image')).toBe(image.handle);
    // The pool's one <Atlas>, mounted with the host.
    expect(skia.atlas.mounts).toBe(1);
    expect(skia.vertices.mounts).toBe(0);
    expect(skia.surfaces).toHaveLength(0);
    // The shader rect is the only layer.
    expect(skia.rect.mounts).toBe(1);
  });

  test('each grain is a cell of the capture, at home and unseen until the front reaches it', async () => {
    const preset = dust({ grainsAtFront: 200 });
    const { image } = await play(preset);
    frame(0);

    const count = dustEffect()?.sprites(preset, RECT, image) ?? 0;
    const at = transforms();
    const cut = sprites();
    const tints = colors();
    for (let i = 0; i < count; i++) {
      expect(at[i]!.scos).toBeCloseTo(1 / PIXEL_RATIO, 5);
      expect(at[i]!.ssin).toBeCloseTo(0, 5);
      // The cell's place in the capture is its place on screen.
      expect(at[i]!.tx).toBeCloseTo(RECT.x - PADDING + cut[i]!.x / PIXEL_RATIO, 3);
      expect(at[i]!.ty).toBeCloseTo(RECT.y - PADDING + cut[i]!.y / PIXEL_RATIO, 3);
      expect(cut[i]!.width).toBeGreaterThan(0);
      expect(tints[i]![3]).toBe(0);
    }
    expect(cut[count]).toMatchObject({ width: 0, height: 0 });
  });

  test('a sweep releases them: at angle 90 the leftmost first', async () => {
    const preset = dust({ sweepAngle: 90, grainsAtFront: 200 });
    const { image } = await play(preset);
    frame(0);
    const count = dustEffect()?.sprites(preset, RECT, image) ?? 0;
    const home = transforms().map((t) => ({ ...t }));

    frame(0.6);
    const at = transforms();
    const tints = colors();
    const grains = Array.from({ length: count }, (_, i) => ({
      // Where the cell starts, as a share of the element's width.
      x: (home[i]!.tx - RECT.x) / RECT.width,
      moved: Math.abs(at[i]!.tx - home[i]!.tx) > 1e-3 || Math.abs(at[i]!.ty - home[i]!.ty) > 1e-3,
      alpha: tints[i]![3]!,
    }));
    // A grain lives the last third of the 1.2 s, so the front crosses in 0.8 s and is three
    // quarters of the way over at 0.6 s. A grain is released up to a fifth of the crossing late,
    // so one that starts between 0.55 and 0.75 may be on either side: the bands leave those out.
    const behind = grains.filter((grain) => grain.x < 0.4);
    const ahead = grains.filter((grain) => grain.x > 0.8);
    const held = grains.filter((grain) => !grain.moved);
    expect(behind.length).toBeGreaterThan(0);
    expect(ahead.length).toBeGreaterThan(0);
    expect(behind.every((grain) => grain.moved)).toBe(true);
    expect(ahead.every((grain) => !grain.moved)).toBe(true);
    expect(held.every((grain) => grain.alpha === 0)).toBe(true);
    expect(held.length).toBeLessThan(count);
  });

  test('a released grain is seen, and drifts along the sweep', async () => {
    const preset = dust({ sweepAngle: 90, grainsAtFront: 200 });
    const { image } = await play(preset);
    frame(0);
    const count = dustEffect()?.sprites(preset, RECT, image) ?? 0;
    const home = transforms().map((t) => ({ ...t }));

    frame(0.1);
    const at = transforms();
    const tints = colors();
    let seen = 0;
    let drift = 0;
    for (let i = 0; i < count; i++) {
      if (tints[i]![3]! === 0) continue;
      seen++;
      drift += at[i]!.tx - home[i]!.tx;
    }
    expect(seen).toBeGreaterThan(0);
    // 90° is +x. A grain turns as it flies, so one alone may sit a little left of its home.
    expect(drift / seen).toBeGreaterThan(1);
  });

  test('every grain is gone by the end, and the sprites are free after it', async () => {
    const preset = dust({ grainsAtFront: 200 });
    const { image, events } = await play(preset);
    frame(0);
    const count = dustEffect()?.sprites(preset, RECT, image) ?? 0;

    frame(1.19);
    const tints = colors();
    for (let i = 0; i < count; i++) expect(tints[i]![3]).toBeLessThan(0.2);

    frame(1.2);
    expect(events).toEqual(['handoff', 'end:true']);
    expect(drawn()).toBe(0);
    expect(atlasProp<unknown>('image')).toBeNull();
    for (const tint of colors()) expect([...tint]).toEqual([1, 1, 1, 1]);
    expect(skia.atlas.mounts).toBe(1);
    expect(skia.atlas.unmounts).toBe(0);
  });

  test('grainsAtFront is a budget: at most 3,000 cells, however many are asked for', async () => {
    const preset = dust({ grainsAtFront: 100000 });
    const { image, events } = await play(preset);
    frame(0);

    const count = dustEffect()?.sprites(preset, RECT, image) ?? 0;
    expect(count).toBeGreaterThan(200);
    expect(count).toBeLessThanOrEqual(3000);
    expect(events).toEqual(['handoff']);
    expect(drawn()).toBe(count);
  });
});

describe('a cancelled run with grains at the front', () => {
  test('writes no pool sprite on a frame that runs after the host freed them', async () => {
    const preset = dust({ grainsAtFront: 200 });
    const { run, image, target, events } = await play(preset);
    expect(dustEffect()?.sprites(preset, RECT, image)).toBeGreaterThan(0);

    // The UI thread runs one more frame after the cancel, before React unmounts the layer.
    act(() => {
      expect(run.cancel()).toBe(true);
      reanimated.frame(0);
    });

    expect(events).toEqual(['end:false']);
    for (const at of transforms()) expect(at).toMatchObject({ scos: 0, ssin: 0, tx: 0, ty: 0 });
    for (const cut of sprites()) expect(cut).toMatchObject({ x: 0, y: 0, width: 0, height: 0 });
    for (const tint of colors()) expect([...tint]).toEqual([1, 1, 1, 1]);
    // That frame would have been the run's first: it must not hide the target either.
    expect(target.hidden.value).toBe(0);
  });
});

describe('an enter', () => {
  test('starts dissolved, ends whole and reveals the element', async () => {
    const preset = dust({ duration: 1, grainsAtFront: 100 });
    const { events, target } = await play(preset, { direction: 1 });

    frame(0);
    expect(events).toEqual(['handoff']);
    expect(target.hidden.value).toBe(1);
    expect(uniforms().u_progress).toBe(1);

    frame(0.75);
    expect(uniforms().u_progress as number).toBeCloseTo(0.25, 5);
    expect(target.hidden.value).toBe(1);

    frame(1);
    expect(target.hidden.value).toBe(0);
    expect(events).toEqual(['handoff', 'end:true']);
  });

  test('a cancelled enter does not show the element on a frame that runs after the exit hid it', async () => {
    const played = await play(dust({ duration: 1, grainsAtFront: 100 }), { direction: 1 });
    frame(0);
    expect(played.events).toEqual(['handoff']);

    // The late frame is the one the enter would have ended on.
    expect(cancelThenLateFrame(played, 60, true)).toBe(true);
    expect(played.target.hidden.value).toBe(1);
    expect(played.events).toEqual(['handoff', 'end:false']);
  });
});
