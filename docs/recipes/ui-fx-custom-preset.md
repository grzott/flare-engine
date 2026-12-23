# Write a custom preset

How to add your own effect to `@flare-engine/ui-fx`: a live preset with `defineLivePreset`, which animates the element's own style, and a snapshot preset with `shaderEffect`, which draws a capture of the element through your SkSL.

Both factories are in `@flare-engine/ui-fx/core`, which imports no React and no renderer. What they return plays wherever a built-in preset does: `enter`, `exit`, `play()`, `swap()`, a timeline, a registry.

---

## A live preset: `defineLivePreset`

A definition is four things: the default parameters, how long the preset runs, how the parameters become numbers, and the pose at a given progress.

```ts
import { defineLivePreset } from '@flare-engine/ui-fx/core';

interface TiltParams {
  /** How far the element is turned when it is away, in degrees. */
  degrees: number;
}

export const tilt = defineLivePreset<TiltParams>('tilt', {
  defaults: { degrees: 12 },
  duration: () => 0.3,
  pack(params, out) {
    out[0] = params.degrees;
    return out.subarray(0, 1);
  },
  pose(t, direction, _w, _h, params, out) {
    'worklet';
    // 1 away, 0 at rest: an enter has to end at rest and an exit starts there.
    const away = direction === 1 ? 1 - t : t;
    out.rotationDeg = params[0] * away;
    out.opacity = 1 - away;
  },
});

export const gentleTilt = tilt();
export const hardTilt = tilt({ degrees: 30, duration: 0.5, easing: 'easeOutCubic' });
```

`defineLivePreset(name, definition)` returns the preset's factory. The factory takes any part of the parameters plus the common preset fields (`duration`, `easing`, `spring`, `delay`, `reduceMotion`, `fallback`), so a parameter must not use one of those names.

The contract of each function:

- **`pack(params, out)`** writes the parameters as numbers into `out`, which holds 16 floats, and returns `out` or the part it wrote. It is called once per preset made, and the floats are copied into the preset. Sixteen floats is the limit: returning more, or anything but a `Float32Array`, makes the factory throw a `RangeError`.
- **`pose(t, direction, w, h, params, out)`** writes the pose. `t` is the eased progress of the run, 0 at its start and 1 at its end whichever way it plays; an easing or spring that overshoots takes it outside 0..1. `direction` is 1 for an enter and −1 for an exit. `w` and `h` are the element's size in layout pixels. `params` is what `pack` returned.
- **`out` arrives at rest**: every channel 0 except `scale`, `opacity`, `brightness` and `shadowEdge`, which are 1. Write only what you animate. The channels are `tx`, `ty` (pixels), `rotationDeg`, `rotateXDeg`, `rotateYDeg` (degrees), `perspective` (pixels, 0 for none), `scale`, `opacity`, `brightness`, `shadowEdge` and `shadowOpacity`. On React Native (not react-native-web) `brightness` is drawn only when the preset is played together with a live `emerge`; played alone it darkens nothing.
- **`duration(params)`** is the run length in seconds when the preset is made with neither a `duration` nor a spring.

`pose` has to be a worklet, with `'worklet';` as its first statement. On React Native it runs on the UI thread inside the element's animated style, every frame, so it may read only its arguments and must allocate nothing: no closures over module state, no objects, no arrays. That is why the parameters travel as a `Float32Array`. On the web it is not run per frame at all: it is sampled 60 times per second of the run into keyframes when the effect starts.

Under reduced motion a custom live preset gives way to its `fallback`, or to the default 0.15 s fade.

---

## A snapshot preset: `shaderEffect`

`shaderEffect` captures the element, hides it, and draws your shader in its place, on React Native through RN-Skia and on the web through CanvasKit. It needs a `FlareFxHost` above the element (see the [ui-fx quickstarts](https://github.com/grzott/flare-engine/blob/main/packages/ui-fx/README.md#quickstarts)).

```ts
import { shaderEffect } from '@flare-engine/ui-fx/core';

const FADE_OUT_SKSL = `uniform shader image; uniform float u_progress; uniform float2 u_size;
half4 main(float2 xy) { return image.eval(xy) * half(1.0 - u_progress); }`;

export const fadeOut = shaderEffect({ sksl: FADE_OUT_SKSL, duration: 0.4 });
```

The SkSL has to declare three things, and the engine writes all three:

| Declaration | What it is |
|---|---|
| `uniform shader image;` | The capture. `image.eval(p)` returns it at `p`, premultiplied, and transparent past its edges. |
| `uniform float u_progress;` | 0 with the element whole, where the shader should return the image unchanged, and 1 with it gone. An exit runs it 0 to 1 along the preset's timing, an enter 1 to 0. |
| `uniform float2 u_size;` | The element's size in layout pixels. |

`main` is given a position in layout pixels from the element's top left corner. The shader fills the element's box grown by `spread` layout pixels on every side (default 0), so an effect that throws pixels outside the box needs a `spread` to be seen there.

### Your own uniforms

Every other uniform the SkSL declares takes its value from `uniforms`, by name: a number for a `float`, a list of as many numbers as the type holds for a vector or a matrix. They are matched by name, so the order of the object does not matter.

```ts
import { shaderEffect } from '@flare-engine/ui-fx/core';

const TINT_SKSL = `uniform shader image; uniform float u_progress; uniform half4 u_tint;
uniform float2 u_size; uniform float u_gain;
half4 main(float2 xy) { return image.eval(xy) * u_tint * half(u_gain * (1.0 - u_progress)); }`;

export const warmFade = shaderEffect({
  sksl: TINT_SKSL,
  uniforms: { u_tint: [1, 0.85, 0.7, 1], u_gain: 1 },
  spring: { duration: 0.5 },
});
```

Uniforms must be of a float type: an `int` uniform, or a vector of them, breaks the contract. `u_progress` and `u_size` are the engine's, and giving either a value in `uniforms` throws.

### What fails when

- **When the preset is made**, `shaderEffect` throws a `RangeError` for an empty `sksl`, a negative `spread`, a uniform value that is not a finite number or a list of them, and a value for `u_progress` or `u_size`.
- **On the first run**, the SkSL is compiled, and kept by its text, so a preset made again on every render does not compile again. If it does not compile, declares no `image`, `u_progress` or `u_size`, or declares a uniform with no value or a value of the wrong length, that run and every later one play the preset's live fallback. The reason is logged once per SkSL text, as a `console.warn` that starts `ui-fx: shaderEffect SkSL failed:`, everywhere but where `process.env.NODE_ENV` is `'production'`.

So a typo in a shader does not crash the app: the element fades instead. When a shader effect looks like a plain fade, look for that warning first. A runtime with no `process` global, such as a browser page whose bundler defines none, counts as development and logs it too.
