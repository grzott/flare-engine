import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { act, type ReactNode } from 'react';
import { disintegrate, dust, fade, press, shatter } from '../../src/core/presets';
import { delay, sequence } from '../../src/core/timeline';
import {
  type ElementPlatform,
  type FlareElementHandle,
  type FlareElementOptions,
  useFlareElement,
} from '../../src/runtime/element';
import { FlarePresence } from '../../src/runtime/presence';
import { FlareContext, type FlareContextValue } from '../../src/runtime/provider-context';
import {
  createMounter,
  expectNotSameNode,
  expectSameNode,
  installDom,
  type Rendered,
} from '../support/dom';
import {
  createFakeDriver,
  createFakeFxRuntime,
  createFakeTarget,
  createTestContext,
  type FakeDriver,
  type FakeFxRuntime,
  type FakeTarget,
  staticReducedMotion,
} from '../support/fakes';
import { forgetSource } from '../support/fresh';
import { liveEndPose, livePoseAt, restLivePose } from '../support/live-pose';
import { settleAll } from '../support/run';

installDom();

type ElementHook = typeof useFlareElement;

interface BoxProps extends FlareElementOptions {
  platform: ElementPlatform;
  probe(handle: FlareElementHandle): void;
  /** The hook under test: the module's own, or that of a copy of the module imported anew. */
  useElement: ElementHook;
}

function Box({ platform, probe, useElement, ...options }: BoxProps): ReactNode {
  const handle = useElement(options, platform);
  probe(handle);
  return <div data-box="" data-phase={handle.phase} data-hold={String(handle.holdSpace)} />;
}

interface Harness {
  driver: FakeDriver;
  target: FakeTarget;
  fx: FakeFxRuntime;
  platform: ElementPlatform;
  onEntered: ReturnType<typeof mock<() => void>>;
  onExited: ReturnType<typeof mock<(finished: boolean) => void>>;
  /** The phase of every render, oldest first. */
  phases: FlareElementHandle['phase'][];
  handle(): FlareElementHandle;
  /** The tree with the element under key "a", or without it. */
  tree(show: boolean, options?: FlareElementOptions, platform?: ElementPlatform): ReactNode;
  mount(options?: FlareElementOptions): Rendered;
}

const { mount, unmountAll } = createMounter();

afterEach(unmountAll);

function harness(
  over: Partial<FlareContextValue> = {},
  targetOptions?: Parameters<typeof createFakeTarget>[0],
  useElement: ElementHook = useFlareElement,
): Harness {
  const driver = createFakeDriver();
  const target = createFakeTarget(targetOptions);
  const fx = createFakeFxRuntime();
  const ctx = createTestContext({ fx, ...over });
  const platform: ElementPlatform = { driver, target, size: () => ({ w: 100, h: 40 }) };
  let latest: FlareElementHandle | null = null;
  const h: Harness = {
    driver,
    target,
    fx,
    platform,
    onEntered: mock(() => {}),
    onExited: mock((_finished: boolean) => {}),
    phases: [],
    handle() {
      if (latest === null) throw new Error('the element has not rendered');
      return latest;
    },
    tree(show, options = {}, elementPlatform = platform) {
      return (
        <FlareContext.Provider value={ctx}>
          <FlarePresence>
            {show ? (
              <Box
                key="a"
                platform={elementPlatform}
                useElement={useElement}
                probe={(handle) => {
                  latest = handle;
                  h.phases.push(handle.phase);
                }}
                onEntered={h.onEntered}
                onExited={h.onExited}
                {...options}
              />
            ) : null}
          </FlarePresence>
        </FlareContext.Provider>
      );
    },
    mount: (options) => mount(h.tree(true, options)),
  };
  return h;
}

const boxes = (r: Rendered): Element[] => [...r.container.querySelectorAll('[data-box]')];
const phaseOf = (r: Rendered): string | null => boxes(r)[0]?.getAttribute('data-phase') ?? null;

test('enter plays on mount, onEntered after end', () => {
  const h = harness();
  const r = h.mount({ enter: fade() });

  expect(h.driver.plays).toHaveLength(1);
  expect(h.driver.plays[0]!.direction).toBe(1);
  expect(phaseOf(r)).toBe('entering');
  expect(h.onEntered).not.toHaveBeenCalled();

  act(() => h.driver.end(true));
  expect(h.onEntered).toHaveBeenCalledTimes(1);
  expect(phaseOf(r)).toBe('present');
});

test('live exit keeps child until end', () => {
  const h = harness();
  const options = { exit: fade() };
  const r = h.mount(options);
  expect(h.driver.plays).toHaveLength(0);
  expect(phaseOf(r)).toBe('present');

  r.rerender(h.tree(false, options));
  expect(boxes(r)).toHaveLength(1);
  expect(h.driver.plays).toHaveLength(1);
  expect(h.driver.plays[0]!.direction).toBe(-1);
  expect(h.onExited).not.toHaveBeenCalled();

  act(() => h.driver.end(true));
  expect(boxes(r)).toHaveLength(0);
  expect(h.onExited.mock.calls).toEqual([[true]]);
});

test('re-adding during live exit reverses', () => {
  const h = harness();
  const options = { exit: fade() };
  const r = h.mount(options);
  const node = boxes(r)[0];

  r.rerender(h.tree(false, options));
  r.rerender(h.tree(true, options));
  expect(h.driver.reversed).toBe(1);
  expect(h.onExited.mock.calls).toEqual([[false]]);
  expectSameNode(boxes(r)[0], node);
  expect(phaseOf(r)).toBe('present');

  // The reversed animation ending is not the exit ending.
  act(() => h.driver.end(true));
  expect(boxes(r)).toHaveLength(1);
  expect(h.onExited).toHaveBeenCalledTimes(1);
});

test('snapshot exit releases at handoff, onExited at end', async () => {
  const h = harness();
  const options = { exit: shatter() };
  const r = h.mount(options);

  r.rerender(h.tree(false, options));
  await settleAll();
  expect(h.fx.runs).toHaveLength(1);
  expect(h.fx.runs[0]!.options.direction).toBe(-1);
  expect(h.driver.plays).toHaveLength(0);
  expect(boxes(r)).toHaveLength(1);

  act(() => h.fx.handoff());
  expect(boxes(r)).toHaveLength(0);
  expect(h.onExited).not.toHaveBeenCalled();

  act(() => h.fx.end(true));
  expect(h.onExited.mock.calls).toEqual([[true]]);
});

test('holdSpace keeps placeholder until end', async () => {
  const h = harness();
  const options = { exit: shatter(), holdSpace: true };
  const r = h.mount(options);
  expect(boxes(r)[0]!.getAttribute('data-hold')).toBe('false');

  r.rerender(h.tree(false, options));
  await settleAll();
  act(() => h.fx.handoff());
  expect(boxes(r)).toHaveLength(1);
  expect(boxes(r)[0]!.getAttribute('data-hold')).toBe('true');
  expect(phaseOf(r)).toBe('exiting');
  expect(h.target.hidden.value).toBe(1);
  expect(h.onExited).not.toHaveBeenCalled();

  act(() => h.fx.end(true));
  expect(boxes(r)).toHaveLength(0);
  expect(h.onExited.mock.calls).toEqual([[true]]);
});

test('holdSpace: a key that returns after handoff is shown again at the end', async () => {
  const h = harness();
  const options = { exit: shatter(), holdSpace: true };
  const r = h.mount(options);

  r.rerender(h.tree(false, options));
  await settleAll();
  act(() => h.fx.handoff());
  r.rerender(h.tree(true, options));
  expect(h.fx.runs[0]!.cancelled).toBe(false);
  expect(h.onExited).not.toHaveBeenCalled();

  act(() => h.fx.end(true));
  expect(h.onExited.mock.calls).toEqual([[true]]);
  expect(boxes(r)).toHaveLength(1);
  expect(h.target.hidden.value).toBe(0);
  expect(boxes(r)[0]!.getAttribute('data-hold')).toBe('false');
  expect(phaseOf(r)).toBe('present');
  // The driver never moved the element, so there is nothing to run back.
  expect(h.driver.reversed).toBe(0);
});

test('holdSpace: a key that returns after the handoff of a timeline exit is run back to rest at the end', async () => {
  const h = harness();
  const options = {
    exit: sequence(fade({ opacity: 0.3, duration: 0.06 }), disintegrate()),
    holdSpace: true,
  };
  const r = h.mount(options);
  const node = boxes(r)[0];

  r.rerender(h.tree(false, options));
  act(() => h.driver.end(true));
  await settleAll();
  act(() => h.fx.handoff());
  r.rerender(h.tree(true, options));
  // The overlay plays on over the hidden element, which still holds the pose its fade ended on.
  expect(h.driver.reversed).toBe(0);
  expect(h.target.hidden.value).toBe(1);

  act(() => h.fx.end(true));
  expect(h.driver.reversed).toBe(1);
  expect(h.driver.plays).toHaveLength(1);
  expect(h.target.hidden.value).toBe(0);
  expectSameNode(boxes(r)[0], node);
  expect(phaseOf(r)).toBe('present');
  expect(h.onExited.mock.calls).toEqual([[true]]);
});

test('holdSpace: a timeline exit that ends with its key still gone releases without a reverse', async () => {
  const h = harness();
  const options = {
    exit: sequence(fade({ opacity: 0.3, duration: 0.06 }), disintegrate()),
    holdSpace: true,
  };
  const r = h.mount(options);

  r.rerender(h.tree(false, options));
  act(() => h.driver.end(true));
  await settleAll();
  act(() => h.fx.handoff());
  act(() => h.fx.end(true));
  expect(boxes(r)).toHaveLength(0);
  expect(h.driver.reversed).toBe(0);
});

test('cancel before handoff restores element', async () => {
  const h = harness();
  const options = { exit: shatter() };
  const r = h.mount(options);
  const node = boxes(r)[0];

  r.rerender(h.tree(false, options));
  await settleAll();
  r.rerender(h.tree(true, options));

  expect(h.fx.runs).toHaveLength(1);
  expect(h.fx.runs[0]!.cancelResults).toEqual([true]);
  expectSameNode(boxes(r)[0], node);
  expect(phaseOf(r)).toBe('present');
  expect(h.target.hidden.value).toBe(0);
  // The cancelled run's own onEnd(false) has already arrived and added nothing.
  expect(h.onExited.mock.calls).toEqual([[false]]);
});

test('same key returns after handoff enters fresh', async () => {
  const h = harness();
  const options = { enter: fade(), exit: shatter() };
  const r = h.mount(options);
  act(() => h.driver.end(true));
  const first = boxes(r)[0];

  r.rerender(h.tree(false, options));
  await settleAll();
  act(() => h.fx.handoff());
  expect(boxes(r)).toHaveLength(0);

  const second = createFakeDriver();
  r.rerender(h.tree(true, options, { ...h.platform, driver: second }));
  expect(second.plays).toHaveLength(1);
  expect(second.plays[0]!.direction).toBe(1);
  expect(h.driver.plays).toHaveLength(1);
  expect(h.fx.runs[0]!.cancelResults).toEqual([]);
  expect(boxes(r)).toHaveLength(1);
  expectNotSameNode(boxes(r)[0], first);

  act(() => h.fx.end(true));
  expect(h.onExited.mock.calls).toEqual([[true]]);
  expect(boxes(r)).toHaveLength(1);
  expect(phaseOf(r)).toBe('entering');
});

test('a key back between the runtime handoff and onHandoff is held, then shown at the end', async () => {
  const h = harness();
  const options = { exit: shatter() };
  const r = h.mount(options);
  r.rerender(h.tree(false, options));
  await settleAll();
  const run = h.fx.runs[0]!;
  // A native runtime hands off on the UI thread; its onHandoff reaches JS a moment later.
  run.handedOff = true;
  run.target.hidden.value = 1;
  r.rerender(h.tree(true, options));
  expect(run.cancelResults).toEqual([false]);

  act(() => run.options.onHandoff());
  expect(boxes(r)).toHaveLength(1);
  act(() => h.fx.end(true));
  expect(h.onExited.mock.calls).toEqual([[true]]);
  expect(h.target.hidden.value).toBe(0);
  expect(phaseOf(r)).toBe('present');

  r.rerender(h.tree(false, options));
  expect(phaseOf(r)).toBe('exiting');
  await settleAll();
  expect(h.fx.runs).toHaveLength(2);
});

test('capture resolves after unmount: the run is cancelled, and its late end is ignored', async () => {
  const h = harness({}, { deferCapture: true });
  const options = { exit: shatter() };
  const r = h.mount(options);

  r.rerender(h.tree(false, options));
  await settleAll();
  expect(h.fx.runs).toHaveLength(1);
  expect(h.target.captures).toHaveLength(1);

  // An ancestor takes the whole subtree away while the capture is in flight.
  r.rerender(null);
  expect(h.onExited.mock.calls).toEqual([[true]]);
  expect(h.fx.runs[0]!.cancelResults).toEqual([true]);

  // The cancelled run answers `onEnd(false)` once its capture lands. The element hears nothing
  // more of it, and does not show a target it never hid.
  h.target.landCaptures();
  await settleAll();
  expect(h.target.hidden.value).toBe(0);
  expect(h.target.hideSyncs).toBe(0);
  expect(h.onExited).toHaveBeenCalledTimes(1);
});

test('ancestor unmount during the measure starts no run', async () => {
  const h = harness();
  const options = { exit: shatter() };
  const r = h.mount(options);

  r.rerender(h.tree(false, options));
  r.rerender(null);
  expect(h.onExited.mock.calls).toEqual([[true]]);

  await settleAll();
  expect(h.fx.runs).toHaveLength(0);
  expect(h.target.captures).toHaveLength(0);
  expect(h.onExited).toHaveBeenCalledTimes(1);
});

test('ancestor unmount ends a live exit at once', () => {
  const h = harness();
  const options = { exit: fade() };
  const r = h.mount(options);

  r.rerender(h.tree(false, options));
  expect(h.driver.disposed).toBe(0);
  r.rerender(null);
  expect(h.driver.disposed).toBe(1);
  expect(h.onExited.mock.calls).toEqual([[true]]);

  act(() => h.driver.end(true));
  expect(h.onExited).toHaveBeenCalledTimes(1);
});

test.each([false, true])(
  'ancestor unmount after handoff leaves the overlay running (holdSpace %p)',
  async (holdSpace) => {
    const h = harness();
    const options = { exit: shatter(), holdSpace };
    const r = h.mount(options);

    r.rerender(h.tree(false, options));
    await settleAll();
    act(() => h.fx.handoff());
    r.rerender(null);
    expect(h.fx.runs[0]!.cancelResults).toEqual([]);
    expect(h.onExited).not.toHaveBeenCalled();

    act(() => h.fx.end(true));
    expect(h.onExited.mock.calls).toEqual([[true]]);
  },
);

test('phase is exiting from the removing render until release', async () => {
  const h = harness();
  const options = { exit: shatter() };
  const r = h.mount(options);
  expect(h.phases.at(-1)).toBe('present');

  const before = h.phases.length;
  r.rerender(h.tree(false, options));
  // The very first render without the child already reports it, before any effect has run.
  expect(h.phases[before]).toBe('exiting');
  await settleAll();
  expect(h.phases.slice(before).every((phase) => phase === 'exiting')).toBe(true);
  expect(phaseOf(r)).toBe('exiting');

  act(() => h.fx.handoff());
  expect(boxes(r)).toHaveLength(0);
  expect(h.phases.slice(before).every((phase) => phase === 'exiting')).toBe(true);
});

test('phase is exiting before the snapshot handoff hides the target', async () => {
  const h = harness();
  const options = { exit: shatter() };
  const r = h.mount(options);
  // What the tree had committed at the moment the runtime hid the target.
  const phaseAtHide: (string | null)[] = [];
  const hideSync = h.target.hideSync;
  h.target.hideSync = () => {
    phaseAtHide.push(phaseOf(r));
    hideSync();
  };

  r.rerender(h.tree(false, options));
  expect(h.handle().phase).toBe('exiting');
  expect(phaseOf(r)).toBe('exiting');
  expect(h.target.hidden.value).toBe(0);

  await settleAll();
  expect(h.fx.runs[0]!.mounted).toBe(true);
  expect(h.handle().phase).toBe('exiting');
  expect(h.target.hidden.value).toBe(0);
  expect(phaseAtHide).toEqual([]);

  act(() => h.fx.handoff());
  expect(phaseAtHide).toEqual(['exiting']);
  expect(h.target.hidden.value).toBe(1);
});

test('phase returns to present when the element re-presents', () => {
  const h = harness();
  const options = { exit: fade() };
  const r = h.mount(options);

  r.rerender(h.tree(false, options));
  expect(phaseOf(r)).toBe('exiting');
  r.rerender(h.tree(true, options));
  expect(phaseOf(r)).toBe('present');
});

test.each([
  { measure: 'null', rect: null },
  { measure: 'a zero width', rect: { x: 0, y: 0, width: 0, height: 20 } },
  { measure: 'a zero height', rect: { x: 0, y: 0, width: 20, height: 0 } },
])('a measure of $measure exits immediately', async ({ rect }) => {
  const h = harness({}, { rect });
  const options = { exit: shatter() };
  const r = h.mount(options);

  r.rerender(h.tree(false, options));
  await settleAll();
  expect(h.fx.runs).toHaveLength(0);
  expect(h.target.captures).toHaveLength(0);
  expect(h.driver.plays).toHaveLength(0);
  expect(boxes(r)).toHaveLength(0);
  expect(h.onExited.mock.calls).toEqual([[true]]);
});

test('no fx runtime → live fallback', () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const h = harness({ fx: null });
    const options = { exit: shatter() };
    const r = h.mount(options);

    r.rerender(h.tree(false, options));
    expect(h.driver.plays).toHaveLength(1);
    expect(h.driver.plays[0]!.direction).toBe(-1);
    // The default fallback, fade({ opacity: 0, duration: 0.15 }): it ends transparent, in place.
    expect(h.driver.plays[0]!.c.duration).toBeCloseTo(0.15, 6);
    expect(liveEndPose(h.driver.plays[0]!.c, -1)).toEqual({ ...restLivePose(), opacity: 0 });
    expect(h.target.captures).toHaveLength(0);
    expect(boxes(r)).toHaveLength(1);

    act(() => h.driver.end(true));
    expect(boxes(r)).toHaveLength(0);
    expect(h.onExited.mock.calls).toEqual([[true]]);
  } finally {
    warn.mockRestore();
  }
});

test('no fx runtime → one warning in the life of the module, however many elements fall back', async () => {
  // The module warns once per process and has no reset, so this test takes a copy of its own.
  forgetSource('runtime/element');
  const fresh = await import('../../src/runtime/element');
  expect(fresh.useFlareElement).not.toBe(useFlareElement);

  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const options = { exit: shatter() };
    const first = harness({ fx: null }, undefined, fresh.useFlareElement);
    first.mount(options).rerender(first.tree(false, options));
    expect(first.driver.plays).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain('FlareFxHost');

    const second = harness({ fx: null }, undefined, fresh.useFlareElement);
    second.mount(options).rerender(second.tree(false, options));
    expect(second.driver.plays).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
  } finally {
    warn.mockRestore();
  }
});

test('reduced motion from the system → the live fallback, and no run', async () => {
  const h = harness({ reducedMotion: staticReducedMotion(true) });
  const options = { exit: shatter({ fallback: fade({ opacity: 0.5, duration: 0.2 }) }) };
  const r = h.mount(options);
  r.rerender(h.tree(false, options));
  await settleAll();
  expect(h.fx.runs).toHaveLength(0);
  expect(h.driver.plays).toHaveLength(1);
  expect(h.driver.plays[0]!.c.duration).toBeCloseTo(0.2, 6);
});

test("reduceMotion 'never' → the snapshot runs, though the system reduces motion", async () => {
  const h = harness({ reducedMotion: staticReducedMotion(true) });
  const options: FlareElementOptions = { exit: shatter(), reduceMotion: 'never' };
  const r = h.mount(options);
  r.rerender(h.tree(false, options));
  await settleAll();
  expect(h.fx.runs).toHaveLength(1);
  expect(h.driver.plays).toHaveLength(0);
});

test("reduceMotion 'always' → the live fallback, though the system does not reduce motion", async () => {
  const h = harness();
  const options: FlareElementOptions = { exit: shatter(), reduceMotion: 'always' };
  const r = h.mount(options);
  r.rerender(h.tree(false, options));
  await settleAll();
  expect(h.fx.runs).toHaveLength(0);
  expect(h.driver.plays).toHaveLength(1);
});

test('external progress is passed to driver and fx', async () => {
  const h = harness();
  const progress = { value: 0.3 };
  const options = { enter: fade(), exit: shatter(), progress };
  const r = h.mount(options);
  expect(h.driver.plays[0]!.progress).toBe(progress);

  r.rerender(h.tree(false, options));
  await settleAll();
  expect(h.fx.runs[0]!.options.progress).toBe(progress);
});

test('exitOn press plays exit then onExited', () => {
  const h = harness();
  const options: FlareElementOptions = {
    exit: fade(),
    press: press({ scale: 0.5 }),
    exitOn: 'press',
  };
  const r = h.mount(options);

  act(() => h.handle().onPressIn({ x: 10, y: 5 }));
  expect(h.driver.presses).toHaveLength(1);
  expect(h.driver.presses[0]!.pressed).toBe(true);
  // The pose handed over is the press preset's: held down, it scales the element and no more.
  const pressed = h.driver.presses[0]!.c!;
  expect(livePoseAt(pressed, pressed.duration, 1, 1)).toEqual({ ...restLivePose(), scale: 0.5 });
  act(() => h.handle().onPressOut());
  expect(h.driver.presses[1]).toEqual({ pressed: false, c: null });
  expect(h.driver.plays).toHaveLength(0);

  act(() => h.handle().onPress());
  expect(phaseOf(r)).toBe('exiting');
  expect(h.driver.plays).toHaveLength(1);
  expect(h.driver.plays[0]!.direction).toBe(-1);
  expect(h.onExited).not.toHaveBeenCalled();

  act(() => h.driver.end(true));
  expect(h.onExited.mock.calls).toEqual([[true]]);
  expect(phaseOf(r)).toBe('released');
});

test('a press exit inside FlarePresence unmounts once the caller drops the item', () => {
  const h = harness();
  const options: FlareElementOptions = { exit: fade(), exitOn: 'press' };
  const r = h.mount(options);
  act(() => h.handle().onPress());
  act(() => h.driver.end(true));
  expect(h.onExited.mock.calls).toEqual([[true]]);
  expect(boxes(r)).toHaveLength(1);

  r.rerender(h.tree(false, options));
  expect(boxes(r)).toHaveLength(0);
});

test('a snapshot press exit inside FlarePresence unmounts once the caller drops the item', async () => {
  const h = harness();
  const options: FlareElementOptions = { exit: shatter(), exitOn: 'press' };
  const r = h.mount(options);
  act(() => h.handle().onPressIn({ x: 1, y: 1 }));
  act(() => h.handle().onPress());
  await settleAll();
  act(() => h.fx.handoff());
  act(() => h.fx.end(true));
  expect(h.onExited.mock.calls).toEqual([[true]]);

  r.rerender(h.tree(false, options));
  expect(boxes(r)).toHaveLength(0);
});

test('timeline: live entries then fx.run at the snapshot start', async () => {
  const h = harness();
  const options = { exit: sequence(fade({ opacity: 0.7, duration: 0.06 }), disintegrate()) };
  const r = h.mount(options);

  r.rerender(h.tree(false, options));
  await settleAll();
  expect(h.driver.plays).toHaveLength(1);
  expect(h.driver.plays[0]!.direction).toBe(-1);
  expect(h.driver.plays[0]!.c.duration).toBeCloseTo(0.06, 6);
  expect(h.fx.runs).toHaveLength(0);
  expect(h.target.captures).toHaveLength(0);

  act(() => h.driver.end(true));
  await settleAll();
  expect(h.fx.runs).toHaveLength(1);
  expect(h.fx.runs[0]!.preset.kind).toBe('disintegrate');
  expect(boxes(r)).toHaveLength(1);

  act(() => h.fx.handoff());
  expect(boxes(r)).toHaveLength(0);
  act(() => h.fx.end(true));
  expect(h.onExited.mock.calls).toEqual([[true]]);
});

test('timeline: a gap before the snapshot step is held by the driver', () => {
  const h = harness();
  const options = {
    exit: sequence(fade({ opacity: 0.7, duration: 0.06 }), delay(0.1), dust()),
  };
  const r = h.mount(options);
  r.rerender(h.tree(false, options));
  // The fade ends at 0.06 s; the driver holds its last pose until the snapshot step starts at
  // 0.16 s.
  expect(h.driver.plays[0]!.c.duration).toBeCloseTo(0.16, 6);
});

test('timeline without a snapshot entry is all live', () => {
  const h = harness();
  const options = {
    exit: sequence(fade({ opacity: 0.7, duration: 0.06 }), fade({ duration: 0.1 })),
  };
  const r = h.mount(options);

  r.rerender(h.tree(false, options));
  expect(h.driver.plays).toHaveLength(1);
  expect(h.driver.plays[0]!.c.duration).toBeCloseTo(0.16, 6);

  act(() => h.driver.end(true));
  expect(h.fx.runs).toHaveLength(0);
  expect(boxes(r)).toHaveLength(0);
  expect(h.onExited.mock.calls).toEqual([[true]]);
});

test('re-adding during a timeline lead-in reverses and starts no run', async () => {
  const h = harness();
  const options = { exit: sequence(fade({ opacity: 0.7, duration: 0.06 }), disintegrate()) };
  const r = h.mount(options);

  r.rerender(h.tree(false, options));
  r.rerender(h.tree(true, options));
  expect(h.driver.reversed).toBe(1);
  expect(h.onExited.mock.calls).toEqual([[false]]);

  act(() => h.driver.end(true));
  await settleAll();
  expect(h.fx.runs).toHaveLength(0);
  expect(boxes(r)).toHaveLength(1);
});

test('onFallback mid-capture plays the live fallback', async () => {
  const h = harness({}, { deferCapture: true });
  const options = { exit: shatter() };
  const r = h.mount(options);

  r.rerender(h.tree(false, options));
  await settleAll();
  expect(h.driver.plays).toHaveLength(0);

  act(() => h.fx.fallback());
  expect(h.driver.plays).toHaveLength(1);
  expect(h.driver.plays[0]!.direction).toBe(-1);
  expect(h.driver.plays[0]!.c.duration).toBeCloseTo(0.15, 6);
  expect(boxes(r)).toHaveLength(1);
  expect(h.onExited).not.toHaveBeenCalled();

  act(() => h.driver.end(true));
  expect(boxes(r)).toHaveLength(0);
  expect(h.onExited.mock.calls).toEqual([[true]]);
});

test('exitOn press captures at press-in and reuses it on release', async () => {
  const h = harness();
  const options: FlareElementOptions = { exit: shatter(), exitOn: 'press' };
  const r = h.mount(options);

  act(() => h.handle().onPressIn({ x: 10, y: 5 }));
  await settleAll();
  expect(h.target.captures).toEqual([2048]);
  expect(h.fx.runs).toHaveLength(0);

  // React Native reports the press-out before the press itself.
  act(() => h.handle().onPressOut());
  act(() => h.handle().onPress());
  await settleAll();
  expect(h.fx.runs).toHaveLength(1);
  expect(h.fx.runs[0]!.image).toBe(h.target.images[0]!);
  expect(h.fx.runs[0]!.options.press).toEqual({ x: 10, y: 5 });
  expect(h.target.captures).toHaveLength(1);
  expect(h.target.measures).toBe(1);

  act(() => h.fx.handoff());
  expect(h.target.hidden.value).toBe(1);
  expect(h.target.hideSyncs).toBe(1);
  act(() => h.fx.end(true));
  expect(h.onExited.mock.calls).toEqual([[true]]);
  expect(phaseOf(r)).toBe('released');
});

test('exitOn press: a release before the capture lands waits for it', async () => {
  const h = harness({}, { deferCapture: true });
  const options: FlareElementOptions = { exit: shatter(), exitOn: 'press' };
  const r = h.mount(options);

  act(() => h.handle().onPressIn(null));
  act(() => h.handle().onPress());
  await settleAll();
  expect(h.fx.runs).toHaveLength(1);
  expect(h.fx.runs[0]!.mounted).toBe(false);
  expect(h.target.hidden.value).toBe(0);
  expect(boxes(r)).toHaveLength(1);

  h.target.landCaptures();
  await settleAll();
  expect(h.fx.runs[0]!.mounted).toBe(true);
  expect(h.fx.runs[0]!.image).toBe(h.target.images[0]!);
  expect(h.target.captures).toHaveLength(1);
});

test('cancelled press discards the prepared capture', async () => {
  const h = harness();
  const options: FlareElementOptions = { exit: shatter(), exitOn: 'press' };
  const r = h.mount(options);

  act(() => h.handle().onPressIn({ x: 10, y: 5 }));
  await settleAll();
  act(() => h.handle().onPressOut());
  expect(h.target.captures).toHaveLength(1);
  expect(h.fx.runs).toHaveLength(0);
  expect(phaseOf(r)).toBe('present');

  // A later exit that no press started takes its own capture, and no press point.
  r.rerender(h.tree(false, options));
  await settleAll();
  expect(h.fx.runs).toHaveLength(1);
  expect(h.target.captures).toHaveLength(2);
  expect(h.fx.runs[0]!.image).toBe(h.target.images[1]!);
  expect(h.fx.runs[0]!.options.press).toBeNull();
});

test('prepare() holds a capture for the next play()', async () => {
  const h = harness();
  h.mount();

  let ready = false;
  await act(async () => {
    ready = await h.handle().prepare();
  });
  expect(ready).toBe(true);
  expect(h.target.captures).toEqual([2048]);

  const results: boolean[] = [];
  act(() => {
    h.handle()
      .play(shatter())
      .then((value) => {
        results.push(value);
      });
  });
  await settleAll();
  expect(h.fx.runs).toHaveLength(1);
  expect(h.target.captures).toHaveLength(1);

  act(() => h.fx.handoff());
  act(() => h.fx.end(true));
  await settleAll();
  expect(results).toEqual([true]);
  expect(h.onExited).not.toHaveBeenCalled();
});

test('onFx reports the start and end of each cause', () => {
  const h = harness();
  const events: string[] = [];
  const options: FlareElementOptions = {
    enter: fade(),
    exit: fade(),
    onFx: (e) => events.push(`${e.cause}:${e.phase}:${e.finished}`),
  };
  const r = h.mount(options);
  act(() => h.driver.end(true));
  r.rerender(h.tree(false, options));
  act(() => h.driver.end(true));
  expect(events).toEqual([
    'enter:start:false',
    'enter:end:true',
    'exit:start:false',
    'exit:end:true',
  ]);
});

test('an element removed while entering: the enter ends unfinished and its late end is ignored', () => {
  const h = harness();
  const events: string[] = [];
  const options: FlareElementOptions = {
    enter: fade(),
    exit: fade(),
    onFx: (e) => events.push(`${e.cause}:${e.phase}:${e.finished}`),
  };
  const r = h.mount(options);
  expect(phaseOf(r)).toBe('entering');

  r.rerender(h.tree(false, options));
  expect(events).toEqual(['enter:start:false', 'enter:end:false', 'exit:start:false']);
  expect(h.driver.plays.map((play) => play.direction)).toEqual([1, -1]);
  expect(h.onEntered).not.toHaveBeenCalled();

  // The driver reports the replaced enter animation as over, after the exit took the element.
  act(() => h.driver.plays[0]!.onEnd(true));
  expect(h.onEntered).not.toHaveBeenCalled();
  expect(events).toEqual(['enter:start:false', 'enter:end:false', 'exit:start:false']);
  expect(phaseOf(r)).toBe('exiting');
  expect(boxes(r)).toHaveLength(1);
  expect(h.onExited).not.toHaveBeenCalled();

  act(() => h.driver.end(true));
  expect(boxes(r)).toHaveLength(0);
  expect(h.onExited.mock.calls).toEqual([[true]]);
  expect(events.at(-1)).toBe('exit:end:true');
});

test.each([
  ['without holdSpace', false],
  ['with holdSpace', true],
])(
  'an exit during a drawing snapshot enter leaves one run playing, %s',
  async (_name, holdSpace) => {
    const h = harness();
    const events: string[] = [];
    const options: FlareElementOptions = {
      enter: shatter(),
      exit: shatter(),
      holdSpace,
      onFx: (e) => events.push(`${e.cause}:${e.phase}:${e.finished}`),
    };
    const r = h.mount(options);
    await settleAll();
    act(() => h.fx.handoff());
    const enter = h.fx.runs[0]!;
    expect(enter.options.direction).toBe(1);
    expect(enter.mounted).toBe(true);
    expect(h.target.hidden.value).toBe(1);

    r.rerender(h.tree(false, options));
    // The enter's overlay is gone and the element is whole again, for the exit to capture.
    expect(enter.cancelResults).toEqual([true]);
    expect(enter.mounted).toBe(false);
    expect(h.target.hidden.value).toBe(0);
    expect(events).toEqual(['enter:start:false', 'enter:end:false', 'exit:start:false']);

    await settleAll();
    expect(h.fx.runs).toHaveLength(2);
    expect(h.fx.runs.filter((run) => run.mounted)).toEqual([h.fx.runs[1]!]);
    act(() => h.fx.handoff());
    expect(h.target.hidden.value).toBe(1);
    expect(boxes(r)).toHaveLength(holdSpace ? 1 : 0);
    expect(h.onEntered).not.toHaveBeenCalled();
    expect(h.onExited).not.toHaveBeenCalled();

    act(() => h.fx.end(true));
    expect(boxes(r)).toHaveLength(0);
    expect(h.onEntered).not.toHaveBeenCalled();
    expect(h.onExited.mock.calls).toEqual([[true]]);
    expect(events).toEqual([
      'enter:start:false',
      'enter:end:false',
      'exit:start:false',
      'exit:end:true',
    ]);
  },
);

test('an unmount during a drawing snapshot enter, with no exit, cancels the run once', async () => {
  const h = harness();
  const events: string[] = [];
  const options: FlareElementOptions = {
    enter: shatter(),
    onFx: (e) => events.push(`${e.cause}:${e.phase}:${e.finished}`),
  };
  const r = h.mount(options);
  await settleAll();
  act(() => h.fx.handoff());
  const enter = h.fx.runs[0]!;
  expect(enter.mounted).toBe(true);

  // An ancestor takes the element away: there is nothing left for the overlay to assemble.
  r.rerender(null);
  expect(enter.cancelResults).toEqual([true]);
  expect(enter.mounted).toBe(false);
  expect(events).toEqual(['enter:start:false', 'enter:end:false']);

  await settleAll();
  expect(h.fx.runs).toHaveLength(1);
  expect(enter.cancelResults).toEqual([true]);
  expect(events).toEqual(['enter:start:false', 'enter:end:false']);
  expect(h.onEntered).not.toHaveBeenCalled();
  expect(h.onExited).not.toHaveBeenCalled();
});

test('an unmount after the handoff of a snapshot play() leaves the overlay running', async () => {
  const h = harness();
  const r = h.mount();
  const played = mock((_finished: boolean) => {});
  act(() => {
    h.handle().play(shatter()).then(played);
  });
  await settleAll();
  act(() => h.fx.handoff());

  r.rerender(null);
  expect(h.fx.runs[0]!.cancelResults).toEqual([]);
  expect(h.fx.runs[0]!.mounted).toBe(true);

  act(() => h.fx.end(true));
  await settleAll();
  expect(played.mock.calls).toEqual([[true]]);
});

test('a removed element without an exit preset is released at once', () => {
  const h = harness();
  const r = h.mount();
  r.rerender(h.tree(false));
  expect(boxes(r)).toHaveLength(0);
  expect(h.onExited.mock.calls).toEqual([[true]]);
});
