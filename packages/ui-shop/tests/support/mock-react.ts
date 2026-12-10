// `@flare-engine/iap` resolves through its package exports to its built `dist/`, not its `src/`.
// `turbo test` builds it first; a direct `bun test` here runs against whatever dist is on disk.
import { mock } from 'bun:test';
import type { IAPProvider } from '@flare-engine/iap';
import { createEntitlementStore, createProductCatalog } from '@flare-engine/iap';

interface EffectSlot {
  deps: unknown[] | undefined;
  cleanup: (() => void) | undefined;
}

type EffectFn = () => unknown;
type SetterSpy = ReturnType<typeof mock<(value: unknown) => void>>;

export interface JsxEntry {
  type: unknown;
  props: Record<string, unknown>;
}

/** Every element created since the last `beginRender`, in creation order. */
export const jsxLog: JsxEntry[] = [];

/**
 * One spy per `useState` slot, in call order. A setter keeps its identity for the
 * whole mount, records every call and applies it to the stored state.
 */
export const setters: SetterSpy[] = [];

const stateStore: unknown[] = [];
const stateSet: boolean[] = [];
let stateIndex = 0;
const refStore: Array<{ current: unknown }> = [];
let refIndex = 0;
const effectStore: Array<EffectSlot | undefined> = [];
let effectIndex = 0;
const pendingEffects: Array<() => void> = [];

/** Starts the next component call: slot 0, an empty `jsxLog`, unflushed effects dropped. State, refs and effect slots survive (a re-render). */
export function beginRender(): void {
  stateIndex = 0;
  refIndex = 0;
  effectIndex = 0;
  pendingEffects.length = 0;
  jsxLog.length = 0;
}

/** Forgets every state, ref, effect and setter slot without running cleanups (a fresh mount). */
export function resetHooks(): void {
  stateStore.length = 0;
  stateSet.length = 0;
  refStore.length = 0;
  effectStore.length = 0;
  setters.length = 0;
  beginRender();
}

/** Sets the stored state of the `useState` slots, in call order, before or between renders. */
export function seedState(values: readonly unknown[]): void {
  values.forEach((value, i) => {
    stateStore[i] = value;
    stateSet[i] = true;
  });
}

/** Runs the effects the last render queued, each after its slot's previous cleanup. */
export function flushEffects(): void {
  let run = pendingEffects.shift();
  while (run !== undefined) {
    run();
    run = pendingEffects.shift();
  }
}

/** Runs every effect's cleanup, as an unmount does. */
export function unmount(): void {
  for (const slot of effectStore) slot?.cleanup?.();
  effectStore.length = 0;
}

function depsChanged(prev: unknown[] | undefined, next: unknown[] | undefined): boolean {
  if (prev === undefined || next === undefined || prev.length !== next.length) return true;
  return prev.some((d, i) => !Object.is(d, next[i]));
}

function useState(init: unknown): [unknown, SetterSpy] {
  const idx = stateIndex++;
  if (stateSet[idx] !== true) {
    stateStore[idx] = typeof init === 'function' ? (init as () => unknown)() : init;
    stateSet[idx] = true;
  }
  const setter =
    setters[idx] ??
    mock((value: unknown) => {
      stateStore[idx] =
        typeof value === 'function'
          ? (value as (prev: unknown) => unknown)(stateStore[idx])
          : value;
    });
  setters[idx] = setter;
  return [stateStore[idx], setter];
}

function useEffect(fn: EffectFn, deps?: unknown[]): void {
  const idx = effectIndex++;
  const slot = effectStore[idx];
  if (slot !== undefined && !depsChanged(slot.deps, deps)) return;
  pendingEffects.push(() => {
    slot?.cleanup?.();
    const result = fn();
    const cleanup = typeof result === 'function' ? (result as () => void) : undefined;
    effectStore[idx] = { deps, cleanup };
  });
}

function useRef(init: unknown): { current: unknown } {
  const idx = refIndex++;
  const slot = refStore[idx] ?? { current: init };
  refStore[idx] = slot;
  return slot;
}

const record = (type: unknown, props: Record<string, unknown>): null => {
  jsxLog.push({ type, props });
  return null;
};

/**
 * Replaces `react`, both JSX runtimes, `react-native`, `@flare-engine/ui` and the
 * `useIAP` hook of `@flare-engine/iap`. A component is then a plain function whose
 * elements land in `jsxLog`; state persists across calls, effects queue with dep
 * comparison until `flushEffects`, refs persist. Call it before the
 * `await import(...)` of the component under test.
 */
export function installShopMocks(useIAP: () => IAPProvider): void {
  mock.module('react', () => ({
    useState,
    useEffect,
    useRef,
    useContext: () => null,
    createContext: () => ({ Provider: 'Provider', Consumer: 'Consumer' }),
    Fragment: 'Fragment',
  }));

  mock.module('react/jsx-runtime', () => ({ jsx: record, jsxs: record, Fragment: 'Fragment' }));
  mock.module('react/jsx-dev-runtime', () => ({ jsxDEV: record, Fragment: 'Fragment' }));

  mock.module('react-native', () => ({
    View: 'View',
    Text: 'Text',
    Pressable: 'Pressable',
    StyleSheet: { create: (s: unknown) => s },
    PixelRatio: { get: () => 1 },
  }));

  mock.module('@flare-engine/iap', () => ({
    useIAP,
    IAPContext: { Provider: 'Provider' },
    createProductCatalog,
    createEntitlementStore,
  }));

  mock.module('@flare-engine/ui', () => ({
    Panel: 'Panel',
    Label: 'Label',
    Button: 'Button',
    Modal: 'Modal',
  }));
}
