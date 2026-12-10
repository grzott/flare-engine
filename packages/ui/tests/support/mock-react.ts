import { mock } from 'bun:test';

export interface UiMockOptions {
  /**
   * 'static' (default): every component call starts from its initial state and
   * effects never run. 'stateful': `useState` / `useRef` / `useEffect` keep slots
   * across calls, driven by `resetHookIndices`, `flushEffects` and `resetHooks`.
   */
  hooks?: 'static' | 'stateful';
}

interface EffectSlot {
  deps: unknown[] | undefined;
  cleanup: (() => void) | undefined;
}

type EffectFn = () => unknown;

const stateStore: unknown[] = [];
let stateIndex = 0;
const refStore: Array<{ current: unknown }> = [];
let refIndex = 0;
const effectStore: Array<EffectSlot | undefined> = [];
let effectIndex = 0;
const pendingEffects: Array<() => (() => void) | undefined> = [];

/** Starts the next component call at slot 0 and drops unflushed effects; stored state survives (a re-render). */
export function resetHookIndices(): void {
  stateIndex = 0;
  refIndex = 0;
  effectIndex = 0;
  pendingEffects.length = 0;
}

/** Forgets every state, ref and effect slot (a fresh mount). */
export function resetHooks(): void {
  stateStore.length = 0;
  refStore.length = 0;
  effectStore.length = 0;
  resetHookIndices();
}

/** Runs queued effects (each after its slot's previous cleanup) and returns the new cleanups. */
export function flushEffects(): Array<() => void> {
  const cleanups: Array<() => void> = [];
  let run = pendingEffects.shift();
  while (run !== undefined) {
    const cleanup = run();
    if (cleanup !== undefined) cleanups.push(cleanup);
    run = pendingEffects.shift();
  }
  return cleanups;
}

function depsChanged(prev: unknown[] | undefined, next: unknown[] | undefined): boolean {
  if (prev === undefined || next === undefined || prev.length !== next.length) return true;
  return prev.some((d, i) => !Object.is(d, next[i]));
}

function initialValue(init: unknown): unknown {
  return typeof init === 'function' ? (init as () => unknown)() : init;
}

const staticHooks = {
  useState: (init: unknown) => [initialValue(init), () => {}],
  useEffect: () => {},
  useRef: (init: unknown) => ({ current: init }),
};

const statefulHooks = {
  useState: (init: unknown) => {
    const idx = stateIndex++;
    if (stateStore[idx] === undefined) stateStore[idx] = initialValue(init);
    const setter = (val: unknown) => {
      stateStore[idx] =
        typeof val === 'function' ? (val as (prev: unknown) => unknown)(stateStore[idx]) : val;
    };
    return [stateStore[idx], setter];
  },
  useEffect: (fn: EffectFn, deps?: unknown[]) => {
    const idx = effectIndex++;
    const slot = effectStore[idx];
    if (slot !== undefined && !depsChanged(slot.deps, deps)) return;
    pendingEffects.push(() => {
      slot?.cleanup?.();
      const result = fn();
      const cleanup = typeof result === 'function' ? (result as () => void) : undefined;
      effectStore[idx] = { deps, cleanup };
      return cleanup;
    });
  },
  useRef: (init: unknown) => {
    const idx = refIndex++;
    const slot = refStore[idx] ?? { current: init };
    refStore[idx] = slot;
    return slot;
  },
};

/** What real `Children.toArray` does for these trees: deep-flatten, drop null / undefined / boolean. */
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

const jsx = (type: unknown, props: Record<string, unknown> | null) => ({
  type,
  props: props ?? {},
});

/**
 * Replaces `react`, both JSX runtimes and `react-native` with stubs under which a
 * component is a plain function returning `{ type, props }`. Call it before the
 * `await import(...)` of the component under test.
 */
export function installUiMocks(options: UiMockOptions = {}): void {
  const hooks = options.hooks === 'stateful' ? statefulHooks : staticHooks;

  mock.module('react', () => ({
    Children: { toArray: childrenToArray },
    createContext: (def: unknown) => ({
      Provider: 'Provider',
      Consumer: 'Consumer',
      _current: def,
    }),
    useContext: (ctx: { _current: unknown }) => ctx._current,
    ...hooks,
    useMemo: (fn: () => unknown) => fn(),
    useCallback: (fn: unknown) => fn,
    useId: () => 'auto-id',
    Fragment: 'Fragment',
    createElement: (
      type: unknown,
      props: Record<string, unknown> | null,
      ...children: unknown[]
    ) => ({ type, props: props ?? {}, children }),
  }));

  mock.module('react/jsx-runtime', () => ({ jsx, jsxs: jsx, jsxDEV: jsx, Fragment: 'Fragment' }));
  mock.module('react/jsx-dev-runtime', () => ({
    jsx,
    jsxs: jsx,
    jsxDEV: jsx,
    Fragment: 'Fragment',
  }));

  mock.module('react-native', () => ({
    View: 'View',
    Text: 'Text',
    Pressable: 'Pressable',
    StyleSheet: { create: (s: unknown) => s, absoluteFill: {} },
    PixelRatio: { get: () => 1 },
  }));
}
