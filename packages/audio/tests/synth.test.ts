import { heapStats } from 'bun:jsc';
import { describe, expect, it } from 'bun:test';
import type { AudioContextLike, PCMBufferLike } from '../src/audio-manager.js';
import {
  fillPCMBuffer,
  renderSynth,
  type SynthSound,
  type SynthWaveform,
  synthSampleCount,
} from '../src/synth.js';

const RATE = 44100;

function render(sound: SynthSound, rate = RATE): Float32Array {
  const out = new Float32Array(synthSampleCount(sound.duration, rate));
  renderSynth(sound, rate, out);
  return out;
}

/** Rising zero crossings in `pcm[from, to)`. */
function risingCrossings(pcm: Float32Array, from = 1, to = pcm.length): number {
  let count = 0;
  for (let i = Math.max(from, 1); i < to; i++) {
    if ((pcm[i - 1] ?? 0) < 0 && (pcm[i] ?? 0) >= 0) count++;
  }
  return count;
}

function peak(pcm: Float32Array, from = 0, to = pcm.length): number {
  let max = 0;
  for (let i = from; i < to; i++) max = Math.max(max, Math.abs(pcm[i] ?? 0));
  return max;
}

/** |sample| at `seconds` into a render at `RATE`. */
function levelAt(pcm: Float32Array, seconds: number): number {
  return Math.abs(pcm[Math.round(seconds * RATE)] ?? Number.NaN);
}

describe('synthSampleCount', () => {
  it('scales duration by the sample rate, rounding up', () => {
    expect(synthSampleCount(1, 44100)).toBe(44100);
    expect(synthSampleCount(0.5, 8000)).toBe(4000);
    expect(synthSampleCount(0.00001, 44100)).toBe(1);
  });

  it('is 0 for a non-finite or negative duration', () => {
    expect(synthSampleCount(Number.NaN, 44100)).toBe(0);
    expect(synthSampleCount(-1, 44100)).toBe(0);
    expect(synthSampleCount(Number.POSITIVE_INFINITY, 44100)).toBe(0);
  });
});

describe('renderSynth', () => {
  it('renders a sine at the requested frequency', () => {
    const pcm = render({ wave: 'sine', frequency: 440, duration: 1 });
    const crossings = risingCrossings(pcm);
    expect(crossings).toBeGreaterThanOrEqual(439);
    expect(crossings).toBeLessThanOrEqual(441);
    expect(Math.abs(peak(pcm) - 1)).toBeLessThan(0.01);
    expect(pcm[0]).toBe(0);
  });

  // A square is ±1, so |sample| is the envelope gain times the volume at that instant.
  it('ramps up over attack, down to sustain over decay, and out over release', () => {
    const pcm = render({
      wave: 'square',
      frequency: 100,
      duration: 1,
      envelope: { attack: 0.1, decay: 0.1, sustain: 0.5, release: 0.2 },
    });
    expect(levelAt(pcm, 0)).toBe(0);
    expect(levelAt(pcm, 0.05)).toBeCloseTo(0.5, 5);
    expect(levelAt(pcm, 0.1)).toBeCloseTo(1, 5);
    expect(levelAt(pcm, 0.15)).toBeCloseTo(0.75, 5);
    expect(levelAt(pcm, 0.2)).toBeCloseTo(0.5, 5);
    expect(levelAt(pcm, 0.5)).toBeCloseTo(0.5, 5);
    expect(levelAt(pcm, 0.9)).toBeCloseTo(0.25, 5);
    expect(Math.abs(pcm[pcm.length - 1] ?? 1)).toBeLessThan(0.001);
  });

  it('scales the envelope by volume', () => {
    const pcm = render({
      wave: 'square',
      frequency: 100,
      duration: 1,
      volume: 0.8,
      envelope: { attack: 0.1, decay: 0.1, sustain: 0.5, release: 0.2 },
    });
    expect(levelAt(pcm, 0.05)).toBeCloseTo(0.4, 5);
    expect(levelAt(pcm, 0.15)).toBeCloseTo(0.6, 5);
    expect(levelAt(pcm, 0.5)).toBeCloseTo(0.4, 5);
    expect(levelAt(pcm, 0.9)).toBeCloseTo(0.2, 5);
  });

  it('starts at full level when attack is 0', () => {
    const pcm = render({
      wave: 'square',
      frequency: 100,
      duration: 1,
      envelope: { attack: 0, decay: 0.1, sustain: 0.5, release: 0 },
    });
    expect(levelAt(pcm, 0)).toBe(1);
    expect(levelAt(pcm, 0.05)).toBeCloseTo(0.75, 5);
    expect(levelAt(pcm, 0.5)).toBeCloseTo(0.5, 5);
  });

  it('drops straight to sustain when decay is 0', () => {
    const pcm = render({
      wave: 'square',
      frequency: 100,
      duration: 1,
      envelope: { attack: 0.1, decay: 0, sustain: 0.25, release: 0 },
    });
    expect(levelAt(pcm, 0.05)).toBeCloseTo(0.5, 5);
    expect(levelAt(pcm, 0.15)).toBeCloseTo(0.25, 5);
    expect(Math.abs(pcm[pcm.length - 1] ?? 0)).toBeCloseTo(0.25, 5);
  });

  it('holds sustain from the first sample when attack and decay are both 0', () => {
    const pcm = render({
      wave: 'square',
      frequency: 100,
      duration: 0.1,
      envelope: { attack: 0, decay: 0, sustain: 0.5, release: 0 },
    });
    for (const sample of pcm) expect(Math.abs(sample)).toBe(0.5);
  });

  it('starts part-way down the fade when release is longer than the sound', () => {
    const pcm = render({
      wave: 'square',
      frequency: 100,
      duration: 0.5,
      envelope: { attack: 0, decay: 0, sustain: 1, release: 1 },
    });
    // The fade is a line that reaches 0 at 0.5 s and took 1 s to get there: 0.5 at 0 s, 0.25 at 0.25 s.
    expect(levelAt(pcm, 0)).toBeCloseTo(0.5, 5);
    expect(levelAt(pcm, 0.25)).toBeCloseTo(0.25, 5);
  });

  it('sweeps linearly from frequency to endFrequency', () => {
    const pcm = render({ wave: 'sine', frequency: 220, endFrequency: 880, duration: 1 });
    const window = Math.floor(0.1 * RATE);
    const first = risingCrossings(pcm, 0, window);
    const last = risingCrossings(pcm, pcm.length - window);
    expect(first).toBeGreaterThanOrEqual(23);
    expect(first).toBeLessThanOrEqual(27);
    expect(last).toBeGreaterThanOrEqual(82);
    expect(last).toBeLessThanOrEqual(87);
  });

  it('treats a missing endFrequency as no sweep', () => {
    const plain = render({ wave: 'saw', frequency: 330, duration: 0.2 });
    const explicit = render({ wave: 'saw', frequency: 330, endFrequency: 330, duration: 0.2 });
    expect(plain).toEqual(explicit);
  });

  it('keeps square, saw and noise inside [-1, 1]', () => {
    for (const wave of ['square', 'saw', 'noise'] as const) {
      const pcm = render({ wave, frequency: 100, duration: 0.1 });
      expect(peak(pcm)).toBeLessThanOrEqual(1);
      expect(peak(pcm)).toBeGreaterThan(0.5);
    }
  });

  it('renders a square as only ±volume', () => {
    const pcm = render({ wave: 'square', frequency: 100, duration: 0.1, volume: 0.5 });
    expect([...new Set(pcm)].sort((a, b) => a - b)).toEqual([-0.5, 0.5]);
  });

  it('alternates a square at the requested frequency', () => {
    const pcm = render({ wave: 'square', frequency: 100, duration: 0.1 });
    // 10 cycles, the first of which starts high: 9 rises, plus one if the last lands on the final sample.
    const crossings = risingCrossings(pcm);
    expect(crossings).toBeGreaterThanOrEqual(9);
    expect(crossings).toBeLessThanOrEqual(10);
  });

  it('renders a saw rising within a cycle', () => {
    const pcm = render({ wave: 'saw', frequency: 100, duration: 0.1 });
    for (let i = 1; i < 50; i++) {
      expect(pcm[i]).toBeGreaterThan(pcm[i - 1] ?? Number.POSITIVE_INFINITY);
    }
  });

  it('renders noise deterministically per seed', () => {
    const a = render({ wave: 'noise', frequency: 0, duration: 0.05, seed: 7 });
    const b = render({ wave: 'noise', frequency: 0, duration: 0.05, seed: 7 });
    const c = render({ wave: 'noise', frequency: 0, duration: 0.05, seed: 8 });
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect(peak(a)).toBeGreaterThan(0);
  });

  it('renders noise with seed 1 when the seed is omitted', () => {
    const seedOne = render({ wave: 'noise', frequency: 0, duration: 0.05, seed: 1 });
    expect(render({ wave: 'noise', frequency: 0, duration: 0.05 })).toEqual(seedOne);
    expect(render({ wave: 'noise', frequency: 0, duration: 0.05, seed: 2 })).not.toEqual(seedOne);
  });

  it('renders noise with seed 1 when the seed is 0', () => {
    const seedOne = render({ wave: 'noise', frequency: 0, duration: 0.05, seed: 1 });
    expect(render({ wave: 'noise', frequency: 0, duration: 0.05, seed: 0 })).toEqual(seedOne);
  });

  it('writes only as many samples as out holds', () => {
    const out = new Float32Array(100);
    expect(renderSynth({ wave: 'sine', frequency: 440, duration: 1 }, RATE, out)).toBe(100);
    expect(peak(out)).toBeGreaterThan(0);
  });

  it('stops at the end of the sound when out is longer, leaving the tail untouched', () => {
    // 9 is outside [-1, 1], so no rendered sample can equal it.
    const out = new Float32Array(1000).fill(9);
    expect(renderSynth({ wave: 'sine', frequency: 440, duration: 0.01 }, RATE, out)).toBe(441);
    expect(out[0]).toBe(0);
    expect(peak(out, 0, 441)).toBeLessThanOrEqual(1);
    expect(peak(out, 0, 441)).toBeGreaterThan(0.9);
    for (let i = 441; i < 1000; i++) expect(out[i]).toBe(9);
  });

  it('returns 0 and writes nothing for a zero, negative or non-finite duration', () => {
    for (const duration of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const out = new Float32Array(10).fill(9);
      expect(renderSynth({ wave: 'sine', frequency: 440, duration }, RATE, out)).toBe(0);
      for (const sample of out) expect(sample).toBe(9);
    }
  });

  it('returns 0 for a non-positive or non-finite sampleRate', () => {
    const out = new Float32Array(10);
    const sound: SynthSound = { wave: 'sine', frequency: 440, duration: 1 };
    expect(renderSynth(sound, 0, out)).toBe(0);
    expect(renderSynth(sound, -1, out)).toBe(0);
    expect(renderSynth(sound, Number.NaN, out)).toBe(0);
    expect(peak(out)).toBe(0);
  });

  it('allocates nothing beyond the caller buffer', () => {
    const out = new Float32Array(4410);
    const waves: SynthWaveform[] = ['sine', 'square', 'saw', 'noise'];
    const sounds = waves.map(
      (wave): SynthSound => ({
        wave,
        frequency: 220,
        endFrequency: 880,
        duration: 0.1,
        seed: 3,
        envelope: { attack: 0.01, decay: 0.02, sustain: 0.6, release: 0.03 },
      }),
    );
    for (const sound of sounds) {
      for (let i = 0; i < 200; i++) renderSynth(sound, RATE, out);
    }

    // Count objects, not bytes. `objectTypeCounts` walks every cell still in the heap, and no
    // collection is forced between the two readings, so an object a call allocated is still in
    // the second one. A heap-size delta taken after a forced GC only sees what was retained.
    const objectsCreatedBy = (calls: number, sound: SynthSound): number => {
      Bun.gc(true);
      const before = heapStats().objectTypeCounts;
      for (let i = 0; i < calls; i++) renderSynth(sound, RATE, out);
      const after = heapStats().objectTypeCounts;
      let created = 0;
      for (const type in after) {
        const grown = (after[type] ?? 0) - (before[type] ?? 0);
        if (grown > 0) created += grown;
      }
      return created;
    };

    // The two readings allocate their own result objects; a window of zero calls measures that.
    // The window is kept short so the garbage a per-call allocation would leave cannot itself
    // trigger the collection that hides it.
    const calls = 200;
    for (const sound of sounds) {
      const readingCost = objectsCreatedBy(0, sound);
      expect(objectsCreatedBy(calls, sound) - readingCost).toBeLessThan(calls / 2);
    }
  });
});

describe('fillPCMBuffer', () => {
  it('copies the pcm into every channel', () => {
    const calls: [Float32Array, number, number | undefined][] = [];
    const buffer: PCMBufferLike = {
      duration: 0.01,
      numberOfChannels: 2,
      sampleRate: RATE,
      length: 441,
      copyToChannel(source, channel, start) {
        calls.push([source, channel, start]);
      },
    };
    const pcm = new Float32Array(441);
    fillPCMBuffer(buffer, pcm);
    expect(calls).toEqual([
      [pcm, 0, undefined],
      [pcm, 1, undefined],
    ]);
  });
});

// Type-only probe, not a test: a hand-written context with no `createBuffer` must stay assignable
// to AudioContextLike. `bun test` does not type-check; the root `typecheck:tests` script is the
// gate. The literal is spelled out here because the shared recording context would hide the shape.
({
  state: 'running',
  currentTime: 0,
  destination: { channelCount: 2 },
  createGain() {
    return {
      gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} },
      connect() {},
      disconnect() {},
    };
  },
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
  resume: () => Promise.resolve(),
  suspend: () => Promise.resolve(),
  close: () => Promise.resolve(),
}) satisfies AudioContextLike;
