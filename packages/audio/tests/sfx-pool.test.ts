import { describe, expect, it } from 'bun:test';
import { SFXPool } from '../src/sfx-pool.js';
import {
  callsOn,
  connections,
  createRecordingContext,
  flush,
  gainDisconnects,
  mockBuffer,
  type RecordingContext,
} from './support/audio-mocks.js';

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
    expect(pool.size).toBe(0);
  });

  it('returns null when playing unregistered sound', () => {
    const rig = createRecordingContext();
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    expect(pool.play('nonexistent')).toBeNull();
  });

  it('returns null when not connected', () => {
    const pool = new SFXPool();
    pool.register('hit', mockBuffer());
    expect(pool.play('hit')).toBeNull();
  });

  it('plays a registered sound', () => {
    const rig = createRecordingContext();
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('hit', mockBuffer());

    const handle = pool.play('hit');
    expect(handle).not.toBeNull();
    expect(pool.activeCount).toBe(1);
  });

  it('wires source -> voice gain -> output, with the registered buffer and the voice volume', () => {
    const rig = createRecordingContext();
    const buffer = mockBuffer();
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', buffer);

    pool.play('a', { volume: 0.25 });

    expect(connections(rig)).toEqual(['source1.connect(gain1)', 'gain1.connect(output)']);
    expect(rig.sources[0]?.buffer).toBe(buffer);
    expect(rig.gains[0]?.gain.value).toBe(0.25);
  });

  it('gives each voice its own gain into the shared output', () => {
    const rig = createRecordingContext();
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());

    pool.play('a');
    pool.play('a');

    expect(connections(rig)).toEqual([
      'source1.connect(gain1)',
      'gain1.connect(output)',
      'source2.connect(gain2)',
      'gain2.connect(output)',
    ]);
  });

  it('wires nothing until an asynchronous source resolves, then the same chain', async () => {
    const rig = createRecordingContext({ deferred: true });
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());

    pool.play('a');
    expect(connections(rig)).toEqual([]);

    rig.pending[0]?.resolve();
    await flush();

    expect(connections(rig)).toEqual(['source1.connect(gain1)', 'gain1.connect(output)']);
  });

  it('stop handle removes from active', () => {
    const rig = createRecordingContext();
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('hit', mockBuffer());

    const handle = pool.play('hit')!;
    handle.stop();
    expect(pool.activeCount).toBe(0);
  });

  it('stopAll clears all active sounds', () => {
    const rig = createRecordingContext();
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('hit', mockBuffer());
    pool.register('boom', mockBuffer());

    pool.play('hit');
    pool.play('boom');
    expect(pool.activeCount).toBe(2);

    pool.stopAll();
    expect(pool.activeCount).toBe(0);
  });

  it('kills oldest when max polyphony reached', () => {
    const rig = createRecordingContext();
    const pool = new SFXPool(2);
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());

    pool.play('a');
    pool.play('a');
    expect(pool.activeCount).toBe(2);
    expect(rig.stops.length).toBe(0);

    pool.play('a');
    expect(pool.activeCount).toBe(2);
    expect(callsOn(rig, 'source1')).toEqual(['connect(gain1)', 'start()', 'stop()']);
    expect(callsOn(rig, 'source2')).toEqual(['connect(gain2)', 'start()']);
    expect(callsOn(rig, 'source3')).toEqual(['connect(gain3)', 'start()']);
    expect(gainDisconnects(rig)).toEqual([1, 0, 0]);
  });

  it('plays with custom volume and loop', () => {
    const rig = createRecordingContext();
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());
    pool.play('a', { volume: 0.5, loop: true });

    expect(rig.gains[0]?.gain.value).toBe(0.5);
    expect(rig.starts[0]?.loop).toBe(true);
  });

  it('applies rate when the node exposes a playbackRate param', () => {
    const rig = createRecordingContext({ playbackRate: true });
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());
    pool.play('a', { rate: 1.5 });

    expect(rig.sources[0]?.playbackRate?.value).toBe(1.5);
  });

  it('applies rate: 0 (guard is undefined-based, not falsy-based)', () => {
    const rig = createRecordingContext({ playbackRate: true });
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());
    pool.play('a', { rate: 0 });

    expect(rig.sources[0]?.playbackRate?.value).toBe(0);
  });

  it('leaves playbackRate untouched when rate is omitted', () => {
    const rig = createRecordingContext({ playbackRate: true });
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());
    pool.play('a', { volume: 0.5 });

    expect(rig.sources[0]?.playbackRate?.value).toBe(1);
  });

  it('ignores rate when the node lacks a playbackRate param (no throw)', () => {
    // Without the `playbackRate` option the sources expose no such param.
    const rig = createRecordingContext();
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());

    expect(() => pool.play('a', { rate: 2 })).not.toThrow();
    expect(pool.activeCount).toBe(1);
  });

  it('schedules start at currentTime + delay on the context clock', () => {
    const rig = createRecordingContext({ currentTime: 2 });
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());
    pool.play('a', { delay: 0.35 });

    expect(rig.starts.map((start) => start.args)).toEqual([[2 + 0.35]]);
  });

  it('calls start with no argument when delay is omitted', () => {
    const rig = createRecordingContext({ currentTime: 2 });
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());
    pool.play('a');

    expect(rig.starts.map((start) => start.args.length)).toEqual([0]);
  });

  it.each([
    ['0', 0],
    ['negative', -1],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
  ])('calls start with no argument when delay is %s', (_label, delay) => {
    const rig = createRecordingContext({ currentTime: 2 });
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());
    pool.play('a', { delay });

    expect(rig.starts.map((start) => start.args.length)).toEqual([0]);
  });

  it('stop on a scheduled handle stops the source and releases the voice', () => {
    const rig = createRecordingContext({ currentTime: 2 });
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());
    const handle = pool.play('a', { delay: 0.35 })!;
    expect(pool.activeCount).toBe(1);

    handle.stop();
    expect(rig.stops.length).toBe(1);
    expect(pool.activeCount).toBe(0);
  });

  it('releases the voice when the library fires onEnded (no onended accessor)', () => {
    const rig = createRecordingContext({ endAccessor: 'onEnded' });
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());
    pool.play('a');
    expect(pool.activeCount).toBe(1);
    const source = rig.sources[0];
    expect(source?.onEnded).toBeInstanceOf(Function);

    source?.onEnded?.(undefined);
    expect(pool.activeCount).toBe(0);
    expect(gainDisconnects(rig)).toEqual([1]);
  });

  it('releases the voice when a DOM-shaped node fires onended', () => {
    const rig = createRecordingContext();
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());
    pool.play('a');
    expect(pool.activeCount).toBe(1);
    const source = rig.sources[0];
    expect(source?.onended).toBeInstanceOf(Function);

    source?.onended?.call(source, undefined);
    expect(pool.activeCount).toBe(0);
    expect(gainDisconnects(rig)).toEqual([1]);
  });

  // Web Audio throws InvalidStateError from stop() on a source that is not playing.
  it('handle.stop() still releases the voice when the source stop() throws', () => {
    const rig = createRecordingContext({ stopThrows: true });
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());
    const handle = pool.play('a');

    handle?.stop();

    expect(callsOn(rig, 'source1')).toEqual(['connect(gain1)', 'start()', 'stop()']);
    expect(gainDisconnects(rig)).toEqual([1]);
    expect(pool.activeCount).toBe(0);
  });

  it('stopAll() still releases every voice when each source stop() throws', () => {
    const rig = createRecordingContext({ stopThrows: true });
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());
    pool.play('a');
    pool.play('a');

    pool.stopAll();

    expect(rig.stops.length).toBe(2);
    expect(gainDisconnects(rig)).toEqual([1, 1]);
    expect(pool.activeCount).toBe(0);
  });

  it('throws when maxPolyphony is 0', () => {
    expect(() => new SFXPool(0)).toThrow('SFXPool: maxPolyphony must be > 0');
  });

  it('throws when maxPolyphony is negative', () => {
    expect(() => new SFXPool(-1)).toThrow('SFXPool: maxPolyphony must be > 0');
  });
});

describe('SFXPool with an asynchronous createBufferSource', () => {
  /** react-native-audio-api web shape: `createBufferSource` resolves on a later tick. */
  function asyncPool(maxPolyphony?: number): { pool: SFXPool; rig: RecordingContext } {
    const rig = createRecordingContext({ deferred: true, currentTime: 2, playbackRate: true });
    const pool = new SFXPool(maxPolyphony);
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());
    return { pool, rig };
  }

  it('starts a synchronous source inside play()', () => {
    const rig = createRecordingContext({ currentTime: 2 });
    const pool = new SFXPool();
    pool.connect(rig.ctx, rig.output);
    pool.register('a', mockBuffer());

    pool.play('a');

    expect(rig.starts.length).toBe(1);
    expect(pool.activeCount).toBe(1);
  });

  it('claims the voice at once and starts the source when it resolves', async () => {
    const { pool, rig } = asyncPool();
    const buffer = mockBuffer();
    pool.register('a', buffer);

    const handle = pool.play('a', { loop: true, rate: 1.5 });

    expect(handle).not.toBeNull();
    expect(pool.activeCount).toBe(1);
    expect(callsOn(rig, 'source1')).toEqual([]);

    rig.pending[0]?.resolve();
    await flush();

    expect(callsOn(rig, 'source1')).toEqual(['connect(gain1)', 'start()']);
    expect(rig.sources[0]?.buffer).toBe(buffer);
    expect(rig.sources[0]?.loop).toBe(true);
    expect(rig.sources[0]?.playbackRate?.value).toBe(1.5);
    expect(pool.activeCount).toBe(1);
  });

  it('frees the voice when the resolved source ends', async () => {
    const { pool, rig } = asyncPool();
    pool.play('a');
    rig.pending[0]?.resolve();
    await flush();
    const node = rig.sources[0];
    expect(node?.onended).toBeInstanceOf(Function);

    node?.onended?.call(node, undefined);

    expect(pool.activeCount).toBe(0);
    expect(gainDisconnects(rig)).toEqual([1]);
  });

  it('reads the options during play(), not when the source resolves', async () => {
    const { pool, rig } = asyncPool();
    const opts = { loop: true, rate: 2 };
    pool.play('a', opts);
    opts.loop = false;
    opts.rate = 0.5;

    rig.pending[0]?.resolve();
    await flush();

    expect(rig.sources[0]?.loop).toBe(true);
    expect(rig.sources[0]?.playbackRate?.value).toBe(2);
  });

  it('schedules delay from the clock at play(), however late the source resolves', async () => {
    const { pool, rig } = asyncPool();
    pool.play('a', { delay: 0.35 });
    rig.now = 2.2;

    rig.pending[0]?.resolve();
    await flush();

    expect(callsOn(rig, 'source1')).toEqual(['connect(gain1)', `start(${2 + 0.35})`]);
  });

  it('discards a source that resolves after handle.stop()', async () => {
    const { pool, rig } = asyncPool();
    const handle = pool.play('a');

    handle?.stop();
    expect(pool.activeCount).toBe(0);
    rig.pending[0]?.resolve();
    await flush();

    expect(callsOn(rig, 'source1')).toEqual([]);
    expect(rig.sources[0]?.onended).toBeNull();
    expect(gainDisconnects(rig)).toEqual([1]);
    expect(pool.activeCount).toBe(0);
  });

  it('discards sources that resolve after stopAll()', async () => {
    const { pool, rig } = asyncPool();
    pool.play('a');
    pool.play('a');

    pool.stopAll();
    for (const pending of rig.pending) pending.resolve();
    await flush();

    expect(callsOn(rig, 'source1')).toEqual([]);
    expect(callsOn(rig, 'source2')).toEqual([]);
    expect(gainDisconnects(rig)).toEqual([1, 1]);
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

    expect(callsOn(rig, 'source1')).toEqual([]);
    expect(callsOn(rig, 'source2')).toEqual(['connect(gain2)', 'start()']);
    expect(callsOn(rig, 'source3')).toEqual(['connect(gain3)', 'start()']);
    expect(gainDisconnects(rig)).toEqual([1, 0, 0]);
    expect(pool.activeCount).toBe(2);
  });

  it('stops a resolved source through the handle returned before it resolved', async () => {
    const { pool, rig } = asyncPool();
    const handle = pool.play('a');
    rig.pending[0]?.resolve();
    await flush();

    handle?.stop();

    expect(callsOn(rig, 'source1')).toEqual(['connect(gain1)', 'start()', 'stop()']);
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
      expect(gainDisconnects(rig)).toEqual([1]);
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
    expect(gainDisconnects(rig)).toEqual([1, 0]);
  });
});
