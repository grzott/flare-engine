import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { defineLivePreset } from '../../src/core/custom';
import { type CompiledLive, compileLive } from '../../src/core/live';
import { emerge, fade, flip, press, slide } from '../../src/core/presets';
import { poseRowsToKeyframes, type WebLiveDriver } from '../../src/web/live-driver';
import { expectSameNode, flushFrames, installDom } from '../support/dom';
import { installFakeAnimate } from '../support/fake-animate';
import { forgetSource } from '../support/fresh';
import { poseRow } from '../support/live-pose-rows';

installDom();
const waapi = installFakeAnimate();

let { createWebLiveDriver } = await import('../../src/web/live-driver');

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

/** The factor of a `scale(S)` keyframe. The press scale is stored as a Float32, so it is not exact. */
const scaleOf = (frame: Keyframe): number => Number(String(frame.transform).slice(6, -1));

/** The names of the functions in a `transform` value, in order. */
const functionsOf = (frame: Keyframe): string[] =>
  String(frame.transform).match(/[a-zA-Z]+(?=\()/g) ?? [];

/** The x of a keyframe that only moves along x, or `NaN` when it does anything else. */
const slidX = (frame: Keyframe): number =>
  Number(
    /^translate\((-?[\d.e-]+)px, 0px\) rotate\(0deg\) scale\(1\)$/.exec(
      String(frame.transform),
    )?.[1],
  );

/** Every `CSS.registerProperty` call of the test that is running. */
const registered: PropertyDefinition[] = [];

/** Gives the page the `CSS` object given. happy-dom's is a getter with no setter, so it is redefined. */
const installCss = (css: object): void => {
  Object.defineProperty(globalThis, 'CSS', { configurable: true, value: css });
};

/** Gives the page a `CSS.registerProperty`, or takes it away. */
const supportRegisterProperty = (supported: boolean): void => {
  installCss(
    supported ? { registerProperty: (rule: PropertyDefinition) => void registered.push(rule) } : {},
  );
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

/** A driver, and an overlay in its element that is not attached as its shadow yet. */
function mountWithOverlay(): { el: HTMLElement; overlay: HTMLElement; driver: WebLiveDriver } {
  const { el, driver } = mount();
  const overlay = document.createElement('div');
  el.appendChild(overlay);
  return { el, overlay, driver };
}

beforeEach(async () => {
  waapi.reset();
  registered.length = 0;
  // The driver module registers `--flare-edge` once for its life and has no reset. Every test
  // gets a module that has registered nothing, so what it registers is the test's own.
  forgetSource('web/live-driver');
  ({ createWebLiveDriver } = await import('../../src/web/live-driver'));
  supportRegisterProperty(true);
});

afterEach(async () => {
  for (const el of elements.splice(0)) el.remove();
  // Drains any frame a test left requested.
  await flushFrames(1);
});

describe('poseRowsToKeyframes', () => {
  test('2D rows become translate, rotate and scale keyframes, and opacity-only paint keyframes', () => {
    const rows = new Float32Array([
      ...poseRow({ tx: 48, ty: -8, rotationDeg: 90, scale: 0.5, opacity: 0.25 }),
      ...poseRow(),
    ]);
    expect(poseRowsToKeyframes(rows, 2)).toEqual({
      transform: [
        { transform: 'translate(48px, -8px) rotate(90deg) scale(0.5)' },
        { transform: 'translate(0px, 0px) rotate(0deg) scale(1)' },
      ],
      paint: [{ opacity: 0.25 }, { opacity: 1 }],
    });
  });

  test('only the first count rows are read', () => {
    const rows = new Float32Array([
      ...poseRow({ tx: 1 }),
      ...poseRow({ tx: 2 }),
      ...poseRow({ tx: 3 }),
    ]);
    const frames = poseRowsToKeyframes(rows, 2);
    expect(frames.transform).toHaveLength(2);
    expect(frames.paint).toHaveLength(2);
  });

  test('rows that use 3D give every keyframe the same six-function list', () => {
    const rows = new Float32Array([
      ...poseRow({ rotateXDeg: 90, perspective: 800 }),
      ...poseRow({ rotateYDeg: 45, perspective: 800 }),
      ...poseRow({ perspective: 800 }),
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
    const rows = new Float32Array([
      ...poseRow({ rotateXDeg: 20 }),
      ...poseRow({ rotateXDeg: 10, perspective: 800 }),
    ]);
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
    const rows = new Float32Array([...poseRow({ opacity: 0.5, brightness: 0.75 }), ...poseRow()]);
    expect(poseRowsToKeyframes(rows, 2).paint).toEqual([
      { opacity: 0.5, filter: 'brightness(0.75)' },
      { opacity: 1, filter: 'brightness(1)' },
    ]);
  });
});

describe('the keyframes of a play', () => {
  test('a live emerge is played with the brightness filter on every paint keyframe', () => {
    const { driver } = mount();
    driver.play(compiled(emerge({ variant: 'live' })), 1, { onEnd() {} });

    const frames = waapi.animations[1]!.keyframes;
    expect(frames.length).toBeGreaterThan(2);
    for (const frame of frames) expect(String(frame.filter)).toMatch(/^brightness\(/);
  });

  test('a fade is played with no filter on any paint keyframe', () => {
    const { driver } = mount();
    driver.play(compiled(fade()), 1, { onEnd() {} });

    const frames = waapi.animations[1]!.keyframes;
    expect(frames.length).toBeGreaterThan(2);
    for (const frame of frames) expect('filter' in frame).toBe(false);
  });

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

  // A linear 0.25 s slide over 48 px is sampled at 16 keyframes a 15th of the way apart, so
  // keyframe 3, 6, 9 and 12 are a fifth of the way on each: 9.6 px.
  test('an entering linear slide starts its distance away and moves in evenly', () => {
    const { driver } = mount();
    driver.play(
      compiled(slide({ from: 'right', distance: 48, duration: 0.25, easing: 'linear' })),
      1,
      { onEnd() {} },
    );

    const frames = waapi.animations[0]!.keyframes;
    expect(frames).toHaveLength(16);
    expect(frames[0]!.transform).toBe('translate(48px, 0px) rotate(0deg) scale(1)');
    expect(slidX(frames[3]!)).toBeCloseTo(38.4, 4);
    expect(slidX(frames[6]!)).toBeCloseTo(28.8, 4);
    expect(slidX(frames[9]!)).toBeCloseTo(19.2, 4);
    expect(slidX(frames[12]!)).toBeCloseTo(9.6, 4);
    expect(frames[15]!.transform).toBe('translate(0px, 0px) rotate(0deg) scale(1)');
    const xs = frames.map(slidX);
    for (let i = 1; i < xs.length; i++) expect(xs[i]!).toBeLessThan(xs[i - 1]!);
  });

  test('an exiting linear slide starts at rest and moves out evenly to its distance', () => {
    const { driver } = mount();
    driver.play(
      compiled(slide({ from: 'right', distance: 48, duration: 0.25, easing: 'linear' })),
      -1,
      { onEnd() {} },
    );

    const frames = waapi.animations[0]!.keyframes;
    expect(frames).toHaveLength(16);
    expect(frames[0]!.transform).toBe('translate(0px, 0px) rotate(0deg) scale(1)');
    expect(slidX(frames[3]!)).toBeCloseTo(9.6, 4);
    expect(slidX(frames[6]!)).toBeCloseTo(19.2, 4);
    expect(slidX(frames[9]!)).toBeCloseTo(28.8, 4);
    expect(slidX(frames[12]!)).toBeCloseTo(38.4, 4);
    expect(frames[15]!.transform).toBe('translate(48px, 0px) rotate(0deg) scale(1)');
    const xs = frames.map(slidX);
    for (let i = 1; i < xs.length; i++) expect(xs[i]!).toBeGreaterThan(xs[i - 1]!);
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
});

describe('the shadow of a live emerge', () => {
  const EDGE_RULE = {
    name: '--flare-edge',
    syntax: '<percentage>',
    inherits: false,
    initialValue: '0%',
  };

  test('--flare-edge is registered once, as a percentage that starts at 0% and is not inherited', () => {
    const first = mountShadowed();
    first.driver.play(compiled(emerge()), 1, { onEnd() {} });
    expect(registered).toEqual([EDGE_RULE]);

    first.driver.play(compiled(emerge()), -1, { onEnd() {} });
    mountShadowed().driver.play(compiled(emerge()), 1, { onEnd() {} });
    expect(registered).toEqual([EDGE_RULE]);
  });

  test('a preset with no shadow registers nothing', () => {
    mount().driver.play(compiled(fade()), 1, { onEnd() {} });

    expect(registered).toEqual([]);
  });

  test('a registerProperty that throws, as it does once another copy of the module has registered the property, still plays the edge', () => {
    let attempts = 0;
    installCss({
      registerProperty() {
        attempts++;
        throw new DOMException('--flare-edge is registered already', 'InvalidModificationError');
      },
    });
    const { overlay, driver } = mountShadowed();
    driver.play(compiled(emerge({ duration: 0.25 })), 1, { onEnd() {} });

    expect(attempts).toBe(1);
    expect(overlay.style.background).toContain('var(--flare-edge)');
    const frames = waapi.animations[2]!.keyframes;
    expect(frames[0]!['--flare-edge']).toBe('0%');
    expect(frames[15]!['--flare-edge']).toBe('100%');
  });

  test('the shadow is a gradient at the angle of the preset, with its edge at var(--flare-edge)', () => {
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

  test('the shadow animation is on the overlay, as long as the play, with a keyframe at each of its times', () => {
    const { overlay, driver } = mountShadowed();
    driver.play(compiled(emerge({ duration: 0.25 })), 1, { onEnd() {} });

    expect(waapi.animations).toHaveLength(3);
    const shadow = waapi.animations[2]!;
    expectSameNode(shadow.target, overlay);
    expect(shadow.options).toEqual({ duration: 250, fill: 'both', easing: 'linear' });
    expect(shadow.keyframes).toHaveLength(16);
    for (const frame of shadow.keyframes) {
      expect(Object.keys(frame).sort()).toEqual(['--flare-edge', 'offset']);
    }
    expect(shadow.keyframes.map((frame) => frame.offset)).toEqual(
      waapi.animations[1]!.keyframes.map((frame) => frame.offset),
    );
  });

  test('--flare-edge rises from 0% to 100% across an enter', () => {
    const { driver } = mountShadowed();
    driver.play(compiled(emerge({ duration: 0.25 })), 1, { onEnd() {} });

    const frames = waapi.animations[2]!.keyframes;
    expect(frames[0]!['--flare-edge']).toBe('0%');
    expect(frames[15]!['--flare-edge']).toBe('100%');
    const edges = frames.map((frame) => Number.parseFloat(String(frame['--flare-edge'])));
    for (let i = 1; i < edges.length; i++) expect(edges[i]!).toBeGreaterThan(edges[i - 1]!);
  });

  // Under a linear easing keyframe 3, 6, 9 and 12 of the 16 are a fifth of the way on each.
  test('--flare-edge is how far a linear emerge has come, as a percentage', () => {
    const { driver } = mountShadowed();
    driver.play(compiled(emerge({ duration: 0.25, easing: 'linear' })), 1, { onEnd() {} });

    const edges = waapi.animations[2]!.keyframes.map((frame) => String(frame['--flare-edge']));
    expect(edges).toHaveLength(16);
    for (const edge of edges) expect(edge).toMatch(/^[\d.]+%$/);
    expect(edges[0]).toBe('0%');
    expect(Number.parseFloat(edges[3]!)).toBeCloseTo(20, 4);
    expect(Number.parseFloat(edges[6]!)).toBeCloseTo(40, 4);
    expect(Number.parseFloat(edges[9]!)).toBeCloseTo(60, 4);
    expect(Number.parseFloat(edges[12]!)).toBeCloseTo(80, 4);
    expect(edges[15]).toBe('100%');
  });

  test('an exit runs --flare-edge back from 100% to 0%', () => {
    const { driver } = mountShadowed();
    driver.play(compiled(emerge({ duration: 0.25 })), -1, { onEnd() {} });
    const frames = waapi.animations[2]!.keyframes;
    expect(frames[0]!['--flare-edge']).toBe('100%');
    expect(frames.at(-1)!['--flare-edge']).toBe('0%');
  });

  test('without CSS.registerProperty the shadow is one colour, and its opacity is animated instead', () => {
    supportRegisterProperty(false);
    const { overlay, driver } = mountShadowed();
    driver.play(compiled(emerge({ duration: 0.25, shadow: { color: 'navy', opacity: 0.5 } })), 1, {
      onEnd() {},
    });

    expect(overlay.style.background).toBe('navy');
    expect(overlay.style.opacity).toBe('');
    const shadow = waapi.animations[2]!;
    expectSameNode(shadow.target, overlay);
    expect(shadow.keyframes).toHaveLength(16);
    for (const frame of shadow.keyframes) {
      expect(Object.keys(frame).sort()).toEqual(['offset', 'opacity']);
    }
    expect(shadow.keyframes[0]!.opacity).toBe(0.5);
    expect(shadow.keyframes[15]!.opacity).toBe(0);
  });

  // Under a linear easing keyframe 3, 6, 9 and 12 of the 16 are a fifth of the way on each.
  test('without CSS.registerProperty the opacity of a linear emerge falls evenly from that of the shadow to 0', () => {
    supportRegisterProperty(false);
    const { driver } = mountShadowed();
    driver.play(
      compiled(emerge({ duration: 0.25, easing: 'linear', shadow: { opacity: 0.5 } })),
      1,
      { onEnd() {} },
    );

    const opacities = waapi.animations[2]!.keyframes.map((frame) => Number(frame.opacity));
    expect(opacities).toHaveLength(16);
    expect(opacities[0]).toBe(0.5);
    expect(opacities[3]).toBeCloseTo(0.4, 6);
    expect(opacities[6]).toBeCloseTo(0.3, 6);
    expect(opacities[9]).toBeCloseTo(0.2, 6);
    expect(opacities[12]).toBeCloseTo(0.1, 6);
    expect(opacities[15]).toBe(0);
  });

  test('a page with no CSS object at all falls back the same way', () => {
    Reflect.deleteProperty(globalThis, 'CSS');
    const { overlay, driver } = mountShadowed();
    driver.play(compiled(emerge()), 1, { onEnd() {} });
    expect(overlay.style.background).toBe('#000');
    expect('opacity' in waapi.animations[2]!.keyframes[0]!).toBe(true);
  });

  test('a preset with no shadow animates nothing on the overlay, and ends the shadow before it', () => {
    const { overlay, driver } = mountShadowed();
    driver.play(compiled(emerge()), 1, { onEnd() {} });
    driver.play(compiled(fade()), -1, { onEnd() {} });
    expect(waapi.animations).toHaveLength(5);
    expect(waapi.animations[2]!.calls).toEqual(['cancel']);
    expect(waapi.liveOn(overlay)).toHaveLength(0);
  });

  test('an overlay attached after the play starts where the play is, and a removed one is let go', () => {
    const { overlay, driver } = mountWithOverlay();
    driver.play(compiled(emerge({ duration: 0.25 })), 1, { onEnd() {} });
    expect(waapi.animations).toHaveLength(2);

    waapi.animations[1]!.currentTime = 100;
    driver.reverse();
    driver.setShadow(overlay);
    const shadow = waapi.animations[2]!;
    expectSameNode(shadow.target, overlay);
    expect(shadow.currentTime).toBe(100);
    expect(shadow.playbackRate).toBe(-1);
    expect(shadow.calls).toEqual([]);

    // The same element again changes nothing.
    driver.setShadow(overlay);
    expect(waapi.animations).toHaveLength(3);

    driver.setShadow(null);
    expect(shadow.calls).toEqual(['cancel']);
  });

  test('the shadow follows a scrubbed play, paused', async () => {
    const { driver } = mountShadowed();
    const progress = { value: 0.2 };
    driver.play(compiled(emerge({ duration: 0.25 })), 1, { progress, onEnd() {} });

    const shadow = waapi.animations[2]!;
    expect(shadow.calls).toEqual(['pause']);
    expect(shadow.currentTime).toBeCloseTo(50, 9);
    progress.value = 0.6;
    await flushFrames(1);
    expect(shadow.currentTime).toBeCloseTo(150, 9);
  });

  test('dispose cancels the shadow of a scrubbed play', () => {
    const { driver } = mountShadowed();
    driver.play(compiled(emerge({ duration: 0.25 })), 1, { progress: { value: 0.2 }, onEnd() {} });
    driver.dispose();

    expect(waapi.animations[2]!.calls).toEqual(['pause', 'cancel']);
  });

  test('the shadow is reversed with the play', () => {
    const { driver } = mountShadowed();
    driver.play(compiled(emerge()), -1, { onEnd() {} });
    driver.reverse();

    expect(waapi.animations[2]!.calls).toEqual(['reverse']);
  });

  test('the shadow is paused by cancel', () => {
    const { driver } = mountShadowed();
    driver.play(compiled(emerge()), -1, { onEnd() {} });
    driver.cancel();

    expect(waapi.animations[2]!.calls).toEqual(['pause']);
  });

  test('an overlay attached after cancel is paused where the play stopped', () => {
    const { el, driver } = mountShadowed();
    driver.play(compiled(emerge()), -1, { onEnd() {} });
    driver.cancel();
    const late = document.createElement('div');
    el.appendChild(late);
    driver.setShadow(late);

    expectSameNode(waapi.animations[3]!.target, late);
    expect(waapi.animations[3]!.calls).toEqual(['pause']);
  });

  test('onEnd waits for the element, not for its shadow', async () => {
    const { driver } = mountShadowed();
    const onEnd = mock((_finished: boolean) => {});
    driver.play(compiled(emerge()), 1, { onEnd });
    waapi.animations[0]!.finish();
    waapi.animations[1]!.finish();
    await settle();
    expect(onEnd.mock.calls).toEqual([[true]]);
  });
});

describe('the position of an element with a shadow overlay', () => {
  const undo: (() => void)[] = [];

  afterEach(() => {
    for (const restore of undo.splice(0)) restore();
  });

  // happy-dom computes no `position` for an element that sets none, where a browser computes
  // `static`. This gives the page the browser's answer.
  const computeStaticPosition = (): void => {
    const spy = spyOn(globalThis, 'getComputedStyle').mockImplementation(
      () => ({ position: 'static' }) as CSSStyleDeclaration,
    );
    undo.push(() => spy.mockRestore());
  };

  test('an element with an inline position of static is relative for as long as it has the overlay', () => {
    const { el, overlay, driver } = mountWithOverlay();
    el.style.position = 'static';
    driver.setShadow(overlay);
    expect(el.style.position).toBe('relative');
    driver.setShadow(null);
    expect(el.style.position).toBe('static');
  });

  test('an element that is positioned already is left as it is', () => {
    const { el, overlay, driver } = mountWithOverlay();
    el.style.position = 'absolute';
    driver.setShadow(overlay);
    expect(el.style.position).toBe('absolute');
    driver.setShadow(null);
    expect(el.style.position).toBe('absolute');
  });

  test('an element with no inline position is relative with the overlay, and has none again once it is removed', () => {
    computeStaticPosition();
    const { el, overlay, driver } = mountWithOverlay();
    expect(el.style.position).toBe('');
    driver.setShadow(overlay);
    expect(el.style.position).toBe('relative');
    driver.setShadow(null);
    expect(el.style.position).toBe('');
  });

  test('an element with no inline position has none again once the driver is disposed', () => {
    computeStaticPosition();
    const { el, overlay, driver } = mountWithOverlay();
    driver.setShadow(overlay);
    expect(el.style.position).toBe('relative');
    driver.dispose();
    expect(el.style.position).toBe('');
  });

  test('dispose during a shadow gives the element its own inline position back', () => {
    const { el, overlay, driver } = mountWithOverlay();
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
});

describe('the end of a play', () => {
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
});

describe('hidden', () => {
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
});

describe('a play that follows a progress', () => {
  test('external progress sets currentTime = progress × duration per frame, while paused', async () => {
    const { driver } = mount();
    const progress = { value: 0.2 };
    driver.play(compiled(fade({ duration: 0.25 })), -1, { progress, onEnd() {} });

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
  });

  test('a scrubbed play has no end of its own, and reverse leaves it alone', async () => {
    const { driver } = mount();
    const progress = { value: 1 };
    const onEnd = mock((_finished: boolean) => {});
    driver.play(compiled(fade({ duration: 0.25 })), -1, { progress, onEnd });
    await flushFrames(3);

    for (const animation of waapi.animations) animation.finish();
    await settle();
    driver.reverse();

    expect(onEnd).not.toHaveBeenCalled();
    expect(waapi.animations[0]!.calls).toEqual(['pause']);
    expect(waapi.animations[1]!.calls).toEqual(['pause']);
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
});

describe('setPressed', () => {
  test('a press blends a scale animation in over the press duration', () => {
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
  });

  test('a release after the press has run cancels it and blends the scale back out', () => {
    const { driver } = mount();
    driver.setPressed(true, compiled(press({ scale: 0.96 })));
    const pressed = waapi.animations[0]!;
    pressed.finish();
    driver.setPressed(false, null);

    expect(pressed.calls).toEqual(['cancel']);
    expect(waapi.animations).toHaveLength(2);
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
});

describe('an element at rest', () => {
  /** A preset that ends 10px away from rest, entering and exiting alike. */
  const shifted = defineLivePreset('shifted', {
    defaults: {},
    duration: () => 0.25,
    pack: (_params, out) => out.subarray(0, 0),
    pose(_t, _direction, _w, _h, _params, out) {
      'worklet';
      out.tx = 10;
    },
  });

  /** Runs every animation on `el` that was not cancelled to its end. */
  const finishAll = async (el: HTMLElement): Promise<void> => {
    for (const animation of waapi.liveOn(el)) animation.finish();
    await settle();
  };

  test.each([
    ['fade', fade()],
    ['slide', slide()],
    ['flip', flip()],
    ['emerge', emerge()],
  ] as const)(
    'an enter of %s that ran out leaves no animation on the element',
    async (_name, preset) => {
      const { el, driver } = mount();
      const onEnd = mock((_finished: boolean) => {});
      driver.play(compiled(preset), 1, { onEnd });
      expect(waapi.liveOn(el)).toHaveLength(2);

      await finishAll(el);
      expect(waapi.liveOn(el)).toHaveLength(0);
      expect(onEnd.mock.calls).toEqual([[true]]);
    },
  );

  test('the element is released before onEnd, so a play started there is left alone', async () => {
    const { el, driver } = mount();
    let liveAtEnd = -1;
    driver.play(compiled(fade()), 1, {
      onEnd() {
        liveAtEnd = waapi.liveOn(el).length;
        driver.play(compiled(slide()), -1, { onEnd() {} });
      },
    });
    await finishAll(el);

    expect(liveAtEnd).toBe(0);
    expect(waapi.liveOn(el)).toHaveLength(2);
    expect(waapi.liveOn(el)[0]!.calls).toEqual([]);
  });

  test('one animation running out releases nothing', async () => {
    const { el, driver } = mount();
    driver.play(compiled(fade()), 1, { onEnd() {} });
    waapi.animations[0]!.finish();
    await settle();
    expect(waapi.liveOn(el)).toHaveLength(2);
  });

  test('an exit that ran out holds its last pose', async () => {
    const { el, driver } = mount();
    const onEnd = mock((_finished: boolean) => {});
    driver.play(compiled(fade()), -1, { onEnd });
    await finishAll(el);

    expect(onEnd.mock.calls).toEqual([[true]]);
    expect(waapi.liveOn(el)).toHaveLength(2);
  });

  test('an enter that ends away from rest holds its last pose', async () => {
    const { el, driver } = mount();
    const onEnd = mock((_finished: boolean) => {});
    driver.play(compiled(shifted()), 1, { onEnd });
    await finishAll(el);

    expect(onEnd.mock.calls).toEqual([[true]]);
    expect(waapi.liveOn(el)).toHaveLength(2);
  });

  test('an enter that follows a progress is held at its end', async () => {
    const { el, driver } = mount();
    const progress = { value: 1 };
    driver.play(compiled(fade()), 1, { progress, onEnd() {} });
    await flushFrames(2);
    await finishAll(el);

    expect(waapi.liveOn(el)).toHaveLength(2);
  });

  test('an enter that cancel() stopped is held', async () => {
    const { el, driver } = mount();
    driver.play(compiled(fade()), 1, { onEnd() {} });
    driver.cancel();
    await finishAll(el);

    expect(waapi.liveOn(el)).toHaveLength(2);
  });

  test('a play that starts as an enter runs out is not cancelled with it', async () => {
    const { el, driver } = mount();
    const first = mock((_finished: boolean) => {});
    driver.play(compiled(fade()), 1, { onEnd: first });
    for (const animation of waapi.animations) animation.finish();
    // Before the promise chain behind `finished` has run.
    driver.play(compiled(slide()), -1, { onEnd() {} });
    await settle();

    expect(first.mock.calls).toEqual([[false]]);
    expect(waapi.liveOn(el)).toHaveLength(2);
    expect(waapi.liveOn(el).map((animation) => animation.calls)).toEqual([[], []]);
  });

  test('releasing an emerge cancels its shadow and clears the overlay', async () => {
    const { el, overlay, driver } = mountShadowed();
    driver.play(compiled(emerge()), 1, { onEnd() {} });
    expect(waapi.liveOn(overlay)).toHaveLength(1);
    expect(overlay.style.background).toContain('var(--flare-edge)');

    await finishAll(el);
    expect(waapi.liveOn(el)).toHaveLength(0);
    expect(waapi.liveOn(overlay)).toHaveLength(0);
    expect(overlay.style.background).toBe('');
    expect(overlay.style.opacity).toBe('');
  });

  test('an overlay that arrives once the element is at rest draws nothing', async () => {
    const { el, overlay, driver } = mountWithOverlay();
    driver.play(compiled(emerge()), 1, { onEnd() {} });
    await finishAll(el);
    driver.setShadow(overlay);

    expect(waapi.liveOn(overlay)).toHaveLength(0);
    expect(overlay.style.background).toBe('');
  });

  test('an exit that reverse() ran back to its start is released, with no second onEnd', async () => {
    const { el, driver } = mount();
    const onEnd = mock((_finished: boolean) => {});
    driver.play(compiled(fade()), -1, { onEnd });
    driver.reverse();
    expect(waapi.liveOn(el)).toHaveLength(2);

    await finishAll(el);
    expect(waapi.liveOn(el)).toHaveLength(0);
    expect(onEnd.mock.calls).toEqual([[false]]);
  });

  test('an enter that reverse() ran back to its start, away from rest, is held', async () => {
    const { el, driver } = mount();
    driver.play(compiled(fade()), 1, { onEnd() {} });
    driver.reverse();
    await finishAll(el);

    expect(waapi.liveOn(el)).toHaveLength(2);
  });

  test('an exit reversed twice runs out away from rest, and is held', async () => {
    const { el, driver } = mount();
    driver.play(compiled(fade()), -1, { onEnd() {} });
    driver.reverse();
    driver.reverse();
    await finishAll(el);

    expect(waapi.liveOn(el)).toHaveLength(2);
  });

  test('a play after a release, and dispose, cancel nothing twice', async () => {
    const { el, driver } = mount();
    driver.play(compiled(fade()), 1, { onEnd() {} });
    await finishAll(el);
    driver.play(compiled(fade()), -1, { onEnd() {} });
    driver.dispose();

    for (const animation of waapi.animations) expect(animation.calls).toEqual(['cancel']);
  });

  test('a press that has run is held', async () => {
    const { el, driver } = mount();
    driver.setPressed(true, compiled(press()));
    await finishAll(el);

    expect(waapi.liveOn(el)).toHaveLength(1);
  });

  test('a release that has run back to rest is cancelled', async () => {
    const { el, driver } = mount();
    driver.setPressed(true, compiled(press({ scale: 0.9, opacity: 0.5, brightness: 0.5 })));
    await finishAll(el);
    driver.setPressed(false, null);
    expect(waapi.liveOn(el)).toHaveLength(1);

    await finishAll(el);
    expect(waapi.liveOn(el)).toHaveLength(0);
  });

  test('a press after a released release starts from rest', async () => {
    const { el, driver } = mount();
    driver.setPressed(true, compiled(press({ scale: 0.5 })));
    await finishAll(el);
    driver.setPressed(false, null);
    await finishAll(el);
    driver.setPressed(true, null);

    const pressed = waapi.liveOn(el);
    expect(pressed).toHaveLength(1);
    expect(pressed[0]!.keyframes).toEqual([{ transform: 'scale(1)' }, { transform: 'scale(0.5)' }]);
  });

  test('a press that interrupts a release is not cancelled when the release would have ended', async () => {
    const { el, driver } = mount();
    driver.setPressed(true, compiled(press()));
    driver.setPressed(false, null);
    const released = waapi.animations[1]!;
    driver.setPressed(true, null);
    released.finish();
    await settle();

    expect(waapi.liveOn(el)).toHaveLength(1);
    expect(waapi.liveOn(el)[0]!.calls).toEqual([]);
  });

  test('a press that starts as a release runs out is not cancelled with it', async () => {
    const { el, driver } = mount();
    driver.setPressed(true, compiled(press()));
    driver.setPressed(false, null);
    waapi.animations[1]!.finish();
    // Before the promise chain behind `finished` has run.
    driver.setPressed(true, null);
    await settle();

    expect(waapi.liveOn(el)).toHaveLength(1);
    expect(waapi.liveOn(el)[0]!.calls).toEqual([]);
  });

  test('a release coming to rest leaves a held exit alone', async () => {
    const { el, driver } = mount();
    driver.play(compiled(fade()), -1, { onEnd() {} });
    driver.setPressed(true, compiled(press()));
    driver.setPressed(false, null);
    await finishAll(el);

    const [transform, paint] = waapi.animations;
    expect(waapi.liveOn(el)).toEqual([transform!, paint!]);
  });
});
