import type {
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  AudioContextLike,
  AudioDestinationNodeLike,
  AudioParamLike,
  GainNodeLike,
} from '../../src/audio-manager.js';

export function mockBuffer(duration = 1): AudioBufferLike {
  return { duration, numberOfChannels: 1, sampleRate: 44100, length: 44100 * duration };
}

/** Lets settled promises run their callbacks. */
export function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export interface RecordingContextOptions {
  /** `createBufferSource` returns a promise settled through `pending`, as react-native-audio-api does on the web. */
  deferred?: boolean;
  /** Context clock at creation. Default 0. Move it afterwards through `now`. */
  currentTime?: number;
  /** Give every source a recording `playbackRate` param that starts at 1; that of `source1` logs as `rate1.value=2`. */
  playbackRate?: boolean;
  /**
   * Which cancel methods every param has. Default `none`.
   * `hold`: both, as a Chromium or a native react-native-audio-api param.
   * `values`: only `cancelScheduledValues`, as a Firefox param.
   * `hold-throws`: both, but `cancelAndHoldAtTime` throws, as the web param of
   * react-native-audio-api does in Firefox.
   */
  cancel?: 'none' | 'hold' | 'values' | 'hold-throws';
  /** `onEnded` is the react-native-audio-api shape: that property and no `onended` at all. Default `onended`. */
  endAccessor?: 'onended' | 'onEnded';
  /** Context state at creation. Default `running`. */
  state?: 'running' | 'suspended';
  /** Every source's `stop` records the call and then throws, as Web Audio does for a source that is not playing. */
  stopThrows?: boolean;
}

export interface RecordingContext {
  ctx: AudioContextLike;
  /** An unrecorded gain to pass as the output node; it logs as `output` when connected to. */
  output: GainNodeLike;
  /**
   * Every call made on the context and its nodes, in order: `createBufferSource:source1`,
   * `createGain:gain1`, `gain1.gain.value=1`, `gain1.gain.setValueAtTime(0,10)`,
   * `source1.connect(gain1)`, `source1.start()`, `source1.stop(12)`, `gain1.disconnect()`,
   * `resume()`. A connect target the context did not create logs as `?`.
   */
  log: string[];
  /** Sources in creation order: `source1`, `source2`, … A deferred source is listed before it resolves. */
  sources: AudioBufferSourceNodeLike[];
  /** Gains in creation order: `gain1`, `gain2`, … */
  gains: GainNodeLike[];
  /** One per `createBufferSource` call of a deferred context, in creation order. */
  pending: { resolve(): void; reject(reason: unknown): void }[];
  /** One per `start` call: its argument list, so a bare `start()` is told apart from `start(undefined)`, and the node's `loop` at that moment. */
  starts: { args: [when?: number, offset?: number]; loop: boolean }[];
  /** One per `stop` call: its argument list. */
  stops: [when?: number][];
  /** What each node was connected to, in call order. */
  targets: Map<object, unknown[]>;
  /** The context clock; assign to move it. */
  now: number;
}

type ConnectTarget = GainNodeLike | AudioDestinationNodeLike;

/** A context whose nodes record every call made on them. */
export function createRecordingContext(options: RecordingContextOptions = {}): RecordingContext {
  const {
    deferred = false,
    playbackRate = false,
    cancel = 'none',
    endAccessor = 'onended',
    stopThrows = false,
  } = options;
  const names = new Map<object, string>();
  let state: AudioContextLike['state'] = options.state ?? 'running';

  function connect(node: object, label: string, dest: ConnectTarget): void {
    rig.log.push(`${label}.connect(${names.get(dest) ?? '?'})`);
    const connected = rig.targets.get(node);
    if (connected) connected.push(dest);
    else rig.targets.set(node, [dest]);
  }

  /** A param that starts at 1 and logs under `label`. `value` reads back the last direct assignment only. */
  function createParam(label: string): AudioParamLike {
    let value = 1;
    const cancelScheduledValues = (time: number): void => {
      rig.log.push(`${label}.cancelScheduledValues(${time})`);
    };
    const cancelAndHoldAtTime = (time: number): void => {
      if (cancel === 'hold-throws') throw new TypeError('cancelAndHoldAtTime is not a function');
      rig.log.push(`${label}.cancelAndHoldAtTime(${time})`);
    };
    return {
      ...(cancel === 'none' ? {} : { cancelScheduledValues }),
      ...(cancel === 'hold' || cancel === 'hold-throws' ? { cancelAndHoldAtTime } : {}),
      get value() {
        return value;
      },
      set value(v: number) {
        value = v;
        rig.log.push(`${label}.value=${v}`);
      },
      setValueAtTime(v, time) {
        rig.log.push(`${label}.setValueAtTime(${v},${time})`);
      },
      linearRampToValueAtTime(v, time) {
        rig.log.push(`${label}.linearRampToValueAtTime(${v},${time})`);
      },
    };
  }

  function createGain(): GainNodeLike {
    const label = `gain${rig.gains.length + 1}`;
    rig.log.push(`createGain:${label}`);
    const node: GainNodeLike = {
      gain: createParam(`${label}.gain`),
      connect(dest) {
        connect(node, label, dest);
      },
      disconnect() {
        rig.log.push(`${label}.disconnect()`);
      },
    };
    names.set(node, label);
    rig.gains.push(node);
    return node;
  }

  function createSource(): AudioBufferSourceNodeLike {
    const label = `source${rig.sources.length + 1}`;
    rig.log.push(`createBufferSource:${label}`);
    const shared = {
      buffer: null,
      loop: false,
      ...(playbackRate ? { playbackRate: createParam(`rate${rig.sources.length + 1}`) } : {}),
      connect(dest: ConnectTarget) {
        connect(node, label, dest);
      },
      disconnect() {
        rig.log.push(`${label}.disconnect()`);
      },
      start(...args: [when?: number, offset?: number]) {
        rig.starts.push({ args, loop: node.loop });
        rig.log.push(`${label}.start(${args.join(',')})`);
      },
      stop(...args: [when?: number]) {
        rig.stops.push(args);
        rig.log.push(`${label}.stop(${args.join(',')})`);
        if (stopThrows) throw new Error('InvalidStateError');
      },
    };
    const node: AudioBufferSourceNodeLike =
      endAccessor === 'onEnded'
        ? ({ ...shared, onEnded: null } as AudioBufferSourceNodeLike)
        : { ...shared, onended: null };
    rig.sources.push(node);
    return node;
  }

  const rig: RecordingContext = {
    log: [],
    sources: [],
    gains: [],
    pending: [],
    starts: [],
    stops: [],
    targets: new Map(),
    now: options.currentTime ?? 0,
    output: {
      gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} },
      connect() {},
      disconnect() {},
    },
    ctx: {
      get state() {
        return state;
      },
      get currentTime() {
        return rig.now;
      },
      destination: { channelCount: 2 },
      createGain,
      createBufferSource() {
        const node = createSource();
        if (!deferred) return node;
        return new Promise<AudioBufferSourceNodeLike>((resolve, reject) => {
          rig.pending.push({ resolve: () => resolve(node), reject });
        });
      },
      async resume() {
        rig.log.push('resume()');
        state = 'running';
      },
      async suspend() {
        rig.log.push('suspend()');
        state = 'suspended';
      },
      async close() {
        rig.log.push('close()');
        state = 'closed';
      },
    },
  };
  names.set(rig.output, 'output');
  names.set(rig.ctx.destination, 'destination');
  return rig;
}

/** The `connect` entries of the log, in order. */
export function connections(rig: RecordingContext): string[] {
  return rig.log.filter((entry) => entry.includes('.connect('));
}

/** The calls logged on one node, in order, without the `<label>.` prefix: `callsOn(rig, 'source1')`. */
export function callsOn(rig: RecordingContext, label: string): string[] {
  const prefix = `${label}.`;
  return rig.log.filter((entry) => entry.startsWith(prefix)).map((e) => e.slice(prefix.length));
}

/** `disconnect` calls per gain node, in creation order. */
export function gainDisconnects(rig: RecordingContext): number[] {
  return rig.gains.map((_, i) => rig.log.filter((e) => e === `gain${i + 1}.disconnect()`).length);
}
