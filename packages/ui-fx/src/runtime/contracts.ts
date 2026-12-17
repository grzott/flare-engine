import type { Vec2Out } from '../core/conventions';
import type { CompiledLive } from '../core/live';
import type { RectLike } from '../core/placement';
import type { SnapshotPreset } from '../core/presets';

/** An external clock in 0..1 that replaces an effect's own: a Reanimated shared value, or a box. */
export type ProgressSource = { readonly value: number };

/** Plays compiled live presets on one element. */
export interface LiveDriver {
  /** `direction` 1 enters, -1 exits. `onEnd` reports whether the animation ran to its end. */
  play(
    c: CompiledLive,
    direction: 1 | -1,
    o: { progress?: ProgressSource; onEnd(finished: boolean): void },
  ): void;
  /** Reverse the running animation from its current pose. */
  reverse(): void;
  /** Blend the press pose of `c` in or out. `null` keeps the pose last given. */
  setPressed(pressed: boolean, c: CompiledLive | null): void;
  /** 1 hides the element. A shared value on native, a plain box on the web. */
  hidden: { value: number };
  /** Web: apply `hidden` immediately. Native: a no-op, the shared value is already live. */
  hideSync(): void;
  /** Hold the current pose and end with `finished` false. */
  cancel(): void;
  dispose(): void;
}

/** A capture of an element. `handle` is the platform's image. */
export interface FxImage {
  /** In image pixels, the padding included. */
  width: number;
  height: number;
  /** Image pixels per layout pixel. Lower than the screen's when the capture was downscaled. */
  pixelRatio: number;
  /**
   * How far the capture reaches beyond the element on every side, in layout pixels. The overlay
   * draws the image offset by it, so the element's own box lands on its measured rect.
   */
  padding: number;
  handle: unknown;
}

/** The element a snapshot effect measures, captures and hides. */
export interface FxTarget {
  /** The element's box in window coordinates, or `null` when it is not laid out. */
  measure(): Promise<RectLike | null>;
  /** A capture no longer than `maxPx` on its longer side, or `null` when none can be taken. */
  capture(maxPx: number): Promise<FxImage | null>;
  hidden: { value: number };
  hideSync(): void;
}

/**
 * Captures the element behind `ref`, no longer than `maxPx` on its longer side. Resolves `null`
 * when no capture can be taken; it never rejects. A `FlareFxHost` provides it through context.
 *
 * On the web `ref` holds the element itself. On native it holds a view around the element that
 * is `collapsable={false}` and padded as the host's captures are: `FxCaptureRoot`.
 */
export type ElementCapture = (
  ref: { readonly current: unknown },
  maxPx: number,
) => Promise<FxImage | null>;

export interface FxRunOptions {
  direction: 1 | -1;
  /** The press point in element pixels, or `null` without one. */
  press: Vec2Out | null;
  progress?: ProgressSource;
  /**
   * The run is a content swap: the target is never hidden, and the run stays on its first frame
   * until `FxRun.resume()`.
   */
  swap?: boolean;
  /** The overlay drew its first frame and, unless the run is a swap, the element is hidden. */
  onHandoff(): void;
  onEnd(finished: boolean): void;
  /** The capture or the kit is unavailable before handoff: the element plays its live fallback. */
  onFallback(): void;
}

export interface FxRun {
  /**
   * Stop the run. It returns whether this call stopped it.
   *
   * Before handoff every run stops, and ends with `onEnd(false)` and its element showing: at once,
   * or when the capture it waits for lands. After handoff a run with `direction: -1` cannot be
   * stopped, because the live view is gone: `cancel()` returns `false` and the run plays on. An
   * enter, a run with `direction: 1`, still has its live view, so after handoff it stops too: its
   * overlay goes, its element is shown, `onEnd(false)` is called once and `cancel()` returns
   * `true`.
   *
   * It returns `false` for a run that has ended, has fallen back or was cancelled before.
   */
  cancel(): boolean;
  /** Let a swap run leave its first frame. It does nothing on any other run, or a second time. */
  resume(): void;
}

/** Plays snapshot presets on an overlay. A `FlareFxHost` provides it through context. */
export interface FxRuntime {
  run(t: FxTarget, p: SnapshotPreset, o: FxRunOptions): FxRun;
}

export type FxEvent = {
  phase: 'start' | 'end';
  cause: 'enter' | 'exit' | 'play';
  finished: boolean;
};

/** Whether the user asked for reduced motion, and a way to hear it change. */
export interface ReducedMotionSource {
  get(): boolean;
  subscribe(cb: (v: boolean) => void): () => void;
}
