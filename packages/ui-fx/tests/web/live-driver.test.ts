import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineLivePreset } from '../../src/core/custom';
import {
  type CompiledLive,
  compileLive,
  LIVE_POSE_STRIDE,
  sampleLivePosesInto,
} from '../../src/core/live';
import { emerge, fade, flip, press, slide } from '../../src/core/presets';
import { flipReflow } from '../../src/web/flip';
import {
  createWebLiveDriver,
  poseRowsToKeyframes,
  type WebLiveDriver,
} from '../../src/web/live-driver';
import { expectSameNode, flushFrames, installDom } from '../support/dom';
import { installFakeAnimate } from '../support/fake-animate';

installDom();
const waapi = installFakeAnimate();

const compiled = (preset: Parameters<typeof compileLive>[0]): CompiledLive =>
  compileLive(preset, 100, 40, false);

const elements: HTMLElement[] = [];

function mount(): { el: HTMLElement; driver: WebLiveDriver } {
  const el = document.createElement('div');
  document.body.appendChild(el);
  elements.push(el);
  return { el, driver: createWebLiveDriver(el) };
}

/** Lets the promise chain behind `finished` run. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

/** One pose row: tx, ty, rotation, rotateX, rotateY, perspective, scale, opacity, brightness. */
const row = (values: Partial<Record<number, number>>): number[] => {
  const out = [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0];
  for (const [index, value] of Object.entries(values)) out[Number(index)] = value!;
  return out;
};

/** The factor of a `scale(S)` keyframe. The press scale is stored as a Float32, so it is not exact. */
const scaleOf = (frame: Keyframe): number => Number(String(frame.transform).slice(6, -1));

beforeEach(() => {
  waapi.reset();
  supportRegisterProperty(true);
});

afterEach(async () => {
  for (const el of elements.splice(0)) el.remove();
  // Drains any frame a test left requested.
  await flushFrames(1);
});

test('2D rows become translate, rotate and scale keyframes, and opacity-only paint keyframes', () => {
  const rows = new Float32Array([...row({ 0: 48, 1: -8, 2: 90, 6: 0.5, 7: 0.25 }), ...row({})]);
  expect(poseRowsToKeyframes(rows, 2)).toEqual({
    transform: [
      { transform: 'translate(48px, -8px) rotate(90deg) scale(0.5)' },
      { transform: 'translate(0px, 0px) rotate(0deg) scale(1)' },
    ],
    paint: [{ opacity: 0.25 }, { opacity: 1 }],
  });
});

test('only the first count rows are read', () => {
  const rows = new Float32Array([...row({ 0: 1 }), ...row({ 0: 2 }), ...row({ 0: 3 })]);
  const frames = poseRowsToKeyframes(rows, 2);
  expect(frames.transform).toHaveLength(2);
  expect(frames.paint).toHaveLength(2);
});

test('rows that use 3D give every keyframe the same six-function list', () => {
  const rows = new Float32Array([
    ...row({ 3: 90, 5: 800 }),
    ...row({ 4: 45, 5: 800 }),
    ...row({ 5: 800 }),
  ]);
  expect(poseRowsToKeyframes(rows, 3).transform).toEqual([
    {
      transform:
        'perspective(800px) translate(0px, 0px) rotateX(90deg) rotateY(0deg) rotate(0deg) scale(1)',
    },
    {
      transform:
        'perspective(800px) translate(0px, 0px) rotateX(0deg) rotateY(45deg) rotate(0deg) scale(1)',
    },
    {
      transform:
        'perspective(800px) translate(0px, 0px) rotateX(0deg) rotateY(0deg) rotate(0deg) scale(1)',
    },
  ]);
});

test('a 3D row with no perspective is flat, next to one that has a perspective', () => {
  const rows = new Float32Array([...row({ 3: 20 }), ...row({ 3: 10, 5: 800 })]);
  expect(poseRowsToKeyframes(rows, 2).transform).toEqual([
    {
      transform:
        'perspective(100000px) translate(0px, 0px) rotateX(20deg) rotateY(0deg) rotate(0deg) scale(1)',
    },
    {
      transform:
        'perspective(800px) translate(0px, 0px) rotateX(10deg) rotateY(0deg) rotate(0deg) scale(1)',
    },
  ]);
});

test('rows that darken give every paint keyframe a brightness filter', () => {
  const rows = new Float32Array([...row({ 7: 0.5, 8: 0.75 }), ...row({})]);
  expect(poseRowsToKeyframes(rows, 2).paint).toEqual([
    { opacity: 0.5, filter: 'brightness(0.75)' },
    { opacity: 1, filter: 'brightness(1)' },
  ]);
});

test('a live emerge is played with the filter, a fade without it', () => {
  const { driver } = mount();
  driver.play(compiled(emerge({ variant: 'live' })), 1, { onEnd() {} });
  for (const frame of waapi.animations[1]!.keyframes) {
    expect(String(frame.filter)).toMatch(/^brightness\(/);
  }

  driver.play(compiled(fade()), 1, { onEnd() {} });
  for (const frame of waapi.animations[3]!.keyframes) expect('filter' in frame).toBe(false);
});

/** Every `CSS.registerProperty` call. */
const registered: PropertyDefinition[] = [];

/** Gives the page a `CSS.registerProperty`, or takes it away. */
const supportRegisterProperty = (supported: boolean): void => {
  // happy-dom's `CSS` is a getter with no setter, so it is redefined.
  Object.defineProperty(globalThis, 'CSS', {
    configurable: true,
    value: supported
      ? { registerProperty: (rule: PropertyDefinition) => void registered.push(rule) }
      : {},
  });
};

/** A driver with the element that draws its shadow already attached. */
function mountShadowed(): { el: HTMLElement; overlay: HTMLElement; driver: WebLiveDriver } {
  const { el, driver } = mount();
  const overlay = document.createElement('div');
  el.appendChild(overlay);
  // happy-dom drops a gradient whose stops put `var()` inside `calc()`, so what the driver
  // writes to the overlay's style is kept in a plain record instead.
  Object.defineProperty(overlay, 'style', { value: {} });
  driver.setShadow(overlay);
  return { el, overlay, driver };
}

test('--flare-edge is registered once, as a percentage that starts at 0% and is not inherited', () => {
  supportRegisterProperty(true);
  const first = mountShadowed();
  first.driver.play(compiled(emerge()), 1, { onEnd() {} });
  first.driver.play(compiled(emerge()), -1, { onEnd() {} });
  mountShadowed().driver.play(compiled(emerge()), 1, { onEnd() {} });
  // A preset with no shadow registers nothing; by now neither does an emerge.
  mount().driver.play(compiled(fade()), 1, { onEnd() {} });

  expect(registered).toEqual([
    { name: '--flare-edge', syntax: '<percentage>', inherits: false, initialValue: '0%' },
  ]);
});

test('the shadow is a gradient at the angle of the preset, with its edge at var(--flare-edge)', () => {
  supportRegisterProperty(true);
  const { overlay, driver } = mountShadowed();
  driver.play(
    compiled(emerge({ angle: 135, softness: 0.4, shadow: { color: 'navy', opacity: 0.5 } })),
    1,
    { onEnd() {} },
  );
  expect(overlay.style.background).toBe(
    'linear-gradient(135deg, transparent calc(var(--flare-edge) * 1.4 - 100% * 0.4), navy calc(var(--flare-edge) * 1.4))',
  );
  expect(overlay.style.opacity).toBe('0.5');

  driver.play(compiled(emerge({ angle: -30, softness: 0 })), -1, { onEnd() {} });
  expect(overlay.style.background).toContain('linear-gradient(-30deg, ');
});

test('--flare-edge follows the shadow edge of the pose, from 0% to 100% across an enter', () => {
  supportRegisterProperty(true);
  const { overlay, driver } = mountShadowed();
  const c = compiled(emerge({ duration: 0.25 }));
  driver.play(c, 1, { onEnd() {} });

  expect(waapi.animations).toHaveLength(3);
  const shadow = waapi.animations[2]!;
  expectSameNode(shadow.target, overlay);
  expect(shadow.options).toEqual({ duration: 250, fill: 'both', easing: 'linear' });

  const rows = new Float32Array(16 * LIVE_POSE_STRIDE);
  sampleLivePosesInto(c, 1, 60, rows);
  expect(shadow.keyframes).toHaveLength(16);
  shadow.keyframes.forEach((frame, i) => {
    expect(Object.keys(frame).sort()).toEqual(['--flare-edge', 'offset']);
    expect(frame['--flare-edge']).toBe(`${rows[i * LIVE_POSE_STRIDE + 9]! * 100}%`);
  });
  expect(shadow.keyframes[0]!['--flare-edge']).toBe('0%');
  expect(shadow.keyframes[15]!['--flare-edge']).toBe('100%');
  const edges = shadow.keyframes.map((frame) => Number.parseFloat(String(frame['--flare-edge'])));
  for (let i = 1; i < edges.length; i++) expect(edges[i]!).toBeGreaterThan(edges[i - 1]!);
  expect(shadow.keyframes.map((frame) => frame.offset)).toEqual(
    waapi.animations[1]!.keyframes.map((frame) => frame.offset),
  );
});

test('an exit runs --flare-edge back from 100% to 0%', () => {
  supportRegisterProperty(true);
  const { driver } = mountShadowed();
  driver.play(compiled(emerge({ duration: 0.25 })), -1, { onEnd() {} });
  const frames = waapi.animations[2]!.keyframes;
  expect(frames[0]!['--flare-edge']).toBe('100%');
  expect(frames.at(-1)!['--flare-edge']).toBe('0%');
});

test('without CSS.registerProperty the shadow is one colour, and its opacity is animated instead', () => {
  supportRegisterProperty(false);
  const { overlay, driver } = mountShadowed();
  const c = compiled(emerge({ duration: 0.25, shadow: { color: 'navy', opacity: 0.5 } }));
  driver.play(c, 1, { onEnd() {} });

  expect(overlay.style.background).toBe('navy');
  expect(overlay.style.opacity).toBe('');
  const rows = new Float32Array(16 * LIVE_POSE_STRIDE);
  sampleLivePosesInto(c, 1, 60, rows);
  const shadow = waapi.animations[2]!;
  expectSameNode(shadow.target, overlay);
  expect(shadow.keyframes).toHaveLength(16);
  shadow.keyframes.forEach((frame, i) => {
    expect(Object.keys(frame).sort()).toEqual(['offset', 'opacity']);
    expect(frame.opacity).toBe(rows[i * LIVE_POSE_STRIDE + 10]!);
  });
  expect(shadow.keyframes[0]!.opacity).toBe(0.5);
  expect(shadow.keyframes[15]!.opacity).toBe(0);
});

test('a page with no CSS object at all falls back the same way', () => {
  Reflect.deleteProperty(globalThis, 'CSS');
  const { overlay, driver } = mountShadowed();
  driver.play(compiled(emerge()), 1, { onEnd() {} });
  expect(overlay.style.background).toBe('#000');
  expect('opacity' in waapi.animations[2]!.keyframes[0]!).toBe(true);
});

test('a preset with no shadow animates nothing on the overlay, and ends the shadow before it', () => {
  supportRegisterProperty(true);
  const { overlay, driver } = mountShadowed();
  driver.play(compiled(emerge()), 1, { onEnd() {} });
  driver.play(compiled(fade()), -1, { onEnd() {} });
  expect(waapi.animations).toHaveLength(5);
  expect(waapi.animations[2]!.calls).toEqual(['cancel']);
  expect(waapi.liveOn(overlay)).toHaveLength(0);
});

test('an overlay attached after the play starts where the play is, and a removed one is let go', () => {
  supportRegisterProperty(true);
  const { el, driver: typed } = mount();
  const overlay = document.createElement('div');
  el.appendChild(overlay);
  typed.play(compiled(emerge({ duration: 0.25 })), 1, { onEnd() {} });
  expect(waapi.animations).toHaveLength(2);

  waapi.animations[1]!.currentTime = 100;
  typed.reverse();
  typed.setShadow(overlay);
  const shadow = waapi.animations[2]!;
  expectSameNode(shadow.target, overlay);
  expect(shadow.currentTime).toBe(100);
  expect(shadow.playbackRate).toBe(-1);
  expect(shadow.calls).toEqual([]);

  // The same element again changes nothing.
  typed.setShadow(overlay);
  expect(waapi.animations).toHaveLength(3);

  typed.setShadow(null);
  expect(shadow.calls).toEqual(['cancel']);
});

test('the shadow is scrubbed, reversed, held and disposed with the play', async () => {
  supportRegisterProperty(true);
  const scrubbed = mountShadowed();
  const progress = { value: 0.2 };
  scrubbed.driver.play(compiled(emerge({ duration: 0.25 })), 1, { progress, onEnd() {} });
  const followed = waapi.animations[2]!;
  expect(followed.calls).toEqual(['pause']);
  expect(followed.currentTime).toBeCloseTo(50, 9);
  progress.value = 0.6;
  await flushFrames(1);
  expect(followed.currentTime).toBeCloseTo(150, 9);
  scrubbed.driver.dispose();
  expect(followed.calls).toEqual(['pause', 'cancel']);

  waapi.reset();
  const reversed = mountShadowed();
  reversed.driver.play(compiled(emerge()), -1, { onEnd() {} });
  reversed.driver.reverse();
  expect(waapi.animations[2]!.calls).toEqual(['reverse']);

  waapi.reset();
  const held = mountShadowed();
  held.driver.play(compiled(emerge()), -1, { onEnd() {} });
  held.driver.cancel();
  expect(waapi.animations[2]!.calls).toEqual(['pause']);
  // An overlay that arrives after the cancel is held where the play stopped too.
  const late = document.createElement('div');
  held.el.appendChild(late);
  held.driver.setShadow(late);
  expectSameNode(waapi.animations[3]!.target, late);
  expect(waapi.animations[3]!.calls).toEqual(['pause']);
});

test('onEnd waits for the element, not for its shadow', async () => {
  supportRegisterProperty(true);
  const { driver } = mountShadowed();
  const onEnd = mock((_finished: boolean) => {});
  driver.play(compiled(emerge()), 1, { onEnd });
  waapi.animations[0]!.finish();
  waapi.animations[1]!.finish();
  await settle();
  expect(onEnd.mock.calls).toEqual([[true]]);
});

test('an element that is not positioned is, for as long as it has a shadow overlay', () => {
  const { el, driver: typed } = mount();
  const overlay = document.createElement('div');
  el.appendChild(overlay);
  el.style.position = 'static';
  typed.setShadow(overlay);
  expect(el.style.position).toBe('relative');
  typed.setShadow(null);
  expect(el.style.position).toBe('static');

  const placed = mount();
  const placedDriver = placed.driver;
  placed.el.style.position = 'absolute';
  placedDriver.setShadow(overlay);
  expect(placed.el.style.position).toBe('absolute');
  placedDriver.setShadow(null);
  expect(placed.el.style.position).toBe('absolute');
});

test('dispose during a shadow gives the element its own inline position back', () => {
  const { el, driver } = mount();
  const overlay = document.createElement('div');
  el.appendChild(overlay);
  el.style.position = 'static';
  driver.setShadow(overlay);
  expect(el.style.position).toBe('relative');
  driver.dispose();
  expect(el.style.position).toBe('static');

  // The next driver over the same element finds it static again, and restores it itself.
  const next = createWebLiveDriver(el);
  next.setShadow(overlay);
  expect(el.style.position).toBe('relative');
  next.setShadow(null);
  expect(el.style.position).toBe('static');
});

/** The names of the functions in a `transform` value, in order. */
const functionsOf = (frame: Keyframe): string[] =>
  String(frame.transform).match(/[a-zA-Z]+(?=\()/g) ?? [];

test('an entering flip starts at perspective(800px) rotateY(90deg), invisible, and ends flat', () => {
  const { driver } = mount();
  driver.play(compiled(flip()), 1, { onEnd() {} });

  const [transform, paint] = waapi.animations;
  expect(transform!.keyframes).toHaveLength(28);
  expect(transform!.keyframes[0]!.transform).toBe(
    'perspective(800px) translate(0px, 0px) rotateX(0deg) rotateY(90deg) rotate(0deg) scale(1)',
  );
  expect(transform!.keyframes.at(-1)!.transform).toBe(
    'perspective(800px) translate(0px, 0px) rotateX(0deg) rotateY(0deg) rotate(0deg) scale(1)',
  );
  expect(Number(paint!.keyframes[0]!.opacity)).toBeCloseTo(0, 6);
  expect(paint!.keyframes.at(-1)!.opacity).toBe(1);
  for (const frame of paint!.keyframes) expect('filter' in frame).toBe(false);
});

test('every keyframe of a flip has the same function list, in both directions', () => {
  const { driver } = mount();
  const expected = ['perspective', 'translate', 'rotateX', 'rotateY', 'rotate', 'scale'];
  driver.play(compiled(flip()), 1, { onEnd() {} });
  driver.play(compiled(flip({ axis: 'x', angle: -120, perspective: 400 })), -1, { onEnd() {} });

  for (const index of [0, 2]) {
    const frames = waapi.animations[index]!.keyframes;
    expect(frames.length).toBeGreaterThan(2);
    for (const frame of frames) expect(functionsOf(frame)).toEqual(expected);
  }
  const exited = waapi.animations[2]!.keyframes;
  expect(exited[0]!.transform).toBe(
    'perspective(400px) translate(0px, 0px) rotateX(0deg) rotateY(0deg) rotate(0deg) scale(1)',
  );
  expect(exited.at(-1)!.transform).toBe(
    'perspective(400px) translate(0px, 0px) rotateX(-120deg) rotateY(0deg) rotate(0deg) scale(1)',
  );
});

test('a custom live preset is sampled into keyframes like a built-in one', () => {
  const wobble = defineLivePreset('wobble', {
    defaults: { degrees: 5 },
    duration: () => 0.5,
    pack(params, out) {
      out[0] = params.degrees;
      return out.subarray(0, 1);
    },
    pose(t, _direction, _w, _h, params, out) {
      'worklet';
      out.rotationDeg = Math.sin(t * 20) * params[0]!;
    },
  });
  const { driver } = mount();
  driver.play(compiled(wobble()), 1, { onEnd() {} });

  const [transform, paint] = waapi.animations;
  expect(transform!.keyframes).toHaveLength(31);
  expect(transform!.keyframes[0]!.transform).toBe('translate(0px, 0px) rotate(0deg) scale(1)');
  const turns = transform!.keyframes.map((frame) =>
    Number(/rotate\((-?[\d.e-]+)deg\)/.exec(String(frame.transform))![1]),
  );
  expect(turns[15]).toBeCloseTo(Math.sin(10) * 5, 3);
  expect(turns.at(-1)).toBeCloseTo(Math.sin(20) * 5, 3);
  expect(turns.filter((turn) => turn !== 0).length).toBeGreaterThan(25);
  for (const frame of paint!.keyframes) expect(frame.opacity).toBe(1);
});

test('a custom pose that turns about x and sets no perspective has no perspective(0px)', () => {
  const tilt = defineLivePreset('tilt', {
    defaults: {},
    duration: () => 0.25,
    pack: (_params, out) => out.subarray(0, 0),
    pose(t, _direction, _w, _h, _params, out) {
      'worklet';
      out.rotateXDeg = 20 * (1 - t);
    },
  });
  const { driver } = mount();
  driver.play(compiled(tilt()), 1, { onEnd() {} });

  const frames = waapi.animations[0]!.keyframes;
  expect(frames).toHaveLength(16);
  // The viewing distance the native driver draws the same pose at.
  expect(frames[0]!.transform).toBe(
    'perspective(100000px) translate(0px, 0px) rotateX(20deg) rotateY(0deg) rotate(0deg) scale(1)',
  );
  for (const frame of frames) {
    expect(String(frame.transform)).not.toContain('perspective(0px)');
    expect(functionsOf(frame)).toEqual([
      'perspective',
      'translate',
      'rotateX',
      'rotateY',
      'rotate',
      'scale',
    ]);
  }
});

test('play(fade, 1) calls animate twice, with 16 keyframes for 0.25 s at 60 fps', () => {
  const { el, driver } = mount();
  const c = compiled(fade({ duration: 0.25 }));
  driver.play(c, 1, { onEnd() {} });

  expect(waapi.animations).toHaveLength(2);
  const [transform, paint] = waapi.animations;
  expectSameNode(transform!.target, el);
  expectSameNode(paint!.target, el);
  expect(transform!.keyframes).toHaveLength(16);
  expect(paint!.keyframes).toHaveLength(16);
  expect(transform!.options).toEqual({
    duration: 250,
    fill: 'both',
    easing: 'linear',
    composite: 'add',
  });
  expect(paint!.options).toEqual({
    duration: 250,
    fill: 'both',
    easing: 'linear',
    composite: 'replace',
  });

  expect(transform!.keyframes[0]!.transform).toBe('translate(0px, 0px) rotate(0deg) scale(1)');
  expect(paint!.keyframes[0]!.opacity).toBe(0);
  expect(paint!.keyframes[15]!.opacity).toBe(1);
});

test('the keyframes are the sampled poses of the direction played', () => {
  const { driver } = mount();
  const c = compiled(slide({ from: 'right', distance: 48, duration: 0.25 }));
  const rows = new Float32Array(16 * LIVE_POSE_STRIDE);

  driver.play(c, 1, { onEnd() {} });
  sampleLivePosesInto(c, 1, 60, rows);
  expect(waapi.animations[0]!.keyframes.map((frame) => frame.transform)).toEqual(
    poseRowsToKeyframes(rows, 16).transform.map((frame) => frame.transform),
  );
  expect(waapi.animations[0]!.keyframes[0]!.transform).toBe(
    'translate(48px, 0px) rotate(0deg) scale(1)',
  );

  driver.play(c, -1, { onEnd() {} });
  sampleLivePosesInto(c, -1, 60, rows);
  expect(waapi.animations[2]!.keyframes.map((frame) => frame.transform)).toEqual(
    poseRowsToKeyframes(rows, 16).transform.map((frame) => frame.transform),
  );
  expect(waapi.animations[2]!.keyframes[15]!.transform).toBe(
    'translate(48px, 0px) rotate(0deg) scale(1)',
  );
});

test('each keyframe sits at the time its pose was sampled, the last at the end', () => {
  const { driver } = mount();
  // 0.26 s is 15.6 frames: 16 samples a frame apart, then one at the duration.
  driver.play(compiled(fade({ duration: 0.26 })), 1, { onEnd() {} });
  const offsets = waapi.animations[0]!.keyframes.map((frame) => frame.offset);
  expect(offsets).toHaveLength(17);
  expect(offsets[0]).toBe(0);
  expect(offsets[1]!).toBeCloseTo(1 / 60 / 0.26, 9);
  expect(offsets[15]!).toBeCloseTo(15 / 60 / 0.26, 9);
  expect(offsets[16]).toBe(1);
  expect(waapi.animations[1]!.keyframes.map((frame) => frame.offset)).toEqual(offsets);
});

test('onEnd(true) fires after both animations finish, not after one', async () => {
  const { driver } = mount();
  const onEnd = mock((_finished: boolean) => {});
  driver.play(compiled(fade()), 1, { onEnd });

  waapi.animations[0]!.finish();
  await settle();
  expect(onEnd).not.toHaveBeenCalled();

  waapi.animations[1]!.finish();
  await settle();
  expect(onEnd.mock.calls).toEqual([[true]]);
});

test('reverse() calls reverse() on both, and ends the play unfinished', async () => {
  const { driver } = mount();
  const onEnd = mock((_finished: boolean) => {});
  driver.play(compiled(fade()), -1, { onEnd });
  driver.reverse();

  expect(waapi.animations[0]!.calls).toEqual(['reverse']);
  expect(waapi.animations[1]!.calls).toEqual(['reverse']);
  expect(onEnd.mock.calls).toEqual([[false]]);

  // The reversed animations running back to the start report nothing more.
  for (const animation of waapi.animations) animation.finish();
  await settle();
  expect(onEnd).toHaveBeenCalledTimes(1);
});

test('cancel() pauses both, then calls onEnd(false), once', async () => {
  const { driver } = mount();
  const pausedAtEnd: string[][] = [];
  const onEnd = mock((_finished: boolean) => {
    pausedAtEnd.push(...waapi.animations.map((animation) => [...animation.calls]));
  });
  driver.play(compiled(fade()), -1, { onEnd });
  driver.cancel();

  expect(onEnd.mock.calls).toEqual([[false]]);
  expect(pausedAtEnd).toEqual([['pause'], ['pause']]);

  driver.cancel();
  for (const animation of waapi.animations) animation.finish();
  await settle();
  expect(onEnd).toHaveBeenCalledTimes(1);
  expect(waapi.animations[0]!.calls).toEqual(['pause']);
});

test('hidden.value = 1 plus hideSync() sets style.visibility to hidden, and 0 clears it', () => {
  const { el, driver } = mount();
  expect(driver.hidden.value).toBe(0);

  driver.hidden.value = 1;
  expect(el.style.visibility).toBe('');
  driver.hideSync();
  expect(el.style.visibility).toBe('hidden');

  driver.hidden.value = 0;
  driver.hideSync();
  expect(el.style.visibility).toBe('');
});

test('external progress sets currentTime = progress × duration per frame, while paused', async () => {
  const { driver } = mount();
  const progress = { value: 0.2 };
  const onEnd = mock((_finished: boolean) => {});
  driver.play(compiled(fade({ duration: 0.25 })), -1, { progress, onEnd });

  const [transform, paint] = waapi.animations;
  expect(transform!.calls).toEqual(['pause']);
  expect(paint!.calls).toEqual(['pause']);
  expect(transform!.currentTime).toBeCloseTo(50, 9);
  expect(paint!.currentTime).toBeCloseTo(50, 9);

  progress.value = 0.6;
  expect(transform!.currentTime).toBeCloseTo(50, 9);
  await flushFrames(1);
  expect(transform!.currentTime).toBeCloseTo(150, 9);
  expect(paint!.currentTime).toBeCloseTo(150, 9);

  progress.value = 1;
  await flushFrames(3);
  expect(transform!.currentTime).toBeCloseTo(250, 9);

  // A scrubbed play has no end of its own, and cannot be reversed.
  for (const animation of waapi.animations) animation.finish();
  await settle();
  driver.reverse();
  expect(onEnd).not.toHaveBeenCalled();
  expect(transform!.calls).toEqual(['pause']);
});

test('cancel ends a scrubbed play, and its progress stops being followed', async () => {
  const { driver } = mount();
  const progress = { value: 0.5 };
  const onEnd = mock((_finished: boolean) => {});
  driver.play(compiled(fade({ duration: 0.25 })), -1, { progress, onEnd });
  driver.cancel();
  expect(onEnd.mock.calls).toEqual([[false]]);

  progress.value = 1;
  await flushFrames(2);
  expect(waapi.animations[0]!.currentTime).toBeCloseTo(125, 9);
});

test('a play after a scrubbed one runs on its own clock again', async () => {
  const { driver } = mount();
  const progress = { value: 0.5 };
  driver.play(compiled(fade()), -1, { progress, onEnd() {} });
  const onEnd = mock((_finished: boolean) => {});
  driver.play(compiled(fade()), -1, { onEnd });

  const [, , transform, paint] = waapi.animations;
  expect(transform!.calls).toEqual([]);
  progress.value = 1;
  await flushFrames(2);
  expect(transform!.currentTime).toBe(0);

  transform!.finish();
  paint!.finish();
  await settle();
  expect(onEnd.mock.calls).toEqual([[true]]);
});

test('a second play ends the first unfinished and cancels its animations', async () => {
  const { el, driver } = mount();
  const first = mock((_finished: boolean) => {});
  const second = mock((_finished: boolean) => {});
  driver.play(compiled(fade()), 1, { onEnd: first });
  driver.play(compiled(slide()), -1, { onEnd: second });

  expect(first.mock.calls).toEqual([[false]]);
  expect(waapi.animations[0]!.calls).toEqual(['cancel']);
  expect(waapi.animations[1]!.calls).toEqual(['cancel']);
  expect(waapi.liveOn(el)).toHaveLength(2);

  for (const animation of waapi.liveOn(el)) animation.finish();
  await settle();
  expect(first).toHaveBeenCalledTimes(1);
  expect(second.mock.calls).toEqual([[true]]);
});

test('setPressed blends a scale animation in over the press duration, and back out', () => {
  const { el, driver } = mount();
  driver.setPressed(true, compiled(press({ scale: 0.96 })));

  expect(waapi.animations).toHaveLength(1);
  const pressed = waapi.animations[0]!;
  expectSameNode(pressed.target, el);
  expect(pressed.options.fill).toBe('both');
  expect(pressed.options.easing).toBe('linear');
  expect(pressed.options.composite).toBe('add');
  expect(pressed.options.duration as number).toBeCloseTo(120, 3);
  expect(pressed.keyframes[0]).toEqual({ transform: 'scale(1)' });
  expect(scaleOf(pressed.keyframes[1]!)).toBeCloseTo(0.96, 6);
  expect('filter' in pressed.keyframes[1]!).toBe(false);

  pressed.finish();
  driver.setPressed(false, null);
  expect(pressed.calls).toEqual(['cancel']);
  const released = waapi.animations[1]!;
  expect(scaleOf(released.keyframes[0]!)).toBeCloseTo(0.96, 6);
  expect(released.keyframes[1]).toEqual({ transform: 'scale(1)' });
});

test('a release part-way through the press starts from the blend reached', () => {
  const { driver } = mount();
  driver.setPressed(true, compiled(press({ scale: 0.5, duration: 0.1 })));
  waapi.animations[0]!.currentTime = 50;
  driver.setPressed(false, null);
  expect(waapi.animations[1]!.keyframes).toEqual([
    { transform: 'scale(0.75)' },
    { transform: 'scale(1)' },
  ]);
});

test('a press that fades or darkens multiplies through an added filter', () => {
  const { driver } = mount();
  driver.setPressed(true, compiled(press({ scale: 1, opacity: 0.5, brightness: 0.5 })));
  expect(waapi.animations[0]!.keyframes).toEqual([
    { transform: 'scale(1)', filter: 'opacity(1) brightness(1)' },
    { transform: 'scale(1)', filter: 'opacity(0.5) brightness(0.5)' },
  ]);
});

test('a release with no press pose given does nothing', () => {
  const { driver } = mount();
  driver.setPressed(false, null);
  expect(waapi.animations).toHaveLength(0);
});

test('dispose cancels every animation without calling onEnd, and stops scrubbing', async () => {
  const { el, driver } = mount();
  const onEnd = mock((_finished: boolean) => {});
  const progress = { value: 0 };
  driver.setPressed(true, compiled(press()));
  driver.play(compiled(fade()), -1, { progress, onEnd });
  driver.dispose();
  driver.dispose();

  expect(waapi.liveOn(el)).toHaveLength(0);
  await flushFrames(2);
  await settle();
  expect(onEnd).not.toHaveBeenCalled();
});

test('flipReflow plays each moved child from where it was to where it is', () => {
  const container = document.createElement('div');
  const moved = document.createElement('div');
  const still = document.createElement('div');
  const added = document.createElement('div');
  container.append(moved, still, added);
  moved.getBoundingClientRect = () => new DOMRect(0, 40, 100, 40);
  still.getBoundingClientRect = () => new DOMRect(0, 80, 100, 40);
  added.getBoundingClientRect = () => new DOMRect(0, 120, 100, 40);

  const before = new Map<Element, DOMRect>([
    [moved, new DOMRect(10, 100, 100, 40)],
    [still, new DOMRect(0, 80, 100, 40)],
  ]);
  flipReflow(container, before, 0.2);

  expect(waapi.animations).toHaveLength(1);
  const flip = waapi.animations[0]!;
  expectSameNode(flip.target, moved);
  expect(flip.keyframes).toEqual([
    { transform: 'translate(10px, 60px)' },
    { transform: 'translate(0px, 0px)' },
  ]);
  expect(flip.options).toEqual({ duration: 200, easing: 'ease-out', composite: 'add' });
});

test('a second flipReflow replaces the one still running on a child', () => {
  const container = document.createElement('div');
  const child = document.createElement('div');
  container.append(child);
  let measuredWhileRunning = false;
  child.getBoundingClientRect = () => {
    measuredWhileRunning ||= waapi.liveOn(child).length > 0;
    return new DOMRect(0, 0, 100, 40);
  };

  flipReflow(container, new Map([[child, new DOMRect(0, 40, 100, 40)]]), 0.2);
  measuredWhileRunning = false;
  flipReflow(container, new Map([[child, new DOMRect(0, 20, 100, 40)]]), 0.2);

  // The first is cancelled before the child is measured, so its offset is not in the box.
  expect(measuredWhileRunning).toBe(false);
  expect(waapi.animations[0]!.calls).toEqual(['cancel']);
  expect(waapi.liveOn(child)).toHaveLength(1);
  expect(waapi.liveOn(child)[0]!.keyframes[0]).toEqual({ transform: 'translate(0px, 20px)' });
});

const sourceFiles = (dir: string): string[] => {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(full));
    else if (/\.tsx?$/.test(entry.name)) found.push(full);
  }
  return found;
};

test('nothing in src/web imports react-native, Reanimated or Skia', () => {
  const files = sourceFiles(join(import.meta.dir, '..', '..', 'src', 'web'));
  expect(files.length).toBeGreaterThan(0);
  const offenders = files.filter((file) =>
    /from\s+['"](react-native|react-native-reanimated|react-native-worklets|@shopify\/react-native-skia)['"/]/.test(
      readFileSync(file, 'utf8'),
    ),
  );
  expect(offenders).toEqual([]);
});
