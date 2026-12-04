import { describe, expect, it } from 'bun:test';
import type { AudioContextLike, GainNodeLike } from '../src/audio-manager.js';
import { createChannels } from '../src/channels.js';

function mockGainNode(): GainNodeLike {
  return {
    gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} },
    connect() {},
    disconnect() {},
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

/** Context whose gain nodes record what each one was connected to, in call order. */
function routingContext(): {
  ctx: AudioContextLike;
  targets: Map<GainNodeLike, unknown[]>;
} {
  const targets = new Map<GainNodeLike, unknown[]>();
  const ctx: AudioContextLike = {
    ...mockAudioContext(),
    createGain() {
      const connected: unknown[] = [];
      const node: GainNodeLike = {
        gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} },
        connect(dest) {
          connected.push(dest);
        },
        disconnect() {},
      };
      targets.set(node, connected);
      return node;
    },
  };
  return { ctx, targets };
}

describe('Channels', () => {
  it('routes sfx and music into master, and master into the destination', () => {
    const { ctx, targets } = routingContext();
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
    const ch = createChannels(mockAudioContext());
    expect(ch.get('master')!.name).toBe('master');
    expect(ch.get('sfx')!.name).toBe('sfx');
    expect(ch.get('music')!.name).toBe('music');
  });

  it('creates master, sfx, music channels', () => {
    const ch = createChannels(mockAudioContext());
    expect(ch.has('master')).toBe(true);
    expect(ch.has('sfx')).toBe(true);
    expect(ch.has('music')).toBe(true);
    expect(ch.size).toBe(3);
  });

  it('channels start at volume 1', () => {
    const ch = createChannels(mockAudioContext());
    expect(ch.get('master')!.volume).toBe(1);
    expect(ch.get('sfx')!.volume).toBe(1);
    expect(ch.get('music')!.volume).toBe(1);
  });

  it('sets volume with clamping', () => {
    const ch = createChannels(mockAudioContext());
    const sfx = ch.get('sfx')!;
    sfx.volume = 0.5;
    expect(sfx.volume).toBe(0.5);

    sfx.volume = -1;
    expect(sfx.volume).toBe(0);

    sfx.volume = 2;
    expect(sfx.volume).toBe(1);
  });

  it('volume setter updates the gain node', () => {
    const ch = createChannels(mockAudioContext());
    const music = ch.get('music')!;
    music.volume = 0.3;
    expect(music.node.gain.value).toBeCloseTo(0.3, 5);
  });
});
