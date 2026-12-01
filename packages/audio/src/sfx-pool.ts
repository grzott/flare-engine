import type {
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  AudioContextLike,
  GainNodeLike,
} from './audio-manager.js';
import { isPendingSource, setSourceEndHandler } from './audio-manager.js';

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
}

/** A handle to a playing SFX instance. */
export interface SFXHandle {
  /** Stop playback. */
  stop(): void;
}

/** Tracks an active voice. `source` is null until an asynchronously created source arrives. */
interface ActiveSource {
  name: string;
  source: AudioBufferSourceNodeLike | null;
  gain: GainNodeLike;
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
    if (maxPolyphony <= 0) throw new Error('SFXPool: maxPolyphony must be > 0');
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

    const output = this.output;
    const created = this.ctx.createBufferSource();

    // Create a per-source gain for volume control
    const gain = this.ctx.createGain();
    gain.gain.value = opts?.volume ?? 1;

    // Read here, not when the source arrives: the caller may reuse `opts`, and the
    // delay counts from this call.
    const loop = opts?.loop ?? false;
    const rate = opts?.rate;
    const delay = opts?.delay;
    const when =
      delay !== undefined && Number.isFinite(delay) && delay > 0
        ? this.ctx.currentTime + delay
        : undefined;

    const entry: ActiveSource = { name, source: null, gain };

    if (isPendingSource(created)) {
      // Claim the voice now; being in `active` is what keeps the late source wanted.
      this.active.push(entry);
      created.then(
        (source) => {
          if (this.active.includes(entry)) {
            this.begin(entry, source, buffer, output, loop, rate, when);
          }
        },
        () => {
          if (this.active.includes(entry)) this.release(entry);
        },
      );
    } else {
      this.begin(entry, created, buffer, output, loop, rate, when);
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
    rate: number | undefined,
    when: number | undefined,
  ): void {
    source.buffer = buffer;
    source.loop = loop;

    // Apply playback rate when the injected node exposes the param (Web Audio shape).
    const rateParam = source.playbackRate;
    if (rateParam && rate !== undefined) {
      rateParam.value = rate;
    }

    source.connect(entry.gain);
    entry.gain.connect(output);
    entry.source = source;

    // Clean up when playback ends
    setSourceEndHandler(source, () => this.release(entry));

    if (when === undefined) {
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
    entry.gain.disconnect();
  }
}

function stopVoice(entry: ActiveSource): void {
  if (entry.source) {
    try {
      entry.source.stop();
    } catch {
      // Already stopped
    }
  }
  entry.gain.disconnect();
}
