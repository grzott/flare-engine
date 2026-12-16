/**
 * Minimal interfaces for the Web Audio API subset we use.
 * At runtime these are provided by react-native-audio-api.
 */

export interface AudioDestinationNodeLike {
  readonly channelCount: number;
}

export interface GainNodeLike {
  readonly gain: AudioParamLike;
  connect(dest: AudioDestinationNodeLike | GainNodeLike): void;
  disconnect(): void;
}

export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, time: number): void;
  linearRampToValueAtTime(value: number, time: number): void;
}

export interface AudioBufferLike {
  readonly duration: number;
  readonly numberOfChannels: number;
  readonly sampleRate: number;
  readonly length: number;
}

/** Writable `AudioBuffer` shape (`copyToChannel` exists on the DOM and in react-native-audio-api). */
export interface PCMBufferLike extends AudioBufferLike {
  copyToChannel(source: Float32Array, channelNumber: number, startInChannel?: number): void;
}

export interface AudioBufferSourceNodeLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  /**
   * Playback-rate param (Web Audio shape). Optional — not every injected node
   * exposes it; `SFXPool.play`'s `rate` option and the `setRate` methods of
   * `SFXHandle` and `Music` are no-ops when this is absent.
   */
  readonly playbackRate?: AudioParamLike;
  connect(dest: GainNodeLike | AudioDestinationNodeLike): void;
  disconnect(): void;
  start(when?: number): void;
  stop(when?: number): void;
  onended: ((this: AudioBufferSourceNodeLike, ev: unknown) => void) | null;
  /**
   * End-of-playback callback as `react-native-audio-api` spells it; the DOM spells it
   * `onended`. A node exposes one or the other — register through `setSourceEndHandler`.
   */
  onEnded?: ((ev: unknown) => void) | null;
}

export interface AudioContextLike {
  readonly state: 'suspended' | 'running' | 'closed';
  readonly currentTime: number;
  readonly destination: AudioDestinationNodeLike;
  createGain(): GainNodeLike;
  /**
   * Returns a new source node, either at once or as a thenable that resolves to
   * one (the `react-native-audio-api` web context). `SFXPool` and `Music` use a
   * node at once; given a thenable they claim the voice at once and start the
   * source when it resolves. Code that calls `createBufferSource()` itself must
   * await or narrow the result.
   */
  createBufferSource(): AudioBufferSourceNodeLike | PromiseLike<AudioBufferSourceNodeLike>;
  /**
   * Allocates a writable buffer for `fillPCMBuffer`. Optional so hand-written contexts
   * keep type-checking.
   */
  createBuffer?(numberOfChannels: number, length: number, sampleRate: number): PCMBufferLike;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  close(): Promise<void>;
}

/** True when `createBufferSource()` returned a thenable instead of a node. */
export function isPendingSource(
  created: AudioBufferSourceNodeLike | PromiseLike<AudioBufferSourceNodeLike>,
): created is PromiseLike<AudioBufferSourceNodeLike> {
  return 'then' in created;
}

/** Registers the end-of-playback handler on whichever accessor the node exposes. */
export function setSourceEndHandler(source: AudioBufferSourceNodeLike, handler: () => void): void {
  if ('onEnded' in source) {
    source.onEnded = handler;
  } else {
    source.onended = handler;
  }
}

/**
 * Moves a param to `value`: assigned at once, or ramped linearly from its present
 * value over `rampSeconds` from `now` when that is finite and positive.
 */
export function setParam(
  param: AudioParamLike,
  value: number,
  now: number,
  rampSeconds: number | undefined,
): void {
  if (rampSeconds !== undefined && Number.isFinite(rampSeconds) && rampSeconds > 0) {
    // A ramp starts from the previous scheduled event, so anchor one at `now` first.
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(value, now + rampSeconds);
  } else {
    param.value = value;
  }
}

/** Audio context state. */
export type AudioState = 'uninitialized' | 'running' | 'suspended' | 'closed';

/**
 * AudioManager — manages the AudioContext lifecycle.
 * Wraps react-native-audio-api's AudioContext.
 */
export class AudioManager {
  private ctx: AudioContextLike | null = null;

  /** Current audio state. */
  get state(): AudioState {
    if (!this.ctx) return 'uninitialized';
    return this.ctx.state === 'closed' ? 'closed' : this.ctx.state;
  }

  /** The underlying AudioContext, or null if not initialized. */
  get context(): AudioContextLike | null {
    return this.ctx;
  }

  /** Current time from the AudioContext. */
  get currentTime(): number {
    return this.ctx?.currentTime ?? 0;
  }

  /** Initialize with a factory that creates the native AudioContext. */
  init(factory: () => AudioContextLike): void {
    if (this.ctx) return;
    this.ctx = factory();
  }

  /** Suspend audio. Call from your own background handler — no automatic wiring. */
  async suspend(): Promise<void> {
    if (this.ctx?.state === 'running') {
      await this.ctx.suspend();
    }
  }

  /** Resume audio. Call from your own foreground handler — no automatic wiring. */
  async resume(): Promise<void> {
    if (this.ctx?.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  /** Close and dispose the AudioContext. */
  async close(): Promise<void> {
    if (this.ctx) {
      await this.ctx.close();
      this.ctx = null;
    }
  }
}
