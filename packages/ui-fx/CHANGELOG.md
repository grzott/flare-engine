# @flare-engine/ui-fx

## 0.4.20

### Patch Changes

- 639e2b6: On React Native, a grain run (`disintegrate`, or `shatter` with a rectangular mesh) or a `dust` run
  with `grainsAtFront` above 0 that was cancelled, or ended by its host unmounting, could have its
  frame callback write the pool sprites it had claimed after the host freed them (#628). The frame
  callback stopped itself only when the effect ran out, so a frame between the free and the layer's
  unmount still wrote the range.

  Each run now carries an ended flag that the host sets before it frees the sprites, and both frame
  callbacks return on it. A `dust` run returns on it with or without grains. Found by reading the
  code and reproduced in the unit tests; it has not been observed on a device.

  `NativeRunState`, the type of a native layer's `run` prop, gains the field `ended`. No other
  exported symbol or signature changes.

  <!-- symbols-ok: NativeRunState, grainsAtFront -->
  <!-- `NativeRunState` is exported by the `./fx` entry under the `react-native` condition, and
  `grainsAtFront` is an option of `dust`; the symbol check resolves neither. -->

- 45546c1: Four fixes to the `defineLivePreset` and `shaderEffect` extension points (#633). No exported symbol
  or signature changes.

  - **Web: a custom 3D pose with no perspective.** A `defineLivePreset` pose that wrote `rotateXDeg`
    or `rotateYDeg` and left `perspective` at 0 was sampled into keyframes that began with
    `perspective(0px)`, which CSS draws at a viewing distance of 1px. Such a keyframe now carries
    `perspective(100000px)`, the distance React Native already drew the same pose at. A keyframe
    whose pose has a perspective above 0 is unchanged, and so is `flip`, which always has one.
  - **The compiled SkSL of a `shaderEffect` is kept by its text**, on React Native and on the web
    (per CanvasKit there). It was kept by preset object, so a preset made inline, as in
    `exit={shaderEffect({ sksl })}`, compiled its SkSL again on every run, and on React Native
    repeated the failure warning for every new object. The warning now appears once per SkSL text.
    The compiled shaders are held for the life of the process, or of the CanvasKit on the web.
  - **Web: a `shaderEffect` that cannot draw has its own warning.** SkSL that did not compile, or
    broke the contract, was reported as "A capture could not be uploaded or baked", and not at all
    once that warning had appeared for another reason. It is now reported as on React Native,
    `ui-fx: shaderEffect SkSL failed: …. Playing the live fallback.`, and the run falls back before
    its capture is uploaded to CanvasKit. The element is still captured first, as on React Native.
  - **An integer uniform is refused.** A `shaderEffect` whose SkSL declares an `int` uniform, or a
    vector of them, now fails with the `RangeError` of the contract and plays its live fallback. The
    uniforms are handed to the shader as floats, so an integer one did not read the value it was
    given. `u_progress` and `u_size` declared as integers are refused as well.

  Found by reading the code and reproduced in the unit tests against mocked Skia, CanvasKit and Web
  Animations; none of the four has been observed in a browser or on a device.

  <!-- symbols-ok: defineLivePreset, shaderEffect, LivePose, rotateXDeg, rotateYDeg, u_progress, u_size -->
  <!-- `defineLivePreset`, `shaderEffect` and the type `LivePose` are exported by the `./core` entry,
  `rotateXDeg` and `rotateYDeg` are fields of `LivePose`, and `u_progress` and `u_size` are the
  uniforms a shader effect's SkSL declares; the symbol check resolves none of them. -->

  - @flare-engine/a11y@0.4.20
  - @flare-engine/math@0.4.20
  - @flare-engine/render-web@0.4.20

## 0.4.19

### Patch Changes

- Updated dependencies [7662231]
  - @flare-engine/math@0.4.19
  - @flare-engine/a11y@0.4.19
  - @flare-engine/render-web@0.4.19

## 0.4.18

### Patch Changes

- @flare-engine/a11y@0.4.18
- @flare-engine/math@0.4.18
- @flare-engine/render-web@0.4.18

## 0.4.17

### Patch Changes

- Updated dependencies [a9564a9]
- Updated dependencies [95e5338]
  - @flare-engine/render-web@0.4.17
  - @flare-engine/a11y@0.4.17
  - @flare-engine/math@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/a11y@0.4.16
- @flare-engine/math@0.4.16
- @flare-engine/render-web@0.4.16

## 0.4.15

### Patch Changes

- @flare-engine/a11y@0.4.15
- @flare-engine/math@0.4.15
- @flare-engine/render-web@0.4.15

## 0.4.14

### Patch Changes

- Updated dependencies [2becbe8]
  - @flare-engine/render-web@0.4.14
  - @flare-engine/a11y@0.4.14
  - @flare-engine/math@0.4.14

## 0.4.13

### Patch Changes

- Updated dependencies [968f114]
- Updated dependencies [b12959f]
  - @flare-engine/render-web@0.4.13
  - @flare-engine/a11y@0.4.13
  - @flare-engine/math@0.4.13
