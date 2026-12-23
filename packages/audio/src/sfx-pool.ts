import type {
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  AudioContextLike,
  GainNodeLike,
} from './audio-manager.js';
import {
  clampOffset,
  isPendingSource,
  releaseSource,
  setParam,
  setSourceEndHandler,
  stopSource,
} from './audio-manager.js';

/** Options for playing a sound effect. */
export interface PlaySFXOptions {
  /** Playback volume (0-1). Default: 1. */
  volume?: number;
  /** Playback rate multiplier. Default: 1. Applied only when the audio node exposes a `playbackRate` param. */
  rate?: number;
  /** Whether to loop. Default: false. */
  loop?: boolean;
  /** Seconds to wait before starting, on the context clock. Default: 0 (start at once). Non-finite or non-positive values start at once. */
  delay?: number;
  /**
   * Seconds into the buffer at which playback starts. Default: 0 (the beginning).
   * `NaN` and negative values start at the beginning. A value past the buffer's end is
   * clamped to its `duration`, with `loop` too: without `loop` nothing is left to play
   * and the voice ends at once.
   */
  offset?: number;
}

/** A handle to a playing SFX instance. */
export interface SFXHandle {
  /** Stop playback. */
  stop(): void;
  /**
   * Change the playback rate of this voice while it plays. It replaces the `rate` the
   * voice was played with.
   *
   * - With no `rampSeconds`, the rate is assigned at once. With a finite, positive
   *   `rampSeconds` it ramps linearly from its present value over that many seconds
   *   on the context clock. Any other `rampSeconds` assigns at once.
   * - A no-op when the audio node exposes no `playbackRate` param, as the `rate`
   *   option is, and once the voice has stopped or ended.
   * - Before an asynchronously created source has arrived, the last value is kept
   *   and assigned when the source starts, without a ramp.
   * - It ends an earlier ramp that is still running; see `setVolume`.
   */
  setRate(value: number, rampSeconds?: number): void;
  /**
   * Change the volume of this voice while it plays. It sets the same per-voice gain as
   * the `volume` option and replaces that value. The gain of the output node the pool
   * is connected to still multiplies it.
   *
   * - With no `rampSeconds`, the gain is assigned at once. With a finite, positive
   *   `rampSeconds` it ramps linearly from its present value over that many seconds
   *   on the context clock. Any other `rampSeconds` assigns at once.
   * - A no-op once the voice has stopped or ended.
   * - It ends an earlier ramp that is still running. This needs a param with
   *   `cancelAndHoldAtTime` or `cancelScheduledValues`, as Web Audio and
   *   `react-native-audio-api` params have.
   */
  setVolume(value: number, rampSeconds?: number): void;
}

/** Tracks an active voice. `source` is null until an asynchronously created source arrives. */
interface ActiveSource {
  name: string;
  source: AudioBufferSourceNodeLike | null;
  gain: GainNodeLike;
  /** Rate to assign when the source starts; `undefined` leaves the node's own. */
  rate: number | undefined;
}

/**
 * SFX pool — pre-decoded audio buffers with polyphony management.
 * When max polyphony is reached, the oldest sound is killed.
 */
export class SFXPool {
  private buffers = new Map<string, AudioBufferLike>();
  private active: ActiveSource[] = [];
  private ctx: AudioContextLike | null = null;
  private output: GainNodeLike | null = null;
  private maxPolyphony: number;

  constructor(maxPolyphony = 16) {
    if (!(maxPolyphony > 0)) throw new Error('SFXPool: maxPolyphony must be > 0');
    this.maxPolyphony = maxPolyphony;
  }

  /** Connect to an AudioContext and output GainNode. */
  connect(ctx: AudioContextLike, output: GainNodeLike): void {
    this.ctx = ctx;
    this.output = output;
  }

  /** Register a pre-decoded audio buffer. */
  register(name: string, buffer: AudioBufferLike): void {
    this.buffers.set(name, buffer);
  }

  /** Unregister a buffer. */
  unregister(name: string): void {
    this.buffers.delete(name);
  }

  /** Check if a buffer is registered. */
  has(name: string): boolean {
    return this.buffers.has(name);
  }

  /** Number of registered buffers. */
  get size(): number {
    return this.buffers.size;
  }

  /** Number of currently active sounds. */
  get activeCount(): number {
    return this.active.length;
  }

  /** Play a registered sound. Returns a handle, or null if not registered/no context. */
  play(name: string, opts?: PlaySFXOptions): SFXHandle | null {
    const buffer = this.buffers.get(name);
    if (!buffer || !this.ctx || !this.output) return null;

    // Kill oldest if at max polyphony
    while (this.active.length >= this.maxPolyphony) {
      const oldest = this.active.shift();
      if (oldest) stopVoice(oldest);
    }

    const ctx = this.ctx;
    const output = this.output;
    const created = ctx.createBufferSource();

    // Create a per-source gain for volume control
    const gain = ctx.createGain();
    gain.gain.value = opts?.volume ?? 1;

    // Read here, not when the source arrives: the caller may reuse `opts`, and the
    // delay counts from this call.
    const loop = opts?.loop ?? false;
    const delay = opts?.delay;
    const when =
      delay !== undefined && Number.isFinite(delay) && delay > 0
        ? ctx.currentTime + delay
        : undefined;
    const offset = clampOffset(opts?.offset, buffer);

    const entry: ActiveSource = { name, source: null, gain, rate: opts?.rate };

    if (isPendingSource(created)) {
      // Claim the voice now; being in `active` is what keeps the late source wanted.
      this.active.push(entry);
      created.then(
        (source) => {
          if (this.active.includes(entry)) {
            this.begin(entry, source, buffer, output, loop, when, offset);
          }
        },
        () => {
          if (this.active.includes(entry)) this.release(entry);
        },
      );
    } else {
      this.begin(entry, created, buffer, output, loop, when, offset);
      this.active.push(entry);
    }

    return {
      stop: () => {
        stopVoice(entry);
        const idx = this.active.indexOf(entry);
        if (idx !== -1) {
          this.active.splice(idx, 1);
        }
      },
      setRate: (value, rampSeconds) => {
        if (!this.active.includes(entry)) return;
        if (!entry.source) {
          entry.rate = value;
          return;
        }
        const rateParam = entry.source.playbackRate;
        if (rateParam) setParam(rateParam, value, ctx.currentTime, rampSeconds);
      },
      setVolume: (value, rampSeconds) => {
        if (!this.active.includes(entry)) return;
        setParam(entry.gain.gain, value, ctx.currentTime, rampSeconds);
      },
    };
  }

  /** Stop all active sounds. */
  stopAll(): void {
    for (const entry of this.active) {
      stopVoice(entry);
    }
    this.active.length = 0;
  }

  private begin(
    entry: ActiveSource,
    source: AudioBufferSourceNodeLike,
    buffer: AudioBufferLike,
    output: GainNodeLike,
    loop: boolean,
    when: number | undefined,
    offset: number,
  ): void {
    source.buffer = buffer;
    source.loop = loop;

    // Apply playback rate when the injected node exposes the param (Web Audio shape).
    const rateParam = source.playbackRate;
    if (rateParam && entry.rate !== undefined) {
      rateParam.value = entry.rate;
    }

    source.connect(entry.gain);
    entry.gain.connect(output);
    entry.source = source;

    // Clean up when playback ends
    setSourceEndHandler(source, () => this.release(entry));

    if (offset > 0) {
      // A `when` of 0 starts at once, as Web Audio defines it.
      source.start(when ?? 0, offset);
    } else if (when === undefined) {
      source.start();
    } else {
      source.start(when);
    }
  }

  private release(entry: ActiveSource): void {
    const idx = this.active.indexOf(entry);
    if (idx !== -1) {
      this.active.splice(idx, 1);
    }
    if (entry.source) releaseSource(entry.source, entry.gain);
    else entry.gain.disconnect();
  }
}

function stopVoice(entry: ActiveSource): void {
  if (entry.source) stopSource(entry.source, entry.gain);
  else entry.gain.disconnect();
}
