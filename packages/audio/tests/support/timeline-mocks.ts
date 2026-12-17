import type {
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioParamLike,
  GainNodeLike,
} from '../../src/audio-manager.js';

const RENDER_FRAMES = 128;
const SAMPLE_RATE = 44100;

/** Seconds one render of the native mode covers: 128 frames at 44.1 kHz. */
export const RENDER_QUANTUM = RENDER_FRAMES / SAMPLE_RATE;

/**
 * How often the native mode computes a param. The `web` mode makes no difference.
 * `sample`: for every frame of a render, as it does a gain.
 * `render`: once, for the first frame of a render, as it does a `playbackRate`.
 */
export type ParamRate = 'sample' | 'render';

export interface TimelineContextOptions {
  /**
   * Whose param rules apply.
   * `web`: the Web Audio specification. `value` is computed from the events at the clock.
   * `native`: `react-native-audio-api` 0.11.7. `value` is what the last render left, or a
   * later direct assignment. A scheduling call takes effect at the start of the next render.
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
   * Moves the context clock forward. In the `native` mode it renders at the clock, where the
   * first render after a call starts, then every `RENDER_QUANTUM` on the way, and then one
   * frame at the new clock, so that `value` is the one computed there. `advance(0)` computes
   * the first frame of the next render, twice.
   */
  advance(seconds: number): void;
  /**
   * A param of the mode that belongs to no node. Starts at 1 unless `initial` is given, and
   * is computed once per render unless `rate` is given.
   */
  createParam(initial?: number, rate?: ParamRate): AudioParamLike;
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
    param.cancelAndHoldAtTime = (cancelTime) => {
      // A time in the past is clamped to the clock.
      const time = Math.max(cancelTime, clock());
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

/** Renders a param from `time`, its first frame, up to but not including `until`. */
type NativeRender = (time: number, until: number) => void;

function createNativeParam(
  initial: number,
  rate: ParamRate,
  renders: NativeRender[],
): AudioParamLike {
  let value = initial;
  /** The event the value was last computed from. `queue` holds the ones after it. */
  let current: NativeEvent | undefined;
  const queue: NativeEvent[] = [];
  /** The scheduling calls made since the last render. */
  const calls: (() => void)[] = [];

  const last = (): NativeEvent | undefined => queue[queue.length - 1] ?? current;

  // Takes up at most one queued event, and only once the one before it has ended. From the
  // first event on the value is always computed, so a direct assignment does not last.
  function compute(time: number): void {
    const next = queue[0];
    if (next && (current?.end ?? 0) < time) {
      queue.shift();
      current = next;
    }
    if (current) value = nativeEventValue(current, time);
  }

  renders.push((time, until) => {
    for (const call of calls.splice(0)) call();
    compute(time);
    if (rate === 'render') return;
    for (let frame = 1; frame < RENDER_FRAMES; frame++) {
      const sample = time + frame / SAMPLE_RATE;
      if (sample >= until) break;
      compute(sample);
    }
  });

  return {
    get value() {
      return value;
    },
    set value(v: number) {
      value = v;
    },
    setValueAtTime(v, time) {
      calls.push(() => {
        const end = last();
        if (end && time < end.end) return;
        queue.push({ kind: 'set', start: time, end: time, from: end?.to ?? value, to: v });
      });
    },
    linearRampToValueAtTime(v, time) {
      calls.push(() => {
        const end = last();
        if (end && time < end.end) return;
        const start = end?.end ?? 0;
        queue.push({ kind: 'ramp', start, end: time, from: end?.to ?? value, to: v });
      });
    },
    cancelScheduledValues(time) {
      calls.push(() => {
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
      });
    },
    cancelAndHoldAtTime(time) {
      calls.push(() => {
        for (let back = queue[queue.length - 1]; back; back = queue[queue.length - 1]) {
          if (back.start <= time) break;
          queue.pop();
        }
        const queued = queue[queue.length - 1];
        if (queued) {
          if (queued.end > time) {
            queued.to = nativeEventValue(queued, time);
            queued.end = time;
          }
        } else if (current && current.end > time) {
          // The running event keeps its end value, so from `time` on it computes its old target.
          current.end = time;
        }
      });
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
  const renders: NativeRender[] = [];

  function createParam(initial = 1, paramRate: ParamRate = 'render'): AudioParamLike {
    return mode === 'web'
      ? createWebParam(() => now, initial, cancelAndHoldAtTime)
      : createNativeParam(initial, paramRate, renders);
  }

  function createGain(): GainNodeLike {
    const node: GainNodeLike = { gain: createParam(1, 'sample'), connect() {}, disconnect() {} };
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

  /** In the `web` mode there is nothing to render. */
  function render(until: number): void {
    for (const renderParam of renders) renderParam(now, until);
  }

  const rig: TimelineContext = {
    sources: [],
    gains: [],
    get now() {
      return now;
    },
    advance(seconds) {
      const target = now + seconds;
      render(Math.min(now + RENDER_QUANTUM, target));
      while (now + RENDER_QUANTUM < target) {
        now += RENDER_QUANTUM;
        render(Math.min(now + RENDER_QUANTUM, target));
      }
      now = target;
      render(now);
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
