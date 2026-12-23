import { describe, expect, it } from 'bun:test';
import { createChannels } from '../src/channels.js';
import { createRecordingContext } from './support/audio-mocks.js';

describe('Channels', () => {
  it('routes sfx and music into master, and master into the destination', () => {
    const { ctx, targets } = createRecordingContext();
    const ch = createChannels(ctx);
    const master = ch.get('master')!.node;
    const sfx = ch.get('sfx')!.node;
    const music = ch.get('music')!.node;

    expect(new Set([master, sfx, music]).size).toBe(3);
    // toBe on each target: toEqual would call two structurally identical mock nodes equal.
    expect(targets.get(master)?.length).toBe(1);
    expect(targets.get(master)?.[0]).toBe(ctx.destination);
    expect(targets.get(sfx)?.length).toBe(1);
    expect(targets.get(sfx)?.[0]).toBe(master);
    expect(targets.get(music)?.length).toBe(1);
    expect(targets.get(music)?.[0]).toBe(master);
  });

  it('names each channel after its key', () => {
    const ch = createChannels(createRecordingContext().ctx);
    expect(ch.get('master')!.name).toBe('master');
    expect(ch.get('sfx')!.name).toBe('sfx');
    expect(ch.get('music')!.name).toBe('music');
  });

  it('creates master, sfx, music channels', () => {
    const ch = createChannels(createRecordingContext().ctx);
    expect(ch.has('master')).toBe(true);
    expect(ch.has('sfx')).toBe(true);
    expect(ch.has('music')).toBe(true);
    expect(ch.size).toBe(3);
  });

  it('channels start at volume 1', () => {
    const ch = createChannels(createRecordingContext().ctx);
    expect(ch.get('master')!.volume).toBe(1);
    expect(ch.get('sfx')!.volume).toBe(1);
    expect(ch.get('music')!.volume).toBe(1);
  });

  it('sets volume with clamping', () => {
    const ch = createChannels(createRecordingContext().ctx);
    const sfx = ch.get('sfx')!;
    sfx.volume = 0.5;
    expect(sfx.volume).toBe(0.5);

    sfx.volume = -1;
    expect(sfx.volume).toBe(0);

    sfx.volume = 2;
    expect(sfx.volume).toBe(1);
  });

  it('volume setter updates the gain node', () => {
    const ch = createChannels(createRecordingContext().ctx);
    const music = ch.get('music')!;
    music.volume = 0.3;
    expect(music.node.gain.value).toBeCloseTo(0.3, 5);
  });

  it('keeps the volume when it is set to NaN', () => {
    const { ctx } = createRecordingContext();
    const music = createChannels(ctx).get('music')!;
    music.volume = 0.4;
    music.volume = Number.NaN;
    expect(music.volume).toBe(0.4);
    expect(music.node.gain.value).toBe(0.4);
  });
});
