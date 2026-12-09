---
'@flare-engine/react': patch
---

**Fixed:** `useOverlayFade` and `useCountUp` with a `durationMs` that is not greater than 0 reach
their target on the first animation frame and schedule no further frame. Before, a duration of `0`
or `NaN` left the hook returning `NaN`, and a negative duration never ended: it requested a frame
forever and the value moved away from the target. A positive duration behaves as before, and so
does an environment without `requestAnimationFrame`, where both hooks already snapped to the target.

**Docs:** the `api-specs.md` rows for `<LoadingScreen>` and `useCountUp` now match the source.
`<LoadingScreen>` has no `message` or `textColor` prop and renders no text; it has a
`backgroundColor` prop (default `'#000000'`). `useCountUp` animates from the value currently
displayed, not from the previous `target`. No behaviour change.
