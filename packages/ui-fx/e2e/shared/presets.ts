import {
  defineLivePreset,
  disintegrate,
  dust,
  emerge,
  type FlarePreset,
  fade,
  flip,
  iris,
  isSnapshotPreset,
  presetDuration,
  press,
  shaderEffect,
  shatter,
  slide,
} from '@flare-engine/ui-fx/core';

/** One preset the fixtures play on every component. */
export interface PresetCase {
  id: string;
  preset: FlarePreset;
  /** Whether it animates a capture of the element: the run needs the rasterizer to draw. */
  snapshot: boolean;
  /** Seconds from trigger to rest. */
  seconds: number;
}

const tilt = defineLivePreset<{ degrees: number }>('tilt', {
  defaults: { degrees: 12 },
  duration: () => 0.3,
  pack(params, out) {
    out[0] = params.degrees;
    return out.subarray(0, 1);
  },
  pose(t, direction, _w, _h, params, out) {
    'worklet';
    const away = direction === 1 ? 1 - t : t;
    out.rotationDeg = params[0]! * away;
    out.opacity = 1 - away;
  },
});

const FADE_OUT_SKSL = `uniform shader image; uniform float u_progress; uniform float2 u_size;
half4 main(float2 xy) { return image.eval(xy) * half(1.0 - u_progress); }`;

// Every preset kind of `./core`, at its defaults: both variants of `emerge`, a `slide` with and
// without a path, and the two app-defined kinds.
const PRESETS: readonly (readonly [string, FlarePreset])[] = [
  ['fade', fade()],
  ['slide', slide()],
  ['slide-path', slide({ path: { svg: 'M0 0 C 20 -40 60 -40 80 0' }, autoRotate: true })],
  ['press', press()],
  ['emerge-live', emerge()],
  ['flip', flip()],
  ['custom-live', tilt()],
  ['shatter', shatter()],
  ['disintegrate', disintegrate()],
  ['dust', dust()],
  ['iris', iris()],
  ['emerge-shader', emerge({ variant: 'shader' })],
  ['custom-shader', shaderEffect({ sksl: FADE_OUT_SKSL })],
];

export const PRESET_CASES: readonly PresetCase[] = PRESETS.map(([id, preset]) => ({
  id,
  preset,
  snapshot: isSnapshotPreset(preset),
  seconds: presetDuration(preset),
}));
