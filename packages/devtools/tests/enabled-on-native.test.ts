import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { GameLoop } from '@flare-engine/core';
import { World } from '@flare-engine/ecs';
import * as RealReact from 'react';
import type { DevtoolsConfig, DevtoolsContextValue } from '../src/context.js';

// Minimal hook runtime: slots persist across renders of one mounted provider, and
// effects re-run (after their cleanup) only when a dep changes — enough to observe
// the provider's capture subscription without a React renderer.
interface EffectSlot {
  deps: readonly unknown[] | undefined;
  cleanup: (() => void) | undefined;
  run: () => void;
}

let slots: unknown[] = [];
let cursor = 0;
let pendingEffects: (() => void)[] = [];
let currentCtx: DevtoolsContextValue | null = null;
// How many times a component asked React to render again through a state setter.
let renderRequests = 0;
// The HUD or panel body renders after the provider; its hook slots start here so
// that a repeated render of the body reads the slots of its previous render.
const BODY_SLOTS = 100;

function depsChanged(prev: readonly unknown[] | undefined, next: readonly unknown[] | undefined) {
  if (prev === undefined || next === undefined) return true;
  return prev.length !== next.length || prev.some((d, i) => !Object.is(d, next[i]));
}

mock.module('react', () => ({
  ...RealReact,
  useContext: () => currentCtx,
  useState: (initial: unknown) => {
    const i = cursor++;
    if (!(i in slots)) slots[i] = initial;
    return [
      slots[i],
      (next: unknown) => {
        slots[i] =
          typeof next === 'function' ? (next as (prev: unknown) => unknown)(slots[i]) : next;
        renderRequests++;
      },
    ];
  },
  useRef: (initial: unknown) => {
    const i = cursor++;
    if (!(i in slots)) slots[i] = { current: initial };
    return slots[i];
  },
  useMemo: (factory: () => unknown, deps: readonly unknown[]) => {
    const i = cursor++;
    const prev = slots[i] as { deps: readonly unknown[]; value: unknown } | undefined;
    if (prev && !depsChanged(prev.deps, deps)) return prev.value;
    const value = factory();
    slots[i] = { deps, value };
    return value;
  },
  useEffect: (effect: () => undefined | (() => void), deps?: readonly unknown[]) => {
    const i = cursor++;
    const prev = slots[i] as EffectSlot | undefined;
    if (prev && !depsChanged(prev.deps, deps)) return;
    const slot: EffectSlot = {
      deps,
      cleanup: prev?.cleanup,
      run: () => {
        slot.cleanup?.();
        slot.cleanup = effect() ?? undefined;
      },
    };
    slots[i] = slot;
    pendingEffects.push(slot.run);
  },
}));

const platform: { OS: string } = { OS: 'ios' };
mock.module('react-native', () => ({
  Platform: platform,
  Pressable: 'Pressable',
  Text: 'Text',
  View: 'View',
}));

const { DevtoolsProvider } = await import('../src/provider.js');
const { DevtoolsHUD } = await import('../src/hud.js');
const { DevtoolsPanel } = await import('../src/panel.js');

interface ComponentElement {
  type: () => unknown;
}

function flushEffects(): void {
  for (const run of pendingEffects) run();
  pendingEffects = [];
}

/** Renders a HUD or panel body in its own slot range and runs its effects. */
function renderBody(body: ComponentElement): unknown {
  cursor = BODY_SLOTS;
  const output = body.type();
  flushEffects();
  return output;
}

/** Resolves `<DevtoolsHUD />` to its final output: `null`, or the host `View` element. */
function renderHUD(): unknown {
  const outer = DevtoolsHUD() as unknown as ComponentElement | null;
  return outer === null ? null : renderBody(outer);
}

function effectSlots(): EffectSlot[] {
  return Object.values(slots).filter(
    (slot): slot is EffectSlot => typeof slot === 'object' && slot !== null && 'cleanup' in slot,
  );
}

/** Runs the cleanup of every mounted effect, as React does when the tree unmounts. */
function unmountAll(): void {
  for (const slot of effectSlots()) slot.cleanup?.();
  slots = [];
}

/** Cleans up and re-runs every mounted effect, as StrictMode does once after mount. */
function rerunEffects(): void {
  const mounted = effectSlots();
  for (const slot of mounted) slot.cleanup?.();
  for (const slot of mounted) {
    slot.cleanup = undefined;
    slot.run();
  }
}

interface ProviderElement {
  props: { value: DevtoolsContextValue };
}

const world = new World();
let loop = new GameLoop();

interface ProviderOverrides {
  snapshot?: () => unknown;
  restore?: (snapshot: unknown) => void;
}

/** Renders (or re-renders) the mounted provider and returns its context value. */
function renderProvider(
  config?: DevtoolsConfig,
  overrides: ProviderOverrides = {},
): DevtoolsContextValue {
  cursor = 0;
  const element = DevtoolsProvider({
    world,
    loop,
    snapshot: overrides.snapshot ?? (() => ({ frame: 1 })),
    restore: overrides.restore,
    config,
  }) as unknown as ProviderElement;
  flushEffects();
  currentCtx = element.props.value;
  return currentCtx;
}

function tick(times: number): void {
  for (let i = 0; i < times; i++) loop.onUpdate.emit(1 / 60);
}

beforeEach(() => {
  slots = [];
  pendingEffects = [];
  currentCtx = null;
  renderRequests = 0;
  loop = new GameLoop();
  platform.OS = 'ios';
});

describe('DevtoolsConfig.enabledOnNative', () => {
  test('native + enabledOnNative false: context is disabled, HUD renders null, nothing is captured', () => {
    const ctx = renderProvider({ enabledOnNative: false });

    expect(ctx.enabled).toBe(false);
    expect(renderHUD()).toBeNull();

    tick(5);
    expect(ctx.buffer.length).toBe(0);
    expect(ctx.buffer.latest).toBeNull();
  });

  test('native + default config: context is enabled, HUD renders, every update is captured', () => {
    const ctx = renderProvider();

    expect(ctx.enabled).toBe(true);
    expect(renderHUD()).toMatchObject({ type: 'View' });

    tick(3);
    expect(ctx.buffer.length).toBe(3);
    expect(ctx.buffer.latest).toEqual({ frame: 1 });
  });

  test('native + enabledOnNative true: context is enabled, HUD renders, every update is captured', () => {
    const ctx = renderProvider({ enabledOnNative: true });

    expect(ctx.enabled).toBe(true);
    expect(renderHUD()).toMatchObject({ type: 'View' });

    tick(3);
    expect(ctx.buffer.length).toBe(3);
  });

  test('web + enabledOnNative false: the flag is native-only, so context is enabled and capture runs', () => {
    platform.OS = 'web';
    const ctx = renderProvider({ enabledOnNative: false });

    expect(ctx.enabled).toBe(true);

    tick(3);
    expect(ctx.buffer.length).toBe(3);
  });

  test('web HUD still returns null without reading the context (no provider mounted)', () => {
    platform.OS = 'web';
    expect(currentCtx).toBeNull();
    expect(DevtoolsHUD()).toBeNull();
  });

  test('flipping enabledOnNative on a mounted native provider unsubscribes and re-subscribes capture', () => {
    const ctx = renderProvider({ enabledOnNative: true });
    tick(2);
    expect(ctx.buffer.length).toBe(2);

    const disabled = renderProvider({ enabledOnNative: false });
    expect(disabled.enabled).toBe(false);
    expect(disabled.buffer).toBe(ctx.buffer);
    tick(4);
    expect(ctx.buffer.length).toBe(2);
    expect(renderHUD()).toBeNull();

    const reenabled = renderProvider({ enabledOnNative: true });
    expect(reenabled.enabled).toBe(true);
    tick(1);
    expect(ctx.buffer.length).toBe(3);
    expect(renderHUD()).toMatchObject({ type: 'View' });
  });
});

/** A snapshot source that numbers its captures 1, 2, 3, … */
function countingSnapshot(): () => unknown {
  let frame = 0;
  return () => ({ frame: ++frame });
}

describe('DevtoolsConfig.captureInterval', () => {
  test('captures on every Nth update: interval 3 over 7 updates captures on the 3rd and 6th', () => {
    const ctx = renderProvider({ captureInterval: 3 }, { snapshot: countingSnapshot() });

    tick(2);
    expect(ctx.buffer.length).toBe(0);
    tick(1);
    expect(ctx.buffer.length).toBe(1);
    tick(2);
    expect(ctx.buffer.length).toBe(1);
    tick(1);
    expect(ctx.buffer.length).toBe(2);
    tick(1);
    expect(ctx.buffer.length).toBe(2);
    // The source ran once per capture, not once per update.
    expect(ctx.buffer.latest).toEqual({ frame: 2 });
  });

  test('interval 2 skips the first update and captures the second', () => {
    const ctx = renderProvider({ captureInterval: 2 });

    tick(1);
    expect(ctx.buffer.length).toBe(0);
    tick(1);
    expect(ctx.buffer.length).toBe(1);
  });
});

describe('DevtoolsConfig.ringSize', () => {
  test('ringSize 2 keeps only the two newest snapshots', () => {
    const ctx = renderProvider({ ringSize: 2 }, { snapshot: countingSnapshot() });

    tick(5);
    expect(ctx.buffer.size).toBe(2);
    expect(ctx.buffer.length).toBe(2);
    expect(ctx.buffer.rewind(0)).toEqual({ frame: 5 });
    expect(ctx.buffer.rewind(1)).toEqual({ frame: 4 });
    expect(ctx.buffer.rewind(2)).toBeNull();
    expect(ctx.scrubber.available).toBe(2);
  });

  test('default ring depth is 120 frames', () => {
    const ctx = renderProvider();

    expect(ctx.buffer.size).toBe(120);
    tick(121);
    expect(ctx.buffer.length).toBe(120);
  });
});

describe('DevtoolsProvider restore', () => {
  test('scrubber.rewind hands the historical snapshot to the restore prop and pauses the loop', () => {
    const restored: unknown[] = [];
    const ctx = renderProvider(undefined, {
      snapshot: countingSnapshot(),
      restore: (s) => restored.push(s),
    });

    tick(3);
    ctx.scrubber.rewind(1);
    expect(restored).toEqual([{ frame: 2 }]);
    expect(loop.clock.timescale).toBe(0);
  });
});

interface HostElement {
  type: unknown;
  props: Record<string, unknown>;
}

function isElement(node: unknown): node is HostElement {
  return typeof node === 'object' && node !== null && 'type' in node && 'props' in node;
}

/** Every element in the tree, depth-first, without invoking nested components. */
function collectElements(node: unknown, out: HostElement[] = []): HostElement[] {
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, out);
  } else if (isElement(node)) {
    out.push(node);
    collectElements(node.props.children, out);
  }
  return out;
}

function textOf(element: HostElement): string {
  const children = element.props.children;
  return Array.isArray(children) ? children.join('') : String(children);
}

/** Resolves `<DevtoolsPanel />` on web to the elements of its body. */
function renderPanel(): HostElement[] {
  const outer = DevtoolsPanel() as unknown as ComponentElement;
  return collectElements(renderBody(outer));
}

function panelTexts(elements: HostElement[]): string[] {
  return elements.filter((e) => e.type === 'Text').map(textOf);
}

function press(element: HostElement | undefined, what: string): void {
  if (!element) throw new Error(`no panel element for ${what}`);
  (element.props.onPress as () => void)();
}

describe('DevtoolsPanel', () => {
  test('native: renders null without reading the context (no provider mounted)', () => {
    expect(currentCtx).toBeNull();
    expect(DevtoolsPanel()).toBeNull();
    platform.OS = 'android';
    expect(DevtoolsPanel()).toBeNull();
  });

  test('web without a provider: throws the documented useDevtools error', () => {
    platform.OS = 'web';
    const outer = DevtoolsPanel() as unknown as ComponentElement;
    expect(() => renderBody(outer)).toThrow('useDevtools must be used inside a <DevtoolsProvider>');
  });

  test('web: shows buffer depth, run state and the entity list', () => {
    platform.OS = 'web';
    const e1 = world.spawn();
    const e2 = world.spawn();
    try {
      renderProvider({ ringSize: 4 });
      tick(3);

      const texts = panelTexts(renderPanel());
      expect(texts).toContain('buffer 3/4');
      expect(texts).toContain('running');
      expect(texts).toContain('entities (2)');
      expect(texts).toContain(`#${e1}`);
      expect(texts).toContain(`#${e2}`);
    } finally {
      world.destroy(e1);
      world.destroy(e2);
    }
  });

  test('web: Pause / Step / Resume buttons drive the provider scrubber', () => {
    platform.OS = 'web';
    const ctx = renderProvider();
    const button = (label: string) => renderPanel().find((e) => e.props.label === label);

    press(button('Pause'), 'Pause');
    expect(loop.clock.timescale).toBe(0);
    expect(ctx.scrubber.consumeStep()).toBe(false);
    expect(panelTexts(renderPanel())).toContain('paused');

    press(button('Step'), 'Step');
    expect(ctx.scrubber.consumeStep()).toBe(true);
    expect(loop.clock.timescale).toBe(0);

    press(button('Resume'), 'Resume');
    expect(loop.clock.timescale).toBe(1);
    expect(panelTexts(renderPanel())).toContain('running');
  });

  test('web: pressing an entity row selects that entity', () => {
    platform.OS = 'web';
    const e1 = world.spawn();
    const e2 = world.spawn();
    try {
      expect(renderProvider().selectedEntity).toBeNull();

      const label = `#${e2}`;
      const row = renderPanel().find(
        (e) =>
          e.type === 'Pressable' &&
          collectElements(e.props.children).some((t) => textOf(t) === label),
      );
      press(row, label);

      expect(renderProvider().selectedEntity).toBe(e2);
    } finally {
      world.destroy(e1);
      world.destroy(e2);
    }
  });
});

/** Steps the real loop, so a paused clock hands `onUpdate` a dt of 0 as it does in an app. */
function stepLoop(times: number): void {
  for (let i = 0; i < times; i++) loop.step(1 / 60);
}

describe('DevtoolsProvider while the loop is paused', () => {
  test('captures nothing, so the rewind history survives a long pause', () => {
    const restored: unknown[] = [];
    const ctx = renderProvider(undefined, {
      snapshot: countingSnapshot(),
      restore: (s) => restored.push(s),
    });

    stepLoop(300);
    expect(ctx.buffer.rewind(0)).toEqual({ frame: 300 });
    expect(ctx.buffer.rewind(60)).toEqual({ frame: 240 });

    ctx.scrubber.pause();
    stepLoop(120);
    expect(ctx.buffer.rewind(0)).toEqual({ frame: 300 });
    expect(ctx.buffer.rewind(119)).toEqual({ frame: 181 });

    expect(ctx.scrubber.rewind(60)).toEqual({ frame: 240 });
    stepLoop(120);
    // The same offset still points at the same frame after more paused frames.
    expect(ctx.scrubber.rewind(60)).toEqual({ frame: 240 });
    expect(restored).toEqual([{ frame: 240 }, { frame: 240 }]);

    ctx.scrubber.resume();
    stepLoop(1);
    expect(ctx.buffer.rewind(0)).toEqual({ frame: 301 });
  });

  test('a pause the game made itself stops capture too', () => {
    const ctx = renderProvider(undefined, { snapshot: countingSnapshot() });

    stepLoop(2);
    loop.clock.timescale = 0;
    stepLoop(5);

    expect(ctx.buffer.length).toBe(2);
  });

  test('paused updates do not count towards captureInterval', () => {
    const ctx = renderProvider({ captureInterval: 2 }, { snapshot: countingSnapshot() });

    stepLoop(1);
    ctx.scrubber.pause();
    stepLoop(3);
    expect(ctx.buffer.length).toBe(0);

    ctx.scrubber.resume();
    stepLoop(1);
    expect(ctx.buffer.length).toBe(1);
  });
});

describe('DevtoolsProvider unmount', () => {
  test('resumes a loop the scrubber paused, at its pre-pause speed', () => {
    const ctx = renderProvider();
    loop.clock.timescale = 0.5;
    ctx.scrubber.pause();
    expect(loop.clock.timescale).toBe(0);

    unmountAll();

    expect(loop.clock.timescale).toBe(0.5);
  });

  test('resumes a loop that rewind() paused', () => {
    const ctx = renderProvider();
    tick(3);
    ctx.scrubber.rewind(1);
    expect(loop.clock.timescale).toBe(0);

    unmountAll();

    expect(loop.clock.timescale).toBe(1);
  });

  test('leaves a pause the game made itself', () => {
    renderProvider();
    loop.clock.timescale = 0;

    unmountAll();

    expect(loop.clock.timescale).toBe(0);
  });

  test('leaves a running loop at its speed', () => {
    const ctx = renderProvider();
    ctx.scrubber.pause();
    ctx.scrubber.resume();
    loop.clock.timescale = 0.3;

    unmountAll();

    expect(loop.clock.timescale).toBe(0.3);
  });

  test('a config change while paused keeps the loop paused', () => {
    const ctx = renderProvider({ captureInterval: 1 });
    ctx.scrubber.pause();

    const next = renderProvider({ captureInterval: 2 });

    expect(next.scrubber).toBe(ctx.scrubber);
    expect(loop.clock.timescale).toBe(0);
  });

  test('leaves a game pause that follows a scrubber pause the game ended itself', () => {
    const ctx = renderProvider();
    ctx.scrubber.pause();
    loop.clock.timescale = 1; // the game restarts the loop, not the scrubber
    tick(1);
    loop.clock.timescale = 0; // and later pauses on its own

    unmountAll();

    expect(loop.clock.timescale).toBe(0);
  });

  test('the same holds on native with enabledOnNative false, where nothing is captured', () => {
    const ctx = renderProvider({ enabledOnNative: false });
    ctx.scrubber.pause();
    loop.clock.timescale = 1;
    tick(1);
    loop.clock.timescale = 0;

    unmountAll();

    expect(ctx.buffer.length).toBe(0);
    expect(loop.clock.timescale).toBe(0);
  });

  test('paused updates do not end the scrubber pause', () => {
    const ctx = renderProvider();
    loop.clock.timescale = 0.5;
    ctx.scrubber.pause();
    tick(30);

    unmountAll();

    expect(loop.clock.timescale).toBe(0.5);
  });

  test('a ringSize change while paused keeps the loop paused and hands the pause to the new scrubber', () => {
    const ctx = renderProvider({ ringSize: 120 });
    loop.clock.timescale = 0.5;
    ctx.scrubber.pause();

    const next = renderProvider({ ringSize: 60 });

    expect(next.scrubber).not.toBe(ctx.scrubber);
    expect(loop.clock.timescale).toBe(0);
    next.scrubber.resume();
    expect(loop.clock.timescale).toBe(0.5);
  });

  test('unmount after a ringSize change while paused resumes at the pre-pause speed', () => {
    const ctx = renderProvider({ ringSize: 120 });
    loop.clock.timescale = 0.5;
    ctx.scrubber.pause();
    renderProvider({ ringSize: 60 });
    tick(3);

    unmountAll();

    expect(loop.clock.timescale).toBe(0.5);
  });

  test('a ringSize change does not hand over a pause the game made', () => {
    renderProvider({ ringSize: 120 });
    loop.clock.timescale = 0;

    renderProvider({ ringSize: 60 });
    unmountAll();

    expect(loop.clock.timescale).toBe(0);
  });

  test('a loop change while paused resumes the old loop and leaves the new one running', () => {
    const ctx = renderProvider();
    const oldLoop = loop;
    oldLoop.clock.timescale = 0.5;
    ctx.scrubber.pause();

    loop = new GameLoop();
    loop.clock.timescale = 0.25;
    renderProvider();

    expect(oldLoop.clock.timescale).toBe(0.5);
    expect(loop.clock.timescale).toBe(0.25);

    unmountAll();
    expect(loop.clock.timescale).toBe(0.25);
  });

  test('stops capturing', () => {
    const ctx = renderProvider();
    tick(2);

    unmountAll();
    tick(3);

    expect(ctx.buffer.length).toBe(2);
  });

  test('a StrictMode re-run of the mount effects leaves one capture listener and a working pause', () => {
    const ctx = renderProvider();
    renderHUD();
    rerunEffects();

    tick(15);
    expect(ctx.buffer.length).toBe(15);
    expect(renderRequests).toBe(1);

    loop.clock.timescale = 0.5;
    ctx.scrubber.pause();
    rerunEffects();
    // The re-run includes the cleanup that releases the scrubber's own pause.
    expect(loop.clock.timescale).toBe(0.5);

    ctx.scrubber.pause();
    unmountAll();
    expect(loop.clock.timescale).toBe(0.5);
  });
});

describe('DevtoolsHUD and DevtoolsPanel refresh', () => {
  test('web panel: asks for a render as the loop runs, and shows the new state when it gets one', () => {
    platform.OS = 'web';
    const e1 = world.spawn();
    try {
      renderProvider({ ringSize: 120 });
      expect(panelTexts(renderPanel())).toContain('buffer 0/120');
      expect(renderRequests).toBe(0);

      tick(14);
      expect(renderRequests).toBe(0);
      tick(1);
      expect(renderRequests).toBe(1);
      tick(35);
      expect(renderRequests).toBe(3);

      const texts = panelTexts(renderPanel());
      expect(texts).toContain('buffer 50/120');
      expect(texts).toContain('entities (1)');
    } finally {
      world.destroy(e1);
    }
  });

  test('web panel: each of Pause, Step and Resume asks for a render', () => {
    platform.OS = 'web';
    renderProvider();
    const button = (label: string) => renderPanel().find((e) => e.props.label === label);

    press(button('Pause'), 'Pause');
    expect(renderRequests).toBe(1);
    expect(loop.clock.timescale).toBe(0);

    press(button('Step'), 'Step');
    expect(renderRequests).toBe(2);

    press(button('Resume'), 'Resume');
    expect(renderRequests).toBe(3);
    expect(loop.clock.timescale).toBe(1);
  });

  test('native HUD: asks for a render as the loop runs and after each button', () => {
    const ctx = renderProvider();
    const buttons = (): HostElement[] =>
      collectElements(renderHUD()).filter((e) => typeof e.props.label === 'string');

    tick(30);
    expect(renderRequests).toBe(0);
    expect(buttons().map((b) => b.props.label)).toEqual(['||', '>|', '>']);

    tick(15);
    expect(renderRequests).toBe(1);
    expect(
      collectElements(renderHUD())
        .filter((e) => e.type === 'Text')
        .map(textOf),
    ).toContain('45/120');

    press(buttons()[0], '||');
    expect(renderRequests).toBe(2);
    expect(loop.clock.timescale).toBe(0);
    press(buttons()[1], '>|');
    expect(renderRequests).toBe(3);
    expect(ctx.scrubber.consumeStep()).toBe(true);
    press(buttons()[2], '>');
    expect(renderRequests).toBe(4);
    expect(loop.clock.timescale).toBe(1);
  });

  test('the refresh listener is removed with the component', () => {
    renderProvider();
    renderHUD();

    unmountAll();
    tick(60);

    expect(renderRequests).toBe(0);
  });

  test('native HUD with enabledOnNative false asks for no render', () => {
    renderProvider({ enabledOnNative: false });
    expect(renderHUD()).toBeNull();

    tick(60);

    expect(renderRequests).toBe(0);
  });
});
