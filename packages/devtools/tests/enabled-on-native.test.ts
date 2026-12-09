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
}

let slots: unknown[] = [];
let cursor = 0;
let pendingEffects: (() => void)[] = [];
let currentCtx: DevtoolsContextValue | null = null;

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
        slots[i] = next;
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
    const slot: EffectSlot = { deps, cleanup: prev?.cleanup };
    slots[i] = slot;
    pendingEffects.push(() => {
      slot.cleanup?.();
      slot.cleanup = effect() ?? undefined;
    });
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

/** Resolves `<DevtoolsHUD />` to its final output: `null`, or the host `View` element. */
function renderHUD(): unknown {
  const outer = DevtoolsHUD() as unknown as ComponentElement | null;
  return outer === null ? null : outer.type();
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
  for (const run of pendingEffects) run();
  pendingEffects = [];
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
  return collectElements(outer.type());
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
    expect(() => outer.type()).toThrow('useDevtools must be used inside a <DevtoolsProvider>');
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
