import type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioParamLike,
  GainNodeLike,
} from '../../src/audio-manager.js';

/** Seconds between two renders of the native mode: 128 frames at 44.1 kHz. */
export const RENDER_QUANTUM = 128 / 44100;

export interface TimelineContextOptions {
  /**
   * Whose param rules apply.
   * `web`: the Web Audio specification. `value` is computed from the events at the clock.
   * `native`: `react-native-audio-api` 0.11.7. `value` is what the last render left, or a
   * later direct assignment.
   */
  mode: 'web' | 'native';
  /** `web` only: `false` leaves `cancelAndHoldAtTime` off every param, as in Firefox. Default `true`. */
  cancelAndHoldAtTime?: boolean;
  /** Context clock at creation. Default 0. Move it through `advance`. */
  currentTime?: number;
  /**
   * What every source has as `playbackRate`. Default `param`.
   * `param`: a param of the mode. `value`: an object with only `value`. `none`: nothing.
   */
  playbackRate?: 'param' | 'value' | 'none';
  /** The `playbackRate` every source starts at. Default 1. */
  rate?: number;
}

export interface TimelineContext {
  ctx: AudioContextLike;
  /** A gain to pass as the output node. */
  output: GainNodeLike;
  /** Sources in creation order. */
  sources: AudioBufferSourceNodeLike[];
  /** Gains in creation order. */
  gains: GainNodeLike[];
  /** The context clock. */
  readonly now: number;
  /**
   * Moves the context clock forward. In the `native` mode it renders every
   * `RENDER_QUANTUM` on the way and once at the end; `advance(RENDER_QUANTUM)` is one render.
   */
  advance(seconds: number): void;
  /** A param of the mode that belongs to no node. Starts at 1 unless `initial` is given. */
  createParam(initial?: number): AudioParamLike;
}

/** `set` holds `value` from `time` on; `ramp` reaches `value` at `time`, from the event before it. */
interface WebEvent {
  kind: 'set' | 'ramp';
  value: number;
  time: number;
}

function createWebParam(clock: () => number, initial: number, hold: boolean): AudioParamLike {
  let intrinsic = initial;
  let events: WebEvent[] = [];

  function valueAt(time: number): number {
    let before: WebEvent | undefined;
    let after: WebEvent | undefined;
    for (const event of events) {
      if (event.time > time) {
        after = event;
        break;
      }
      before = event;
    }
    if (!before) return intrinsic;
    if (after?.kind !== 'ramp') return before.value;
    const progress = (time - before.time) / (after.time - before.time);
    return before.value + (after.value - before.value) * progress;
  }

  /** In time order, after the events that have the same time. */
  function insert(event: WebEvent): void {
    const index = events.findIndex((other) => other.time > event.time);
    if (index === -1) events.push(event);
    else events.splice(index, 0, event);
  }

  const param: AudioParamLike = {
    get value() {
      return valueAt(clock());
    },
    set value(v: number) {
      intrinsic = v;
      insert({ kind: 'set', value: v, time: clock() });
    },
    setValueAtTime(value, time) {
      insert({ kind: 'set', value, time });
    },
    linearRampToValueAtTime(value, time) {
      // With no event before it, a ramp starts from the present value at the time of the call.
      if (!events.some((event) => event.time <= time)) {
        insert({ kind: 'set', value: valueAt(clock()), time: clock() });
      }
      insert({ kind: 'ramp', value, time });
    },
    cancelScheduledValues(time) {
      events = events.filter((event) => event.time < time);
    },
  };
  if (hold) {
    param.cancelAndHoldAtTime = (time) => {
      const held = valueAt(time);
      const next = events.find((event) => event.time > time);
      events = events.filter((event) => event.time <= time);
      if (next?.kind === 'ramp') events.push({ kind: 'ramp', value: held, time });
    };
  }
  return param;
}

/** Holds `from` until `start`, moves linearly to `to` at `end`, holds `to` after. A set has `start === end`. */
interface NativeEvent {
  kind: 'set' | 'ramp';
  start: number;
  end: number;
  from: number;
  to: number;
}

function nativeEventValue(event: NativeEvent, time: number): number {
  if (time < event.start) return event.from;
  if (time >= event.end) return event.to;
  return event.from + ((event.to - event.from) * (time - event.start)) / (event.end - event.start);
}

function createNativeParam(initial: number, renders: ((time: number) => void)[]): AudioParamLike {
  let value = initial;
  /** The event the last render computed the value from. `queue` holds the ones after it. */
  let current: NativeEvent | undefined;
  const queue: NativeEvent[] = [];
  let ramped = false;
  /** `current` has not yet reached its end, so a render still has to follow it. */
  let live = false;

  const last = (): NativeEvent | undefined => queue[queue.length - 1] ?? current;

  // A render takes up at most one queued event, and only once the one before it has ended.
  renders.push((time) => {
    const next = queue[0];
    if (next && (current?.end ?? 0) < time) {
      queue.shift();
      current = next;
      live = true;
      if (next.kind === 'ramp') ramped = true;
    }
    if (!current || !(ramped || live)) return;
    value = nativeEventValue(current, time);
    live = time < current.end;
  });

  return {
    get value() {
      return value;
    },
    set value(v: number) {
      value = v;
    },
    setValueAtTime(v, time) {
      const end = last();
      if (end && time < end.end) return;
      queue.push({ kind: 'set', start: time, end: time, from: end?.to ?? value, to: v });
    },
    linearRampToValueAtTime(v, time) {
      const end = last();
      if (end && time < end.end) return;
      queue.push({ kind: 'ramp', start: end?.end ?? 0, end: time, from: end?.to ?? value, to: v });
    },
    cancelScheduledValues(time) {
      for (let back = queue[queue.length - 1]; back; back = queue[queue.length - 1]) {
        if (back.start >= time) {
          queue.pop();
        } else if (back.end > time) {
          throw new Error(
            `cancelScheduledValues(${time}): a queued ramp from ${back.start} to ${back.end} makes react-native-audio-api 0.11.7 loop forever`,
          );
        } else {
          break;
        }
      }
    },
    cancelAndHoldAtTime(time) {
      for (let back = queue[queue.length - 1]; back; back = queue[queue.length - 1]) {
        if (back.start <= time) break;
        queue.pop();
      }
      const running = last();
      if (running && running.end > time) {
        running.to = nativeEventValue(running, time);
        running.end = time;
      }
    },
  };
}

/**
 * A context whose params compute their value from what was scheduled on them. Its nodes
 * record nothing: `createRecordingContext` is the fake for which calls are made.
 */
export function createTimelineContext(options: TimelineContextOptions): TimelineContext {
  const { mode, cancelAndHoldAtTime = true, playbackRate = 'param', rate = 1 } = options;
  let now = options.currentTime ?? 0;
  const renders: ((time: number) => void)[] = [];

  function createParam(initial = 1): AudioParamLike {
    return mode === 'web'
      ? createWebParam(() => now, initial, cancelAndHoldAtTime)
      : createNativeParam(initial, renders);
  }

  function createGain(): GainNodeLike {
    const node: GainNodeLike = { gain: createParam(), connect() {}, disconnect() {} };
    rig.gains.push(node);
    return node;
  }

  function createBufferSource(): AudioBufferSourceNodeLike {
    const node: AudioBufferSourceNodeLike = {
      buffer: null,
      loop: false,
      onended: null,
      ...(playbackRate === 'param' ? { playbackRate: createParam(rate) } : {}),
      ...(playbackRate === 'value' ? { playbackRate: { value: rate } } : {}),
      connect() {},
      disconnect() {},
      start() {},
      stop() {},
    };
    rig.sources.push(node);
    return node;
  }

  function render(): void {
    for (const renderParam of renders) renderParam(now);
  }

  const rig: TimelineContext = {
    sources: [],
    gains: [],
    get now() {
      return now;
    },
    advance(seconds) {
      const target = now + seconds;
      if (mode === 'native') {
        while (now + RENDER_QUANTUM < target) {
          now += RENDER_QUANTUM;
          render();
        }
      }
      now = target;
      render();
    },
    createParam,
    output: {
      gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} },
      connect() {},
      disconnect() {},
    },
    ctx: {
      state: 'running',
      get currentTime() {
        return now;
      },
      destination: { channelCount: 2 },
      createGain,
      createBufferSource,
      async resume() {},
      async suspend() {},
      async close() {},
    },
  };
  return rig;
}
