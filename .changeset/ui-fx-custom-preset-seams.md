---
'@flare-engine/ui-fx': patch
---

Four fixes to the `defineLivePreset` and `shaderEffect` extension points (#633). No exported symbol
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
