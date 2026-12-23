import { describe, expect, it } from 'bun:test';
import type { AudioBufferLike, AudioBufferSourceNodeLike } from '../src/audio-manager.js';
import { Music } from '../src/music.js';
import {
  createRecordingContext,
  flush,
  gainDisconnects,
  mockBuffer,
  type RecordingContext,
  type RecordingContextOptions,
} from './support/audio-mocks.js';
import {
  createTimelineContext,
  type TimelineContext,
  type TimelineContextOptions,
} from './support/timeline-mocks.js';

/** A connected player with nothing registered. */
function connectedMusic(): Music {
  const rig = createRecordingContext();
  const music = new Music();
  music.connect(rig.ctx, rig.output);
  return music;
}

describe('Music', () => {
  it('starts with nothing playing', () => {
    const music = new Music();
    expect(music.playing).toBeNull();
  });

  it('ignores play when not connected', () => {
    const music = new Music();
    music.register('bgm', mockBuffer());
    music.play('bgm');
    expect(music.playing).toBeNull();
  });

  it('ignores play of unregistered track', () => {
    const music = connectedMusic();
    music.play('nonexistent');
    expect(music.playing).toBeNull();
  });

  it('stops the current track', () => {
    const music = connectedMusic();
    music.register('bgm', mockBuffer());
    music.play('bgm');
    music.stop();
    expect(music.playing).toBeNull();
  });

  it('ignores crossfadeTo when not connected', () => {
    const music = new Music();
    music.register('bgm', mockBuffer());
    music.crossfadeTo('bgm', 1);
    expect(music.playing).toBeNull();
  });

  it('ignores crossfadeTo of an unregistered track and leaves the current one untouched', () => {
    const rig = createRecordingContext();
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('a', mockBuffer());
    music.play('a');
    rig.log.length = 0;

    music.crossfadeTo('ghost', 1);

    expect(rig.log).toEqual([]);
    expect(music.playing).toBe('a');
  });

  it('stop is no-op when nothing playing', () => {
    const music = new Music();
    music.stop(); // Should not throw
    expect(music.playing).toBeNull();
  });

  it('clears playing when the library fires onEnded (no onended accessor)', () => {
    const rig = createRecordingContext({ endAccessor: 'onEnded' });
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('bgm', mockBuffer());
    music.play('bgm', false);
    expect(music.playing).toBe('bgm');
    const source = rig.sources[0];
    expect(source?.onEnded).toBeInstanceOf(Function);

    source?.onEnded?.(undefined);
    expect(music.playing).toBeNull();
    expect(gainDisconnects(rig)).toEqual([1]);
  });

  it('a native track is let go of once it has ended, not when it is stopped', () => {
    const rig = createRecordingContext({ endAccessor: 'onEnded' });
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('a', mockBuffer());
    music.register('b', mockBuffer());
    music.play('a');
    const first = rig.sources[0];
    const ended = first?.onEnded;

    music.play('b');
    expect(rig.stops).toEqual([[]]);
    expect(gainDisconnects(rig)).toEqual([0, 0]);

    ended?.(undefined);
    expect(gainDisconnects(rig)).toEqual([1, 0]);
    expect(first?.onEnded).toBeNull();
    expect(music.playing).toBe('b');
  });

  it('a native track that a crossfade cuts short is let go of once it has ended', () => {
    const rig = createRecordingContext({ endAccessor: 'onEnded' });
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('a', mockBuffer());
    music.register('b', mockBuffer());
    music.play('a');
    music.crossfadeTo('b', 2);
    music.stop();
    expect(rig.stops).toEqual([[2], [], []]);
    expect(gainDisconnects(rig)).toEqual([0, 0]);

    for (const source of rig.sources) source.onEnded?.(undefined);
    expect(gainDisconnects(rig)).toEqual([1, 1]);
    expect(rig.sources.map((source) => source.onEnded)).toEqual([null, null]);
  });

  it('clears playing when a DOM-shaped node fires onended', () => {
    const rig = createRecordingContext();
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('bgm', mockBuffer());
    music.play('bgm', false);
    const source = rig.sources[0];
    expect(source?.onended).toBeInstanceOf(Function);

    source?.onended?.call(source, undefined);
    expect(music.playing).toBeNull();
  });

  it('crossfadeTo registers the end handler through onEnded', () => {
    const rig = createRecordingContext({ endAccessor: 'onEnded' });
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('bgm1', mockBuffer());
    music.register('bgm2', mockBuffer());
    music.play('bgm1');
    music.crossfadeTo('bgm2', 2, false);
    expect(music.playing).toBe('bgm2');

    // The second source is the new track's.
    rig.sources[1]?.onEnded?.(undefined);
    expect(music.playing).toBeNull();
  });
});

describe('Music node graph (characterization)', () => {
  const NOW = 10;

  /** `deferred` makes `createBufferSource` return a promise, as react-native-audio-api does on the web. */
  function createRig(deferred = false): RecordingContext {
    return createRecordingContext({ currentTime: NOW, deferred });
  }

  function fireEnd(source: AudioBufferSourceNodeLike | undefined): void {
    source?.onended?.call(source, undefined);
  }

  it('play builds source -> gain(1) -> output and starts, in order', () => {
    const rig = createRig();
    const buffer = mockBuffer();
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('a', buffer);

    music.play('a', false);

    expect(rig.log).toEqual([
      'createBufferSource:source1',
      'createGain:gain1',
      'gain1.gain.value=1',
      'source1.connect(gain1)',
      'gain1.connect(output)',
      'source1.start()',
    ]);
    expect(rig.sources[0]?.buffer).toBe(buffer);
    expect(rig.sources[0]?.loop).toBe(false);
    expect(rig.sources[0]?.onended).not.toBeNull();
    expect(music.playing).toBe('a');
  });

  it('play loops by default', () => {
    const rig = createRig();
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('a', mockBuffer());

    music.play('a');

    expect(rig.sources[0]?.loop).toBe(true);
    expect(music.playing).toBe('a');
  });

  it('play over a playing track stops and disconnects the old one first', () => {
    const rig = createRig();
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('a', mockBuffer());
    music.register('b', mockBuffer());
    music.play('a');
    rig.log.length = 0;

    music.play('b');

    expect(rig.log).toEqual([
      'source1.stop()',
      'gain1.disconnect()',
      'createBufferSource:source2',
      'createGain:gain2',
      'gain2.gain.value=1',
      'source2.connect(gain2)',
      'gain2.connect(output)',
      'source2.start()',
    ]);
    expect(music.playing).toBe('b');
  });

  it('crossfadeTo ramps the old gain down, the new gain up, and wires in order', () => {
    const rig = createRig();
    const bufferB = mockBuffer();
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('a', mockBuffer());
    music.register('b', bufferB);
    music.play('a');
    const oldGain = rig.gains[0];
    if (!oldGain) throw new Error('play created no gain');
    oldGain.gain.value = 0.4;
    rig.log.length = 0;

    music.crossfadeTo('b', 2);

    expect(rig.log).toEqual([
      'gain1.gain.setValueAtTime(0.4,10)',
      'gain1.gain.linearRampToValueAtTime(0,12)',
      'source1.stop(12)',
      'createBufferSource:source2',
      'createGain:gain2',
      'gain2.gain.value=0',
      'gain2.gain.setValueAtTime(0,10)',
      'gain2.gain.linearRampToValueAtTime(1,12)',
      'source2.connect(gain2)',
      'gain2.connect(output)',
      'source2.start()',
    ]);
    expect(rig.sources[1]?.buffer).toBe(bufferB);
    expect(rig.sources[1]?.loop).toBe(true);
    expect(music.playing).toBe('b');
  });

  it('crossfadeTo passes the loop flag and fades in from nothing', () => {
    const rig = createRig();
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('b', mockBuffer());

    music.crossfadeTo('b', 3, false);

    expect(rig.log).toEqual([
      'createBufferSource:source1',
      'createGain:gain1',
      'gain1.gain.value=0',
      'gain1.gain.setValueAtTime(0,10)',
      'gain1.gain.linearRampToValueAtTime(1,13)',
      'source1.connect(gain1)',
      'gain1.connect(output)',
      'source1.start()',
    ]);
    expect(rig.sources[0]?.loop).toBe(false);
    expect(music.playing).toBe('b');
  });

  it('end of the current source clears playing and disconnects its gain', () => {
    const rig = createRig();
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('a', mockBuffer());
    music.play('a', false);
    rig.log.length = 0;

    fireEnd(rig.sources[0]);

    expect(rig.log).toEqual(['gain1.disconnect()']);
    expect(music.playing).toBeNull();
  });

  it('end of a superseded source disconnects its gain and keeps playing', () => {
    const rig = createRig();
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('a', mockBuffer());
    music.register('b', mockBuffer());
    music.play('a');
    music.crossfadeTo('b', 2);
    rig.log.length = 0;

    fireEnd(rig.sources[0]);

    expect(rig.log).toEqual(['gain1.disconnect()']);
    expect(music.playing).toBe('b');

    fireEnd(rig.sources[1]);

    expect(rig.log).toEqual(['gain1.disconnect()', 'gain2.disconnect()']);
    expect(music.playing).toBeNull();
  });

  it('stop during a crossfade stops both the incoming and the fading-out track', () => {
    const rig = createRig();
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('a', mockBuffer());
    music.register('b', mockBuffer());
    music.play('a');
    music.crossfadeTo('b', 2);
    rig.log.length = 0;

    music.stop();

    expect(rig.log).toEqual([
      'source2.stop()',
      'gain2.disconnect()',
      'source1.stop()',
      'gain1.disconnect()',
    ]);
    expect(music.playing).toBeNull();
  });

  it('play during a crossfade stops the fading-out track before starting the new one', () => {
    const rig = createRig();
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('a', mockBuffer());
    music.register('b', mockBuffer());
    music.register('c', mockBuffer());
    music.play('a');
    music.crossfadeTo('b', 2);
    rig.log.length = 0;

    music.play('c');

    expect(rig.log).toEqual([
      'source2.stop()',
      'gain2.disconnect()',
      'source1.stop()',
      'gain1.disconnect()',
      'createBufferSource:source3',
      'createGain:gain3',
      'gain3.gain.value=1',
      'source3.connect(gain3)',
      'gain3.connect(output)',
      'source3.start()',
    ]);
    expect(music.playing).toBe('c');
  });

  it('a second crossfade stops the older fading track and tracks the new outgoing one', () => {
    const rig = createRig();
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('a', mockBuffer());
    music.register('b', mockBuffer());
    music.register('c', mockBuffer());
    music.play('a');
    music.crossfadeTo('b', 2);
    rig.log.length = 0;

    music.crossfadeTo('c', 2);

    expect(rig.log).toEqual([
      'gain2.gain.setValueAtTime(0,10)',
      'gain2.gain.linearRampToValueAtTime(0,12)',
      'source2.stop(12)',
      'source1.stop()',
      'gain1.disconnect()',
      'createBufferSource:source3',
      'createGain:gain3',
      'gain3.gain.value=0',
      'gain3.gain.setValueAtTime(0,10)',
      'gain3.gain.linearRampToValueAtTime(1,12)',
      'source3.connect(gain3)',
      'gain3.connect(output)',
      'source3.start()',
    ]);
    expect(music.playing).toBe('c');
    rig.log.length = 0;

    music.stop();

    expect(rig.log).toEqual([
      'source3.stop()',
      'gain3.disconnect()',
      'source2.stop()',
      'gain2.disconnect()',
    ]);
    expect(music.playing).toBeNull();
  });

  it('a stale end of the first outgoing source keeps the newer fading track', () => {
    const rig = createRig();
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('a', mockBuffer());
    music.register('b', mockBuffer());
    music.register('c', mockBuffer());
    music.play('a');
    music.crossfadeTo('b', 2);
    music.crossfadeTo('c', 2);
    rig.log.length = 0;

    fireEnd(rig.sources[0]);

    expect(rig.log).toEqual(['gain1.disconnect()']);
    expect(music.playing).toBe('c');
    rig.log.length = 0;

    music.stop();

    expect(rig.log).toEqual([
      'source3.stop()',
      'gain3.disconnect()',
      'source2.stop()',
      'gain2.disconnect()',
    ]);
  });

  it('a finished crossfade forgets the outgoing track, so stop leaves it alone', () => {
    const rig = createRig();
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('a', mockBuffer());
    music.register('b', mockBuffer());
    music.play('a');
    music.crossfadeTo('b', 2);
    fireEnd(rig.sources[0]);
    rig.log.length = 0;

    music.stop();

    expect(rig.log).toEqual(['source2.stop()', 'gain2.disconnect()']);
    expect(music.playing).toBeNull();
  });

  function deferredMusic(): {
    rig: RecordingContext;
    music: Music;
    buffers: Record<'a' | 'b' | 'c', AudioBufferLike>;
  } {
    const rig = createRig(true);
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    const buffers = { a: mockBuffer(), b: mockBuffer(), c: mockBuffer() };
    music.register('a', buffers.a);
    music.register('b', buffers.b);
    music.register('c', buffers.c);
    return { rig, music, buffers };
  }

  it('async source: play reports the track at once and starts it when the source resolves', async () => {
    const { rig, music, buffers } = deferredMusic();

    music.play('a', false);

    expect(rig.log).toEqual([
      'createBufferSource:source1',
      'createGain:gain1',
      'gain1.gain.value=1',
    ]);
    expect(music.playing).toBe('a');

    rig.pending[0]?.resolve();
    await flush();

    expect(rig.log).toEqual([
      'createBufferSource:source1',
      'createGain:gain1',
      'gain1.gain.value=1',
      'source1.connect(gain1)',
      'gain1.connect(output)',
      'source1.start()',
    ]);
    expect(rig.sources[0]?.buffer).toBe(buffers.a);
    expect(rig.sources[0]?.loop).toBe(false);
    expect(music.playing).toBe('a');
  });

  it('async source: the end of the resolved source clears playing and disconnects its gain', async () => {
    const { rig, music } = deferredMusic();
    music.play('a', false);
    rig.pending[0]?.resolve();
    await flush();
    rig.log.length = 0;

    fireEnd(rig.sources[0]);

    expect(rig.log).toEqual(['gain1.disconnect()']);
    expect(music.playing).toBeNull();
  });

  it('async source: stop reaches a source that resolved after play', async () => {
    const { rig, music } = deferredMusic();
    music.play('a');
    rig.pending[0]?.resolve();
    await flush();
    rig.log.length = 0;

    music.stop();

    expect(rig.log).toEqual(['source1.stop()', 'gain1.disconnect()']);
    expect(music.playing).toBeNull();
  });

  it('async source: a source that resolves after stop is discarded unstarted', async () => {
    const { rig, music } = deferredMusic();
    music.play('a');
    rig.log.length = 0;

    music.stop();
    expect(music.playing).toBeNull();
    rig.pending[0]?.resolve();
    await flush();

    expect(rig.log).toEqual(['gain1.disconnect()']);
    expect(rig.sources[0]?.onended).toBeNull();
    expect(music.playing).toBeNull();
  });

  it('async source: play of another track discards the still-pending one', async () => {
    const { rig, music } = deferredMusic();
    music.play('a');
    rig.log.length = 0;

    music.play('b');
    expect(music.playing).toBe('b');
    rig.pending[0]?.resolve();
    rig.pending[1]?.resolve();
    await flush();

    expect(rig.log).toEqual([
      'gain1.disconnect()',
      'createBufferSource:source2',
      'createGain:gain2',
      'gain2.gain.value=1',
      'source2.connect(gain2)',
      'gain2.connect(output)',
      'source2.start()',
    ]);
    expect(rig.sources[0]?.onended).toBeNull();
    expect(music.playing).toBe('b');
  });

  it('async source: crossfadeTo schedules both ramps at the call and keeps them when the source is late', async () => {
    const { rig, music } = deferredMusic();
    music.play('a');
    rig.pending[0]?.resolve();
    await flush();
    rig.log.length = 0;

    music.crossfadeTo('b', 2);

    expect(rig.log).toEqual([
      'gain1.gain.setValueAtTime(1,10)',
      'gain1.gain.linearRampToValueAtTime(0,12)',
      'source1.stop(12)',
      'createBufferSource:source2',
      'createGain:gain2',
      'gain2.gain.value=0',
      'gain2.gain.setValueAtTime(0,10)',
      'gain2.gain.linearRampToValueAtTime(1,12)',
    ]);
    expect(music.playing).toBe('b');
    rig.log.length = 0;

    rig.now = 10.5;
    rig.pending[1]?.resolve();
    await flush();

    expect(rig.log).toEqual(['source2.connect(gain2)', 'gain2.connect(output)', 'source2.start()']);
    rig.log.length = 0;

    music.stop();

    expect(rig.log).toEqual([
      'source2.stop()',
      'gain2.disconnect()',
      'source1.stop()',
      'gain1.disconnect()',
    ]);
  });

  it('async source: a crossfade that supersedes a pending track discards it and keeps the fading one', async () => {
    const { rig, music } = deferredMusic();
    music.play('a');
    rig.pending[0]?.resolve();
    await flush();
    music.crossfadeTo('b', 2);
    rig.log.length = 0;

    music.crossfadeTo('c', 2);
    expect(music.playing).toBe('c');
    rig.pending[1]?.resolve();
    rig.pending[2]?.resolve();
    await flush();

    expect(rig.log).toEqual([
      'gain2.disconnect()',
      'createBufferSource:source3',
      'createGain:gain3',
      'gain3.gain.value=0',
      'gain3.gain.setValueAtTime(0,10)',
      'gain3.gain.linearRampToValueAtTime(1,12)',
      'source3.connect(gain3)',
      'gain3.connect(output)',
      'source3.start()',
    ]);
    expect(rig.sources[1]?.onended).toBeNull();
    expect(music.playing).toBe('c');
    rig.log.length = 0;

    music.stop();

    expect(rig.log).toEqual([
      'source3.stop()',
      'gain3.disconnect()',
      'source1.stop()',
      'gain1.disconnect()',
    ]);
  });

  it('async source: a rejection clears playing and leaves no unhandled rejection', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      const { rig, music } = deferredMusic();
      music.play('a');
      rig.log.length = 0;

      rig.pending[0]?.reject(new Error('no source'));
      await flush();

      expect(rig.log).toEqual(['gain1.disconnect()']);
      expect(music.playing).toBeNull();
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('async source: a rejection of a superseded track leaves the current one alone', async () => {
    const { rig, music } = deferredMusic();
    music.play('a');
    music.play('b');
    rig.log.length = 0;

    rig.pending[0]?.reject(new Error('no source'));
    rig.pending[1]?.resolve();
    await flush();

    expect(rig.log).toEqual(['source2.connect(gain2)', 'gain2.connect(output)', 'source2.start()']);
    expect(music.playing).toBe('b');
  });
});

// Web Audio throws InvalidStateError from stop() on a source that is not playing.
describe('Music with sources whose stop() throws', () => {
  function throwingMusic(): { rig: RecordingContext; music: Music } {
    const rig = createRecordingContext({ currentTime: 10, stopThrows: true });
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    for (const name of ['a', 'b', 'c']) music.register(name, mockBuffer());
    return { rig, music };
  }

  it('stop still disconnects the gain and clears playing', () => {
    const { rig, music } = throwingMusic();
    music.play('a');
    rig.log.length = 0;

    music.stop();

    expect(rig.log).toEqual(['source1.stop()', 'gain1.disconnect()']);
    expect(music.playing).toBeNull();
  });

  it('play over a playing track still disconnects the old gain and starts the new track', () => {
    const { rig, music } = throwingMusic();
    music.play('a');
    rig.log.length = 0;

    music.play('b');

    expect(rig.log).toEqual([
      'source1.stop()',
      'gain1.disconnect()',
      'createBufferSource:source2',
      'createGain:gain2',
      'gain2.gain.value=1',
      'source2.connect(gain2)',
      'gain2.connect(output)',
      'source2.start()',
    ]);
    expect(music.playing).toBe('b');
  });

  it('crossfadeTo still starts the new track when scheduling the old stop throws', () => {
    const { rig, music } = throwingMusic();
    music.play('a');
    rig.log.length = 0;

    music.crossfadeTo('b', 2);

    expect(rig.log).toEqual([
      'gain1.gain.setValueAtTime(1,10)',
      'gain1.gain.linearRampToValueAtTime(0,12)',
      'source1.stop(12)',
      'createBufferSource:source2',
      'createGain:gain2',
      'gain2.gain.value=0',
      'gain2.gain.setValueAtTime(0,10)',
      'gain2.gain.linearRampToValueAtTime(1,12)',
      'source2.connect(gain2)',
      'gain2.connect(output)',
      'source2.start()',
    ]);
    expect(music.playing).toBe('b');
  });

  it('a second crossfade still disconnects the older fading track and starts the new one', () => {
    const { rig, music } = throwingMusic();
    music.play('a');
    music.crossfadeTo('b', 2);
    rig.log.length = 0;

    music.crossfadeTo('c', 2);

    expect(rig.log).toEqual([
      'gain2.gain.setValueAtTime(0,10)',
      'gain2.gain.linearRampToValueAtTime(0,12)',
      'source2.stop(12)',
      'source1.stop()',
      'gain1.disconnect()',
      'createBufferSource:source3',
      'createGain:gain3',
      'gain3.gain.value=0',
      'gain3.gain.setValueAtTime(0,10)',
      'gain3.gain.linearRampToValueAtTime(1,12)',
      'source3.connect(gain3)',
      'gain3.connect(output)',
      'source3.start()',
    ]);
    expect(music.playing).toBe('c');
  });

  it('stop during a crossfade still disconnects both gains', () => {
    const { rig, music } = throwingMusic();
    music.play('a');
    music.crossfadeTo('b', 2);
    rig.log.length = 0;

    music.stop();

    expect(rig.log).toEqual([
      'source2.stop()',
      'gain2.disconnect()',
      'source1.stop()',
      'gain1.disconnect()',
    ]);
    expect(music.playing).toBeNull();
  });
});

describe('Music play offset and position', () => {
  const NOW = 10;
  const DURATION = 8;

  function createMusic(options: Pick<RecordingContextOptions, 'playbackRate' | 'deferred'> = {}): {
    rig: RecordingContext;
    music: Music;
  } {
    const rig = createRecordingContext({ currentTime: NOW, ...options });
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('a', mockBuffer(DURATION));
    music.register('b', mockBuffer(DURATION));
    return { rig, music };
  }

  it('play starts the track at once, offset seconds into its buffer', () => {
    const { rig, music } = createMusic();
    music.play('a', true, 2.5);

    expect(rig.starts).toEqual([{ args: [0, 2.5], loop: true }]);
  });

  it.each([
    ['omitted', undefined],
    ['zero', 0],
    ['negative', -1],
    ['NaN', Number.NaN],
  ])('play calls start with no argument when offset is %s', (_label, offset) => {
    const { rig, music } = createMusic();
    music.play('a', true, offset);

    expect(rig.starts.map((start) => start.args)).toEqual([[]]);
    expect(music.position).toBe(0);
  });

  it('play clamps an offset past the end to the buffer duration, looping or not', () => {
    const { rig, music } = createMusic();
    music.play('a', false, 99);
    expect(music.position).toBe(DURATION);
    music.play('a', true, Number.POSITIVE_INFINITY);
    // A looping track wraps there, so it reads as the beginning.
    expect(music.position).toBe(0);

    expect(rig.starts.map((start) => start.args)).toEqual([
      [0, DURATION],
      [0, DURATION],
    ]);
  });

  it('play sets no upper bound when the buffer duration is not a finite number', () => {
    const { rig, music } = createMusic();
    music.register('odd', mockBuffer(Number.NaN));
    music.play('odd', true, 99);
    rig.now = NOW + 1;

    expect(rig.starts.map((start) => start.args)).toEqual([[0, 99]]);
    expect(music.position).toBe(100);
  });

  it('position is 0 when nothing plays', () => {
    expect(new Music().position).toBe(0);
    expect(createMusic().music.position).toBe(0);
  });

  it('position follows the context clock from the start offset', () => {
    const { rig, music } = createMusic();
    music.play('a');
    rig.now = NOW + 1.5;
    expect(music.position).toBe(1.5);

    music.play('a', true, 2.5);
    expect(music.position).toBe(2.5);
    rig.now += 1.25;
    expect(music.position).toBe(3.75);
  });

  it('position of a looping track wraps at the buffer duration', () => {
    const { rig, music } = createMusic();
    music.play('a', true, 6);
    rig.now = NOW + 3;
    expect(music.position).toBe(1);
    rig.now = NOW + 2 + 2 * DURATION + 0.5;
    expect(music.position).toBe(0.5);
  });

  it('position of a track that does not loop stays at the duration until it ends', () => {
    const { rig, music } = createMusic();
    music.play('a', false, 6);
    rig.now = NOW + 3;
    expect(music.position).toBe(DURATION);

    const source = rig.sources[0];
    source?.onended?.call(source, undefined);
    expect(music.position).toBe(0);
  });

  it('a stopped track resumes at the position read before stop', () => {
    const { rig, music } = createMusic();
    music.play('a');
    rig.now = NOW + 3.25;

    const name = music.playing;
    const position = music.position;
    music.stop();
    expect(position).toBe(3.25);
    expect(music.position).toBe(0);

    rig.now = NOW + 60;
    if (name) music.play(name, true, position);

    expect(rig.starts.map((start) => start.args)).toEqual([[], [0, 3.25]]);
    expect(music.playing).toBe('a');
    expect(music.position).toBe(3.25);
    rig.now += 1;
    expect(music.position).toBe(4.25);
  });

  it('position after crossfadeTo is that of the track fading in', () => {
    const { rig, music } = createMusic();
    music.play('a', true, 2);
    rig.now = NOW + 3;
    music.crossfadeTo('b', 1);
    expect(rig.starts.map((start) => start.args)).toEqual([[0, 2], []]);
    expect(music.position).toBe(0);
    rig.now += 0.5;
    expect(music.position).toBe(0.5);
  });

  it('position counts a rate set without a ramp from the moment it is set', () => {
    const { rig, music } = createMusic({ playbackRate: true });
    music.play('a');
    rig.now = NOW + 2;
    music.setRate(2);
    expect(music.position).toBe(2);
    rig.now = NOW + 3;
    expect(music.position).toBe(4);
    music.setRate(0.5);
    rig.now = NOW + 5;
    expect(music.position).toBe(5);
  });

  it('position follows a rate ramp, during it and after it', () => {
    const { rig, music } = createMusic({ playbackRate: true });
    music.play('a', false);
    rig.now = NOW + 2;
    music.setRate(2, 2);
    rig.now = NOW + 3;
    // One second at a rate that rose from 1 to 1.5.
    expect(music.position).toBe(2 + 1.25);
    rig.now = NOW + 4;
    expect(music.position).toBe(2 + 3);
    rig.now = NOW + 5;
    expect(music.position).toBe(2 + 3 + 2);
  });

  it('position keeps a part-played ramp when a later setRate ends it', () => {
    const { rig, music } = createMusic({ playbackRate: true });
    music.play('a', false);
    music.setRate(2, 2);
    rig.now = NOW + 1;
    music.setRate(1);
    expect(music.position).toBe(1.25);
    rig.now = NOW + 2;
    expect(music.position).toBe(2.25);
  });

  it('position advances at rate 1 when the node has no playbackRate param', () => {
    const { rig, music } = createMusic();
    music.play('a');
    music.setRate(2);
    rig.now = NOW + 2;
    expect(music.position).toBe(2);
  });

  it('async source: position is the start offset until the source resolves, then counts from there', async () => {
    const { rig, music } = createMusic({ deferred: true, playbackRate: true });
    music.play('a', true, 2.5);
    music.setRate(2);
    rig.now = NOW + 2;
    expect(music.position).toBe(2.5);

    rig.pending[0]?.resolve();
    await flush();

    expect(rig.starts.map((start) => start.args)).toEqual([[0, 2.5]]);
    expect(music.position).toBe(2.5);
    rig.now = NOW + 3;
    expect(music.position).toBe(4.5);
  });
});

describe('Music setRate and setVolume', () => {
  const NOW = 10;

  function createMusic(
    options: Pick<RecordingContextOptions, 'playbackRate' | 'deferred' | 'cancel'> = {},
  ): {
    rig: RecordingContext;
    music: Music;
  } {
    const rig = createRecordingContext({
      currentTime: NOW,
      playbackRate: options.playbackRate ?? true,
      deferred: options.deferred ?? false,
      cancel: options.cancel ?? 'none',
    });
    const music = new Music();
    music.connect(rig.ctx, rig.output);
    music.register('a', mockBuffer());
    music.register('b', mockBuffer());
    return { rig, music };
  }

  it('setVolume without a ramp assigns the current track gain', () => {
    const { rig, music } = createMusic();
    music.play('a');
    rig.log.length = 0;

    music.setVolume(0.3);

    expect(rig.log).toEqual(['gain1.gain.value=0.3', 'gain1.gain.setValueAtTime(0.3,10)']);
  });

  it('setVolume with a ramp anchors the gain at its value and ramps on the context clock', () => {
    const { rig, music } = createMusic();
    music.play('a');
    music.setVolume(0.6);
    rig.now = 20;
    rig.log.length = 0;

    music.setVolume(0.1, 4);

    expect(rig.log).toEqual([
      'gain1.gain.setValueAtTime(0.6,20)',
      'gain1.gain.linearRampToValueAtTime(0.1,24)',
    ]);
  });

  it('setRate without a ramp assigns playbackRate', () => {
    const { rig, music } = createMusic();
    music.play('a');
    rig.log.length = 0;

    music.setRate(1.25);

    expect(rig.log).toEqual(['rate1.value=1.25', 'rate1.setValueAtTime(1.25,10)']);
  });

  it('setRate with a ramp anchors playbackRate at its value and ramps on the context clock', () => {
    const { rig, music } = createMusic();
    music.play('a');
    rig.log.length = 0;

    music.setRate(0.5, 2);

    expect(rig.log).toEqual([
      'rate1.setValueAtTime(1,10)',
      'rate1.linearRampToValueAtTime(0.5,12)',
    ]);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'a rampSeconds of %p sets both params at once',
    (rampSeconds) => {
      const { rig, music } = createMusic();
      music.play('a');
      rig.log.length = 0;

      music.setVolume(0.3, rampSeconds);
      music.setRate(1.2, rampSeconds);

      expect(rig.log).toEqual([
        'gain1.gain.value=0.3',
        'gain1.gain.setValueAtTime(0.3,10)',
        'rate1.value=1.2',
        'rate1.setValueAtTime(1.2,10)',
      ]);
    },
  );

  it('setRate is a no-op when the node has no playbackRate, with or without a ramp', () => {
    const { rig, music } = createMusic({ playbackRate: false });
    music.play('a');
    rig.log.length = 0;

    expect(() => {
      music.setRate(2);
      music.setRate(2, 1);
    }).not.toThrow();
    expect(rig.log).toEqual([]);
  });

  it('both are no-ops when not connected', () => {
    const music = new Music();

    expect(() => {
      music.setVolume(0.5, 1);
      music.setRate(2, 1);
    }).not.toThrow();
  });

  it('both are no-ops when no track is playing', () => {
    const { rig, music } = createMusic();

    music.setVolume(0.5);
    music.setRate(2);
    music.play('a');
    music.stop();
    rig.log.length = 0;
    music.setVolume(0.5, 1);
    music.setRate(2, 1);

    expect(rig.log).toEqual([]);
  });

  it('both are no-ops after the current track ends on its own', () => {
    const { rig, music } = createMusic();
    music.play('a', false);
    const source = rig.sources[0];
    source?.onended?.call(source, undefined);
    rig.log.length = 0;

    music.setVolume(0.5, 1);
    music.setRate(2, 1);

    expect(rig.log).toEqual([]);
  });

  it('a new track starts at gain 1 and its own rate, whatever was set on the last one', () => {
    const { rig, music } = createMusic();
    music.play('a');
    music.setVolume(0.2);
    music.setRate(2);
    rig.log.length = 0;

    music.play('b');

    expect(rig.log.filter((entry) => /^(gain2\.gain|rate2)\./.test(entry))).toEqual([
      'gain2.gain.value=1',
    ]);
  });

  it('during a crossfade they reach the incoming track and leave the outgoing one alone', () => {
    const { rig, music } = createMusic();
    music.play('a');
    music.crossfadeTo('b', 2);
    rig.log.length = 0;

    music.setVolume(0.5, 1);
    music.setRate(1.5);

    expect(rig.log).toEqual([
      'gain2.gain.setValueAtTime(0,10)',
      'gain2.gain.linearRampToValueAtTime(0.5,11)',
      'rate2.value=1.5',
      'rate2.setValueAtTime(1.5,10)',
    ]);
  });

  it('crossfadeTo fades the outgoing track down from the volume that was set', () => {
    const { rig, music } = createMusic();
    music.play('a');
    music.setVolume(0.4);
    rig.log.length = 0;

    music.crossfadeTo('b', 2);

    expect(rig.log.slice(0, 2)).toEqual([
      'gain1.gain.setValueAtTime(0.4,10)',
      'gain1.gain.linearRampToValueAtTime(0,12)',
    ]);
  });

  it.each([
    ['hold', 'cancelAndHoldAtTime(9.9999)'],
    ['values', 'cancelScheduledValues(10)'],
  ] as const)(
    'with cancel methods "%s", setVolume ends the fade-in of a crossfade first',
    (cancel, call) => {
      const { rig, music } = createMusic({ cancel });
      music.play('a');
      music.crossfadeTo('b', 2);
      rig.log.length = 0;

      music.setVolume(0.3);

      expect(rig.log).toEqual([
        `gain2.gain.${call}`,
        'gain2.gain.value=0.3',
        'gain2.gain.setValueAtTime(0.3,10)',
      ]);
    },
  );

  it.each([
    ['hold', 'cancelAndHoldAtTime(9.9999)'],
    ['values', 'cancelScheduledValues(10)'],
  ] as const)(
    'with cancel methods "%s", crossfadeTo ends a ramp of the outgoing track first',
    (cancel, call) => {
      const { rig, music } = createMusic({ cancel });
      music.play('a');
      music.setVolume(0.4, 5);
      rig.log.length = 0;

      music.crossfadeTo('b', 2);

      expect(rig.log.slice(0, 3)).toEqual([
        `gain1.gain.${call}`,
        'gain1.gain.setValueAtTime(1,10)',
        'gain1.gain.linearRampToValueAtTime(0,12)',
      ]);
    },
  );

  it('async source: setVolume reaches the gain before the source resolves', () => {
    const { rig, music } = createMusic({ deferred: true });
    music.play('a');
    rig.log.length = 0;

    music.setVolume(0.4);

    expect(rig.log).toEqual(['gain1.gain.value=0.4', 'gain1.gain.setValueAtTime(0.4,10)']);
  });

  it('async source: a setRate made before the source resolves is applied when it starts', async () => {
    const { rig, music } = createMusic({ deferred: true });
    music.play('a');
    rig.log.length = 0;

    music.setRate(1.5);
    music.setRate(2, 1);
    expect(rig.log).toEqual([]);

    rig.pending[0]?.resolve();
    await flush();

    expect(rig.log).toEqual([
      'rate1.value=2',
      'source1.connect(gain1)',
      'gain1.connect(output)',
      'source1.start()',
    ]);
  });

  it('async source: a pending setRate does not carry over to the track that replaces it', async () => {
    const { rig, music } = createMusic({ deferred: true });
    music.play('a');
    music.setRate(2);
    music.play('b');

    rig.pending[0]?.resolve();
    rig.pending[1]?.resolve();
    await flush();

    expect(rig.log.filter((entry) => entry.startsWith('rate'))).toEqual([]);
    expect(music.playing).toBe('b');
  });
});

describe.each(['web', 'native'] as const)(
  'Music position after a rate change, %s params',
  (mode) => {
    const NOW = 10;
    // Every source starts at this rate, so that no rate in these tests is 1.
    const OWN_RATE = 1.5;

    function createMusic(options: Pick<TimelineContextOptions, 'playbackRate'> = {}): {
      rig: TimelineContext;
      music: Music;
    } {
      const rig = createTimelineContext({ mode, currentTime: NOW, rate: OWN_RATE, ...options });
      const music = new Music();
      music.connect(rig.ctx, rig.output);
      music.register('a', mockBuffer(100));
      music.register('b', mockBuffer(100));
      return { rig, music };
    }

    it('setRate without a ramp ends a ramp that still runs: position follows the new rate at once', () => {
      const { rig, music } = createMusic();
      music.play('a', false);
      music.setRate(3, 2);
      rig.advance(1);
      // One second at a rate that rose from 1.5 to 2.25.
      expect(music.position).toBeCloseTo(1.875, 9);

      music.setRate(0.5);
      expect(music.position).toBeCloseTo(1.875, 9);
      rig.advance(0.5);
      expect(music.position).toBeCloseTo(1.875 + 0.25, 9);
      // Past the end the ramp had.
      rig.advance(1.5);
      expect(music.position).toBeCloseTo(1.875 + 1, 9);
      expect(rig.sources[0]?.playbackRate?.value).toBeCloseTo(0.5, 9);
    });

    it('setRate with a ramp ends a ramp that still runs: position follows the new ramp from the rate reached', () => {
      const { rig, music } = createMusic();
      music.play('a', false);
      music.setRate(3, 2);
      rig.advance(1);

      music.setRate(0.5, 1);
      rig.advance(0.5);
      // Half a second at a rate that fell from 2.25 to 1.375.
      expect(music.position).toBeCloseTo(1.875 + 0.90625, 9);
      rig.advance(0.5);
      expect(music.position).toBeCloseTo(1.875 + 1.375, 9);
      rig.advance(1);
      expect(music.position).toBeCloseTo(1.875 + 1.375 + 0.5, 9);
      expect(rig.sources[0]?.playbackRate?.value).toBeCloseTo(0.5, 9);
    });

    it('play of a new track during the rate ramp of the last one: position follows the new track at its own rate', () => {
      const { rig, music } = createMusic();
      music.play('a', false);
      music.setRate(2);
      music.setRate(3, 4);
      rig.advance(1);
      expect(music.position).toBeCloseTo(2.125, 9);

      music.play('b', false, 2);
      expect(music.position).toBe(2);
      rig.advance(2);
      expect(music.position).toBeCloseTo(2 + 2 * OWN_RATE, 9);
      // Past the end the ramp of the last track had.
      rig.advance(2);
      expect(music.position).toBeCloseTo(2 + 4 * OWN_RATE, 9);
    });

    it.each([
      ['0', 0],
      ['NaN', Number.NaN],
      ['Infinity', Number.POSITIVE_INFINITY],
    ])(
      'setRate with a rampSeconds of %s changes the rate at once: position follows no ramp',
      (_label, rampSeconds) => {
        const { rig, music } = createMusic();
        music.play('a', false);
        rig.advance(1);
        expect(music.position).toBeCloseTo(OWN_RATE, 9);

        music.setRate(2.5, rampSeconds);
        rig.advance(1);
        expect(rig.sources[0]?.playbackRate?.value).toBeCloseTo(2.5, 9);
        expect(music.position).toBeCloseTo(OWN_RATE + 2.5, 9);
        rig.advance(2);
        expect(music.position).toBeCloseTo(OWN_RATE + 7.5, 9);
      },
    );

    it('setRate with a ramp on a playbackRate that has only value changes the rate at once: position follows no ramp', () => {
      const { rig, music } = createMusic({ playbackRate: 'value' });
      music.play('a', false);
      rig.advance(1);

      music.setRate(2.5, 2);
      expect(rig.sources[0]?.playbackRate?.value).toBe(2.5);
      rig.advance(1);
      expect(music.position).toBeCloseTo(OWN_RATE + 2.5, 9);
      rig.advance(2);
      expect(music.position).toBeCloseTo(OWN_RATE + 7.5, 9);
    });

    it.each([
      ['looping', true],
      ['not looping', false],
    ])('position of a %s track whose buffer has a duration of 0 is 0', (_label, loop) => {
      const { rig, music } = createMusic();
      music.register('empty', mockBuffer(0));
      music.play('empty', loop, 3);
      expect(music.position).toBe(0);
      rig.advance(1);
      expect(music.position).toBe(0);

      music.setRate(2.5, 2);
      rig.advance(1);
      expect(music.position).toBe(0);
    });
  },
);
