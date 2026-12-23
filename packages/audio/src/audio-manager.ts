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
  /**
   * Ends a running ramp at `time` and removes what is scheduled after it. Optional:
   * Firefox has no such method. With neither cancel method, a ramp that is still running
   * can override a later `setRate`, `setVolume` or `crossfadeTo`.
   */
  cancelAndHoldAtTime?(time: number): unknown;
  /** Removes what is scheduled from `time` on. Optional; used when `cancelAndHoldAtTime` is missing or fails. */
  cancelScheduledValues?(time: number): unknown;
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
   * `SFXHandle` and `Music` are no-ops when this is absent. With only a `value`,
   * `setRate` assigns at once and never ramps.
   */
  readonly playbackRate?: { value: number } & Partial<AudioParamLike>;
  connect(dest: GainNodeLike | AudioDestinationNodeLike): void;
  disconnect(): void;
  /**
   * Starts playback at `when` on the context clock (0 or omitted: at once), `offset`
   * seconds into the buffer, as Web Audio's `start(when, offset)` does.
   */
  start(when?: number, offset?: number): void;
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
  /**
   * Decodes the bytes of a sound file into a buffer. Optional so hand-written contexts
   * keep type-checking; `canDecode` tells whether a context has it. A decoder that
   * takes more than an `ArrayBuffer` fits this member too.
   */
  decodeAudioData?(data: ArrayBuffer): PromiseLike<AudioBufferLike>;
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
 * Stops a source and lets go of it. `gain` is the voice's own gain node.
 *
 * react-native-audio-api finishes a source only while it renders it, and keeps the node, its
 * copy of the samples and its end handler until then. So a node with `onEnded` stays connected,
 * silent from the next render on, and its end handler calls `releaseSource`.
 */
export function stopSource(source: AudioBufferSourceNodeLike, gain: GainNodeLike): void {
  try {
    source.stop();
    if ('onEnded' in source) return;
  } catch {
    // Already stopped
  }
  releaseSource(source, gain);
}

/**
 * Disconnects a finished voice. react-native-audio-api keeps an `onEnded` handler, and through
 * it the node, until the handler is taken off.
 */
export function releaseSource(source: AudioBufferSourceNodeLike, gain: GainNodeLike): void {
  gain.disconnect();
  if ('onEnded' in source) source.onEnded = null;
}

/**
 * A start offset in seconds that a source can take: `undefined`, `NaN` and negative
 * values give 0, and a value past the buffer's end gives its `duration`. A buffer
 * whose `duration` is not a finite number sets no upper bound, and `Infinity` then
 * gives 0, since a source takes no infinite offset.
 */
export function clampOffset(offset: number | undefined, buffer: AudioBufferLike): number {
  if (offset === undefined || !(offset > 0)) return 0;
  const duration = buffer.duration;
  if (!Number.isFinite(duration)) return Number.isFinite(offset) ? offset : 0;
  return offset > duration ? Math.max(duration, 0) : offset;
}

/** A param that may have only a `value`. */
type ParamLike = { value: number } & Partial<AudioParamLike>;

/** How long before `now` a running ramp is held, in seconds. */
const HOLD_LEAD = 0.0001;

/** Ends what an earlier call scheduled on a param, and returns the value it has at that moment. */
export function endRamp(param: ParamLike, now: number): number {
  const present = param.value;
  try {
    if (param.cancelAndHoldAtTime) {
      // Native react-native-audio-api 0.11 computes a held ramp at its old target until a time
      // after the hold, so a hold at `now` plays that target once before a value scheduled at
      // `now`. Web Audio clamps a time in the past to `currentTime`, and throws on a negative one.
      param.cancelAndHoldAtTime(Math.max(now - HOLD_LEAD, 0));
      return present;
    }
  } catch {
    // The web param of react-native-audio-api has the method in Firefox too, where it throws.
  }
  // Second choice only: on native react-native-audio-api 0.11 this call leaves a running ramp
  // alone, and it can loop forever on the audio thread.
  param.cancelScheduledValues?.(now);
  return present;
}

/**
 * Moves a param to `value` and ends any earlier ramp: assigned at once, or ramped
 * linearly from its present value over `rampSeconds` from `now` when that is finite
 * and positive and the param can ramp. Returns whether it ramped.
 */
export function setParam(
  param: ParamLike,
  value: number,
  now: number,
  rampSeconds: number | undefined,
): boolean {
  const present = endRamp(param, now);
  if (
    rampSeconds !== undefined &&
    Number.isFinite(rampSeconds) &&
    rampSeconds > 0 &&
    param.setValueAtTime &&
    param.linearRampToValueAtTime
  ) {
    // A ramp starts from the previous scheduled event, so anchor one at `now` first.
    param.setValueAtTime(present, now);
    param.linearRampToValueAtTime(value, now + rampSeconds);
    return true;
  }
  param.value = value;
  // Once a param has ramped, react-native-audio-api overwrites a plain assignment at the
  // next render; a scheduled value stays.
  param.setValueAtTime?.(value, now);
  return false;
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
