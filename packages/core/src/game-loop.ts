import { Signal } from '@flare-engine/events';
import { Clock } from './clock.js';

/** Configuration for the game loop. */
export interface GameLoopConfig {
  /** Fixed timestep in seconds (default 1/60). */
  fixedDt?: number;
  /** Maximum raw dt cap in seconds to prevent spiral of death (default 0.25). */
  maxDt?: number;
}

/**
 * GameLoop drives the update cycle using fixed + variable timestep.
 *
 * Fixed updates run at a constant rate (accumulator pattern).
 * Variable updates run once per frame with the actual dt.
 */
export class GameLoop {
  readonly clock: Clock = new Clock();

  /** Fixed-timestep update (physics, deterministic logic). */
  readonly onFixedUpdate: Signal<number> = new Signal<number>();
  /** Variable-timestep update (movement, AI, game logic). */
  readonly onUpdate: Signal<number> = new Signal<number>();
  /** Runs after onUpdate (camera follow, post-processing logic). */
  readonly onLateUpdate: Signal<number> = new Signal<number>();
  /** Runs before rendering. */
  readonly onPreRender: Signal<void> = new Signal<void>();
  /** Runs after rendering. */
  readonly onPostRender: Signal<void> = new Signal<void>();

  private running = false;
  private paused = false;
  private accumulator = 0;
  private maxDt: number;
  private rafId = 0;
  private framePending = false;
  /** Whether `rafId` came from `tick`; `tick` can be assigned while a frame is pending. */
  private rafFromTick = false;
  private lastTime = 0;
  private _hasFixedDt = false;

  /** External tick function — set this for testing or custom scheduling. */
  tick: ((callback: (time: number) => void) => number) | undefined;
  /**
   * External cancel function — paired with tick. `stop()` hands it the id of a frame that `tick`
   * requested; a frame requested before `tick` was set is cancelled with `cancelAnimationFrame`.
   * With this unset, `stop()` cannot cancel a frame that `tick` has pending: the loop ignores that
   * frame if it arrives while stopped, but a `start()` before it arrives leaves two frame chains
   * running.
   */
  cancelTick: ((id: number) => void) | undefined;

  constructor(config?: GameLoopConfig) {
    this.maxDt = config?.maxDt ?? 0.25;
    if (config?.fixedDt !== undefined) {
      if (config.fixedDt <= 0) throw new Error('GameLoop: fixedDt must be > 0');
      this.clock.fixedDt = config.fixedDt;
      this._hasFixedDt = true;
    }
  }

  /** Start the game loop. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.paused = false;
    this.lastTime = 0;
    this.accumulator = 0;
    try {
      this.scheduleFrame();
    } catch (thrown) {
      // No frame was requested, so the loop is not running and a later start() can try again
      this.running = false;
      this.framePending = false;
      throw thrown;
    }
  }

  /** Stop the game loop entirely and reset. */
  stop(): void {
    this.running = false;
    this.paused = false;
    if (this.rafId !== 0) {
      // Cancel with the scheduler that issued the id: one from a custom tick is not a
      // requestAnimationFrame handle, and `tick` may have been set or unset since the request.
      if (!this.rafFromTick) cancelAnimationFrame(this.rafId);
      else if (this.cancelTick !== undefined) this.cancelTick(this.rafId);
      this.rafId = 0;
    }
    this.framePending = false;
  }

  /** Pause — signals stop firing but loop stays alive. */
  pause(): void {
    if (!this.running || this.paused) return;
    this.paused = true;
  }

  /** Resume from pause. */
  resume(): void {
    if (!this.running || !this.paused) return;
    this.paused = false;
    this.lastTime = 0; // Reset so next frame doesn't have a huge dt
  }

  /**
   * Whether the loop is currently running (started and not stopped). A handler that throws out
   * of a frame ends the frame chain, so the loop is stopped then and `start()` starts it again.
   */
  get isRunning(): boolean {
    return this.running;
  }

  /** Whether the loop is paused. */
  get isPaused(): boolean {
    return this.paused;
  }

  /**
   * Post-step residual fraction for physics interpolation.
   *
   * After fixed updates drain the accumulator, `alpha` is the fraction of a
   * fixed step that has elapsed since the last fixed tick — always in [0, 1).
   * Read in `onPreRender` to lerp between the previous and current physics
   * state for smooth visuals at any display refresh rate.
   *
   * Returns 0 when no fixed step was configured (i.e. `fixedDt` was not
   * passed to the constructor).
   */
  get alpha(): number {
    return this._hasFixedDt ? this.accumulator / this.clock.fixedDt : 0;
  }

  /** Process a single frame. Exposed for testing. */
  step(rawDt: number): void {
    if (this.paused) return;

    // Cap the dt to avoid spiral of death
    const capped = Math.min(rawDt, this.maxDt);
    this.clock.update(capped);

    const dt = this.clock.dt;
    const fixedDt = this.clock.fixedDt;
    if (fixedDt <= 0) throw new Error('GameLoop: fixedDt must be > 0');

    // Fixed update accumulator
    this.accumulator += dt;
    while (this.accumulator >= fixedDt) {
      // Subtracted first: a handler that restarts the loop zeroes the accumulator, and it stays 0
      this.accumulator -= fixedDt;
      this.onFixedUpdate.emit(fixedDt);
    }

    // Variable update
    this.onUpdate.emit(dt);
    this.onLateUpdate.emit(dt);

    // Render
    this.onPreRender.emit();
    this.onPostRender.emit();
  }

  private scheduleFrame(): void {
    const tick = this.tick;
    this.framePending = true;
    this.rafFromTick = tick !== undefined;
    this.rafId = (tick ?? requestAnimationFrame)(this.onFrame);
  }

  // Created once per loop and handed to every request, so a running loop allocates no closure per frame.
  private readonly onFrame = (time: number): void => {
    this.framePending = false;
    if (!this.running) return;

    if (this.lastTime === 0) {
      this.lastTime = time;
      this.scheduleFrame();
      return;
    }

    const rawDt = (time - this.lastTime) / 1000;
    this.lastTime = time;

    try {
      this.step(rawDt);
    } catch (thrown) {
      // The error goes to the host and no frame follows this one, unless a handler restarted
      // the loop before it threw: report the loop as stopped so that start() can revive it.
      if (!this.framePending) {
        this.running = false;
        this.paused = false;
      }
      throw thrown;
    }
    // A handler may have stopped the loop, or restarted it and already scheduled
    // the next frame; scheduling again here would start a second frame chain.
    if (this.running && !this.framePending) this.scheduleFrame();
  };
}
