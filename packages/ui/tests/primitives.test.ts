import { beforeEach, describe, expect, it, mock } from 'bun:test';
import type { FocusContextValue } from '../src/focus-context.js';

// Module-level hook state — declared before mock.module so closures capture them.
const stateStore: unknown[] = [];
let stateIndex = 0;
const refStore: Array<{ current: unknown }> = [];
let refIndex = 0;
interface EffectSlot {
  deps: unknown[] | undefined;
  cleanup: (() => void) | undefined;
}
const effectStore: Array<EffectSlot | undefined> = [];
let effectIndex = 0;
const pendingEffects: Array<() => (() => void) | undefined> = [];

/** Reset call indices + effects but PRESERVE stateStore / effectStore (simulates a re-render). */
function resetHookIndices(): void {
  stateIndex = 0;
  refIndex = 0;
  effectIndex = 0;
  pendingEffects.length = 0;
}

function depsChanged(prev: unknown[] | undefined, next: unknown[] | undefined): boolean {
  if (prev === undefined || next === undefined || prev.length !== next.length) return true;
  return prev.some((d, i) => !Object.is(d, next[i]));
}

/** Runs queued effects (each after its slot's previous cleanup) and returns the new cleanups. */
function flushEffects(): Array<() => void> {
  const cleanups: Array<() => void> = [];
  while (pendingEffects.length > 0) {
    const fn = pendingEffects.shift()!;
    const cleanup = fn();
    if (typeof cleanup === 'function') cleanups.push(cleanup);
  }
  return cleanups;
}

// bun's mock.module freezes the named-export set from whichever file mocks 'react' first,
// and file order is readdir order: alphabetical on Windows, but this file runs first on the
// Linux CI runner. So every mock of 'react' in this package carries the full key set —
// without `Children` here, list.test.ts's `import { Children }` fails on Linux only.
function childrenToArray(children: unknown): unknown[] {
  const out: unknown[] = [];
  const flatten = (node: unknown): void => {
    if (node === null || node === undefined || typeof node === 'boolean') return;
    if (Array.isArray(node)) {
      for (const child of node) flatten(child);
      return;
    }
    out.push(node);
  };
  flatten(children);
  return out;
}

mock.module('react', () => ({
  Children: { toArray: childrenToArray },
  createContext: (def: unknown) => ({ Provider: 'Provider', Consumer: 'Consumer', _current: def }),
  useContext: (ctx: { _current: unknown }) => ctx._current,
  useState: (init: unknown) => {
    const idx = stateIndex;
    if (stateStore[idx] === undefined) {
      stateStore[idx] = typeof init === 'function' ? (init as () => unknown)() : init;
    }
    const setter = (val: unknown) => {
      stateStore[idx] =
        typeof val === 'function' ? (val as (prev: unknown) => unknown)(stateStore[idx]) : val;
    };
    stateIndex++;
    return [stateStore[idx], setter];
  },
  useEffect: (fn: () => (() => void) | undefined, deps?: unknown[]) => {
    const idx = effectIndex++;
    const slot = effectStore[idx];
    if (slot !== undefined && !depsChanged(slot.deps, deps)) return;
    pendingEffects.push(() => {
      slot?.cleanup?.();
      const cleanup = fn();
      effectStore[idx] = { deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined };
      return cleanup;
    });
  },
  useMemo: (fn: () => unknown) => fn(),
  useCallback: (fn: unknown) => fn,
  useRef: (init: unknown) => {
    const idx = refIndex;
    if (refStore[idx] === undefined) {
      refStore[idx] = { current: init };
    }
    refIndex++;
    return refStore[idx];
  },
  useId: () => 'auto-id',
  Fragment: 'Fragment',
  createElement: (
    type: unknown,
    props: Record<string, unknown> | null,
    ...children: unknown[]
  ) => ({ type, props: props ?? {}, children }),
}));

mock.module('react/jsx-runtime', () => ({
  jsx: (type: unknown, props: Record<string, unknown> | null) => ({ type, props: props ?? {} }),
  jsxs: (type: unknown, props: Record<string, unknown> | null) => ({ type, props: props ?? {} }),
  jsxDEV: (type: unknown, props: Record<string, unknown> | null) => ({ type, props: props ?? {} }),
  Fragment: 'Fragment',
}));

mock.module('react/jsx-dev-runtime', () => ({
  jsx: (type: unknown, props: Record<string, unknown> | null) => ({ type, props: props ?? {} }),
  jsxs: (type: unknown, props: Record<string, unknown> | null) => ({ type, props: props ?? {} }),
  jsxDEV: (type: unknown, props: Record<string, unknown> | null) => ({ type, props: props ?? {} }),
  Fragment: 'Fragment',
}));

mock.module('react-native', () => ({
  View: 'View',
  Text: 'Text',
  Pressable: 'Pressable',
  StyleSheet: { create: (s: unknown) => s, absoluteFill: {} },
  PixelRatio: { get: () => 1 },
}));

const { createFocusManager } = await import('../src/focus.js');
const { FocusContext } = await import('../src/focus-context.js');
const { FocusProvider } = await import('../src/focus-provider.js');
const { Button } = await import('../src/button.js');

function setFocusContext(v: FocusContextValue | null): void {
  (FocusContext as unknown as { _current: FocusContextValue | null })._current = v;
}

/** Button's style prop is [styles.wrap, container, style]; index 1 is the container. */
function containerStyle(el: unknown): Record<string, unknown> {
  return ((el as { props: { style: unknown[] } }).props.style[1] ?? {}) as Record<string, unknown>;
}

beforeEach(() => {
  stateStore.length = 0;
  stateIndex = 0;
  refStore.length = 0;
  refIndex = 0;
  effectStore.length = 0;
  effectIndex = 0;
  pendingEffects.length = 0;
  setFocusContext(null);
});

describe('Button + FocusProvider (reactive focus)', () => {
  it('FocusProvider republishes context value on focus move', () => {
    const mgr = createFocusManager();
    mgr.register({ id: 'a', tabIndex: 0 });
    mgr.register({ id: 'b', tabIndex: 1 });
    mgr.focusFirst(); // explicit (register no longer auto-focuses)

    let el = FocusProvider({ manager: mgr, children: 'kids' });
    flushEffects();

    const v1 = (el as { props: { value: FocusContextValue } }).props.value;
    expect(v1.manager).toBe(mgr);
    expect(v1.focusedId).toBe('a');

    mgr.focus('b');

    resetHookIndices();
    el = FocusProvider({ manager: mgr, children: 'kids' });

    const v2 = (el as { props: { value: FocusContextValue } }).props.value;
    expect(v2.focusedId).toBe('b');
  });

  it('FocusProvider without autoFocus leaves focus null (no ring until a driver acts)', () => {
    const mgr = createFocusManager();
    mgr.register({ id: 'a', tabIndex: 0 });
    mgr.register({ id: 'b', tabIndex: 1 });

    const el = FocusProvider({ manager: mgr, children: 'kids' });
    flushEffects();

    expect(mgr.getFocused()).toBe(null);
    const v = (el as { props: { value: FocusContextValue } }).props.value;
    expect(v.focusedId).toBe(null);
  });

  it('FocusProvider autoFocus focuses the tab-order first node, not the first registered', () => {
    const mgr = createFocusManager();
    mgr.register({ id: 'a', tabIndex: 1 });
    mgr.register({ id: 'b', tabIndex: 0 });

    FocusProvider({ manager: mgr, autoFocus: true, children: 'kids' });
    flushEffects();

    // tab-order first (b, tabIndex 0), not registration order (a).
    expect(mgr.getFocused()).toBe('b');

    // The focus change is published to context on the next render.
    resetHookIndices();
    const el = FocusProvider({ manager: mgr, autoFocus: true, children: 'kids' });
    const v = (el as { props: { value: FocusContextValue } }).props.value;
    expect(v.focusedId).toBe('b');
  });

  it('FocusProvider autoFocus picks among Buttons that register in their own effects', () => {
    const mgr = createFocusManager();
    setFocusContext({ manager: mgr, focusedId: null });
    // React runs child effects before the parent's; the mock runs effects in call order,
    // so the Buttons are called first.
    Button({ label: 'A', focusId: 'a', tabIndex: 1 });
    Button({ label: 'B', focusId: 'b', tabIndex: 0 });
    FocusProvider({ manager: mgr, autoFocus: true, children: 'kids' });

    // Nothing is registered or focused until the effects run.
    expect(mgr.getOrder()).toEqual([]);
    expect(mgr.getFocused()).toBe(null);

    flushEffects();

    expect(mgr.getOrder()).toEqual(['b', 'a']);
    expect(mgr.getFocused()).toBe('b');
  });

  it('FocusProvider autoFocus leaves an already-focused node alone', () => {
    const mgr = createFocusManager();
    mgr.register({ id: 'a', tabIndex: 1 });
    mgr.register({ id: 'b', tabIndex: 0 });
    mgr.focus('a');

    FocusProvider({ manager: mgr, autoFocus: true, children: 'kids' });
    flushEffects();

    // 'b' is first in tab order, but focus was already on 'a' at mount.
    expect(mgr.getFocused()).toBe('a');
  });

  it('FocusProvider autoFocus is mount-time only: a node registered later is not focused', () => {
    const mgr = createFocusManager();

    FocusProvider({ manager: mgr, autoFocus: true, children: 'kids' });
    flushEffects();
    expect(mgr.getFocused()).toBe(null);

    mgr.register({ id: 'late', tabIndex: 0 });
    resetHookIndices();
    FocusProvider({ manager: mgr, autoFocus: true, children: 'kids' });
    flushEffects();

    expect(mgr.getFocused()).toBe(null);
  });

  it('FocusProvider stops following the manager once its effect cleanup has run', () => {
    const mgr = createFocusManager();
    mgr.register({ id: 'a', tabIndex: 0 });
    mgr.register({ id: 'b', tabIndex: 1 });

    FocusProvider({ manager: mgr, children: 'kids' });
    const cleanups = flushEffects();
    expect(cleanups.length).toBe(1);

    mgr.focus('a');
    resetHookIndices();
    let el = FocusProvider({ manager: mgr, children: 'kids' });
    expect((el as { props: { value: FocusContextValue } }).props.value.focusedId).toBe('a');

    for (const c of cleanups) c();
    mgr.focus('b');
    resetHookIndices();
    el = FocusProvider({ manager: mgr, children: 'kids' });

    // The manager moved to 'b'; the unsubscribed provider still holds 'a'.
    expect(mgr.getFocused()).toBe('b');
    expect((el as { props: { value: FocusContextValue } }).props.value.focusedId).toBe('a');
  });

  it('FocusProvider with no manager prop creates a working manager and keeps it', () => {
    let el = FocusProvider({ children: 'kids' });
    flushEffects();
    const v1 = (el as { props: { value: FocusContextValue } }).props.value;
    expect(v1.focusedId).toBe(null);
    expect(v1.manager.getOrder()).toEqual([]);

    v1.manager.register({ id: 'a', tabIndex: 0 });
    v1.manager.focus('a');
    resetHookIndices();
    el = FocusProvider({ children: 'kids' });
    const v2 = (el as { props: { value: FocusContextValue } }).props.value;

    expect(v2.manager).toBe(v1.manager);
    expect(v2.focusedId).toBe('a');
  });

  it('Button ring follows context.focusedId', () => {
    const mgr = createFocusManager();

    setFocusContext({ manager: mgr, focusedId: 'x' });
    resetHookIndices();
    let el = Button({ label: 'A', focusId: 'x' });

    expect(containerStyle(el).borderWidth).toBe(2);
    expect(
      (el as { props: { accessibilityState: { selected: boolean } } }).props.accessibilityState
        .selected,
    ).toBe(true);

    setFocusContext({ manager: mgr, focusedId: 'y' });
    resetHookIndices();
    el = Button({ label: 'A', focusId: 'x' });

    expect(containerStyle(el).borderWidth).toBe(1);
    expect(
      (el as { props: { accessibilityState: { selected: boolean } } }).props.accessibilityState
        .selected,
    ).toBe(false);
  });

  it('Press focuses via manager + fires onPress', () => {
    const mgr = createFocusManager();
    mgr.register({ id: 'other', tabIndex: 0 });
    mgr.register({ id: 'x', tabIndex: 1 });
    setFocusContext({ manager: mgr, focusedId: 'other' });
    let pressed = 0;
    resetHookIndices();
    const el = Button({
      label: 'A',
      focusId: 'x',
      onPress: () => {
        pressed++;
      },
    });
    (el as { props: { onPress: () => void } }).props.onPress();

    expect(mgr.getFocused()).toBe('x');
    expect(pressed).toBe(1);
  });

  it('focusOnPress: false presses without changing getFocused()', () => {
    const mgr = createFocusManager();
    mgr.register({ id: 'other', tabIndex: 0 });
    mgr.register({ id: 'x', tabIndex: 1 });
    mgr.focus('other');
    setFocusContext({ manager: mgr, focusedId: 'other' });
    let pressed = 0;
    resetHookIndices();
    const el = Button({
      label: 'A',
      focusId: 'x',
      focusOnPress: false,
      onPress: () => {
        pressed++;
      },
    });
    (el as { props: { onPress: () => void } }).props.onPress();

    expect(mgr.getFocused()).toBe('other');
    expect(pressed).toBe(1);
  });

  it('focusOnPress: false with no focus keeps it null after a press', () => {
    const mgr = createFocusManager();
    mgr.register({ id: 'x', tabIndex: 0 });
    setFocusContext({ manager: mgr, focusedId: null });
    resetHookIndices();
    const el = Button({ label: 'A', focusId: 'x', focusOnPress: false });
    (el as { props: { onPress: () => void } }).props.onPress();

    expect(mgr.getFocused()).toBe(null);
  });

  it('Disabled Button ignores press', () => {
    const mgr = createFocusManager();
    mgr.register({ id: 'a', tabIndex: 0 });
    mgr.focus('a'); // register no longer auto-focuses
    setFocusContext({ manager: mgr, focusedId: 'a' });
    let pressed = 0;
    resetHookIndices();
    const el = Button({
      label: 'A',
      focusId: 'x',
      disabled: true,
      onPress: () => {
        pressed++;
      },
    });
    (el as { props: { onPress: () => void } }).props.onPress();

    expect(pressed).toBe(0);
    expect(mgr.getFocused()).toBe('a');
    expect(containerStyle(el).opacity).toBe(0.5);
  });

  it('Button registers an activatable node + disposer unregisters', () => {
    const mgr = createFocusManager();
    setFocusContext({ manager: mgr, focusedId: null });
    let activated = 0;
    resetHookIndices();
    Button({
      label: 'A',
      focusId: 'x',
      onPress: () => {
        activated++;
      },
    });
    const cleanups = flushEffects();

    expect(mgr.getOrder().includes('x')).toBe(true);

    mgr.focus('x');
    mgr.activate();
    expect(activated).toBe(1);

    for (const c of cleanups) c();
    expect(mgr.getOrder().includes('x')).toBe(false);
  });

  it('unmounting the focused Button leaves focus null, not on a remaining node', () => {
    const mgr = createFocusManager();
    setFocusContext({ manager: mgr, focusedId: null });
    mgr.register({ id: 'other', tabIndex: 0 });
    resetHookIndices();
    Button({ label: 'A', focusId: 'x' });
    const cleanups = flushEffects();
    mgr.focus('x');

    for (const c of cleanups) c();
    expect(mgr.getOrder()).toEqual(['other']);
    expect(mgr.getFocused()).toBe(null);
  });
});

describe('Button re-renders keep focus registration in place', () => {
  it('a new inline onPress keeps focus + tab order and activate() calls the latest handler', () => {
    const mgr = createFocusManager();
    setFocusContext({ manager: mgr, focusedId: null });
    mgr.register({ id: 'a', tabIndex: 0 });
    let oldPressed = 0;
    let newPressed = 0;
    resetHookIndices();
    Button({
      label: 'X',
      focusId: 'x',
      onPress: () => {
        oldPressed++;
      },
    });
    flushEffects();
    mgr.register({ id: 'b', tabIndex: 0 });
    mgr.focus('x');
    const order = mgr.getOrder();
    expect(order).toEqual(['a', 'x', 'b']);

    resetHookIndices();
    Button({
      label: 'X',
      focusId: 'x',
      onPress: () => {
        newPressed++;
      },
    });
    flushEffects();

    expect(mgr.getFocused()).toBe('x');
    expect(mgr.getOrder()).toEqual(order);
    mgr.activate();
    expect(oldPressed).toBe(0);
    expect(newPressed).toBe(1);
  });

  it('flipping disabled on a non-focused Button leaves focus alone and keeps its position', () => {
    const mgr = createFocusManager();
    setFocusContext({ manager: mgr, focusedId: null });
    mgr.register({ id: 'a', tabIndex: 0 });
    resetHookIndices();
    Button({ label: 'X', focusId: 'x' });
    flushEffects();
    mgr.register({ id: 'b', tabIndex: 0 });
    mgr.focus('a');
    expect(mgr.getOrder()).toEqual(['a', 'x', 'b']);

    resetHookIndices();
    Button({ label: 'X', focusId: 'x', disabled: true });
    flushEffects();
    expect(mgr.getFocused()).toBe('a');
    expect(mgr.getOrder()).toEqual(['a', 'b']);

    resetHookIndices();
    Button({ label: 'X', focusId: 'x', disabled: false });
    flushEffects();
    expect(mgr.getFocused()).toBe('a');
    expect(mgr.getOrder()).toEqual(['a', 'x', 'b']);
  });

  it('a focused Button disabled in place stays focused; activate() is gated on disabled', () => {
    const mgr = createFocusManager();
    setFocusContext({ manager: mgr, focusedId: null });
    let pressed = 0;
    const onPress = () => {
      pressed++;
    };
    resetHookIndices();
    Button({ label: 'X', focusId: 'x', onPress });
    flushEffects();
    mgr.focus('x');

    resetHookIndices();
    Button({ label: 'X', focusId: 'x', onPress, disabled: true });
    flushEffects();
    expect(mgr.getFocused()).toBe('x');
    mgr.activate();
    expect(pressed).toBe(0);

    resetHookIndices();
    Button({ label: 'X', focusId: 'x', onPress, disabled: false });
    flushEffects();
    expect(mgr.getFocused()).toBe('x');
    mgr.activate();
    expect(pressed).toBe(1);
  });
});
