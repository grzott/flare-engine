---
'@flare-engine/share': patch
---

**Changed:** `createScreenshotScene` captures through `captureScreenshotAsync` instead of the
deprecated `captureScreenshot` (#973), and `ScreenshotSceneOptions.source` is an
`AsyncCaptureSource` instead of a `CaptureSource`. The scene can now capture an image whose
`encodeToBytes` or `encodeToBase64` returns a promise. Every `CaptureSource` is an
`AsyncCaptureSource`, so a source passed today still type-checks.

- **Order.** Unchanged for `setup` and the snapshot: `makeImageSnapshot` is called once `setup`
  settles, with nothing awaited in between. `captureAll` waits for one target's encoders before it
  runs the next target's `setup`.
- **Failure.** `capture` and `captureAll` reject when an encoder returns a promise that rejects. An
  encoder that throws rejects them as before.
- Nothing in the package calls `captureScreenshot` now. It is still exported, deprecated and
  unchanged.

**Docs:** the JSDoc of `AsyncSkiaImageLike`, `captureScreenshot` and `captureScreenshotAsync` and
the package README said that the encoders of react-native-skia 3.x return a promise. They now say
that the encoders return their value up to 3.8.1 and a promise from 3.9.0.
`captureScreenshotAsync` takes both.

Widens: share: ScreenshotSceneOptions.source

<!-- symbols-ok: encodeToBytes, encodeToBase64, makeImageSnapshot, setup, capture, captureAll -->
<!-- `encodeToBytes` and `encodeToBase64` are members of `AsyncSkiaImageLike`, `makeImageSnapshot`
is a member of `AsyncCaptureSource`, `setup` is a member of `ScreenshotSceneOptions`, and `capture`
and `captureAll` are members of `ScreenshotScene`. -->
