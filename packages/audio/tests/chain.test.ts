import { describe, expect, it } from 'bun:test';
import { playChain } from '../src/chain.js';
import { SFXPool } from '../src/sfx-pool.js';
import {
  callsOn,
  createRecordingContext,
  mockBuffer,
  type RecordingContext,
} from './support/audio-mocks.js';

const START = mockBuffer(0.5);
const LOOP = mockBuffer(2);
const STOP = mockBuffer(0.25);
const CHAIN = { start: 'start', loop: 'loop', stop: 'stop' } as const;

function setup(currentTime = 10): { rig: RecordingContext; pool: SFXPool } {
  const rig = createRecordingContext({ currentTime });
  const pool = new SFXPool();
  pool.connect(rig.ctx, rig.output);
  pool.register('start', START);
  pool.register('loop', LOOP);
  pool.register('stop', STOP);
  return { rig, pool };
}

describe('playChain', () => {
  it('plays the start once, at once', () => {
    const { rig, pool } = setup();

    playChain(pool, CHAIN, START.duration);

    expect(rig.sources[0]?.buffer).toBe(START);
    expect(rig.starts[0]).toEqual({ args: [], loop: false });
  });

  it("schedules the loop on the context clock at the start's end", () => {
    const { rig, pool } = setup(10);

    playChain(pool, CHAIN, START.duration);

    expect(rig.sources.length).toBe(2);
    expect(rig.sources[1]?.buffer).toBe(LOOP);
    expect(rig.starts[1]).toEqual({ args: [10.5], loop: true });
  });

  it('does not play the stop before release', () => {
    const { rig, pool } = setup();
    playChain(pool, CHAIN, START.duration);
    expect(rig.sources.some((source) => source.buffer === STOP)).toBe(false);
  });

  it('on release stops the start and the loop and plays the stop once', () => {
    const { rig, pool } = setup();
    const chain = playChain(pool, CHAIN, START.duration);

    chain?.release();

    expect(callsOn(rig, 'source1')).toContain('stop()');
    expect(callsOn(rig, 'source2')).toContain('stop()');
    expect(rig.sources.length).toBe(3);
    expect(rig.sources[2]?.buffer).toBe(STOP);
    expect(rig.starts[2]).toEqual({ args: [], loop: false });
    expect(pool.activeCount).toBe(1);
  });

  it('does nothing on a second release', () => {
    const { rig, pool } = setup();
    const chain = playChain(pool, CHAIN, START.duration);
    chain?.release();
    const logged = rig.log.length;

    chain?.release();

    expect(rig.log.length).toBe(logged);
    expect(rig.sources.length).toBe(3);
    expect(pool.activeCount).toBe(1);
  });

  it('gives every sound of the chain the volume', () => {
    const { rig, pool } = setup();

    playChain(pool, CHAIN, START.duration, { volume: 0.4 })?.release();

    expect(rig.log).toContain('gain1.gain.value=0.4');
    expect(rig.log).toContain('gain2.gain.value=0.4');
    expect(rig.log).toContain('gain3.gain.value=0.4');
  });

  it('starts the loop at once when the start duration is not positive', () => {
    const { rig, pool } = setup();
    playChain(pool, CHAIN, 0);
    expect(rig.starts[1]).toEqual({ args: [], loop: true });
  });

  it('loops at once without a start, whatever the duration', () => {
    const { rig, pool } = setup();

    playChain(pool, { loop: 'loop', stop: 'stop' }, 0.5)?.release();

    expect(rig.starts[0]).toEqual({ args: [], loop: true });
    expect(rig.sources.map((source) => source.buffer)).toEqual([LOOP, STOP]);
    expect(callsOn(rig, 'source1')).toContain('stop()');
  });

  it('only stops the loop on release without a stop', () => {
    const { rig, pool } = setup();

    playChain(pool, { loop: 'loop' })?.release();

    expect(rig.sources.length).toBe(1);
    expect(callsOn(rig, 'source1')).toContain('stop()');
    expect(pool.activeCount).toBe(0);
  });

  it('plays nothing when the start is not registered', () => {
    const { rig, pool } = setup();
    pool.unregister('start');
    playChain(pool, CHAIN, START.duration);
    expect(rig.sources.length).toBe(0);
  });

  it('returns null and leaves nothing playing when the loop is not registered', () => {
    const { rig, pool } = setup();
    pool.unregister('loop');

    expect(playChain(pool, CHAIN, START.duration)).toBeNull();

    expect(pool.activeCount).toBe(0);
    expect(callsOn(rig, 'source1')).toContain('stop()');
  });

  it('returns null and leaves nothing playing when the start is not registered', () => {
    const { pool } = setup();
    pool.unregister('start');

    expect(playChain(pool, CHAIN, START.duration)).toBeNull();

    expect(pool.activeCount).toBe(0);
  });

  it('returns null on a pool that is not connected', () => {
    const pool = new SFXPool();
    pool.register('start', START);
    pool.register('loop', LOOP);
    expect(playChain(pool, CHAIN, START.duration)).toBeNull();
  });

  it('still releases when the stop is not registered', () => {
    const { rig, pool } = setup();
    pool.unregister('stop');
    const chain = playChain(pool, CHAIN, START.duration);

    chain?.release();

    expect(callsOn(rig, 'source2')).toContain('stop()');
    expect(pool.activeCount).toBe(0);
  });
});
