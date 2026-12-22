import {
  type CompiledLive,
  FLAT_PERSPECTIVE,
  LIVE_POSE_STRIDE,
  type LivePose,
  type LiveShadow,
  livePoseAtInto,
  sampleLivePosesInto,
} from '../core/live';
import type { LiveDriver, ProgressSource } from '../runtime/contracts';

// Poses sampled per second of animation. The browser interpolates linearly between them.
const FPS = 60;

// Columns of a pose row: the `LivePose` fields, in field order.
const TX = 0;
const TY = 1;
const ROTATION = 2;
const ROTATE_X = 3;
const ROTATE_Y = 4;
const PERSPECTIVE = 5;
const SCALE = 6;
const OPACITY = 7;
const BRIGHTNESS = 8;
const SHADOW_EDGE = 9;
const SHADOW_OPACITY = 10;

// How far the edge of an emerge shadow has crossed the element, as the browser animates it.
const EDGE = '--flare-edge';

let edgeRegistered = false;

const _press: LivePose = {
  tx: 0,
  ty: 0,
  rotationDeg: 0,
  rotateXDeg: 0,
  rotateYDeg: 0,
  perspective: 0,
  scale: 1,
  opacity: 1,
  brightness: 1,
  shadowEdge: 1,
  shadowOpacity: 0,
};

const ignoreCancelled = (): void => {};

/**
 * Whether pose row `row` is the element at rest: it draws as it does with no animation on it.
 * `shadowed` also asks that the shadow of an emerge is gone.
 */
function rowAtRest(rows: Float32Array, row: number, shadowed: boolean): boolean {
  const o = row * LIVE_POSE_STRIDE;
  // The perspective is not asked about: a flip keeps its own at rest, where nothing is turned
  // for it to show on.
  return (
    rows[o + TX]! === 0 &&
    rows[o + TY]! === 0 &&
    rows[o + ROTATION]! === 0 &&
    rows[o + ROTATE_X]! === 0 &&
    rows[o + ROTATE_Y]! === 0 &&
    rows[o + SCALE]! === 1 &&
    rows[o + OPACITY]! === 1 &&
    rows[o + BRIGHTNESS]! === 1 &&
    (!shadowed || (rows[o + SHADOW_EDGE]! === 1 && rows[o + SHADOW_OPACITY]! === 0))
  );
}

/**
 * The Web Animations keyframes of `count` pose rows, as `sampleLivePosesInto` writes them: one
 * keyframe per row, with no `offset`, so they are evenly spaced unless the caller sets one.
 *
 * `transform` is for `composite: 'add'`, on top of the element's own transform. Its keyframes are
 * `translate(Xpx, Ypx) rotate(Rdeg) scale(S)`; when any row has a perspective or turns about x
 * or y, every one is instead
 * `perspective(Ppx) translate(Xpx, Ypx) rotateX(Adeg) rotateY(Bdeg) rotate(Rdeg) scale(S)`.
 * A row of those with no perspective gets `FLAT_PERSPECTIVE`, as on native: CSS draws a
 * `perspective()` below 1px at 1px.
 *
 * `paint` is for `composite: 'replace'`. Its keyframes are `{ opacity }`, with a
 * `filter: 'brightness(B)'` on every one when any row has a brightness other than 1.
 *
 * Either way the function list is the same in every keyframe, so the browser interpolates
 * function by function.
 */
export function poseRowsToKeyframes(
  rows: Float32Array,
  count: number,
): { transform: Keyframe[]; paint: Keyframe[] } {
  let uses3d = false;
  let darkens = false;
  for (let i = 0; i < count; i++) {
    const o = i * LIVE_POSE_STRIDE;
    if (rows[o + ROTATE_X]! !== 0 || rows[o + ROTATE_Y]! !== 0 || rows[o + PERSPECTIVE]! !== 0) {
      uses3d = true;
    }
    if (rows[o + BRIGHTNESS]! !== 1) darkens = true;
  }

  const transform: Keyframe[] = [];
  const paint: Keyframe[] = [];
  for (let i = 0; i < count; i++) {
    const o = i * LIVE_POSE_STRIDE;
    const translate = `translate(${rows[o + TX]!}px, ${rows[o + TY]!}px)`;
    const flat = `rotate(${rows[o + ROTATION]!}deg) scale(${rows[o + SCALE]!})`;
    const depth = rows[o + PERSPECTIVE]! > 0 ? rows[o + PERSPECTIVE]! : FLAT_PERSPECTIVE;
    transform.push({
      transform: uses3d
        ? `perspective(${depth}px) ${translate} rotateX(${rows[o + ROTATE_X]!}deg) rotateY(${rows[o + ROTATE_Y]!}deg) ${flat}`
        : `${translate} ${flat}`,
    });
    const opacity = rows[o + OPACITY]!;
    paint.push(darkens ? { opacity, filter: `brightness(${rows[o + BRIGHTNESS]!})` } : { opacity });
  }
  return { transform, paint };
}

/**
 * Put each keyframe at the time its row was sampled: row `i` at `i / FPS` seconds, the last at
 * the duration, which is less than a frame after the one before it unless the duration is a
 * whole number of frames.
 */
function placeKeyframes(frames: Keyframe[], seconds: number): void {
  const last = frames.length - 1;
  for (let i = 0; i < last; i++) frames[i]!.offset = i / (FPS * seconds);
  if (last >= 0) frames[last]!.offset = 1;
}

/**
 * Whether the browser can animate `--flare-edge`, which it does only for a property registered
 * with a type: an unregistered one flips from its first value to its last half way. The first
 * call that finds `CSS.registerProperty` registers it.
 */
function edgeAnimates(): boolean {
  if (typeof CSS === 'undefined' || typeof CSS.registerProperty !== 'function') return false;
  if (!edgeRegistered) {
    edgeRegistered = true;
    try {
      CSS.registerProperty({
        name: EDGE,
        syntax: '<percentage>',
        inherits: false,
        initialValue: '0%',
      });
    } catch {
      // Another copy of this module registered it first: the property is there all the same.
    }
  }
  return true;
}

/**
 * The background of an emerge shadow whose edge is at `--flare-edge`: clear behind the edge, the
 * shadow colour ahead of it, along `angle`. A CSS gradient angle is the direction the gradient
 * runs in, 0deg up and clockwise, as the preset's is. The ramp is `softness` of the way wide and
 * starts that far before the element, so the shadow is whole at 0% and gone at 100%.
 */
function shadowGradient(look: LiveShadow): string {
  const reach = 1 + look.softness;
  return `linear-gradient(${look.angle}deg, transparent calc(var(${EDGE}) * ${reach} - 100% * ${look.softness}), ${look.color} calc(var(${EDGE}) * ${reach}))`;
}

/**
 * The keyframes of the shadow overlay for `count` pose rows: `--flare-edge` as a percentage when
 * the browser animates it (`edged`), and the opacity of the shadow when it does not.
 */
function shadowKeyframes(rows: Float32Array, count: number, edged: boolean): Keyframe[] {
  const frames: Keyframe[] = [];
  for (let i = 0; i < count; i++) {
    const o = i * LIVE_POSE_STRIDE;
    frames.push(
      edged
        ? { [EDGE]: `${rows[o + SHADOW_EDGE]! * 100}%` }
        : { opacity: rows[o + SHADOW_OPACITY]! },
    );
  }
  return frames;
}

/** The keyframe of the press pose of `c` blended in by `blend`, 0..1. */
function pressKeyframe(c: CompiledLive, blend: number, filtered: boolean): Keyframe {
  // At its duration every entry but a press is at rest, so only the press blend is left.
  livePoseAtInto(c, c.duration, 1, blend, _press);
  const transform = `scale(${_press.scale})`;
  if (!filtered) return { transform };
  return { transform, filter: `opacity(${_press.opacity}) brightness(${_press.brightness})` };
}

interface Playing {
  id: number;
  onEnd(finished: boolean): void;
}

/** A live driver that can also draw the shadow of a live emerge. */
export interface WebLiveDriver extends LiveDriver {
  /**
   * The element that draws the shadow, a child of the driven one that fills it, or `null` once
   * it is gone. While it has one, a driven element whose `position` is `static` is given an
   * inline `position: relative`, so that the child fills it and not an ancestor. `null` puts its
   * own inline `position` back, and so does `dispose`.
   */
  setShadow(el: HTMLElement | null): void;
}

/**
 * The Web Animations live driver of one element, for react-native-web and React DOM alike.
 *
 * A play samples the compiled pose 60 times a second into two animations that hold their ends:
 * the transform, added on top of the element's own, and the opacity (with the brightness of an
 * emerge), which replaces the element's own for as long as the animation is there.
 *
 * A play on its own clock ends through `onEnd` exactly once: `true` when both animations ran
 * out, `false` when `cancel`, `reverse` or another `play` got there first. A play that follows
 * `progress` stays paused and is moved once per animation frame; it has no end of its own, only
 * `cancel` or another `play` ends it, and `reverse` leaves it alone. `dispose` ends nothing and
 * removes every animation the driver made.
 *
 * A play whose animations run out on the element at rest, as an enter does, or an exit that
 * `reverse` ran back to its start, is released before `onEnd`: its animations are cancelled, the
 * shadow's with them, and the element is back on its own styles, its own `opacity` among them. An
 * animated element has a transform, which makes it the containing block of its `position: fixed`
 * descendants and a stacking context; a released one is neither unless its own styles make it so.
 * Every other play holds its last pose: one that ends away from rest, as an exit does, one that
 * follows `progress`, and one that `cancel` stopped.
 *
 * The press pose is a third animation, added on top: its scale multiplies the transform, and its
 * opacity and brightness multiply through `filter`. An emerge that starts while a press with
 * opacity or brightness is held replaces that filter until the next press or release. A press is
 * held; a release that has run back to rest is cancelled as a play at rest is.
 *
 * `hidden` is a plain box. `hideSync` applies it as the element's inline `visibility`, which no
 * animation here touches.
 *
 * The shadow of a live emerge is drawn on the element given to `setShadow`, by one more animation
 * that runs, is scrubbed, reversed and held with the other two, and that `onEnd` does not wait
 * for. The driver sets that element's inline `background` and `opacity`: a gradient at the
 * preset's angle whose edge is at `--flare-edge`, a registered property the animation moves from
 * 0% to 100%. Where `CSS.registerProperty` is missing the background is the shadow colour alone,
 * and the animation fades its opacity instead. An overlay that arrives after the play started
 * joins it where it is.
 */
export function createWebLiveDriver(el: HTMLElement): WebLiveDriver {
  const hidden = { value: 0 };
  let serial = 0;
  let playing: Playing | null = null;
  let transform: Animation | null = null;
  let paint: Animation | null = null;
  let durationMs = 0;
  /** The play was paused: it follows a progress, or was cancelled. */
  let held = false;
  /** Whether the first pose of the play, and its last, is the element at rest. */
  let restsAtStart = false;
  let restsAtEnd = false;

  let overlay: HTMLElement | null = null;
  let look: LiveShadow | null = null;
  let edged = false;
  let shadowFrames: Keyframe[] | null = null;
  let shadow: Animation | null = null;
  /** The inline `position` the element had before the driver positioned it, or `null`. */
  let ownPosition: string | null = null;

  let progress: ProgressSource | null = null;
  let frame = 0;
  let scrubbedMs = Number.NaN;

  let pressPose: CompiledLive | null = null;
  let pressAnimation: Animation | null = null;
  let pressFrom = 0;
  let pressTo = 0;
  let pressMs = 0;

  const endPlaying = (finished: boolean): void => {
    const ended = playing;
    playing = null;
    ended?.onEnd(finished);
  };

  // Made once, so following `progress` allocates nothing per frame.
  const scrub = (): void => {
    frame = 0;
    if (progress === null || transform === null || paint === null) return;
    const ms = progress.value * durationMs;
    if (ms !== scrubbedMs) {
      scrubbedMs = ms;
      transform.currentTime = ms;
      paint.currentTime = ms;
      if (shadow !== null) shadow.currentTime = ms;
    }
    frame = requestAnimationFrame(scrub);
  };

  /** Draw the shadow of the running play on the overlay, in step with the element's own paint. */
  const drawShadow = (): void => {
    if (overlay === null || look === null || shadowFrames === null || paint === null) return;
    overlay.style.background = edged ? shadowGradient(look) : look.color;
    overlay.style.opacity = edged ? String(look.opacity) : '';
    const drawn = overlay.animate(shadowFrames, {
      duration: durationMs,
      fill: 'both',
      easing: 'linear',
    });
    if (held) drawn.pause();
    drawn.playbackRate = paint.playbackRate;
    drawn.currentTime = paint.currentTime;
    shadow = drawn;
  };

  /** Cancel the animations of a play that came to rest, so the element is on its own styles. */
  const release = (): void => {
    transform?.cancel();
    paint?.cancel();
    shadow?.cancel();
    transform = null;
    paint = null;
    shadow = null;
    // Without its animation the overlay would draw the whole shadow.
    if (overlay !== null) {
      overlay.style.background = '';
      overlay.style.opacity = '';
    }
  };

  const stopScrubbing = (): void => {
    progress = null;
    if (frame !== 0) cancelAnimationFrame(frame);
    frame = 0;
  };

  /** How far the press pose is blended in right now, 0..1. */
  const pressBlend = (): number => {
    if (pressAnimation === null) return 0;
    const time = pressAnimation.currentTime;
    const ms = typeof time === 'number' ? time : 0;
    const done = pressMs > 0 ? Math.min(Math.max(ms / pressMs, 0), 1) : 1;
    return pressFrom + (pressTo - pressFrom) * done;
  };

  return {
    hidden,
    play(c, direction, o) {
      endPlaying(false);
      stopScrubbing();
      transform?.cancel();
      paint?.cancel();
      shadow?.cancel();
      shadow = null;

      const id = ++serial;
      playing = { id, onEnd: o.onEnd };
      // One row more than `sampleLivePosesInto` can need, so its row count is not repeated here.
      const rows = new Float32Array((Math.ceil(c.duration * FPS) + 2) * LIVE_POSE_STRIDE);
      const count = sampleLivePosesInto(c, direction, FPS, rows);
      const frames = poseRowsToKeyframes(rows, count);
      placeKeyframes(frames.transform, c.duration);
      placeKeyframes(frames.paint, c.duration);
      durationMs = c.duration * 1000;
      held = o.progress !== undefined;

      look = c.shadow;
      restsAtStart = rowAtRest(rows, 0, look !== null);
      restsAtEnd = rowAtRest(rows, count - 1, look !== null);
      shadowFrames = null;
      if (look !== null) {
        edged = edgeAnimates();
        shadowFrames = shadowKeyframes(rows, count, edged);
        placeKeyframes(shadowFrames, c.duration);
      }

      const played = el.animate(frames.transform, {
        duration: durationMs,
        fill: 'both',
        easing: 'linear',
        composite: 'add',
      });
      const painted = el.animate(frames.paint, {
        duration: durationMs,
        fill: 'both',
        easing: 'linear',
        composite: 'replace',
      });
      transform = played;
      paint = painted;
      if (held) {
        played.pause();
        painted.pause();
      }
      drawShadow();

      if (o.progress !== undefined) {
        progress = o.progress;
        scrubbedMs = Number.NaN;
        scrub();
        return;
      }
      // A cancelled animation rejects `finished`; whatever cancelled it has ended the play.
      Promise.all([played.finished, painted.finished]).then(() => {
        if (playing === null || playing.id !== id) return;
        // Before `onEnd`, which may start the next play.
        if (restsAtEnd) release();
        endPlaying(true);
      }, ignoreCancelled);
    },
    reverse() {
      if (progress !== null) return;
      transform?.reverse();
      paint?.reverse();
      shadow?.reverse();
      endPlaying(false);
      const reversed = transform;
      if (reversed === null || paint === null || !restsAtStart) return;
      // Read after `reverse()`, which gives an animation that had finished a new promise.
      Promise.all([reversed.finished, paint.finished]).then(() => {
        // A negative rate: it ran out at its start, not at its end after a second `reverse()`.
        if (transform === reversed && reversed.playbackRate < 0) release();
      }, ignoreCancelled);
    },
    setShadow(next) {
      if (next === overlay) return;
      shadow?.cancel();
      shadow = null;
      overlay = next;
      if (next === null) {
        if (ownPosition !== null) el.style.position = ownPosition;
        ownPosition = null;
        return;
      }
      // An absolutely positioned child fills its nearest positioned ancestor: make that `el`.
      if (ownPosition === null && getComputedStyle(el).position === 'static') {
        ownPosition = el.style.position;
        el.style.position = 'relative';
      }
      drawShadow();
    },
    setPressed(pressed, c) {
      const from = pressBlend();
      if (c !== null) pressPose = c;
      if (pressPose === null) return;
      pressAnimation?.cancel();
      pressFrom = from;
      pressTo = pressed ? 1 : 0;
      pressMs = pressPose.duration * 1000;

      livePoseAtInto(pressPose, pressPose.duration, 1, 1, _press);
      // Added filter lists concatenate, so these multiply what is already there. An added
      // `opacity` would sum instead.
      const filtered = _press.opacity !== 1 || _press.brightness !== 1;
      const blended = el.animate(
        [
          pressKeyframe(pressPose, pressFrom, filtered),
          pressKeyframe(pressPose, pressTo, filtered),
        ],
        { duration: pressMs, fill: 'both', easing: 'linear', composite: 'add' },
      );
      pressAnimation = blended;
      // `_press` is the pose the animation ends on. A press is held; a release that ends on the
      // element at rest is cancelled there, unless another press or release took its place.
      if (pressed || _press.scale !== 1 || _press.opacity !== 1 || _press.brightness !== 1) return;
      blended.finished.then(() => {
        if (pressAnimation !== blended) return;
        blended.cancel();
        pressAnimation = null;
      }, ignoreCancelled);
    },
    hideSync() {
      el.style.visibility = hidden.value === 1 ? 'hidden' : '';
    },
    cancel() {
      if (playing === null) return;
      stopScrubbing();
      transform?.pause();
      paint?.pause();
      shadow?.pause();
      held = true;
      endPlaying(false);
    },
    dispose() {
      playing = null;
      stopScrubbing();
      transform?.cancel();
      paint?.cancel();
      shadow?.cancel();
      pressAnimation?.cancel();
      transform = null;
      paint = null;
      shadow = null;
      pressAnimation = null;
      if (ownPosition !== null) el.style.position = ownPosition;
      ownPosition = null;
    },
  };
}
