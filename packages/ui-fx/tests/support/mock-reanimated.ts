import { mock } from 'bun:test';
import { createElement, type ReactNode, useEffect, useRef } from 'react';
import { MockFlatList, MockView } from './mock-rn';

type TimingCallback = (finished?: boolean) => void;

/** The values of Reanimated's `ReduceMotion` enum. */
const ReduceMotion = { System: 'system', Always: 'always', Never: 'never' } as const;

interface TimingRequest {
  isTiming: true;
  toValue: number;
  config: { duration?: number; easing?: unknown; reduceMotion?: string } | undefined;
  callback: TimingCallback | undefined;
}

/** One `withTiming` assigned to a shared value. */
export interface RecordedTiming {
  from: number;
  toValue: number;
  duration: number | undefined;
  easing: unknown;
  /** The `reduceMotion` of its config. Without one, Reanimated follows the system setting. */
  reduceMotion: string | undefined;
  /** `null` while it runs, then what its callback was called with. */
  finished: boolean | null;
}

interface Running {
  record: RecordedTiming;
  callback: TimingCallback | undefined;
  set(value: number): void;
}

type StyleWorklet = () => Record<string, unknown>;

/** One mounted `useAnimatedStyle`: its latest worklet, and what the worklet last gave the view. */
interface AnimatedStyleRecord {
  worklet: StyleWorklet;
  shown: Record<string, unknown>;
}

const linear = (x: number): number => x;

interface FrameInfo {
  timestamp: number;
  timeSincePreviousFrame: number | null;
  timeSinceFirstFrame: number;
}

const running = new Map<object, Running>();
const frameCallbacks = new Set<{ current: (info: FrameInfo) => void }>();
const worklets = new WeakMap<object, StyleWorklet>();
const uiJobs: (() => void)[] = [];
const styleRecords = new WeakMap<object, AnimatedStyleRecord>();
const mountedStyles = new Set<AnimatedStyleRecord>();
const uiFrameRequests: FrameRequestCallback[] = [];
/** The `requestAnimationFrame` of the JS thread, while the UI thread runs. */
let jsRequestFrame: typeof requestAnimationFrame | null = null;

// A worklet reads `requestAnimationFrame` from the global of the runtime it runs on. Here both
// threads share one global, so it is swapped for as long as UI thread code runs.
function onUI(run: () => void): void {
  jsRequestFrame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (callback) => uiFrameRequests.push(callback);
  try {
    run();
  } finally {
    globalThis.requestAnimationFrame = jsRequestFrame;
    jsRequestFrame = null;
  }
}

function onRN(run: () => void): void {
  if (jsRequestFrame === null) {
    run();
    return;
  }
  const uiRequestFrame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = jsRequestFrame;
  try {
    run();
  } finally {
    globalThis.requestAnimationFrame = uiRequestFrame;
  }
}

const isTimingRequest = (value: unknown): value is TimingRequest =>
  typeof value === 'object' && value !== null && 'isTiming' in value;

function end(shared: object, finished: boolean): void {
  const run = running.get(shared);
  if (run === undefined) return;
  running.delete(shared);
  run.record.finished = finished;
  run.callback?.(finished);
}

interface Shared<T> {
  value: T;
  modify(modifier: (value: T) => T): void;
}

function createShared<T>(initial: T): Shared<T> {
  let current = initial;
  const shared = {
    // As on the UI thread: the modifier gets the value itself, to change in place.
    modify(modifier: (value: T) => T): void {
      current = modifier(current);
    },
    get value(): T {
      return current;
    },
    set value(next: T) {
      // As in Reanimated: assigning over a running animation ends it unfinished.
      end(shared, false);
      if (!isTimingRequest(next)) {
        current = next;
        return;
      }
      const record: RecordedTiming = {
        from: Number(current),
        toValue: next.toValue,
        duration: next.config?.duration,
        easing: next.config?.easing,
        reduceMotion: next.config?.reduceMotion,
        finished: null,
      };
      reanimated.timings.push(record);
      running.set(shared, {
        record,
        callback: next.callback,
        set(value) {
          current = value as T;
        },
      });
    },
  };
  return shared;
}

/** What the tests drive and read. */
export const reanimated = {
  /** Every `withTiming` assigned to a shared value, oldest first. */
  timings: [] as RecordedTiming[],
  /** The argument of every `createAnimatedComponent` call. */
  created: [] as unknown[],
  /** The props of every `Animated.FlatList` render, oldest first. */
  lists: [] as Record<string, unknown>[],
  /** The `LinearTransition` the module exports, to compare by identity. */
  LinearTransition: { name: 'LinearTransition' },
  /** How many times a `useAnimatedStyle` worklet ran during a render. */
  styleRenders: 0,
  linear,
  ReduceMotion,
  /** What `useReducedMotion()` answers: the system setting when the app started. */
  reducedAtLaunch: false,
  /** Moves every running timing `fraction` of the way from where it started to its target. */
  advance(fraction: number): void {
    for (const run of running.values()) {
      run.set(run.record.from + (run.record.toValue - run.record.from) * fraction);
    }
  },
  /** Runs every timing to its end and calls its callback with `true`, synchronously. */
  flush(): void {
    while (running.size > 0) {
      for (const [shared, run] of [...running]) {
        if (running.get(shared) !== run) continue;
        run.set(run.record.toValue);
        end(shared, true);
      }
    }
  },
  /**
   * One UI frame at `timestamp` milliseconds. It calls what the UI thread gave
   * `requestAnimationFrame` before this frame, then every mounted `useFrameCallback`, and runs
   * every mounted animated style last, as Reanimated 4.7 does. A callback requested during the
   * frame waits for the next one.
   */
  frame(timestamp = 0): void {
    const info = { timestamp, timeSincePreviousFrame: null, timeSinceFirstFrame: 0 };
    onUI(() => {
      for (const request of uiFrameRequests.splice(0)) request(timestamp);
      for (const callback of [...frameCallbacks]) callback.current(info);
      for (const record of mountedStyles) record.shown = record.worklet();
    });
  },
  /** Runs the worklets given to `scheduleOnUI` and not run yet, oldest first: `count` of them, or all. */
  runUI(count = Number.POSITIVE_INFINITY): void {
    onUI(() => {
      for (const job of uiJobs.splice(0, count)) job();
    });
  },
  /** Whether `part` is a style `useAnimatedStyle` returned. */
  isAnimatedStyle(part: unknown): boolean {
    return typeof part === 'object' && part !== null && worklets.has(part);
  },
  /** The animated part of a `style` prop, evaluated now. */
  styleOf(style: unknown): Record<string, unknown> {
    const parts = Array.isArray(style) ? style.flat(Number.POSITIVE_INFINITY) : [style];
    for (const part of parts) {
      if (typeof part !== 'object' || part === null) continue;
      const worklet = worklets.get(part);
      if (worklet !== undefined) return worklet();
    }
    throw new Error('mock-reanimated: the style prop holds no animated style');
  },
  /**
   * The animated part of a `style` prop as the view has it: what its worklet returned in the
   * render that mounted it, or at the end of the last `frame` since. A write to a shared value
   * does not change it, and neither does a later render.
   */
  shownStyleOf(style: unknown): Record<string, unknown> {
    const parts = Array.isArray(style) ? style.flat(Number.POSITIVE_INFINITY) : [style];
    for (const part of parts) {
      if (typeof part !== 'object' || part === null) continue;
      const record = styleRecords.get(part);
      if (record !== undefined) return record.shown;
    }
    throw new Error('mock-reanimated: the style prop holds no animated style');
  },
  reset(): void {
    running.clear();
    uiJobs.length = 0;
    uiFrameRequests.length = 0;
    reanimated.timings = [];
    reanimated.lists = [];
    reanimated.styleRenders = 0;
  },
};

function AnimatedFlatList(props: Record<string, unknown>): ReactNode {
  reanimated.lists.push(props);
  return createElement(MockFlatList, props);
}

const reanimatedModule = {
  default: { FlatList: AnimatedFlatList, View: MockView },
  LinearTransition: reanimated.LinearTransition,
  makeMutable: createShared,
  useSharedValue<T>(initial: T): Shared<T> {
    const ref = useRef<Shared<T> | null>(null);
    ref.current ??= createShared(initial);
    return ref.current;
  },
  useAnimatedStyle(worklet: StyleWorklet): Record<string, unknown> {
    reanimated.styleRenders++;
    const style = worklet();
    worklets.set(style, worklet);
    const ref = useRef<AnimatedStyleRecord | null>(null);
    ref.current ??= { worklet, shown: style };
    const record = ref.current;
    record.worklet = worklet;
    styleRecords.set(style, record);
    useEffect(() => {
      mountedStyles.add(record);
      return () => {
        mountedStyles.delete(record);
      };
    }, [record]);
    return style;
  },
  useDerivedValue<T>(worklet: () => T): { readonly value: T } {
    const latest = useRef(worklet);
    latest.current = worklet;
    const derived = useRef<{ readonly value: T } | null>(null);
    derived.current ??= {
      get value(): T {
        return latest.current();
      },
    };
    return derived.current;
  },
  useFrameCallback(callback: (info: FrameInfo) => void): void {
    const latest = useRef(callback);
    latest.current = callback;
    useEffect(() => {
      frameCallbacks.add(latest);
      return () => {
        frameCallbacks.delete(latest);
      };
    }, []);
  },
  withTiming(
    toValue: number,
    config?: TimingRequest['config'],
    callback?: TimingCallback,
  ): TimingRequest {
    return { isTiming: true, toValue, config, callback };
  },
  cancelAnimation(shared: object): void {
    end(shared, false);
  },
  createAnimatedComponent<C>(component: C): C {
    reanimated.created.push(component);
    return component;
  },
  Easing: { linear },
  ReduceMotion,
  useReducedMotion: (): boolean => reanimated.reducedAtLaunch,
};

const workletsModule = {
  scheduleOnRN<A extends unknown[]>(fn: (...args: A) => void, ...args: A): void {
    onRN(() => fn(...args));
  },
  scheduleOnUI(worklet: () => void): void {
    uiJobs.push(worklet);
  },
};

/**
 * Replaces `react-native-reanimated` and `react-native-worklets`. Call it before importing the
 * module under test.
 *
 * A shared value is a plain `{ value }`. A `withTiming` assigned to one stays where it is until
 * `advance` or `flush`; `scheduleOnRN` calls straight through, and a worklet given to
 * `scheduleOnUI` waits for `runUI`. A derived value runs its worklet on every read, and a frame
 * callback runs on `reanimated.frame`. `Animated.FlatList` renders the `FlatList` of `mock-rn`.
 *
 * `styleOf` evaluates an animated style now. `shownStyleOf` gives what the view has, which only
 * `reanimated.frame` brings up to date. While `runUI` or `frame` runs, the global
 * `requestAnimationFrame` is the UI thread's: its callbacks wait for the next `frame`.
 */
export const installReanimatedMock = (): typeof reanimated => {
  mock.module('react-native-reanimated', () => reanimatedModule);
  mock.module('react-native-worklets', () => workletsModule);
  return reanimated;
};
