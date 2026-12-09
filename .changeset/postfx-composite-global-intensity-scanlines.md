---
'@flare-engine/postfx': patch
---

**Fixed:** `EffectChain.globalIntensity` now scales a `composite` effect's `crtScanlineIntensity`,
as it already scales the standalone `crt` effect's `scanlineIntensity`. Before, the composite pass
scaled its vignette, bloom, flash, chromatic-aberration and weather strengths but packed the
scanline strength unscaled. **A composite chain with `crtEnabled: true` changes:** its scanlines
now dim with `globalIntensity` and disappear at `0` (the value `setMotionScale(0)` sets), where
they used to stay at full strength. `crtCurvature` and `crtEnabled` are not scaled, so the screen
curvature stays. At `globalIntensity` `1`, the default, nothing changes.

The `globalIntensity` doc comment now lists every field it scales: it had left out `god-rays`,
`color-grading-lut`, the four `weather-*` intensities and the `composite` strengths.
