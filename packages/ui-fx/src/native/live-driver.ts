import { useLayoutEffect, useRef, useState } from 'react';
import { processColor, type ViewStyle } from 'react-native';
import {
  type AnimatedStyle,
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { type CompiledLive, FLAT_PERSPECTIVE, type LivePose, livePoseAtInto } from '../core/live';
import type { LiveDriver, ProgressSource } from '../runtime/contracts';

const restPose = (): LivePose => ({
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
});

// Scratch for the style worklet. The UI runtime gets its own copies, so only the worklet may
// write them: once a worklet has captured an object, the JS thread's original is read-only.
const _pose = /* @__PURE__ */ restPose();
const _press = /* @__PURE__ */ restPose();

const OPAQUE_BLACK = 0xff000000;

/** `color` as 0xAARRGGBB, or opaque black when React Native cannot read it. */
function argbOf(color: string): number {
  const processed = processColor(color);
  // Android gives the number signed.
  return typeof processed === 'number' ? processed >>> 0 : OPAQUE_BLACK;
}

interface Playing {
  id: number;
  onEnd(finished: boolean): void;
}

interface DriverState {
  serial: number;
  playing: Playing | null;
  /** The running play follows an external progress value, so no timing of its own runs. */
  scrubbed: boolean;
  pressSeconds: number;
  /** `hidden` still holds the hide the driver was made with, which the first play clears. */
  hiddenUntilPlay: boolean;
}

/** The `resetKey` the hook last rendered for. `concealed` is decided in the first render of it. */
interface DrivenRow {
  key: string | null;
  concealed: boolean;
}

/**
 * The Reanimated live driver of one element, and the animated style to put on its host view.
 *
 * The style owns `opacity` and `transform`, and so overrides those two keys of any style listed
 * before it. The transform list always has the same seven entries, `perspective`, `translateX`,
 * `translateY`, `rotateX`, `rotateY`, `rotate` and `scale`, whatever plays.
 *
 * A live emerge darkens the element and draws a shadow over it. `overlaid` says which of the two
 * styles does the darkening, and is `true` for an element that mounts a view with `shadowStyle`
 * over all of itself, border included, while a live emerge is the last preset played. An element
 * that clips its children to the inside of its border cannot mount one there, and is rendered
 * without `overlaid`. The shadow has no angled edge here; that is the shader variant's.
 *
 * With `overlaid`, `shadowStyle` does both and the style never has a `filter` key. For a
 * brightness `b` and a shadow of opacity `s`, the alpha of the shadow colour counted in, its
 * `opacity` is `1 − b·(1−s)` and its `backgroundColor` the shadow colour times `s` over that
 * opacity: over an opaque pixel, what the brightness and then the shadow would give. When no
 * emerge plays it is `{ opacity: 0 }`. A colour React Native cannot read counts as black, and a
 * brightness above 1, which only a custom pose can ask for, is not shown.
 *
 * Without `overlaid`, the style darkens through `filter: [{ brightness }]`, which it sets, and so
 * owns, from the first play of a live emerge for as long as the driver lives: with
 * `brightness: 1` when no emerge plays, and through a change of `resetKey`. A driver that never
 * plays an emerge sets no `filter`. React Native treats a view whose style has the key as
 * filtered, whatever its value: on React Native 0.88.1 a child that overhangs the element was cut
 * off from the first emerge on, at `brightness: 1` and at `filter: []` too. `shadowStyle` is then
 * the opacity of the shadow alone, 0 when no emerge plays, for a view in the shadow colour.
 *
 * Only a play with a live emerge in it darkens: the `brightness` of any other pose is not shown,
 * with or without `overlaid`, as that of a custom live preset played alone. Nor is the
 * `brightness` of a `press`, of which the style takes the `scale` and the `opacity` alone.
 *
 * `overlaid` is read by the render: a driver that has set `filter` and is then rendered with
 * `overlaid` drops the key, and Reanimated leaves the view the value it last had. The same holds
 * for the `backgroundColor` of `shadowStyle` when a render stops passing `overlaid`.
 *
 * A play on its own clock ends through `onEnd` exactly once: `true` when the timing ran out,
 * `false` when `cancel`, `reverse` or another `play` got there first. A play that follows
 * `progress` has no end of its own; only `cancel` or another `play` ends it. `dispose` ends
 * nothing.
 *
 * With `hiddenUntilPlay`, `hidden` starts at 1 and the first `play` sets it to 0. An element
 * whose enter starts in a layout effect needs this: that effect runs after the first frame is
 * committed, so a driver that started visible would show the rest pose for one frame. Only the
 * mount hide is cleared; a later write to `hidden` stays until its writer clears it.
 *
 * A change of `resetKey` puts the driver back as it was made, with that render's
 * `hiddenUntilPlay`: nothing plays, no press is held, and the element is at rest. The play it
 * ends gets no `onEnd`. It happens in a layout effect, so a play started by a later one stays.
 *
 * That reset writes shared values, and a write from the JS thread reaches the UI thread after the
 * commit it was made in. So `concealed` is `true` from the first render of a new `resetKey` with
 * `hiddenUntilPlay`, for a plain style on a view above the element to hide it in that same commit.
 * It is `false` again once the UI thread has answered, and it answers from the second frame it
 * starts after it ran the writes of that commit's layout effects: the reset, and a play one of
 * them started. A write does not change the view. The animated style does, and Reanimated can run
 * it as late as the end of the next frame, after the callbacks of that frame. So the hide waits
 * for one whole frame to end after the writes, which takes two `requestAnimationFrame` callbacks,
 * one inside the other: the second is called in the frame after. From there `hidden` and the pose
 * show the element, as for a driver made hidden, and a play that started with the reset has been
 * running for those frames. It waits for no play, so it ends whether or not one comes. The answer
 * of the UI thread for an earlier key ends nothing. It is `false` for the key the driver was made
 * with, and for a key rendered without `hiddenUntilPlay`.
 *
 * With `hiddenAbove`, the style leaves `hidden` alone and its `opacity` is the pose's: a view
 * around the element shows `hidden` instead. A capture of the element then holds it as it looks
 * when shown, while it is hidden. Android multiplies a view's opacity into a capture of it.
 */
export function useNativeLiveDriver(
  hiddenUntilPlay = false,
  resetKey: string | null = null,
  hiddenAbove = false,
  overlaid = false,
): {
  driver: LiveDriver;
  style: AnimatedStyle<ViewStyle>;
  shadowStyle: AnimatedStyle<ViewStyle>;
  concealed: boolean;
} {
  const t = useSharedValue(0);
  const dir = useSharedValue<1 | -1>(1);
  const pressT = useSharedValue(0);
  const hidden = useSharedValue(hiddenUntilPlay ? 1 : 0);
  const compiled = useSharedValue<CompiledLive | null>(null);
  const pressPose = useSharedValue<CompiledLive | null>(null);
  // Never cleared, not even by a reset: Reanimated keeps the last value of a key that leaves the
  // style, so dropping `filter` would leave the element as dark as its last frame.
  const filtered = useSharedValue(false);
  // The shadow colour of the last emerge played, as 0xAARRGGBB.
  const shadowArgb = useSharedValue(OPAQUE_BLACK);
  // A worklet can only read a shared value it captured, so the progress source is a dependency
  // of the style worklet instead of a value handed to it.
  const [progress, setProgress] = useState<ProgressSource | null>(null);

  const created = useRef<{ driver: LiveDriver; reset(hide: boolean): void } | null>(null);
  if (created.current === null) {
    const state: DriverState = {
      serial: 0,
      playing: null,
      scrubbed: false,
      pressSeconds: 0,
      hiddenUntilPlay,
    };

    const endPlaying = (finished: boolean): void => {
      const playing = state.playing;
      state.playing = null;
      playing?.onEnd(finished);
    };
    // A timing that was interrupted answers late, after its play has already been ended.
    const settle = (id: number, finished: boolean): void => {
      if (state.playing !== null && state.playing.id === id) endPlaying(finished);
    };

    const reset = (hide: boolean): void => {
      state.playing = null;
      state.scrubbed = false;
      state.pressSeconds = 0;
      state.hiddenUntilPlay = hide;
      cancelAnimation(t);
      cancelAnimation(pressT);
      t.value = 0;
      pressT.value = 0;
      compiled.value = null;
      pressPose.value = null;
      hidden.value = hide ? 1 : 0;
      setProgress(null);
    };

    const driver: LiveDriver = {
      hidden,
      play(c, direction, o) {
        endPlaying(false);
        const id = ++state.serial;
        state.playing = { id, onEnd: o.onEnd };
        state.scrubbed = o.progress !== undefined;
        compiled.value = c;
        dir.value = direction;
        if (c.shadow !== null) {
          filtered.value = true;
          shadowArgb.value = argbOf(c.shadow.color);
        }
        if (state.hiddenUntilPlay) {
          state.hiddenUntilPlay = false;
          hidden.value = 0;
        }
        setProgress(o.progress ?? null);
        if (o.progress !== undefined) {
          cancelAnimation(t);
          return;
        }
        t.value = 0;
        // What plays under reduced motion was chosen before this call. Left to its default,
        // Reanimated would follow the system setting and jump the timing to its end.
        t.value = withTiming(
          c.duration,
          { duration: c.duration * 1000, easing: Easing.linear, reduceMotion: ReduceMotion.Never },
          (finished) => {
            'worklet';
            scheduleOnRN(settle, id, finished === true);
          },
        );
      },
      reverse() {
        if (state.scrubbed) return;
        // Running `t` back to 0 retraces the poses already shown, whatever the easing.
        t.value = withTiming(0, {
          duration: t.value * 1000,
          easing: Easing.linear,
          reduceMotion: ReduceMotion.Never,
        });
        endPlaying(false);
      },
      setPressed(pressed, c) {
        if (c !== null) {
          pressPose.value = c;
          state.pressSeconds = c.duration;
        }
        pressT.value = withTiming(pressed ? 1 : 0, {
          duration: state.pressSeconds * 1000,
          easing: Easing.linear,
          reduceMotion: ReduceMotion.Never,
        });
      },
      hideSync() {},
      cancel() {
        if (state.playing === null) return;
        cancelAnimation(t);
        endPlaying(false);
      },
      dispose() {
        state.playing = null;
        cancelAnimation(t);
        cancelAnimation(pressT);
      },
    };
    created.current = { driver, reset };
  }
  const { driver, reset } = created.current;

  // State set while rendering, and not a ref: React drops it with a render it throws away.
  const [row, setRow] = useState<DrivenRow>(() => ({ key: resetKey, concealed: false }));
  let current = row;
  if (current.key !== resetKey) {
    current = { key: resetKey, concealed: hiddenUntilPlay };
    setRow(current);
  }

  const driven = useRef(resetKey);
  useLayoutEffect(() => {
    if (driven.current === resetKey) return;
    driven.current = resetKey;
    reset(hiddenUntilPlay);
  }, [reset, resetKey, hiddenUntilPlay]);

  // Declared after the reset above, so the UI thread runs this behind its writes. The writes of
  // the layout effects that follow go to it in the same batch, so it runs after those too.
  useLayoutEffect(() => {
    if (!current.concealed) return;
    const reveal = (): void => {
      setRow((shown) => (shown === current ? { key: current.key, concealed: false } : shown));
    };
    scheduleOnUI(() => {
      'worklet';
      // Reanimated can run the animated styles once per frame, after that frame's callbacks. The
      // first callback is then ahead of the styles that read the writes, and the second, a frame
      // later, is behind them.
      requestAnimationFrame(() => {
        'worklet';
        requestAnimationFrame(() => {
          'worklet';
          scheduleOnRN(reveal);
        });
      });
    });
  }, [current]);

  const style = useAnimatedStyle((): ViewStyle => {
    'worklet';
    let tx = 0;
    let ty = 0;
    let rotation = 0;
    let rotateX = 0;
    let rotateY = 0;
    let perspective = FLAT_PERSPECTIVE;
    let scale = 1;
    let opacity = 1;
    let brightness = 1;

    const c = compiled.value;
    if (c !== null) {
      const seconds = progress !== null ? progress.value * c.duration : t.value;
      livePoseAtInto(c, seconds, dir.value, 0, _pose);
      tx = _pose.tx;
      ty = _pose.ty;
      rotation = _pose.rotationDeg;
      rotateX = _pose.rotateXDeg;
      rotateY = _pose.rotateYDeg;
      if (c.uses3d && _pose.perspective > 0) perspective = _pose.perspective;
      scale = _pose.scale;
      opacity = _pose.opacity;
      if (c.shadow !== null) brightness = _pose.brightness;
    }

    const pressed = pressPose.value;
    if (pressed !== null) {
      // At its duration every entry but a press is at rest, so only the press blend is left.
      livePoseAtInto(pressed, pressed.duration, 1, pressT.value, _press);
      scale *= _press.scale;
      opacity *= _press.opacity;
    }

    const transform: ViewStyle['transform'] = [
      { perspective },
      { translateX: tx },
      { translateY: ty },
      { rotateX: `${rotateX}deg` },
      { rotateY: `${rotateY}deg` },
      { rotate: `${rotation}deg` },
      { scale },
    ];
    const shown = !hiddenAbove && hidden.value === 1 ? 0 : opacity;
    if (overlaid || !filtered.value) return { opacity: shown, transform };
    return { opacity: shown, transform, filter: [{ brightness }] };
  }, [progress, hiddenAbove, overlaid]);

  const shadowStyle = useAnimatedStyle((): ViewStyle => {
    'worklet';
    const c = compiled.value;
    if (c === null || c.shadow === null) return { opacity: 0 };
    const seconds = progress !== null ? progress.value * c.duration : t.value;
    livePoseAtInto(c, seconds, dir.value, 0, _pose);
    if (!overlaid) return { opacity: _pose.shadowOpacity };
    const argb = shadowArgb.value;
    const shade = _pose.shadowOpacity * ((argb >>> 24) / 255);
    const cover = 1 - _pose.brightness * (1 - shade);
    // At a cover of 0 the layer is clear, so its colour is free: black, and no division by 0.
    const tint = cover > 0 ? Math.min(shade / cover, 1) : 0;
    const r = Math.round(((argb >>> 16) & 255) * tint);
    const g = Math.round(((argb >>> 8) & 255) * tint);
    const b = Math.round((argb & 255) * tint);
    return { opacity: Math.max(cover, 0), backgroundColor: `rgb(${r}, ${g}, ${b})` };
  }, [progress, overlaid]);

  return { driver, style, shadowStyle, concealed: current.concealed };
}
