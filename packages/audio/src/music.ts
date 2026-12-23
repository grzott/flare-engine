import type {
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  AudioContextLike,
  GainNodeLike,
} from './audio-manager.js';
import {
  clampOffset,
  endRamp,
  isPendingSource,
  releaseSource,
  setParam,
  setSourceEndHandler,
  stopSource,
} from './audio-manager.js';

/**
 * Music player — one track at a time, with crossfade support.
 * Loops by default.
 */
export class Music {
  private ctx: AudioContextLike | null = null;
  private output: GainNodeLike | null = null;
  private buffers = new Map<string, AudioBufferLike>();
  private currentSource: AudioBufferSourceNodeLike | null = null;
  private currentGain: GainNodeLike | null = null;
  private currentName: string | null = null;
  private fadingSource: AudioBufferSourceNodeLike | null = null;
  private fadingGain: GainNodeLike | null = null;
  /** A `setRate` value waiting for the current track's asynchronously created source. */
  private pendingRate: number | undefined = undefined;
  // What `position` is computed from, for the current track: seconds into its buffer
  // (not wrapped) at context time `anchorTime`, and the rate from there on, which
  // ramps linearly from `rateFrom` to `rateTo` until `rampEnd`.
  private trackDuration = 0;
  private trackLoop = false;
  private anchorPosition = 0;
  private anchorTime = 0;
  private rateFrom = 1;
  private rateTo = 1;
  private rampEnd = 0;

  /** Name of the currently playing track, or null. */
  get playing(): string | null {
    return this.currentName;
  }

  /**
   * Seconds into its buffer that the current track has reached, or 0 when no track is
   * current. Pass it to `play` as `offset` to resume there.
   *
   * - It is 0 once `stop` has run and once a track that does not loop has ended, so
   *   read it, and `playing`, before `stop`.
   * - It is computed from the context clock and the rates set through `setRate`, not
   *   read from the audio node, so it does not move while the context is suspended.
   * - A looping track wraps to 0 at its buffer's `duration`. A track that does not
   *   loop stays at `duration` until it ends.
   * - After `crossfadeTo` it is the position of the track fading in.
   * - Before an asynchronously created source has arrived, it is the offset the
   *   track will start at.
   */
  get position(): number {
    if (!this.ctx || !this.currentGain) return 0;
    const played = this.currentSource ? this.playedAt(this.ctx.currentTime) : this.anchorPosition;
    const duration = this.trackDuration;
    if (!Number.isFinite(duration)) return Math.max(played, 0);
    if (!(duration > 0)) return 0;
    if (!this.trackLoop) return Math.min(Math.max(played, 0), duration);
    const wrapped = played % duration;
    return wrapped < 0 ? wrapped + duration : wrapped;
  }

  /** Connect to an AudioContext and output gain node. */
  connect(ctx: AudioContextLike, output: GainNodeLike): void {
    this.ctx = ctx;
    this.output = output;
  }

  /** Register a music track buffer. */
  register(name: string, buffer: AudioBufferLike): void {
    this.buffers.set(name, buffer);
  }

  /**
   * Play a track. Stops any currently playing track. Loops by default.
   *
   * `offset` is the number of seconds into the buffer at which the track starts;
   * default 0, the beginning. `NaN` and negative values start at the beginning. A
   * value past the buffer's end is clamped to its `duration`: a looping track then
   * starts from the beginning, and a track that does not loop ends at once.
   */
  play(name: string, loop = true, offset?: number): void {
    if (!this.ctx || !this.output) return;
    const buffer = this.buffers.get(name);
    if (!buffer) return;

    this.stopInternal();

    const startAt = clampOffset(offset, buffer);
    this.startTrack(this.ctx, this.output, name, buffer, loop, startAt, (g) => {
      g.gain.value = 1;
    });
  }

  /** Stop the current track and any track still fading out from a crossfade. */
  stop(): void {
    this.stopInternal();
  }

  /**
   * Change the playback rate of the current track. A no-op when no track is current,
   * and when the audio node exposes no `playbackRate` param.
   *
   * - With no `rampSeconds`, the rate is assigned at once. With a finite, positive
   *   `rampSeconds` it ramps linearly from its present value over that many seconds
   *   on the context clock. Any other `rampSeconds` assigns at once.
   * - The rate belongs to the track: the next `play` or `crossfadeTo` starts its
   *   track at the node's own rate, and a track fading out keeps the rate it had.
   * - Before an asynchronously created source has arrived, the last value is kept
   *   and assigned when the source starts, without a ramp.
   * - It ends an earlier ramp that is still running; see `setVolume`.
   */
  setRate(value: number, rampSeconds?: number): void {
    if (!this.ctx || !this.currentGain) return;
    if (!this.currentSource) {
      this.pendingRate = value;
      return;
    }
    const rateParam = this.currentSource.playbackRate;
    if (!rateParam) return;
    const now = this.ctx.currentTime;
    // The ramp starts from the value the param has now, so read it before it is set.
    const from = rateParam.value;
    this.anchorPosition = this.playedAt(now);
    this.anchorTime = now;
    if (setParam(rateParam, value, now, rampSeconds) && rampSeconds !== undefined) {
      this.rateFrom = from;
      this.rampEnd = now + rampSeconds;
    } else {
      this.rampEnd = now;
    }
    this.rateTo = value;
  }

  /**
   * Change the volume of the current track. A no-op when no track is current.
   *
   * - It sets the track's own gain, which `play` starts at 1 and `crossfadeTo` fades
   *   in to 1. The gain of the output node the player is connected to still
   *   multiplies it.
   * - With no `rampSeconds`, the gain is assigned at once. With a finite, positive
   *   `rampSeconds` it ramps linearly from its present value over that many seconds
   *   on the context clock. Any other `rampSeconds` assigns at once.
   * - The volume belongs to the track: the next `play` or `crossfadeTo` brings its
   *   track to 1 again, and `crossfadeTo` fades the outgoing track down from the
   *   volume it had.
   * - It ends an earlier ramp that is still running, and that includes the fade-in of
   *   a `crossfadeTo`. This needs a param with `cancelAndHoldAtTime` or
   *   `cancelScheduledValues`, as Web Audio and `react-native-audio-api` params have.
   */
  setVolume(value: number, rampSeconds?: number): void {
    if (!this.ctx || !this.currentGain) return;
    setParam(this.currentGain.gain, value, this.ctx.currentTime, rampSeconds);
  }

  /**
   * Crossfade to another track over duration seconds.
   * Fades out current and fades in the new track simultaneously.
   * A track still fading out from an earlier crossfade is stopped at once.
   */
  crossfadeTo(name: string, duration: number, loop = true): void {
    if (!this.ctx || !this.output) return;
    const buffer = this.buffers.get(name);
    if (!buffer) return;

    const now = this.ctx.currentTime;

    // Fade out current
    if (this.currentGain && this.currentSource) {
      const oldGain = this.currentGain;
      const oldSource = this.currentSource;
      oldGain.gain.setValueAtTime(endRamp(oldGain.gain, now), now);
      oldGain.gain.linearRampToValueAtTime(0, now + duration);
      // Schedule stop after fade
      try {
        oldSource.stop(now + duration);
      } catch {
        // Already stopped
      }
      this.stopFading();
      this.fadingSource = oldSource;
      this.fadingGain = oldGain;
    } else if (this.currentGain) {
      // The current track's source has not arrived: there is nothing to fade, so drop it.
      this.currentGain.disconnect();
    }

    // Start new track fading in
    this.startTrack(this.ctx, this.output, name, buffer, loop, 0, (g) => {
      // A param reads back what was last rendered or assigned, not what is scheduled, and a
      // `setVolume` or `crossfadeTo` made before the first render starts from that value.
      g.gain.value = 0;
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(1, now + duration);
    });
  }

  private startTrack(
    ctx: AudioContextLike,
    output: GainNodeLike,
    name: string,
    buffer: AudioBufferLike,
    loop: boolean,
    offset: number,
    prime: (gain: GainNodeLike) => void,
  ): void {
    const created = ctx.createBufferSource();
    const gain = ctx.createGain();
    prime(gain);
    this.pendingRate = undefined;
    this.trackDuration = buffer.duration;
    this.trackLoop = loop;
    this.anchorPosition = offset;

    if (!isPendingSource(created)) {
      this.attach(ctx, created, gain, output, name, buffer, loop, offset);
      return;
    }

    // The track owns the voice until its source arrives; `currentGain` tells whether it still does.
    this.currentSource = null;
    this.currentGain = gain;
    this.currentName = name;
    created.then(
      (source) => {
        if (this.currentGain === gain)
          this.attach(ctx, source, gain, output, name, buffer, loop, offset);
      },
      () => {
        if (this.currentGain !== gain) return;
        gain.disconnect();
        this.currentGain = null;
        this.currentName = null;
      },
    );
  }

  private attach(
    ctx: AudioContextLike,
    source: AudioBufferSourceNodeLike,
    gain: GainNodeLike,
    output: GainNodeLike,
    name: string,
    buffer: AudioBufferLike,
    loop: boolean,
    offset: number,
  ): void {
    source.buffer = buffer;
    source.loop = loop;
    if (source.playbackRate && this.pendingRate !== undefined) {
      source.playbackRate.value = this.pendingRate;
    }
    this.pendingRate = undefined;
    source.connect(gain);
    gain.connect(output);

    if (offset > 0) {
      // A `when` of 0 starts at once, as Web Audio defines it.
      source.start(0, offset);
    } else {
      source.start();
    }
    this.anchorTime = ctx.currentTime;
    this.rateTo = source.playbackRate?.value ?? 1;
    this.rampEnd = this.anchorTime;
    this.currentSource = source;
    this.currentGain = gain;
    this.currentName = name;

    setSourceEndHandler(source, () => {
      if (this.currentSource === source) {
        this.currentSource = null;
        this.currentGain = null;
        this.currentName = null;
      }
      if (this.fadingSource === source) {
        this.fadingSource = null;
        this.fadingGain = null;
      }
      releaseSource(source, gain);
    });
  }

  /** Seconds into the buffer, not wrapped, that the current track has played to at context time `now`. */
  private playedAt(now: number): number {
    const elapsed = now - this.anchorTime;
    const ramp = this.rampEnd - this.anchorTime;
    if (!(ramp > 0)) return this.anchorPosition + this.rateTo * elapsed;
    if (elapsed >= ramp) {
      const ramped = ((this.rateFrom + this.rateTo) / 2) * ramp;
      return this.anchorPosition + ramped + this.rateTo * (elapsed - ramp);
    }
    const rateNow = this.rateFrom + ((this.rateTo - this.rateFrom) * elapsed) / ramp;
    return this.anchorPosition + ((this.rateFrom + rateNow) / 2) * elapsed;
  }

  private stopInternal(): void {
    if (this.currentGain) {
      if (this.currentSource) stopSource(this.currentSource, this.currentGain);
      else this.currentGain.disconnect();
    }
    this.currentSource = null;
    this.currentGain = null;
    this.currentName = null;
    this.stopFading();
  }

  private stopFading(): void {
    if (this.fadingGain) {
      if (this.fadingSource) stopSource(this.fadingSource, this.fadingGain);
      else this.fadingGain.disconnect();
    }
    this.fadingSource = null;
    this.fadingGain = null;
  }
}
