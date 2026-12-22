import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, type ReactNode } from 'react';
import { defineLivePreset } from '../../src/core/custom';
import { type CompiledLive, compileLive } from '../../src/core/live';
import { emerge, fade, flip, press, slide } from '../../src/core/presets';
import type { LiveDriver } from '../../src/runtime/contracts';
import { createMounter, installDom } from '../support/dom';
import { livePoseAt } from '../support/live-pose';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';
import { sourceFiles } from '../support/source-scan';

installDom();
installRnMock();
const reanimated = installReanimatedMock();

// Loaded after the mocks, so the driver never reaches the real Reanimated.
const { useNativeLiveDriver } = await import('../../src/native/live-driver');

interface Style {
  opacity: number;
  transform: Record<string, number | string>[];
  filter?: { brightness: number }[];
}

interface ShadowStyle {
  opacity: number;
  backgroundColor?: string;
}

const TRANSFORM_KEYS = [
  'perspective',
  'translateX',
  'translateY',
  'rotateX',
  'rotateY',
  'rotate',
  'scale',
];

const compiled = (preset: Parameters<typeof compileLive>[0]): CompiledLive =>
  compileLive(preset, 100, 40, false);

const mounter = createMounter();

beforeEach(() => {
  reanimated.reset();
});

afterEach(mounter.unmountAll);

interface Harness {
  driver: LiveDriver;
  /** Every driver object a render returned. */
  drivers: LiveDriver[];
  /** The style, evaluated now. */
  style(): Style;
  /** The style of the shadow overlay, evaluated now. */
  shadowStyle(): ShadowStyle;
  /** The style as the view has it: only `reanimated.frame` brings it up to date. */
  shown(): Style;
  /** The `concealed` of the last render. */
  concealed(): boolean;
  /** Renders again, with the arguments the hook was mounted with unless others are given. */
  rerender(hiddenUntilPlay?: boolean, resetKey?: string): void;
}

function mount(hiddenUntilPlay?: boolean, resetKey?: string, overlaid?: boolean): Harness {
  const drivers: LiveDriver[] = [];
  let styleProp: unknown = null;
  let shadowProp: unknown = null;
  let hides = false;
  function Probe({ hide, reset }: { hide?: boolean; reset?: string }): ReactNode {
    const { driver, style, shadowStyle, concealed } = useNativeLiveDriver(
      hide,
      reset,
      false,
      overlaid,
    );
    hides = concealed;
    drivers.push(driver);
    styleProp = style;
    shadowProp = shadowStyle;
    return null;
  }
  const r = mounter.mount(<Probe hide={hiddenUntilPlay} reset={resetKey} />);
  return {
    driver: drivers[0]!,
    drivers,
    style: () => reanimated.styleOf(styleProp) as unknown as Style,
    shadowStyle: () => reanimated.styleOf(shadowProp) as unknown as ShadowStyle,
    shown: () => reanimated.shownStyleOf(styleProp) as unknown as Style,
    concealed: () => hides,
    rerender: (hide = hiddenUntilPlay, reset = resetKey) =>
      r.rerender(<Probe hide={hide} reset={reset} />),
  };
}

const keysOf = (style: Style): string[] => style.transform.map((entry) => Object.keys(entry)[0]!);

const transformValue = (style: Style, key: string): number | string => {
  const entry = style.transform.find((candidate) => key in candidate);
  if (entry === undefined) throw new Error(`no ${key} in the transform list`);
  return entry[key]!;
};

test('at rest the style is opaque, with the full identity transform list', () => {
  const h = mount();
  expect(h.style()).toEqual({
    opacity: 1,
    transform: [
      { perspective: 100000 },
      { translateX: 0 },
      { translateY: 0 },
      { rotateX: '0deg' },
      { rotateY: '0deg' },
      { rotate: '0deg' },
      { scale: 1 },
    ],
  });
});

test('hidden until its first play, the style is transparent from the first render', () => {
  const h = mount(true);
  expect(h.style().opacity).toBe(0);
  expect(h.driver.hidden.value).toBe(1);

  act(() => h.driver.play(compiled(slide({ from: 'bottom', distance: 30 })), 1, { onEnd() {} }));
  const style = h.style();
  expect(style.opacity).toBe(1);
  expect(transformValue(style, 'translateY')).toBe(30);
  expect(h.driver.hidden.value).toBe(0);
});

test('a play clears only the hide it was made with, never one set on hidden later', () => {
  const h = mount(true);
  act(() => h.driver.play(compiled(fade()), 1, { onEnd() {} }));
  act(() => reanimated.flush());
  expect(h.style().opacity).toBe(1);

  h.driver.hidden.value = 1;
  act(() => h.driver.play(compiled(fade()), -1, { onEnd() {} }));
  expect(h.style().opacity).toBe(0);
  expect(h.driver.hidden.value).toBe(1);
});

test('with hiddenAbove the style never shows hidden: its opacity is the pose alone', () => {
  let live: ReturnType<typeof useNativeLiveDriver> | null = null;
  function Probe(): ReactNode {
    live = useNativeLiveDriver(true, null, true);
    return null;
  }
  mounter.mount(<Probe />);
  const { driver, style } = live!;
  const opacity = (): unknown => reanimated.styleOf(style).opacity;

  // The hide is still there for the view around the element to show.
  expect(driver.hidden.value).toBe(1);
  expect(opacity()).toBe(1);

  act(() => driver.play(compiled(fade()), 1, { onEnd() {} }));
  expect(driver.hidden.value).toBe(0);
  expect(opacity()).toBe(0);
  act(() => reanimated.flush());
  expect(opacity()).toBe(1);

  driver.hidden.value = 1;
  expect(opacity()).toBe(1);
});

test('a driver made without it shows its rest pose before any play', () => {
  const h = mount(false);
  expect(h.style().opacity).toBe(1);
  expect(h.driver.hidden.value).toBe(0);
});

test('an entering fade is transparent at t = 0 and opaque after the timing ends', () => {
  const h = mount();
  const onEnd = mock((_finished: boolean) => {});
  act(() => h.driver.play(compiled(fade()), 1, { onEnd }));

  expect(h.style().opacity).toBe(0);
  expect(onEnd).not.toHaveBeenCalled();

  act(() => reanimated.flush());
  expect(h.style().opacity).toBe(1);
  expect(onEnd.mock.calls).toEqual([[true]]);
});

test('t runs from 0 to the duration, linearly, over duration × 1000 ms', () => {
  const h = mount();
  act(() => h.driver.play(compiled(fade({ duration: 0.4 })), -1, { onEnd() {} }));

  expect(reanimated.timings).toHaveLength(1);
  const timing = reanimated.timings[0]!;
  expect(timing.from).toBe(0);
  expect(timing.toValue).toBeCloseTo(0.4, 6);
  expect(timing.duration).toBeCloseTo(400, 3);
  expect(timing.easing).toBe(reanimated.linear);
});

test('a play, a reverse and a press each run whatever the system reduce-motion setting', () => {
  const h = mount();
  act(() => h.driver.play(compiled(fade({ duration: 0.4 })), 1, { onEnd() {} }));
  expect(reanimated.timings).toHaveLength(1);
  expect(reanimated.timings[0]!.reduceMotion).toBe(reanimated.ReduceMotion.Never);

  act(() => reanimated.advance(0.5));
  act(() => h.driver.reverse());
  expect(reanimated.timings).toHaveLength(2);
  expect(reanimated.timings[1]!.reduceMotion).toBe(reanimated.ReduceMotion.Never);

  act(() => h.driver.setPressed(true, compiled(press())));
  act(() => h.driver.setPressed(false, null));
  expect(reanimated.timings).toHaveLength(4);
  expect(reanimated.timings[2]!.reduceMotion).toBe(reanimated.ReduceMotion.Never);
  expect(reanimated.timings[3]!.reduceMotion).toBe(reanimated.ReduceMotion.Never);
});

test.each([
  { plays: 'a fade, then a slide', enters: fade(), exits: slide({ from: 'right' }) },
  { plays: 'a flip, then a fade', enters: flip(), exits: fade() },
])('the transform list keeps its seven entries in every frame of $plays', ({ enters, exits }) => {
  const h = mount();
  expect(keysOf(h.style())).toEqual(TRANSFORM_KEYS);

  act(() => h.driver.play(compiled(enters), 1, { onEnd() {} }));
  expect(keysOf(h.style())).toEqual(TRANSFORM_KEYS);
  act(() => reanimated.advance(0.5));
  expect(keysOf(h.style())).toEqual(TRANSFORM_KEYS);
  act(() => reanimated.flush());
  expect(keysOf(h.style())).toEqual(TRANSFORM_KEYS);

  act(() => h.driver.play(compiled(exits), -1, { onEnd() {} }));
  expect(keysOf(h.style())).toEqual(TRANSFORM_KEYS);
  act(() => reanimated.advance(0.5));
  expect(keysOf(h.style())).toEqual(TRANSFORM_KEYS);
  act(() => reanimated.flush());
  expect(keysOf(h.style())).toEqual(TRANSFORM_KEYS);
});

test('a preset without 3D gets perspective 100000', () => {
  const h = mount();
  const c = compiled(slide({ from: 'right' }));
  expect(c.uses3d).toBe(false);
  act(() => h.driver.play(c, 1, { onEnd() {} }));
  expect(transformValue(h.style(), 'perspective')).toBe(100000);
});

test('an entering flip starts edge-on and invisible at its perspective, and ends flat', () => {
  const h = mount();
  const c = compiled(flip());
  expect(c.uses3d).toBe(true);
  act(() => h.driver.play(c, 1, { onEnd() {} }));
  expect(transformValue(h.style(), 'perspective')).toBe(800);
  expect(transformValue(h.style(), 'rotateY')).toBe('90deg');
  expect(transformValue(h.style(), 'rotateX')).toBe('0deg');
  expect(h.style().opacity).toBeCloseTo(0, 6);

  act(() => reanimated.flush());
  expect(transformValue(h.style(), 'perspective')).toBe(800);
  expect(transformValue(h.style(), 'rotateY')).toBe('0deg');
  expect(h.style().opacity).toBe(1);
});

test('a flip about the x axis turns rotateX, and a fade after it is flat again', () => {
  const h = mount();
  act(() => h.driver.play(compiled(flip({ axis: 'x', angle: -90 })), -1, { onEnd() {} }));
  act(() => reanimated.flush());
  expect(transformValue(h.style(), 'rotateX')).toBe('-90deg');
  expect(transformValue(h.style(), 'rotateY')).toBe('0deg');

  act(() => h.driver.play(compiled(fade()), 1, { onEnd() {} }));
  expect(transformValue(h.style(), 'perspective')).toBe(100000);
  expect(transformValue(h.style(), 'rotateX')).toBe('0deg');
});

test('the style evaluates the pose of a custom live preset', () => {
  const wobble = defineLivePreset('wobble', {
    defaults: { degrees: 5 },
    duration: () => 0.5,
    pack(params, out) {
      out[0] = params.degrees;
      return out.subarray(0, 1);
    },
    pose(t, direction, w, _h, params, out) {
      'worklet';
      out.rotationDeg = Math.sin(t * 20) * params[0]!;
      out.tx = direction * w * (1 - t);
      out.opacity = 0.5 + 0.5 * t;
    },
  });
  const h = mount();
  act(() => h.driver.play(compiled(wobble({ degrees: 8 })), 1, { onEnd() {} }));
  expect(keysOf(h.style())).toEqual(TRANSFORM_KEYS);
  expect(transformValue(h.style(), 'rotate')).toBe('0deg');
  expect(transformValue(h.style(), 'translateX')).toBe(100);
  expect(h.style().opacity).toBe(0.5);

  // Half way through the 0.5 s run.
  act(() => reanimated.advance(0.5));
  expect(Number.parseFloat(String(transformValue(h.style(), 'rotate')))).toBeCloseTo(
    Math.sin(10) * 8,
    3,
  );
  expect(transformValue(h.style(), 'translateX')).toBeCloseTo(50, 3);
  expect(h.style().opacity).toBeCloseTo(0.75, 4);

  act(() => reanimated.flush());
  expect(Number.parseFloat(String(transformValue(h.style(), 'rotate')))).toBeCloseTo(
    Math.sin(20) * 8,
    3,
  );
  expect(transformValue(h.style(), 'translateX')).toBe(0);
  expect(h.style().opacity).toBe(1);
});

test('the shadow of a live emerge follows the pose: its opacity, and the brightness of the element', () => {
  const h = mount();
  const c = compiled(emerge({ duration: 0.4, easing: 'linear', shadow: { opacity: 0.5, lag: 0 } }));
  act(() => h.driver.play(c, 1, { onEnd() {} }));

  // The shadow starts at its opacity of 0.5, which darkens the element to half its brightness.
  expect(Object.keys(h.shadowStyle())).toEqual(['opacity']);
  expect(h.shadowStyle().opacity).toBeCloseTo(0.5, 6);
  expect(h.style().filter).toHaveLength(1);
  expect(Object.keys(h.style().filter![0]!)).toEqual(['brightness']);
  expect(h.style().filter![0]!.brightness).toBeCloseTo(0.5, 6);

  // A quarter of the way, on a linear easing: a quarter of the shadow is gone.
  act(() => reanimated.advance(0.25));
  expect(h.shadowStyle().opacity).toBeCloseTo(0.375, 5);
  expect(h.style().filter![0]!.brightness).toBeCloseTo(0.625, 5);

  act(() => reanimated.flush());
  expect(h.shadowStyle()).toEqual({ opacity: 0 });
  expect(h.style().filter).toEqual([{ brightness: 1 }]);
});

test('an exiting emerge darkens from rest, and moves along its angle', () => {
  const h = mount();
  const c = compiled(emerge({ angle: 90, distance: 20, shadow: { opacity: 0.5 } }));
  act(() => h.driver.play(c, -1, { onEnd() {} }));
  expect(h.shadowStyle().opacity).toBe(0);
  expect(h.style().filter).toEqual([{ brightness: 1 }]);
  expect(transformValue(h.style(), 'translateX')).toBeCloseTo(0, 6);

  act(() => reanimated.flush());
  expect(h.shadowStyle().opacity).toBeCloseTo(0.5, 6);
  expect(h.style().filter![0]!.brightness).toBeCloseTo(0.5, 6);
  expect(transformValue(h.style(), 'translateX')).toBeCloseTo(-20, 5);
});

test('the shadow follows an external progress too', () => {
  const h = mount();
  const progress = { value: 0 };
  const c = compiled(emerge({ easing: 'linear', shadow: { opacity: 0.5 } }));
  act(() => h.driver.play(c, 1, { progress, onEnd() {} }));
  expect(h.shadowStyle().opacity).toBeCloseTo(0.5, 6);
  progress.value = 0.5;
  expect(h.shadowStyle().opacity).toBeCloseTo(0.25, 5);
  progress.value = 1;
  expect(h.shadowStyle().opacity).toBe(0);
});

test('only a live emerge sets a filter, and without one the shadow is transparent', () => {
  const h = mount();
  expect(h.shadowStyle()).toEqual({ opacity: 0 });
  expect('filter' in h.style()).toBe(false);

  act(() => h.driver.play(compiled(fade()), 1, { onEnd() {} }));
  expect(h.shadowStyle()).toEqual({ opacity: 0 });
  expect('filter' in h.style()).toBe(false);

  act(() => h.driver.play(compiled(emerge()), 1, { onEnd() {} }));
  expect('filter' in h.style()).toBe(true);

  act(() => h.driver.play(compiled(slide()), -1, { onEnd() {} }));
  act(() => reanimated.advance(0.5));
  expect(h.shadowStyle()).toEqual({ opacity: 0 });
  expect(h.style().filter).toEqual([{ brightness: 1 }]);
});

// Reanimated keeps the last value of a key that leaves the style, so a filter that went away
// would leave the element as dark as the interrupted emerge had made it.
test.each([
  { by: 'a fade', interrupts: fade() },
  { by: 'a played press', interrupts: press() },
])(
  'an emerge interrupted by $by leaves the filter in the style, at brightness 1',
  ({ interrupts }) => {
    const h = mount();
    const c = compiled(emerge({ duration: 2, easing: 'linear', shadow: { opacity: 0.5, lag: 0 } }));
    act(() => h.driver.play(c, 1, { onEnd() {} }));
    act(() => reanimated.advance(0.5));
    expect(h.style().filter![0]!.brightness).toBeCloseTo(0.75, 5);

    act(() => h.driver.play(compiled(interrupts), -1, { onEnd() {} }));
    expect(h.style().filter).toEqual([{ brightness: 1 }]);
    expect(h.shadowStyle()).toEqual({ opacity: 0 });
    act(() => reanimated.advance(0.5));
    expect(h.style().filter).toEqual([{ brightness: 1 }]);
    act(() => reanimated.flush());
    expect(h.style().filter).toEqual([{ brightness: 1 }]);
  },
);

test('a new reset key leaves the filter of an earlier emerge in the style, at brightness 1', () => {
  const h = mount(false, 'a');
  const c = compiled(emerge({ duration: 2, easing: 'linear', shadow: { opacity: 0.5, lag: 0 } }));
  act(() => h.driver.play(c, 1, { onEnd() {} }));
  act(() => reanimated.advance(0.5));

  h.rerender(false, 'b');
  expect(h.style().filter).toEqual([{ brightness: 1 }]);
});

const SLOW_EMERGE = { duration: 2, easing: 'linear', shadow: { opacity: 0.5, lag: 0 } } as const;

test('with an overlay the style has no filter key before, during and after an emerge', () => {
  const h = mount(false, undefined, true);
  expect('filter' in h.style()).toBe(false);

  for (const direction of [1, -1] as const) {
    act(() => h.driver.play(compiled(emerge(SLOW_EMERGE)), direction, { onEnd() {} }));
    expect('filter' in h.style()).toBe(false);
    act(() => reanimated.advance(0.5));
    expect('filter' in h.style()).toBe(false);
    expect(h.shadowStyle().opacity).toBeGreaterThan(0);
    act(() => reanimated.flush());
    expect('filter' in h.style()).toBe(false);
  }
  expect(Object.keys(h.style()).sort()).toEqual(['opacity', 'transform']);
});

test.each([
  { by: 'a fade', interrupts: fade() },
  { by: 'a played press', interrupts: press() },
])(
  'with an overlay an emerge interrupted by $by leaves no filter key, and a clear overlay',
  ({ interrupts }) => {
    const h = mount(false, undefined, true);
    act(() => h.driver.play(compiled(emerge(SLOW_EMERGE)), 1, { onEnd() {} }));
    act(() => reanimated.advance(0.5));
    expect(h.shadowStyle().opacity).toBeGreaterThan(0);

    act(() => h.driver.play(compiled(interrupts), -1, { onEnd() {} }));
    expect('filter' in h.style()).toBe(false);
    expect(h.shadowStyle()).toEqual({ opacity: 0 });
    act(() => reanimated.advance(0.5));
    expect('filter' in h.style()).toBe(false);
    act(() => reanimated.flush());
    expect('filter' in h.style()).toBe(false);
  },
);

test('with an overlay a new reset key leaves no filter key, and a clear overlay', () => {
  const h = mount(false, 'a', true);
  act(() => h.driver.play(compiled(emerge(SLOW_EMERGE)), 1, { onEnd() {} }));
  act(() => reanimated.advance(0.5));

  h.rerender(false, 'b');
  expect('filter' in h.style()).toBe(false);
  expect(h.shadowStyle()).toEqual({ opacity: 0 });
});

const channelsOf = (color: string | undefined): number[] => {
  const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color ?? '');
  if (match === null) throw new Error(`not an rgb() colour: ${color}`);
  return match.slice(1).map(Number);
};

// A brightness b under a shadow of opacity s gives c·b·(1−s) + shadow·s. One layer of opacity
// 1 − b·(1−s) in the colour shadow·s / (1 − b·(1−s)) gives the same.
test.each([
  { shadow: 'a black', color: '#000', rgb: [0, 0, 0], lag: 0 },
  { shadow: 'a coloured', color: '#ff8000', rgb: [255, 128, 0], lag: 0 },
  { shadow: 'a coloured, lagging', color: '#3366cc', rgb: [51, 102, 204], lag: 0.3 },
])(
  'the overlay darkens as a brightness under $shadow shadow does, at the start, the middle and the end',
  ({ color, rgb, lag }) => {
    const h = mount(false, undefined, true);
    const c = compiled(
      emerge({ duration: 0.4, easing: 'linear', shadow: { color, opacity: 0.5, lag } }),
    );
    const pixel = [200, 120, 40];
    act(() => h.driver.play(c, 1, { onEnd() {} }));

    for (const at of [0, 0.5, 1]) {
      if (at === 0.5) act(() => reanimated.advance(0.5));
      if (at === 1) act(() => reanimated.flush());
      const { brightness: b, shadowOpacity: s } = livePoseAt(c, at * c.duration, 1);
      const opacity = 1 - b * (1 - s);

      const style = h.shadowStyle();
      expect(Object.keys(style).sort()).toEqual(['backgroundColor', 'opacity']);
      expect(style.opacity).toBeCloseTo(opacity, 6);
      const drawn = channelsOf(style.backgroundColor);
      for (let i = 0; i < 3; i++) {
        const tint = opacity === 0 ? 0 : (rgb[i]! * s) / opacity;
        expect(Math.abs(drawn[i]! - tint)).toBeLessThanOrEqual(0.5);
        // What the eye gets: the pixel under the overlay, against the pixel filtered and shadowed.
        const filtered = pixel[i]! * b * (1 - s) + rgb[i]! * s;
        const covered = pixel[i]! * (1 - style.opacity) + drawn[i]! * style.opacity;
        expect(Math.abs(covered - filtered)).toBeLessThanOrEqual(0.5);
      }
    }
    // At the end nothing is left to darken: the opacity is 0, and the colour divides by nothing.
    expect(h.shadowStyle()).toEqual({ opacity: 0, backgroundColor: 'rgb(0, 0, 0)' });
  },
);

// What the test above reads its expectations from is not a pose that makes the formula trivial.
test('an emerge starts half dark under a shadow of 0.5, and a lag holds the brightness back', () => {
  const plain = compiled(emerge({ easing: 'linear', shadow: { opacity: 0.5, lag: 0 } }));
  expect(livePoseAt(plain, 0, 1).brightness).toBeCloseTo(0.5, 6);
  expect(livePoseAt(plain, 0, 1).shadowOpacity).toBeCloseTo(0.5, 6);
  const lagging = compiled(emerge({ easing: 'linear', shadow: { opacity: 0.5, lag: 0.3 } }));
  const mid = livePoseAt(lagging, lagging.duration / 2, 1);
  expect(Math.abs(mid.brightness - (1 - mid.shadowOpacity))).toBeGreaterThan(0.01);
});

test('the alpha of a translucent shadow colour thins the shadow, not the brightness', () => {
  const h = mount(false, undefined, true);
  const c = compiled(
    emerge({ easing: 'linear', shadow: { color: '#ff000080', opacity: 0.5, lag: 0 } }),
  );
  act(() => h.driver.play(c, 1, { onEnd() {} }));
  const s = 0.5 * (128 / 255);
  const opacity = 1 - 0.5 * (1 - s);
  expect(h.shadowStyle().opacity).toBeCloseTo(opacity, 6);
  expect(channelsOf(h.shadowStyle().backgroundColor)).toEqual([
    Math.round((255 * s) / opacity),
    0,
    0,
  ]);
});

test('a shadow colour React Native cannot read is drawn in black', () => {
  const h = mount(false, undefined, true);
  const c = compiled(emerge({ shadow: { color: 'no-such-colour', opacity: 0.5, lag: 0 } }));
  act(() => h.driver.play(c, 1, { onEnd() {} }));
  expect(h.shadowStyle().opacity).toBeCloseTo(0.75, 6);
  expect(h.shadowStyle().backgroundColor).toBe('rgb(0, 0, 0)');
});

test('without an overlay the shadow style is the opacity of the shadow alone', () => {
  const h = mount();
  const c = compiled(emerge({ shadow: { color: '#ff8000', opacity: 0.5, lag: 0 } }));
  act(() => h.driver.play(c, 1, { onEnd() {} }));
  expect(h.shadowStyle()).toEqual({ opacity: 0.5 });
});

test('a live emerge never sets experimental_backgroundImage, in any frame', () => {
  const h = mount();
  const keys = new Set<string>();
  const collect = (): void => {
    for (const key of Object.keys(h.style())) keys.add(key);
    for (const key of Object.keys(h.shadowStyle())) keys.add(key);
  };
  for (const direction of [1, -1] as const) {
    act(() => h.driver.play(compiled(emerge({ angle: 45 })), direction, { onEnd() {} }));
    collect();
    act(() => reanimated.advance(0.5));
    collect();
    act(() => reanimated.flush());
    collect();
  }
  expect([...keys].sort()).toEqual(['filter', 'opacity', 'transform']);
});

// A scan of the text, so a comment that names the property counts as well as code that sets it.
test('no source file of the native driver or the RN wrappers names backgroundImage', () => {
  const src = join(import.meta.dir, '..', '..', 'src');
  const files = [...sourceFiles(join(src, 'native')), ...sourceFiles(join(src, 'rn'))];
  expect(files.length).toBeGreaterThan(0);
  const offenders = files.filter((file) => /backgroundImage/.test(readFileSync(file, 'utf8')));
  expect(offenders).toEqual([]);
});

test('an entering slide starts at its distance and ends at rest', () => {
  const h = mount();
  act(() => h.driver.play(compiled(slide({ from: 'right', distance: 48 })), 1, { onEnd() {} }));
  expect(transformValue(h.style(), 'translateX')).toBeCloseTo(48, 6);
  expect(transformValue(h.style(), 'translateY')).toBeCloseTo(0, 6);

  act(() => reanimated.flush());
  expect(transformValue(h.style(), 'translateX')).toBeCloseTo(0, 6);
});

test('hidden.value = 1 yields opacity 0 in the same style evaluation', () => {
  const h = mount();
  expect(h.style().opacity).toBe(1);
  h.driver.hidden.value = 1;
  expect(h.style().opacity).toBe(0);
  h.driver.hidden.value = 0;
  expect(h.style().opacity).toBe(1);
});

test('hideSync is a no-op: the shared value is already live', () => {
  const h = mount();
  h.driver.hidden.value = 1;
  h.driver.hideSync();
  expect(h.driver.hidden.value).toBe(1);
  expect(reanimated.timings).toEqual([]);
});

test('pressT drives scale 0.96 while pressed, and back to 1 on release', () => {
  const h = mount();
  const pose = compiled(press({ scale: 0.96 }));
  act(() => h.driver.setPressed(true, pose));
  expect(transformValue(h.style(), 'scale')).toBe(1);
  expect(reanimated.timings.at(-1)).toMatchObject({ from: 0, toValue: 1, finished: null });
  expect(reanimated.timings.at(-1)!.duration).toBeCloseTo(120, 3);

  act(() => reanimated.flush());
  expect(transformValue(h.style(), 'scale')).toBeCloseTo(0.96, 6);

  act(() => h.driver.setPressed(false, null));
  expect(reanimated.timings.at(-1)).toMatchObject({ from: 1, toValue: 0 });
  act(() => reanimated.flush());
  expect(transformValue(h.style(), 'scale')).toBe(1);
});

test('the press pose multiplies the pose of the running preset', () => {
  const h = mount();
  act(() => h.driver.play(compiled(fade({ opacity: 0.5 })), -1, { onEnd() {} }));
  act(() => h.driver.setPressed(true, compiled(press({ scale: 0.9, opacity: 0.5 }))));
  act(() => reanimated.flush());

  expect(h.style().opacity).toBeCloseTo(0.25, 6);
  expect(transformValue(h.style(), 'scale')).toBeCloseTo(0.9, 6);
});

test('with progress, t is progress.value × duration and no timing runs', () => {
  const h = mount();
  const progress = { value: 0 };
  const onEnd = mock((_finished: boolean) => {});
  act(() =>
    h.driver.play(compiled(slide({ from: 'right', distance: 48 })), -1, { progress, onEnd }),
  );

  expect(reanimated.timings).toEqual([]);
  expect(transformValue(h.style(), 'translateX')).toBeCloseTo(0, 6);
  progress.value = 1;
  expect(transformValue(h.style(), 'translateX')).toBeCloseTo(48, 6);
  progress.value = 0;
  expect(transformValue(h.style(), 'translateX')).toBeCloseTo(0, 6);
  expect(onEnd).not.toHaveBeenCalled();
});

test('a play after a scrubbed one runs on its own clock again', () => {
  const h = mount();
  const progress = { value: 1 };
  act(() => h.driver.play(compiled(fade()), -1, { progress, onEnd() {} }));
  expect(h.style().opacity).toBe(0);

  act(() => h.driver.play(compiled(fade()), -1, { onEnd() {} }));
  expect(h.style().opacity).toBe(1);
  expect(reanimated.timings).toHaveLength(1);
});

test('reverse retraces the pose from where it is, and ends the play unfinished', () => {
  const h = mount();
  const onEnd = mock((_finished: boolean) => {});
  act(() => h.driver.play(compiled(fade({ duration: 0.4, easing: 'linear' })), -1, { onEnd }));
  act(() => reanimated.advance(0.25));
  expect(h.style().opacity).toBeCloseTo(0.75, 5);

  act(() => h.driver.reverse());
  expect(onEnd.mock.calls).toEqual([[false]]);
  expect(h.style().opacity).toBeCloseTo(0.75, 5);
  const back = reanimated.timings.at(-1)!;
  expect(back.from).toBeCloseTo(0.1, 6);
  expect(back.toValue).toBe(0);
  expect(back.duration).toBeCloseTo(100, 3);
  expect(back.easing).toBe(reanimated.linear);

  act(() => reanimated.flush());
  expect(h.style().opacity).toBe(1);
  expect(onEnd).toHaveBeenCalledTimes(1);
});

test('reverse leaves a scrubbed play alone: no timing starts, and it does not end', () => {
  const h = mount();
  const progress = { value: 0.5 };
  const onEnd = mock((_finished: boolean) => {});
  act(() => h.driver.play(compiled(fade({ easing: 'linear' })), -1, { progress, onEnd }));
  expect(h.style().opacity).toBeCloseTo(0.5, 5);

  act(() => h.driver.reverse());
  expect(onEnd).not.toHaveBeenCalled();
  expect(reanimated.timings).toEqual([]);

  // The play still follows the progress.
  progress.value = 1;
  expect(h.style().opacity).toBe(0);
});

test('cancel holds the current pose and ends with finished false, once', () => {
  const h = mount();
  const onEnd = mock((_finished: boolean) => {});
  act(() => h.driver.play(compiled(fade({ duration: 0.4, easing: 'linear' })), -1, { onEnd }));
  act(() => reanimated.advance(0.5));

  act(() => h.driver.cancel());
  expect(onEnd.mock.calls).toEqual([[false]]);
  expect(h.style().opacity).toBeCloseTo(0.5, 5);

  act(() => {
    h.driver.cancel();
    reanimated.flush();
  });
  expect(onEnd).toHaveBeenCalledTimes(1);
  expect(h.style().opacity).toBeCloseTo(0.5, 5);
});

test('cancel ends a scrubbed play too', () => {
  const h = mount();
  const onEnd = mock((_finished: boolean) => {});
  act(() => h.driver.play(compiled(fade()), -1, { progress: { value: 0.5 }, onEnd }));
  act(() => h.driver.cancel());
  expect(onEnd.mock.calls).toEqual([[false]]);
});

test('a second play ends the first unfinished, and only the second finishes', () => {
  const h = mount();
  const first = mock((_finished: boolean) => {});
  const second = mock((_finished: boolean) => {});
  act(() => h.driver.play(compiled(fade()), 1, { onEnd: first }));
  act(() => h.driver.play(compiled(slide()), -1, { onEnd: second }));
  expect(first.mock.calls).toEqual([[false]]);
  expect(second).not.toHaveBeenCalled();

  act(() => reanimated.flush());
  expect(first).toHaveBeenCalledTimes(1);
  expect(second.mock.calls).toEqual([[true]]);
});

test('dispose stops the timing without calling onEnd', () => {
  const h = mount();
  const onEnd = mock((_finished: boolean) => {});
  act(() => h.driver.play(compiled(fade()), -1, { onEnd }));
  act(() => h.driver.dispose());
  expect(reanimated.timings[0]!.finished).toBe(false);

  act(() => reanimated.flush());
  expect(onEnd).not.toHaveBeenCalled();
});

/** A driver under reset key "a", half way through an exiting fade with a press held half down. */
const midPlay = (): { h: Harness; onEnd: ReturnType<typeof mock<(finished: boolean) => void>> } => {
  const h = mount(false, 'a');
  const onEnd = mock((_finished: boolean) => {});
  act(() => h.driver.play(compiled(fade({ duration: 0.4, easing: 'linear' })), -1, { onEnd }));
  act(() => h.driver.setPressed(true, compiled(press({ scale: 0.5 }))));
  act(() => reanimated.advance(0.5));
  return { h, onEnd };
};

test('the same reset key, whatever else changes, resets nothing', () => {
  const { h, onEnd } = midPlay();
  h.rerender(true, 'a');

  // A reset with this render's hiddenUntilPlay would have hidden the element at rest.
  expect(h.driver.hidden.value).toBe(0);
  expect(h.style().opacity).toBeCloseTo(0.5, 5);
  expect(transformValue(h.style(), 'scale')).toBeCloseTo(0.75, 5);
  expect(onEnd).not.toHaveBeenCalled();
  act(() => reanimated.flush());
  expect(onEnd.mock.calls).toEqual([[true]]);
});

test('a new reset key puts the driver at rest, shown, and the play it ends gets no onEnd', () => {
  const { h, onEnd } = midPlay();
  h.driver.hidden.value = 1;
  h.rerender(false, 'b');

  expect(h.drivers.at(-1)).toBe(h.driver);
  expect(h.driver.hidden.value).toBe(0);
  expect(h.style().opacity).toBe(1);
  expect(transformValue(h.style(), 'scale')).toBe(1);
  act(() => reanimated.flush());
  expect(h.style().opacity).toBe(1);
  expect(onEnd).not.toHaveBeenCalled();
});

test('a new reset key takes the hiddenUntilPlay of its render: hidden until the next play', () => {
  const h = mount(false, 'a');
  expect(h.style().opacity).toBe(1);

  h.rerender(true, 'b');
  expect(h.driver.hidden.value).toBe(1);
  expect(h.style().opacity).toBe(0);

  act(() => h.driver.play(compiled(slide({ from: 'bottom', distance: 30 })), 1, { onEnd() {} }));
  expect(h.style().opacity).toBe(1);
  expect(h.driver.hidden.value).toBe(0);
});

/**
 * The UI thread up to its answer: the first `count` worklets given to it, or all, then the frame
 * that runs the animated styles, and the frame after it.
 */
const answerUI = (count?: number): void => {
  act(() => {
    reanimated.runUI(count);
    reanimated.frame();
    reanimated.frame();
  });
};

test('a driver is not concealed when it is made: its first style already hides it', () => {
  const h = mount(true, 'a');
  expect(h.concealed()).toBe(false);
  expect(h.style().opacity).toBe(0);
  answerUI();
  expect(h.concealed()).toBe(false);
});

// The UI thread having the reset is not the view having the pose: the animated style can run
// only at the end of a frame, after that frame's callbacks.
test('a new reset key is concealed until a frame after the one that ran the style on the reset', () => {
  const h = mount(true, 'a');
  act(() => h.driver.play(compiled(fade()), 1, { onEnd() {} }));
  act(() => reanimated.flush());
  act(() => reanimated.frame());
  expect(h.shown().opacity).toBe(1);

  h.rerender(true, 'b');
  expect(h.concealed()).toBe(true);
  expect(h.shown().opacity).toBe(1);

  // The UI thread has the reset. The view is still at rest, as the last frame left it.
  act(() => reanimated.runUI());
  expect(h.shown().opacity).toBe(1);
  expect(h.concealed()).toBe(true);

  // This frame runs the style, after its callbacks: none of them may answer yet.
  act(() => reanimated.frame());
  expect(h.shown().opacity).toBe(0);
  expect(h.concealed()).toBe(true);

  act(() => reanimated.frame());
  expect(h.concealed()).toBe(false);
  expect(h.shown().opacity).toBe(0);
});

test('a new reset key with hiddenUntilPlay is concealed until the UI thread has the reset', () => {
  const h = mount(true, 'a');
  h.rerender(true, 'b');
  expect(h.concealed()).toBe(true);
  expect(h.driver.hidden.value).toBe(1);

  // No play came. The hide the reset wrote is on the UI thread, and holds from here.
  answerUI();
  expect(h.concealed()).toBe(false);
  expect(h.driver.hidden.value).toBe(1);
  expect(h.style().opacity).toBe(0);
});

test('a play does not end the concealment: only the answer of the UI thread does', () => {
  const h = mount(true, 'a');
  h.rerender(true, 'b');
  act(() => h.driver.play(compiled(fade()), 1, { onEnd() {} }));
  expect(h.concealed()).toBe(true);
  act(() => reanimated.flush());
  expect(h.concealed()).toBe(true);

  answerUI();
  expect(h.concealed()).toBe(false);
});

test('a new reset key without hiddenUntilPlay is not concealed, and asks the UI thread nothing', () => {
  const h = mount(true, 'a');
  h.rerender(false, 'b');
  expect(h.concealed()).toBe(false);

  // Had `b` asked, its answer would be the one worklet run here, and `c` would stay concealed.
  h.rerender(true, 'c');
  expect(h.concealed()).toBe(true);
  answerUI(1);
  expect(h.concealed()).toBe(false);
});

test('the answer for an earlier reset key does not end the concealment of the current one', () => {
  const h = mount(true, 'a');
  h.rerender(true, 'b');
  h.rerender(true, 'c');
  answerUI(1);
  expect(h.concealed()).toBe(true);
  answerUI();
  expect(h.concealed()).toBe(false);
});

test('a reset key rendered again without hiddenUntilPlay stays concealed until the answer', () => {
  const h = mount(true, 'a');
  h.rerender(true, 'b');
  h.rerender(false, 'b');
  expect(h.concealed()).toBe(true);
  answerUI();
  expect(h.concealed()).toBe(false);
});

test('the driver is the same object on every render', () => {
  const h = mount();
  act(() => h.driver.play(compiled(fade()), 1, { progress: { value: 0 }, onEnd() {} }));
  h.rerender();
  expect(h.drivers.length).toBeGreaterThan(1);
  for (const driver of h.drivers) expect(driver).toBe(h.driver);
});
