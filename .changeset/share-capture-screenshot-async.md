---
'@flare-engine/share': patch
---

**Added:** `captureScreenshotAsync(source, options?)`, which returns
`Promise<Screenshot | null>` (#834). It does what `captureScreenshot` does, but awaits each
encoder's result, so an image whose `encodeToBytes` or `encodeToBase64` returns a promise can be
captured.

- **Encoders.** Each may return its value at once or a promise of it. The new types
  `AsyncSkiaImageLike` and `AsyncCaptureSource` describe that image and its source. Every
  `SkiaImageLike` is an `AsyncSkiaImageLike` and every `CaptureSource` is an `AsyncCaptureSource`,
  so a source that works with `captureScreenshot` can be passed unchanged.
- **Order.** `encodeToBytes` is called first and settles before `encodeToBase64` is called.
- **Result.** As in `captureScreenshot`: both encodings are filled in, one derived from the other
  when the image gives only one, and the result is `null` when the source gives no image or no
  encoder gives a result.
- **Failure.** The promise rejects when an encoder throws or rejects. A throw from
  `makeImageSnapshot`, `width` or `height` also arrives as a rejection.

**Deprecated:** `captureScreenshot`. It reads each encoder's result at once, so it cannot use an
encoder that returns a promise. Its behaviour is unchanged, and `createScreenshotScene` still
captures through it. Removal is planned for the minor that moves Flare to react-native-skia 3.

<!-- symbols-ok: encodeToBytes, encodeToBase64, makeImageSnapshot, width, height -->
<!-- `encodeToBytes`, `encodeToBase64`, `width` and `height` are members of `SkiaImageLike` and
`AsyncSkiaImageLike`, and `makeImageSnapshot` is a member of `CaptureSource` and
`AsyncCaptureSource`. -->
