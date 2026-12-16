import type {
  AudioBufferLike,
  AudioBufferSourceNodeLike,
  AudioContextLike,
  GainNodeLike,
} from './audio-manager.js';
import { endRamp, isPendingSource, setParam, setSourceEndHandler } from './audio-manager.js';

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

  /** Name of the currently playing track, or null. */
  get playing(): string | null {
    return this.currentName;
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

  /** Play a track. Stops any currently playing track. Loops by default. */
  play(name: string, loop = true): void {
    if (!this.ctx || !this.output) return;
    const buffer = this.buffers.get(name);
    if (!buffer) return;

    this.stopInternal();

    this.startTrack(this.ctx, this.output, name, buffer, loop, (g) => {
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
    if (rateParam) setParam(rateParam, value, this.ctx.currentTime, rampSeconds);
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
    this.startTrack(this.ctx, this.output, name, buffer, loop, (g) => {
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
    prime: (gain: GainNodeLike) => void,
  ): void {
    const created = ctx.createBufferSource();
    const gain = ctx.createGain();
    prime(gain);
    this.pendingRate = undefined;

    if (!isPendingSource(created)) {
      this.attach(created, gain, output, name, buffer, loop);
      return;
    }

    // The track owns the voice until its source arrives; `currentGain` tells whether it still does.
    this.currentSource = null;
    this.currentGain = gain;
    this.currentName = name;
    created.then(
      (source) => {
        if (this.currentGain === gain) this.attach(source, gain, output, name, buffer, loop);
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
    source: AudioBufferSourceNodeLike,
    gain: GainNodeLike,
    output: GainNodeLike,
    name: string,
    buffer: AudioBufferLike,
    loop: boolean,
  ): void {
    source.buffer = buffer;
    source.loop = loop;
    if (source.playbackRate && this.pendingRate !== undefined) {
      source.playbackRate.value = this.pendingRate;
    }
    this.pendingRate = undefined;
    source.connect(gain);
    gain.connect(output);

    source.start();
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
      gain.disconnect();
    });
  }

  private stopInternal(): void {
    if (this.currentSource) {
      try {
        this.currentSource.stop();
      } catch {
        // Already stopped
      }
    }
    if (this.currentGain) {
      this.currentGain.disconnect();
    }
    this.currentSource = null;
    this.currentGain = null;
    this.currentName = null;
    this.stopFading();
  }

  private stopFading(): void {
    if (this.fadingSource) {
      try {
        this.fadingSource.stop();
      } catch {
        // Already stopped
      }
    }
    if (this.fadingGain) {
      this.fadingGain.disconnect();
    }
    this.fadingSource = null;
    this.fadingGain = null;
  }
}
