import { describe, expect, it } from 'bun:test';
import type {
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  AudioContextLike,
  GainNodeLike,
} from '../src/audio-manager.js';
import { SFXPool } from '../src/sfx-pool.js';

function mockBuffer(): AudioBufferLike {
  return { duration: 1, numberOfChannels: 1, sampleRate: 44100, length: 44100 };
}

function mockGainNode(): GainNodeLike {
  return {
    gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} },
    connect() {},
    disconnect() {},
  };
}

/** react-native-audio-api shape: an `onEnded` accessor and no `onended` at all. */
function libraryShapedNode(
  node: Omit<AudioBufferSourceNodeLike, 'onended'>,
): AudioBufferSourceNodeLike {
  return node as AudioBufferSourceNodeLike;
}

interface StartSink {
  /** One entry per `start` call: its argument list, so a bare `start()` is told apart from `start(undefined)`. */
  starts: [when?: number][];
  stops: number;
}

function startSink(): StartSink {
  return { starts: [], stops: 0 };
}

/** Context at a non-zero clock whose sources record every `start`/`stop` call. */
function recordingContext(sink: StartSink): AudioContextLike {
  return {
    state: 'running',
    currentTime: 2,
    destination: { channelCount: 2 },
    createGain: mockGainNode,
    createBufferSource() {
      return {
        buffer: null,
        loop: false,
        connect() {},
        disconnect() {},
        start(...args: [when?: number]) {
          sink.starts.push(args);
        },
        stop() {
          sink.stops++;
        },
        onended: null,
      };
    },
    async resume() {},
    async suspend() {},
    async close() {},
  };
}

function mockAudioContext(): AudioContextLike {
  return {
    state: 'running',
    currentTime: 0,
    destination: { channelCount: 2 },
    createGain: mockGainNode,
    createBufferSource() {
      return {
        buffer: null,
        loop: false,
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
        onended: null,
      };
    },
    async resume() {},
    async suspend() {},
    async close() {},
  };
}

interface PendingSource {
  node: AudioBufferSourceNodeLike;
  /** `connect`, `start(...)` and `stop` calls made on the node, in order. */
  calls: string[];
  resolve(): void;
  reject(reason: unknown): void;
}

interface AsyncRig {
  ctx: AudioContextLike;
  pending: PendingSource[];
  /** `disconnect` calls per gain node, in creation order. */
  gainDisconnects: number[];
  currentTime: number;
}

/** react-native-audio-api web shape: `createBufferSource` resolves on a later tick. */
function asyncContext(): AsyncRig {
  const rig: AsyncRig = {
    pending: [],
    gainDisconnects: [],
    currentTime: 2,
    ctx: {
      state: 'running',
      get currentTime() {
        return rig.currentTime;
      },
      destination: { channelCount: 2 },
      createGain() {
        const index = rig.gainDisconnects.length;
        rig.gainDisconnects.push(0);
        return {
          gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} },
          connect() {},
          disconnect() {
            rig.gainDisconnects[index] = (rig.gainDisconnects[index] ?? 0) + 1;
          },
        };
      },
      createBufferSource() {
        const calls: string[] = [];
        const node: AudioBufferSourceNodeLike = {
          buffer: null,
          loop: false,
          playbackRate: { value: 1 },
          connect() {
            calls.push('connect');
          },
          disconnect() {},
          start(...args: [when?: number]) {
            calls.push(`start(${args.join(',')})`);
          },
          stop() {
            calls.push('stop');
          },
          onended: null,
        };
        return new Promise<AudioBufferSourceNodeLike>((resolve, reject) => {
          rig.pending.push({ node, calls, resolve: () => resolve(node), reject });
        });
      },
      async resume() {},
      async suspend() {},
      async close() {},
    },
  };
  return rig;
}

interface GraphRig {
  ctx: AudioContextLike;
  output: GainNodeLike;
  /** `<node>.connect(<target>)` calls by label, in order. An unknown target logs as `?`. */
  log: string[];
  /** Sources in creation order: `source1`, `source2`, … */
  sources: AudioBufferSourceNodeLike[];
  /** Per-voice gains in creation order: `gain1`, `gain2`, … */
  gains: GainNodeLike[];
  /** One per `createBufferSource` call of a deferred rig, in creation order. */
  resolvers: (() => void)[];
}

/** Context whose nodes log every `connect` with its target; `deferred` resolves sources on demand. */
function graphContext(deferred = false): GraphRig {
  const names = new Map<object, string>();
  const output = mockGainNode();
  names.set(output, 'output');
  const rig: GraphRig = {
    output,
    log: [],
    sources: [],
    gains: [],
    resolvers: [],
    ctx: {
      state: 'running',
      currentTime: 0,
      destination: { channelCount: 2 },
      createGain() {
        const label = `gain${rig.gains.length + 1}`;
        const node: GainNodeLike = {
          gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} },
          connect(dest) {
            rig.log.push(`${label}.connect(${names.get(dest) ?? '?'})`);
          },
          disconnect() {},
        };
        names.set(node, label);
        rig.gains.push(node);
        return node;
      },
      createBufferSource() {
        const label = `source${rig.sources.length + 1}`;
        const node: AudioBufferSourceNodeLike = {
          buffer: null,
          loop: false,
          connect(dest) {
            rig.log.push(`${label}.connect(${names.get(dest) ?? '?'})`);
          },
          disconnect() {},
          start() {},
          stop() {},
          onended: null,
        };
        rig.sources.push(node);
        if (deferred) {
          return new Promise<AudioBufferSourceNodeLike>((resolve) => {
            rig.resolvers.push(() => resolve(node));
          });
        }
        return node;
      },
      async resume() {},
      async suspend() {},
      async close() {},
    },
  };
  names.set(rig.ctx.destination, 'destination');
  return rig;
}

/** Lets settled promises run their callbacks. */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('SFXPool', () => {
  it('starts empty', () => {
    const pool = new SFXPool();
    expect(pool.size).toBe(0);
    expect(pool.activeCount).toBe(0);
  });

  it('registers and unregisters buffers', () => {
    const pool = new SFXPool();
    pool.register('hit', mockBuffer());
    expect(pool.has('hit')).toBe(true);
    expect(pool.size).toBe(1);
    pool.unregister('hit');
    expect(pool.has('hit')).toBe(false);
  });

  it('returns null when playing unregistered sound', () => {
    const pool = new SFXPool();
    pool.connect(mockAudioContext(), mockGainNode());
    expect(pool.play('nonexistent')).toBeNull();
  });

  it('returns null when not connected', () => {
    const pool = new SFXPool();
    pool.register('hit', mockBuffer());
    expect(pool.play('hit')).toBeNull();
  });

  it('plays a registered sound', () => {
    const pool = new SFXPool();
    pool.connect(mockAudioContext(), mockGainNode());
    pool.register('hit', mockBuffer());

    const handle = pool.play('hit');
    expect(handle).not.toBeNull();
    expect(pool.activeCount).toBe(1);
  });

  it('wires source -> voice gain -> output, with the registered buffer and the voice volume', () => {
    const rig = graphContext();
    const buffer = mockBuffer();
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', buffer);

    pool.play('a', { volume: 0.25 });

    expect(rig.log).toEqual(['source1.connect(gain1)', 'gain1.connect(output)']);
    expect(rig.sources[0]?.buffer).toBe(buffer);
    expect(rig.gains[0]?.gain.value).toBe(0.25);
  });

  it('gives each voice its own gain into the shared output', () => {
    const rig = graphContext();
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());

    pool.play('a');
    pool.play('a');

    expect(rig.log).toEqual([
      'source1.connect(gain1)',
      'gain1.connect(output)',
      'source2.connect(gain2)',
      'gain2.connect(output)',
    ]);
  });

  it('wires nothing until an asynchronous source resolves, then the same chain', async () => {
    const rig = graphContext(true);
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());

    pool.play('a');
    expect(rig.log).toEqual([]);

    rig.resolvers[0]?.();
    await flush();

    expect(rig.log).toEqual(['source1.connect(gain1)', 'gain1.connect(output)']);
  });

  it('stop handle removes from active', () => {
    const pool = new SFXPool();
    pool.connect(mockAudioContext(), mockGainNode());
    pool.register('hit', mockBuffer());

    const handle = pool.play('hit')!;
    handle.stop();
    expect(pool.activeCount).toBe(0);
  });

  it('stopAll clears all active sounds', () => {
    const pool = new SFXPool();
    pool.connect(mockAudioContext(), mockGainNode());
    pool.register('hit', mockBuffer());
    pool.register('boom', mockBuffer());

    pool.play('hit');
    pool.play('boom');
    expect(pool.activeCount).toBe(2);

    pool.stopAll();
    expect(pool.activeCount).toBe(0);
  });

  it('kills oldest when max polyphony reached', () => {
    const pool = new SFXPool(2); // Max 2
    pool.connect(mockAudioContext(), mockGainNode());
    pool.register('a', mockBuffer());

    pool.play('a');
    pool.play('a');
    expect(pool.activeCount).toBe(2);

    pool.play('a'); // Should kill oldest
    expect(pool.activeCount).toBe(2);
  });

  it('plays with custom volume and loop', () => {
    let capturedGainValue = -1;
    let capturedLoop = false;
    const ctx: AudioContextLike = {
      state: 'running',
      currentTime: 0,
      destination: { channelCount: 2 },
      createGain() {
        const g = mockGainNode();
        const origGain = g.gain;
        return {
          ...g,
          gain: {
            get value() {
              return origGain.value;
            },
            set value(v) {
              origGain.value = v;
              capturedGainValue = v;
            },
            setValueAtTime() {},
            linearRampToValueAtTime() {},
          },
        };
      },
      createBufferSource() {
        return {
          buffer: null,
          loop: false,
          connect() {},
          disconnect() {},
          start(this: AudioBufferSourceNodeLike) {
            capturedLoop = this.loop;
          },
          stop() {},
          onended: null,
        };
      },
      async resume() {},
      async suspend() {},
      async close() {},
    };

    const pool = new SFXPool();
    pool.connect(ctx, mockGainNode());
    pool.register('a', mockBuffer());
    pool.play('a', { volume: 0.5, loop: true });

    expect(capturedGainValue).toBe(0.5);
    expect(capturedLoop).toBe(true);
  });

  it('applies rate when the node exposes a playbackRate param', () => {
    const rateParam = { value: 1 };
    const ctx: AudioContextLike = {
      state: 'running',
      currentTime: 0,
      destination: { channelCount: 2 },
      createGain: mockGainNode,
      createBufferSource() {
        return {
          buffer: null,
          loop: false,
          playbackRate: rateParam,
          connect() {},
          disconnect() {},
          start() {},
          stop() {},
          onended: null,
        };
      },
      async resume() {},
      async suspend() {},
      async close() {},
    };

    const pool = new SFXPool();
    pool.connect(ctx, mockGainNode());
    pool.register('a', mockBuffer());
    pool.play('a', { rate: 1.5 });

    expect(rateParam.value).toBe(1.5);
  });

  it('applies rate: 0 (guard is undefined-based, not falsy-based)', () => {
    const rateParam = { value: 1 };
    const ctx: AudioContextLike = {
      state: 'running',
      currentTime: 0,
      destination: { channelCount: 2 },
      createGain: mockGainNode,
      createBufferSource() {
        return {
          buffer: null,
          loop: false,
          playbackRate: rateParam,
          connect() {},
          disconnect() {},
          start() {},
          stop() {},
          onended: null,
        };
      },
      async resume() {},
      async suspend() {},
      async close() {},
    };

    const pool = new SFXPool();
    pool.connect(ctx, mockGainNode());
    pool.register('a', mockBuffer());
    pool.play('a', { rate: 0 });

    expect(rateParam.value).toBe(0);
  });

  it('leaves playbackRate untouched when rate is omitted', () => {
    const rateParam = { value: 1 };
    const ctx: AudioContextLike = {
      state: 'running',
      currentTime: 0,
      destination: { channelCount: 2 },
      createGain: mockGainNode,
      createBufferSource() {
        return {
          buffer: null,
          loop: false,
          playbackRate: rateParam,
          connect() {},
          disconnect() {},
          start() {},
          stop() {},
          onended: null,
        };
      },
      async resume() {},
      async suspend() {},
      async close() {},
    };

    const pool = new SFXPool();
    pool.connect(ctx, mockGainNode());
    pool.register('a', mockBuffer());
    pool.play('a', { volume: 0.5 });

    expect(rateParam.value).toBe(1);
  });

  it('ignores rate when the node lacks a playbackRate param (no throw)', () => {
    // mockAudioContext's nodes expose no playbackRate.
    const pool = new SFXPool();
    pool.connect(mockAudioContext(), mockGainNode());
    pool.register('a', mockBuffer());

    expect(() => pool.play('a', { rate: 2 })).not.toThrow();
    expect(pool.activeCount).toBe(1);
  });

  it('schedules start at currentTime + delay on the context clock', () => {
    const sink = startSink();
    const pool = new SFXPool();
    pool.connect(recordingContext(sink), mockGainNode());
    pool.register('a', mockBuffer());
    pool.play('a', { delay: 0.35 });

    expect(sink.starts).toEqual([[2 + 0.35]]);
  });

  it('calls start with no argument when delay is omitted', () => {
    const sink = startSink();
    const pool = new SFXPool();
    pool.connect(recordingContext(sink), mockGainNode());
    pool.register('a', mockBuffer());
    pool.play('a');

    expect(sink.starts.map((args) => args.length)).toEqual([0]);
  });

  it('calls start with no argument when delay is 0, negative, NaN or Infinity', () => {
    for (const delay of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const sink = startSink();
      const pool = new SFXPool();
      pool.connect(recordingContext(sink), mockGainNode());
      pool.register('a', mockBuffer());
      pool.play('a', { delay });

      expect(sink.starts.map((args) => args.length)).toEqual([0]);
    }
  });

  it('stop on a scheduled handle stops the source and releases the voice', () => {
    const sink = startSink();
    const pool = new SFXPool();
    pool.connect(recordingContext(sink), mockGainNode());
    pool.register('a', mockBuffer());
    const handle = pool.play('a', { delay: 0.35 })!;
    expect(pool.activeCount).toBe(1);

    handle.stop();
    expect(sink.stops).toBe(1);
    expect(pool.activeCount).toBe(0);
  });

  it('releases the voice when the library fires onEnded (no onended accessor)', () => {
    const sink = { handler: null as (() => void) | null, gainDisconnects: 0 };
    const ctx: AudioContextLike = {
      state: 'running',
      currentTime: 0,
      destination: { channelCount: 2 },
      createGain() {
        return {
          gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} },
          connect() {},
          disconnect() {
            sink.gainDisconnects++;
          },
        };
      },
      createBufferSource() {
        return libraryShapedNode({
          buffer: null,
          loop: false,
          connect() {},
          disconnect() {},
          start() {},
          stop() {},
          get onEnded() {
            return sink.handler;
          },
          set onEnded(h: (() => void) | null) {
            sink.handler = h;
          },
        });
      },
      async resume() {},
      async suspend() {},
      async close() {},
    };

    const pool = new SFXPool();
    pool.connect(ctx, mockGainNode());
    pool.register('a', mockBuffer());
    pool.play('a');
    expect(pool.activeCount).toBe(1);
    expect(sink.handler).not.toBeNull();

    sink.handler?.();
    expect(pool.activeCount).toBe(0);
    expect(sink.gainDisconnects).toBe(1);
  });

  it('releases the voice when a DOM-shaped node fires onended', () => {
    let gainDisconnects = 0;
    const source: AudioBufferSourceNodeLike = {
      buffer: null,
      loop: false,
      connect() {},
      disconnect() {},
      start() {},
      stop() {},
      onended: null,
    };
    const ctx: AudioContextLike = {
      state: 'running',
      currentTime: 0,
      destination: { channelCount: 2 },
      createGain() {
        return {
          gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} },
          connect() {},
          disconnect() {
            gainDisconnects++;
          },
        };
      },
      createBufferSource: () => source,
      async resume() {},
      async suspend() {},
      async close() {},
    };

    const pool = new SFXPool();
    pool.connect(ctx, mockGainNode());
    pool.register('a', mockBuffer());
    pool.play('a');
    expect(pool.activeCount).toBe(1);
    expect(source.onended).not.toBeNull();

    source.onended?.call(source, undefined);
    expect(pool.activeCount).toBe(0);
    expect(gainDisconnects).toBe(1);
  });

  it('throws when maxPolyphony is 0', () => {
    expect(() => new SFXPool(0)).toThrow('SFXPool: maxPolyphony must be > 0');
  });

  it('throws when maxPolyphony is negative', () => {
    expect(() => new SFXPool(-1)).toThrow('SFXPool: maxPolyphony must be > 0');
  });
});

describe('SFXPool with an asynchronous createBufferSource', () => {
  function asyncPool(maxPolyphony?: number): { pool: SFXPool; rig: AsyncRig } {
    const rig = asyncContext();
    const pool = new SFXPool(maxPolyphony);
    pool.connect(rig.ctx, mockGainNode());
    pool.register('a', mockBuffer());
    return { pool, rig };
  }

  it('starts a synchronous source inside play()', () => {
    const sink = startSink();
    const pool = new SFXPool();
    pool.connect(recordingContext(sink), mockGainNode());
    pool.register('a', mockBuffer());

    pool.play('a');

    expect(sink.starts.length).toBe(1);
    expect(pool.activeCount).toBe(1);
  });

  it('claims the voice at once and starts the source when it resolves', async () => {
    const { pool, rig } = asyncPool();
    const buffer = mockBuffer();
    pool.register('a', buffer);

    const handle = pool.play('a', { loop: true, rate: 1.5 });

    expect(handle).not.toBeNull();
    expect(pool.activeCount).toBe(1);
    expect(rig.pending[0]?.calls).toEqual([]);

    rig.pending[0]?.resolve();
    await flush();

    expect(rig.pending[0]?.calls).toEqual(['connect', 'start()']);
    expect(rig.pending[0]?.node.buffer).toBe(buffer);
    expect(rig.pending[0]?.node.loop).toBe(true);
    expect(rig.pending[0]?.node.playbackRate?.value).toBe(1.5);
    expect(pool.activeCount).toBe(1);
  });

  it('frees the voice when the resolved source ends', async () => {
    const { pool, rig } = asyncPool();
    pool.play('a');
    rig.pending[0]?.resolve();
    await flush();
    const node = rig.pending[0]?.node;
    expect(node?.onended).not.toBeNull();

    node?.onended?.call(node, undefined);

    expect(pool.activeCount).toBe(0);
    expect(rig.gainDisconnects).toEqual([1]);
  });

  it('reads the options during play(), not when the source resolves', async () => {
    const { pool, rig } = asyncPool();
    const opts = { loop: true, rate: 2 };
    pool.play('a', opts);
    opts.loop = false;
    opts.rate = 0.5;

    rig.pending[0]?.resolve();
    await flush();

    expect(rig.pending[0]?.node.loop).toBe(true);
    expect(rig.pending[0]?.node.playbackRate?.value).toBe(2);
  });

  it('schedules delay from the clock at play(), however late the source resolves', async () => {
    const { pool, rig } = asyncPool();
    pool.play('a', { delay: 0.35 });
    rig.currentTime = 2.2;

    rig.pending[0]?.resolve();
    await flush();

    expect(rig.pending[0]?.calls).toEqual(['connect', `start(${2 + 0.35})`]);
  });

  it('discards a source that resolves after handle.stop()', async () => {
    const { pool, rig } = asyncPool();
    const handle = pool.play('a');

    handle?.stop();
    expect(pool.activeCount).toBe(0);
    rig.pending[0]?.resolve();
    await flush();

    expect(rig.pending[0]?.calls).toEqual([]);
    expect(rig.pending[0]?.node.onended).toBeNull();
    expect(rig.gainDisconnects).toEqual([1]);
    expect(pool.activeCount).toBe(0);
  });

  it('discards sources that resolve after stopAll()', async () => {
    const { pool, rig } = asyncPool();
    pool.play('a');
    pool.play('a');

    pool.stopAll();
    for (const pending of rig.pending) pending.resolve();
    await flush();

    expect(rig.pending.map((pending) => pending.calls)).toEqual([[], []]);
    expect(rig.gainDisconnects).toEqual([1, 1]);
    expect(pool.activeCount).toBe(0);
  });

  it('counts a pending voice toward polyphony and discards it once evicted', async () => {
    const { pool, rig } = asyncPool(2);
    pool.play('a');
    pool.play('a');
    expect(pool.activeCount).toBe(2);

    pool.play('a');
    expect(pool.activeCount).toBe(2);
    for (const pending of rig.pending) pending.resolve();
    await flush();

    expect(rig.pending.map((pending) => pending.calls)).toEqual([
      [],
      ['connect', 'start()'],
      ['connect', 'start()'],
    ]);
    expect(rig.gainDisconnects).toEqual([1, 0, 0]);
    expect(pool.activeCount).toBe(2);
  });

  it('stops a resolved source through the handle returned before it resolved', async () => {
    const { pool, rig } = asyncPool();
    const handle = pool.play('a');
    rig.pending[0]?.resolve();
    await flush();

    handle?.stop();

    expect(rig.pending[0]?.calls).toEqual(['connect', 'start()', 'stop']);
    expect(pool.activeCount).toBe(0);
  });

  it('frees the voice when createBufferSource rejects, with no unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      const { pool, rig } = asyncPool();
      pool.play('a');
      expect(pool.activeCount).toBe(1);

      rig.pending[0]?.reject(new Error('no source'));
      await flush();

      expect(pool.activeCount).toBe(0);
      expect(rig.gainDisconnects).toEqual([1]);
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('a rejection after the voice was stopped leaves later voices alone', async () => {
    const { pool, rig } = asyncPool();
    const handle = pool.play('a');
    handle?.stop();
    pool.play('a');

    rig.pending[0]?.reject(new Error('no source'));
    await flush();

    expect(pool.activeCount).toBe(1);
    expect(rig.gainDisconnects).toEqual([1, 0]);
  });
});
